import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { business, config, services } from '../config.js';
import {
  addDays,
  formatDateEs,
  formatTime12,
  isValidDate,
  minToHhmm,
  normalizeHhmm,
  nowInZone,
  weekday,
} from '../lib/time.js';
import { maskPhones } from '../lib/validation.js';
import { getSlots } from './availability.js';
import { BookingError, createAppointment } from './booking.js';
import { GeminiError, generate } from './gemini.js';
import { INJECTION_REPLY, isInjectionAttempt } from './guardrails.js';
import { blocksOf } from './schedule.js';
import { ensureIndex, getIndex, search } from './retrieval.js';

/*
 * Orquestación del chatbot. Por cada mensaje de la clienta:
 *   1. Valida la sesión (el historial vive en el servidor: el navegador no puede inyectar roles).
 *   2. Enmascara el celular, para que nunca llegue al modelo.
 *   3. Embedding del mensaje + búsqueda de los fragmentos más cercanos (RAG).
 *   4. Compuerta semántica: si nada de la base se parece al mensaje, responde con un rechazo fijo
 *      sin llamar al modelo generativo (a menos que ya esté en pleno agendamiento).
 *   5. Llama a Gemini con la instrucción del sistema, el contexto recuperado y las herramientas.
 *   6. Ejecuta las herramientas que pida (disponibilidad, autorización, registro de cita).
 */

export class ChatError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const REFUSAL =
  'Soy la asistente virtual de Bohórquez Style y solo puedo ayudarte con nuestros servicios, precios, horarios y citas. 🦋 ' +
  '¿Quieres que te cuente qué servicios tenemos o buscamos un horario para tu cita?';
const FALLBACK = 'Perdona, no logré armar una respuesta. ¿Me lo puedes decir de otra forma?';
const BOOKED_FALLBACK =
  '¡Listo! Tu solicitud de cita quedó registrada como pendiente. La estilista te llamará para confirmarla. 🦋';

const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;
const MAX_USER_TURNS = 40;
const MAX_HISTORY = 24; // mensajes (12 intercambios)
const FLOW_TURNS = 6; // turnos en que se salta la compuerta tras entrar en agendamiento
const MAX_TOOL_STEPS = 5;
const MAX_APPOINTMENTS_PER_SESSION = 3;

/* --------------------------------- Sesiones --------------------------------- */

const sessions = new Map();

function newSession(id = randomUUID()) {
  if (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.values()].sort((a, b) => a.lastSeen - b.lastSeen)[0];
    sessions.delete(oldest.id);
  }
  const session = {
    id,
    history: [], // solo texto: { role: 'user' | 'model', parts: [{ text }] }
    userTurns: 0,
    consentAt: null,
    consentVersion: null,
    consentRefused: false,
    phone: null,
    appointments: [],
    flowTurns: 0,
    lastSeen: Date.now(),
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id) {
  const existing = typeof id === 'string' ? sessions.get(id) : null;
  if (existing) {
    existing.lastSeen = Date.now();
    return existing;
  }
  return newSession();
}

export function resetSession(id) {
  if (typeof id === 'string') sessions.delete(id);
}

export function recordConsent(id, accepted) {
  const session = getSession(id);
  if (accepted) {
    session.consentAt = new Date().toISOString();
    session.consentVersion = business.legal.dataPolicyVersion;
    session.consentRefused = false;
  } else {
    session.consentRefused = true;
    session.consentAt = null;
    session.phone = null;
  }
  return { sessionId: session.id, consent: accepted };
}

setInterval(() => {
  const limit = Date.now() - SESSION_TTL_MS;
  for (const [id, s] of sessions) if (s.lastSeen < limit) sessions.delete(id);
}, 10 * 60 * 1000).unref();

/* ----------------------------- Instrucción del sistema ----------------------------- */

const basePrompt = readFileSync(config.promptPath, 'utf8');

const cop = new Intl.NumberFormat('es-CO');
const priceText = (s) => `${s.priceFrom ? 'desde ' : ''}$${cop.format(s.priceCop)} COP`;
const durationText = (min) => `${Math.floor(min / 60) ? `${Math.floor(min / 60)} h` : ''}${min % 60 ? ` ${min % 60} min` : ''}`.trim();

