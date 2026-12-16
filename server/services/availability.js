import { business } from '../config.js';
import { busyIntervals } from '../db.js';
import { addDays, datesOfMonth, epochMin, minToHhmm, nowInZone, weekday } from '../lib/time.js';
import { blocksOf } from './schedule.js';

/**
 * Horarios de inicio libres para un servicio en una fecha.
 *
 * Reglas:
 *  - Solo dentro de los tramos del horario semanal (el servicio completo debe caber en un tramo,
 *    así nunca cruza una pausa del horario).
 *  - Inicios cada `slotGridMinutes`.
 *  - No se solapa con citas pendientes/confirmadas ni con bloqueos.
 *  - Respeta la anticipación mínima y el máximo de días hacia adelante.
 *
 * `now` y `busy` se pueden inyectar para pruebas.
 */
export function getSlots(
  date,
  durationMinutes,
  { now = nowInZone(business.timezone), busy = busyIntervals(date) } = {},
) {
  if (date < now.date || date > addDays(now.date, business.maxDaysAhead)) return [];

  const blocks = blocksOf(weekday(date));
  const earliest = epochMin(now.date, now.minutes) + business.minNoticeHours * 60;
  const step = business.slotGridMinutes;
  const slots = [];

  for (const [open, close] of blocks) {
    for (let start = open; start + durationMinutes <= close; start += step) {
      const end = start + durationMinutes;
      if (epochMin(date, start) < earliest) continue;
      if (busy.some((b) => start < b.end && end > b.start)) continue;
      slots.push({ start: minToHhmm(start), end: minToHhmm(end) });
    }
  }
  return slots;
}

/** Resumen por día de un mes: cuántos horarios libres hay para un servicio. */
export function getMonthSummary(month, durationMinutes) {
  const now = nowInZone(business.timezone);
  return datesOfMonth(month).map((date) => {
    const count = getSlots(date, durationMinutes, { now }).length;
    return { date, available: count > 0, count };
  });
}
