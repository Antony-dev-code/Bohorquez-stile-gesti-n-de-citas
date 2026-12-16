import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { business, config, services } from '../config.js';
import {
  changeAppointmentStatus,
  deleteTimeOff,
  getAppointment,
  insertTimeOff,
  listActiveAppointmentsFrom,
  listAppointments,
  listTimeOffFrom,
} from '../db.js';
import { addDays, hhmmToMin, isValidDate, minToHhmm, nowInZone, weekday } from '../lib/time.js';
import {
  COOKIE_NAME,
  COOKIE_PATH,
  SESSION_MS,
  checkPassword,
  createSession,
  csrfGuard,
  destroySession,
  isAuthenticated,
  requireAdmin,
} from '../services/auth.js';
import { invalidateKnowledge } from '../services/knowledge.js';
import { refreshIndex } from '../services/retrieval.js';
import { getWeeklyHours, saveWeeklyHours, validateWeeklyHours } from '../services/schedule.js';
const router = Router();

// Todo lo del panel contiene datos personales: nunca se guarda en caché.
router.use('/admin', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use('/admin', csrfGuard);

// Solo cuentan los intentos fallidos: entrar bien no gasta el cupo.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.' },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

router.post('/admin/login', loginLimiter, async (req, res) => {
  if (!config.adminPassword) {
    return res.status(503).json({ error: 'El panel no está configurado. Falta ADMIN_PASSWORD en el servidor.' });
  }
  if (!checkPassword(req.body?.password)) {
    await sleep(500); // frena la fuerza bruta
    return res.status(401).json({ error: 'Contraseña incorrecta.' });
  }
  res.cookie(COOKIE_NAME, createSession(), {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    path: COOKIE_PATH,
    maxAge: SESSION_MS,
  });
  res.json({ ok: true });
});

router.post('/admin/logout', (req, res) => {
  destroySession(req);
  res.clearCookie(COOKIE_NAME, { path: COOKIE_PATH });
  res.json({ ok: true });
});

router.get('/admin/me', (req, res) => {
  if (!isAuthenticated(req)) return res.status(401).json({ error: 'Necesitas iniciar sesión.' });
  res.json({ authenticated: true });
});

/* ------------------------------ Citas ------------------------------ */

const serviceById = new Map(services.map((s) => [s.id, s]));

function present(row) {
  const service = serviceById.get(row.service_id);
  return {
    id: row.id,
    clientName: row.client_name,
    phone: row.phone,
    serviceId: row.service_id,
    serviceName: service?.name ?? row.service_id,
    servicePrice: service ? { cop: service.priceCop, from: service.priceFrom } : null,
    hairNotes: row.hair_notes,
    date: row.date,
    start: minToHhmm(row.start_min),
    end: minToHhmm(row.end_min),
    status: row.status,
    source: row.source,
    consentAt: row.consent_at,
    consentVersion: row.consent_version,
    createdAt: row.created_at,
  };
}

router.get('/admin/appointments', requireAdmin, (_req, res) => {
  res.json({
    today: nowInZone(business.timezone).date,
    appointments: listAppointments().map(present),
  });
});

// Transiciones permitidas. Rechazada y cancelada son finales: el horario queda libre.
const TRANSITIONS = {
  pendiente: ['confirmada', 'rechazada', 'cancelada'],
  confirmada: ['cancelada'],
};

router.patch('/admin/appointments/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const to = req.body?.status;
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Cita no válida.' });
  if (!['confirmada', 'rechazada', 'cancelada'].includes(to)) {
    return res.status(400).json({ error: 'Estado no válido.' });
  }

  const current = getAppointment(id);
  if (!current) return res.status(404).json({ error: 'La cita no existe.' });
  if (!TRANSITIONS[current.status]?.includes(to)) {
    return res.status(409).json({ error: `Una cita ${current.status} no puede pasar a ${to}. Actualiza la lista.`, status: current.status });
  }
  if (changeAppointmentStatus(id, current.status, to) === 0) {
    return res.status(409).json({ error: 'La cita acaba de cambiar de estado. Actualiza la lista.' });
  }
  res.json({ id, status: to });
});

/* ------------------------- Horario semanal y bloqueos ------------------------- */

const serviceName = (id) => serviceById.get(id)?.name ?? id;
const MAX_BLOCK_DAYS = 60;
const MAX_REASON = 100;

function presentConflict(row) {
  return {
    id: row.id,
    clientName: row.client_name,
    serviceName: serviceName(row.service_id),
    date: row.date,
    start: minToHhmm(row.start_min),
    end: minToHhmm(row.end_min),
    status: row.status,
  };
}