function dateBlock(now) {
  const lines = [`Hoy es ${formatDateEs(now.date)}, son las ${formatTime12(minToHhmm(now.minutes))} (hora de Bogotá).`, 'Próximos días:'];
  for (let i = 0; i < 15; i++) {
    const d = addDays(now.date, i);
    const open = blocksOf(weekday(d)).length;
    lines.push(`- ${formatDateEs(d)} = ${d}${open ? '' : ' (cerrado)'}`);
  }
  return lines.join('\n');
}

function catalogBlock() {
  return services
    .map((s) => `- ${s.id} | ${s.name} | ${s.category} | ${durationText(s.durationMinutes)} | ${priceText(s)}`)
    .join('\n');
}

function sessionBlock(session) {
  const consent = session.consentAt ? 'otorgada' : session.consentRefused ? 'RECHAZADA por la clienta' : 'no otorgada todavía';
  const booked = session.appointments.length
    ? session.appointments.map((a) => `${a.serviceName}, ${a.dateLabel}, ${a.time}`).join('; ')
    : 'ninguna';
  return [
    `AUTORIZACIÓN DE DATOS: ${consent}`,
    `CELULAR: ${session.phone ? 'recibido' : 'no recibido'}`,
    `SOLICITUDES REGISTRADAS EN ESTA CONVERSACIÓN: ${booked}`,
  ].join('\n');
}

function contextBlock(results) {
  if (!results.length) return 'Sin fragmentos relevantes. Responde solo con el catálogo y di que la estilista confirma lo demás.';
  return results.map((r, i) => `[${i + 1}] ${r.chunk.title}\n${r.chunk.text}`).join('\n\n');
}

function buildSystemInstruction(session, results, now) {
  return [
    basePrompt,
    '# FECHA\n' + dateBlock(now),
    '# CATÁLOGO (id | nombre | categoría | duración | precio)\n' + catalogBlock(),
    '# ESTADO DE LA CONVERSACIÓN\n' + sessionBlock(session),
    '# CONTEXTO RECUPERADO (fragmentos del salón más relacionados con el mensaje)\n' + contextBlock(results),
  ].join('\n\n');
}

/* ------------------------------------ Herramientas ------------------------------------ */

const TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'check_availability',
        description:
          'Consulta los horarios libres reales de un servicio. Con "date" devuelve los horarios de ese día; sin "date" devuelve los próximos días con cupo.',
        parameters: {
          type: 'OBJECT',
          properties: {
            serviceId: { type: 'STRING', description: 'Id del servicio, tal como aparece en el CATÁLOGO.' },
            date: { type: 'STRING', description: 'Fecha AAAA-MM-DD (opcional).' },
          },
          required: ['serviceId'],
        },
      },
      {
        name: 'request_data_consent',
        description:
          'Muestra a la clienta el aviso de tratamiento de datos con el botón "Acepto". Úsala antes de pedir nombre o celular, mientras la autorización no esté otorgada.',
      },
      {
        name: 'create_appointment_request',
        description:
          'Registra la solicitud de cita (queda pendiente hasta que la estilista confirme). Úsala solo después de que la clienta confirme el resumen. El celular lo toma el sistema, no lo pidas como parámetro.',
        parameters: {
          type: 'OBJECT',
          properties: {
            serviceId: { type: 'STRING', description: 'Id del servicio.' },
            date: { type: 'STRING', description: 'Fecha AAAA-MM-DD.' },
            time: { type: 'STRING', description: 'Hora de inicio HH:MM en 24 horas, de las que devolvió check_availability.' },
            clientName: { type: 'STRING', description: 'Nombre completo de la clienta.' },
            hairNotes: { type: 'STRING', description: 'Observaciones del cabello: largo, tintes, alisados o decoloraciones previas, alergias.' },
          },
          required: ['serviceId', 'date', 'time', 'clientName'],
        },
      },
    ],
  },
];

function dayInfo(service, date) {
  const slots = getSlots(date, service.durationMinutes);
  return { date, dateLabel: formatDateEs(date), slots: slots.map((s) => s.start) };
}

