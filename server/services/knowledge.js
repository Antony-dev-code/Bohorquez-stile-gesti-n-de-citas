import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { business, config, services } from '../config.js';
import { hoursAsText } from './schedule.js';

/*
 * Fragmentos ("chunks") de la base de conocimiento. Cada uno trata un solo tema.
 * Vienen de dos fuentes, para que los datos nunca se contradigan:
 *   1. Documentos escritos a mano en server/data/knowledge/*.md (una sección "## Título" = un fragmento).
 *   2. Fragmentos generados desde services.json y business.json (catálogo, horario, reglas, contacto).
 */

const cop = new Intl.NumberFormat('es-CO');
const price = (s) => `${s.priceFrom ? 'desde ' : ''}$${cop.format(s.priceCop)} COP`;

function duration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h && m) return `${h} hora${h > 1 ? 's' : ''} y ${m} minutos`;
  if (h) return `${h} hora${h > 1 ? 's' : ''}`;
  return `${m} minutos`;
}

const slug = (text) =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function readDocuments() {
  const chunks = [];
  const files = readdirSync(config.knowledgeDir).filter((f) => f.endsWith('.md')).sort();
  for (const file of files) {
    const source = path.basename(file, '.md');
    const raw = readFileSync(path.join(config.knowledgeDir, file), 'utf8').replace(/\r\n/g, '\n');
    for (const section of raw.split(/^## /m).slice(1)) {
      const [title, ...body] = section.split('\n');
      const text = body.join('\n').trim();
      if (title.trim() && text) chunks.push({ id: `${source}:${slug(title)}`, source, title: title.trim(), text });
    }
  }
  return chunks;
}

function generatedChunks() {
  const chunks = [];

  // Un fragmento por servicio.
  for (const s of services) {
    chunks.push({
      id: `servicio:${s.id}`,
      source: 'servicio',
      title: s.name,
      text:
        `${s.name} (categoría ${s.category}). ${s.description} ` +
        `Duración aproximada: ${duration(s.durationMinutes)}. Precio: ${price(s)}.` +
        (s.priceFrom ? ' El precio puede subir según el largo, la densidad y el estado del cabello.' : ''),
    });
  }

  // Un fragmento por categoría, con lista de sus servicios.
  const byCategory = new Map();
  for (const s of services) {
    if (!byCategory.has(s.category)) byCategory.set(s.category, []);
    byCategory.get(s.category).push(s);
  }
  for (const [category, items] of byCategory) {
    chunks.push({
      id: `categoria:${slug(category)}`,
      source: 'categoria',
      title: `Servicios de ${category}`,
      text: `En ${category} ofrecemos: ${items.map((s) => `${s.name} (${price(s)}, ${duration(s.durationMinutes)})`).join('; ')}.`,
    });
  }

  chunks.push({
    id: 'catalogo:lista-general',
    source: 'catalogo',
    title: 'Lista general de servicios y precios',
    text:
      'Servicios que ofrece Bohórquez Style, por categoría: ' +
      [...byCategory].map(([c, items]) => `${c}: ${items.map((s) => s.name).join(', ')}`).join('. ') +
      '. Los precios están en pesos colombianos (COP).',
  });

  // Horario (sale del horario semanal editable desde el panel).
  chunks.push({
    id: 'salon:horario-de-atencion',
    source: 'salon',
    title: 'Horario de atención',
    text:
      `Horario de atención de Bohórquez Style: ${hoursAsText()}. ` +
      'Si entre dos franjas hay una pausa, ningún servicio cruza esa pausa: cada servicio cabe completo dentro de una franja de atención.',
  });
  // Reglas de reserva.
  chunks.push({
    id: 'agendamiento:reglas-de-reserva',
    source: 'agendamiento',
    title: 'Reglas para reservar: horarios, anticipación y duración',
    text:
      `Las citas empiezan cada ${business.slotGridMinutes} minutos dentro del horario de atención. ` +
      `Se puede reservar con un mínimo de ${business.minNoticeHours} horas de anticipación y hasta ${business.maxDaysAhead} días hacia adelante. ` +
      'Cada servicio reserva su duración completa, por eso un servicio largo (como un tinte completo, mechas o un alisado de unas 3 horas) solo cabe empezando temprano en una franja de atención, y nunca se parte por una pausa del horario.',
  });

  // Contacto y ubicación.
  const l = business.legal;
  chunks.push({
    id: 'salon:ubicacion-y-contacto',
    source: 'salon',
    title: 'Ubicación y contacto',
    text: `Bohórquez Style está en ${l.address}, ${l.city}. Teléfono: ${l.contactPhone}. Correo: ${l.contactEmail}. (Datos de demostración.)`,
  });

  return chunks;
}

export function loadChunks() {
  return [...readDocuments(), ...generatedChunks()];
}

// Los fragmentos se calculan una vez y se guardan en memoria. Si el horario cambia en el panel,
// se invalidan para que el asistente siempre cite el horario vigente.
let cached = null;

export function getChunks() {
  return (cached ??= loadChunks());
}

export function invalidateKnowledge() {
  cached = null;
}

/** Texto que se convierte en vector para cada fragmento. */
export function documentText(chunk) {
  return config.embedFormat === 'plain'
    ? `${chunk.title}\n${chunk.text}`
    : `title: ${chunk.title} | text: ${chunk.text}`;
}

export function queryText(query) {
  return config.embedFormat === 'plain' ? query : `task: search result | query: ${query}`;
}
