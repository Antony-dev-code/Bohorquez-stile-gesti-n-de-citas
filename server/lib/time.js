// Utilidades de fecha y hora. Las citas se manejan en hora local del salón:
// fecha "YYYY-MM-DD" y hora como minutos desde la medianoche.

export const pad = (n) => String(n).padStart(2, '0');

export function hhmmToMin(text) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function minToHhmm(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function isValidDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function isValidMonth(text) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text ?? '');
}

/** Día de la semana: 0 = domingo ... 6 = sábado. */
export function weekday(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

/** Minutos absolutos de una fecha y hora local. Sirve para comparar instantes. */
export function epochMin(dateStr, min) {
  return Date.parse(`${dateStr}T00:00:00Z`) / 60000 + min;
}

export function addDays(dateStr, days) {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** Fecha y minutos actuales en la zona horaria del salón. */
export function nowInZone(timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

/** "2026-12-14" -> "lunes 14 de diciembre de 2026" */
export function formatDateEs(dateStr) {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${dateStr}T00:00:00Z`));
}

/** "15:30" -> "3:30 p. m." */
export function formatTime12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'p. m.' : 'a. m.';
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${suffix}`;
}

/** Acepta "9:00" o "09:00" y devuelve "09:00", o null si no es una hora válida. */
export function normalizeHhmm(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const value = `${pad(Number(m[1]))}:${m[2]}`;
  return hhmmToMin(value) === null ? null : value;
}

/** Lista de fechas "YYYY-MM-DD" de un mes "YYYY-MM". */
export function datesOfMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`);
}