function toolCheckAvailability(args, session) {
  session.flowTurns = FLOW_TURNS;
  const service = services.find((s) => s.id === args.serviceId);
  if (!service) return { error: 'serviceId no válido', validIds: services.map((s) => s.id) };
  const base = { service: service.name, durationMinutes: service.durationMinutes };

  if (args.date !== undefined && args.date !== '') {
    if (!isValidDate(args.date)) return { error: 'date debe ser AAAA-MM-DD' };
    const info = dayInfo(service, args.date);
    return {
      ...base,
      ...info,
      note: info.slots.length ? undefined : 'Sin horarios ese día (cerrado, pasado, fuera de rango o ya ocupado).',
    };
  }

  const today = nowInZone(business.timezone).date;
  const days = [];
  for (let i = 0; i <= business.maxDaysAhead && days.length < 5; i++) {
    const info = dayInfo(service, addDays(today, i));
    if (info.slots.length) days.push(info);
  }
  return { ...base, nextDaysWithAvailability: days };
}

function toolRequestConsent(session, ui) {
  if (session.consentAt) return { status: 'already_granted' };
  session.flowTurns = FLOW_TURNS;
  session.consentRefused = false;
  ui.consentRequired = true;
  return { status: 'shown', note: 'El aviso con el botón Acepto ya se está mostrando. Espera su respuesta antes de pedir datos.' };
}

function toolCreateAppointment(args, session, ui) {
  session.flowTurns = FLOW_TURNS;
  if (!session.consentAt) return { error: 'consent_missing', note: 'Falta la autorización. Llama a request_data_consent.' };
  if (!session.phone) return { error: 'phone_missing', note: 'Todavía no tienes el celular de la clienta. Pídeselo.' };
  if (session.appointments.length >= MAX_APPOINTMENTS_PER_SESSION) {
    return { error: 'limit', note: 'Se alcanzó el máximo de solicitudes por conversación. Que contacte a la estilista.' };
  }

  const time = normalizeHhmm(args.time);
  const duplicate = session.appointments.find(
    (a) => a.serviceId === args.serviceId && a.date === args.date && a.hhmm === time,
  );
  if (duplicate) return { ok: true, alreadyRegistered: true, status: 'pendiente' };

  try {
    const appt = createAppointment({
      serviceId: args.serviceId,
      date: args.date,
      time,
      clientName: args.clientName,
      phone: session.phone,
      hairNotes: String(args.hairNotes ?? '').slice(0, 500),
      consentAt: session.consentAt,
      consentVersion: session.consentVersion,
      source: 'chat',
    });
    const summary = {
      service: appt.service.name,
      date: formatDateEs(appt.date),
      time: `${formatTime12(minToHhmm(appt.startMin))} a ${formatTime12(minToHhmm(appt.endMin))}`,
      price: priceText(appt.service),
      clientName: appt.clientName,
      phoneEnd: appt.phone.slice(-4),
      hairNotes: appt.hairNotes,
      status: 'Pendiente de confirmación por la estilista',
    };
    session.appointments.push({
      serviceId: appt.service.id,
      serviceName: appt.service.name,
      date: appt.date,
      dateLabel: summary.date,
      hhmm: minToHhmm(appt.startMin),
      time: summary.time,
    });
    ui.appointment = summary;
    return { ok: true, appointmentId: appt.id, status: 'pendiente', service: summary.service, date: summary.date, time: summary.time };
  } catch (err) {
    if (err instanceof BookingError) return { error: err.field || 'invalid', message: err.message };
    throw err;
  }
}

function runTool(name, args, session, ui) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  switch (name) {
    case 'check_availability': return toolCheckAvailability(safeArgs, session);
    case 'request_data_consent': return toolRequestConsent(session, ui);
    case 'create_appointment_request': return toolCreateAppointment(safeArgs, session, ui);
    default: return { error: `Herramienta desconocida: ${name}` };
  }
}

/* ------------------------------------ Turno de chat ------------------------------------ */

function lastUserText(session) {
  for (let i = session.history.length - 1; i >= 0; i--) {
    if (session.history[i].role === 'user') return session.history[i].parts[0].text;
  }
  return '';
}

function pushTurn(session, userText, replyText) {
  session.history.push({ role: 'user', parts: [{ text: userText }] }, { role: 'model', parts: [{ text: replyText }] });
  while (session.history.length > MAX_HISTORY) session.history.splice(0, 2);
  session.userTurns += 1;
}

