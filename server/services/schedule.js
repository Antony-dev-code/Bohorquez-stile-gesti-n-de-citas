import { business } from '../config.js';
import { getSetting, setSetting } from '../db.js';
import { formatTime12, hhmmToMin, minToHhmm } from '../lib/time.js';

/*
 * Horario semanal de la estilista. Se guarda en la base (tabla settings) para poder editarlo desde
 * el panel. Si nunca se ha editado, se usa el de business.json como valor inicial.
 * Formato: { "0": [], "1": [["09:00","13:00"],["15:00","20:00"]], ... }  (0 = domingo ... 6 = sábado)
 */

const KEY = 'weeklyHours';
export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MIN_OPEN = 5 * 60; // nadie atiende antes de las 5:00 a. m.
export const MAX_CLOSE = 23 * 60 + 30; // ni después de las 11:30 p. m.
const MAX_BLOCKS_PER_DAY = 3;

let cache = null;

export function validateWeeklyHours(input) {
  if (!input || typeof input !== 'object') return { error: 'Horario no válido.' };
  const step = business.slotGridMinutes;
  const out = {};

  for (let d = 0; d < 7; d++) {
    const name = DAY_NAMES[d];
    const raw = input[String(d)];
    if (!Array.isArray(raw)) return { error: `Falta el horario del ${name}.` };
    if (raw.length > MAX_BLOCKS_PER_DAY) return { error: `El ${name} puede tener máximo ${MAX_BLOCKS_PER_DAY} franjas.` };

    const blocks = [];
    for (const pair of raw) {
      if (!Array.isArray(pair) || pair.length !== 2) return { error: `Hay una franja mal formada en el ${name}.` };
      const open = hhmmToMin(pair[0]);
      const close = hhmmToMin(pair[1]);
      if (open === null || close === null) return { error: `Hay una hora no válida en el ${name}.` };
      if (open % step || close % step) return { error: `Las horas del ${name} deben ir de ${step} en ${step} minutos.` };
      if (open < MIN_OPEN || close > MAX_CLOSE) {
        return { error: `El horario del ${name} debe estar entre ${formatTime12(minToHhmm(MIN_OPEN))} y ${formatTime12(minToHhmm(MAX_CLOSE))}.` };
      }
      if (close - open < step) return { error: `En el ${name}, cada franja debe durar al menos ${step} minutos y cerrar después de abrir.` };
      blocks.push([open, close]);
    }

    blocks.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const b of blocks) {
      const last = merged.at(-1);
      if (last && b[0] < last[1]) return { error: `En el ${name} hay franjas que se cruzan.` };
      if (last && b[0] === last[1]) last[1] = b[1]; // franjas pegadas = una sola
      else merged.push([...b]);
    }
    out[String(d)] = merged.map(([a, b]) => [minToHhmm(a), minToHhmm(b)]);
  }

  if (!Object.values(out).some((blocks) => blocks.length)) {
    return { error: 'Debe haber al menos un día con horario de atención.' };
  }
  return { value: out };
}

export function getWeeklyHours() {
  if (cache) return cache;
  const saved = getSetting(KEY);
  if (saved) {
    try {
      const checked = validateWeeklyHours(JSON.parse(saved));
      if (checked.value) return (cache = checked.value);
    } catch {
      /* dato dañado: se usa el inicial */
    }
  }
  return (cache = validateWeeklyHours(business.weeklyHours).value);
}

export function saveWeeklyHours(value) {
  setSetting(KEY, JSON.stringify(value));
  cache = value;
}

/** Franjas de un día en minutos: [[540, 780], [900, 1200]]. */
export function blocksOf(weekdayIndex) {
  return (getWeeklyHours()[weekdayIndex] ?? []).map(([a, b]) => [hhmmToMin(a), hhmmToMin(b)]);
}

/**
 * Describe el horario agrupando días consecutivos iguales (lunes a viernes, sábado, domingo...).
 * Lo usan la portada, el chat y el texto de conocimiento del asistente.
 */
export function describeHours(weekly = getWeeklyHours()) {
  const order = [1, 2, 3, 4, 5, 6, 0]; // la semana empieza el lunes
  const groups = [];
  for (const d of order) {
    const blocks = weekly[String(d)] ?? [];
    const sig = JSON.stringify(blocks);
    const last = groups.at(-1);
    if (last && last.sig === sig) last.days.push(d);
    else groups.push({ sig, days: [d], blocks });
  }

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return groups.map(({ days, blocks }) => {
    const names = days.map((d) => DAY_NAMES[d]);
    const label =
      names.length === 1 ? cap(names[0]) : names.length === 2 ? `${cap(names[0])} y ${names[1]}` : `${cap(names[0])} a ${names.at(-1)}`;
    const labels = blocks.map(([a, b]) => `${formatTime12(a)} a ${formatTime12(b)}`);
    const breaks = blocks.slice(1).map(([a], i) => `${formatTime12(blocks[i][1])} a ${formatTime12(a)}`);
    return { days: label, dayIndexes: days, closed: blocks.length === 0, blocks: labels, breaks };
  });
}

/** Texto en lenguaje natural para la base de conocimiento del asistente. */
export function hoursAsText(weekly = getWeeklyHours()) {
  return describeHours(weekly)
    .map((g) => (g.closed ? `${g.days}: cerrado` : `${g.days}: de ${g.blocks.join(' y de ')}${g.breaks.length ? ` (pausa de ${g.breaks.join(' y de ')})` : ''}`))
    .join('; ');
}