function presentTimeOff(row) {
  return {
    id: row.id,
    date: row.date,
    start: minToHhmm(row.start_min),
    end: minToHhmm(row.end_min),
    allDay: row.start_min === 0 && row.end_min >= 1440,
    reason: row.reason,
  };
}

router.get('/admin/schedule', requireAdmin, (_req, res) => {
  const today = nowInZone(business.timezone).date;
  res.json({
    today,
    weeklyHours: getWeeklyHours(),
    slotGridMinutes: business.slotGridMinutes,
    minNoticeHours: business.minNoticeHours,
    maxDaysAhead: business.maxDaysAhead,
    timeOff: listTimeOffFrom(today).map(presentTimeOff),
  });
});

/** Citas vivas que quedarían fuera del horario nuevo. */
function appointmentsOutside(weekly, today) {
  return listActiveAppointmentsFrom(today).filter((a) => {
    const blocks = weekly[String(weekday(a.date))] ?? [];
    return !blocks.some(([open, close]) => a.start_min >= hhmmToMin(open) && a.end_min <= hhmmToMin(close));
  });
}

function conflictResponse(res, message, rows) {
  return res.status(409).json({ code: 'conflicts', error: message, conflicts: rows.slice(0, 50).map(presentConflict), total: rows.length });
}

router.put('/admin/schedule/hours', requireAdmin, (req, res) => {
  const checked = validateWeeklyHours(req.body?.weeklyHours);
  if (checked.error) return res.status(400).json({ error: checked.error });

  const today = nowInZone(business.timezone).date;
  const outside = appointmentsOutside(checked.value, today);
  if (outside.length && req.body?.force !== true) {
    return conflictResponse(
      res,
      `Con este horario, ${outside.length === 1 ? '1 cita queda' : `${outside.length} citas quedan`} fuera de tu atención. Las citas no se cancelan solas.`,
      outside,
    );
  }

  saveWeeklyHours(checked.value);
  // El asistente debe citar el horario vigente: se renueva su conocimiento (sin bloquear la respuesta).
  invalidateKnowledge();
  refreshIndex();
  res.json({ weeklyHours: checked.value, outsideAppointments: outside.length });
});

function parseBlockInput(body, today) {
  const from = body.from;
  const to = body.to || body.from;
  if (!isValidDate(from) || !isValidDate(to)) return { error: 'Elige una fecha válida.' };
  if (from < today) return { error: 'No puedes bloquear fechas que ya pasaron.' };
  if (to < from) return { error: 'La fecha final no puede ser anterior a la inicial.' };

  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_BLOCK_DAYS) return { error: `Puedes bloquear hasta ${MAX_BLOCK_DAYS} días seguidos.` };
  if (to > addDays(today, 366)) return { error: 'Solo puedes bloquear hasta un año hacia adelante.' };

  let startMin = 0;
  let endMin = 1440;
  if (body.allDay !== true) {
    startMin = hhmmToMin(body.start);
    endMin = hhmmToMin(body.end);
    if (startMin === null || endMin === null) return { error: 'Elige la hora de inicio y la de fin.' };
    if (endMin <= startMin) return { error: 'La hora final debe ser posterior a la inicial.' };
  }

  const reason = typeof body.reason === 'string' ? body.reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  if (reason.length > MAX_REASON) return { error: `El motivo puede tener máximo ${MAX_REASON} caracteres.` };

  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  return { dates, startMin, endMin, reason };
}

router.post('/admin/time-off', requireAdmin, (req, res) => {
  const today = nowInZone(business.timezone).date;
  const parsed = parseBlockInput(req.body ?? {}, today);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const { dates, startMin, endMin, reason } = parsed;
  const inRange = new Set(dates);
  const affected = listActiveAppointmentsFrom(dates[0]).filter(
    (a) => inRange.has(a.date) && a.start_min < endMin && a.end_min > startMin,
  );
  if (affected.length && req.body?.force !== true) {
    return conflictResponse(
      res,
      `En ese bloqueo ${affected.length === 1 ? 'hay 1 cita' : `hay ${affected.length} citas`}. Las citas no se cancelan solas: tendrás que avisarles.`,
      affected,
    );
  }

  const ids = insertTimeOff(dates.map((date) => ({ date, startMin, endMin, reason })));
  res.status(201).json({ created: ids.length, ids, affectedAppointments: affected.length });
});

router.delete('/admin/time-off', requireAdmin, (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((n) => Number.isInteger(n) && n > 0)) {
    return res.status(400).json({ error: 'Bloqueo no válido.' });
  }
  res.json({ deleted: deleteTimeOff(ids) });
});
export default router;