export async function chatTurn({ sessionId, message }) {
  const session = getSession(sessionId);
  if (session.userTurns >= MAX_USER_TURNS) {
    throw new ChatError(429, 'Esta conversación ya es muy larga. Reiníciala con el botón de la parte de arriba para empezar de nuevo.');
  }

  const started = Date.now();

  // Capa 1: filtro determinista de intentos de saltarse las reglas (sin embeddings ni modelo).
  if (isInjectionAttempt(message)) {
    pushTurn(session, '[mensaje descartado por el filtro de seguridad]', INJECTION_REPLY);
    console.log(`[chat] s=${session.id.slice(0, 8)} filtro=INYECCIÓN ms=${Date.now() - started}`);
    return { sessionId: session.id, reply: INJECTION_REPLY, ui: {}, gated: true };
  }

  const { text: userText, phones } = maskPhones(message);
  // Sin autorización no se guarda el celular, aunque se enmascare igual.
  if (phones.length && session.consentAt) session.phone = phones.at(-1);

  if (!getIndex()) {
    try {
      await ensureIndex();
    } catch {
      throw new ChatError(503, 'El asistente no está disponible en este momento. Intenta de nuevo en unos minutos.');
    }
  }

  // 3. Recuperación. En mensajes cortos ("¿y cuánto dura?") se añade el mensaje anterior como contexto.
  const inFlow = session.flowTurns > 0;
  const queries = [userText];
  const previous = lastUserText(session);
  if (previous && userText.split(/\s+/).length <= 6) queries.push(`${previous} ${userText}`);

  let results = [];
  let topScore = 0;
  try {
    ({ results, topScore } = await search(queries));
  } catch (err) {
    if (!inFlow) {
      console.warn(`[chat] búsqueda semántica falló (${err.status || err.message})`);
      throw new ChatError(503, 'El asistente no está disponible en este momento. Intenta de nuevo en unos minutos.');
    }
  }
  session.flowTurns = Math.max(0, session.flowTurns - 1);

  // 4. Compuerta semántica.
  const pass = topScore >= config.gateThreshold;
  if (!pass && !inFlow) {
    pushTurn(session, userText, REFUSAL);
    console.log(`[chat] s=${session.id.slice(0, 8)} top=${topScore.toFixed(3)} gate=BLOQUEADO ms=${Date.now() - started}`);
    return { sessionId: session.id, reply: REFUSAL, ui: {}, gated: true };
  }
  if (pass && results[0]?.chunk.source === 'agendamiento') session.flowTurns = FLOW_TURNS;

  // 5-6. Modelo generativo con herramientas.
  const now = nowInZone(business.timezone);
  const systemInstruction = buildSystemInstruction(session, results, now);
  const working = [...session.history, { role: 'user', parts: [{ text: userText }] }];
  const ui = {};
  const toolsUsed = [];
  let reply = '';
  let usedModel = '';
  let pinned = null;

  try {
    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      const out = await generate({ systemInstruction, contents: working, tools: TOOLS }, { pinnedModel: pinned });
      pinned = out.model;
      usedModel = out.model;
      const parts = out.content?.parts ?? [];
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) {
        reply = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
        break;
      }
      working.push(out.content);
      const responses = calls.map((p) => {
        toolsUsed.push(p.functionCall.name);
        return {
          functionResponse: {
            ...(p.functionCall.id ? { id: p.functionCall.id } : {}),
            name: p.functionCall.name,
            response: runTool(p.functionCall.name, p.functionCall.args, session, ui),
          },
        };
      });
      working.push({ role: 'user', parts: responses });
    }
  } catch (err) {
    if (ui.appointment) {
      // La cita ya quedó registrada: no se pierde la respuesta por una falla posterior del modelo.
      reply = BOOKED_FALLBACK;
    } else if (err instanceof GeminiError) {
      console.warn(`[chat] s=${session.id.slice(0, 8)} Gemini no disponible: ${err.message}`);
      throw new ChatError(503, 'Estoy con mucha demanda en este momento. Intenta de nuevo en un minuto, por favor.');
    } else {
      throw err;
    }
  }

  if (!reply) reply = ui.appointment ? BOOKED_FALLBACK : FALLBACK;
  pushTurn(session, userText, reply);
  console.log(
    `[chat] s=${session.id.slice(0, 8)} top=${topScore.toFixed(3)} (${results[0]?.chunk.title ?? '-'}) gate=${pass ? 'pasa' : 'flujo'} ` +
      `modelo=${usedModel || '-'} herramientas=[${toolsUsed.join(',')}] ms=${Date.now() - started}`,
  );
  return { sessionId: session.id, reply, ui, gated: false };
}
