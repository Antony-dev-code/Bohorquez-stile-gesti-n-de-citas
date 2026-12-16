import { services } from '../config.js';
import { insertAppointment } from '../db.js';
import { hhmmToMin, isValidDate } from '../lib/time.js';
import { normalizeName, normalizePhone } from '../lib/validation.js';
import { getSlots } from './availability.js';

export class BookingError extends Error {
  constructor(status, message, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

/**
 * Valida y registra una solicitud de cita (formulario web y chatbot usan esta misma función).
 * La comprobación del hueco y el INSERT ocurren en el mismo tramo síncrono: no hay carrera
 * entre dos solicitudes.
 */
export function createAppointment(input) {
  const service = services.find((s) => s.id === input.serviceId);
  if (!service) throw new BookingError(400, 'Elige un servicio válido.', 'serviceId');

  if (!isValidDate(input.date)) throw new BookingError(400, 'Fecha no válida.', 'date');
  const startMin = hhmmToMin(input.time);
  if (startMin === null) throw new BookingError(400, 'Hora no válida.', 'time');

  const clientName = normalizeName(input.clientName);
  if (!clientName) throw new BookingError(400, 'Escribe tu nombre completo.', 'clientName');

  const phone = normalizePhone(input.phone);
  if (!phone) {
    throw new BookingError(400, 'Escribe un celular colombiano de 10 dígitos (ej. 300 123 4567).', 'phone');
  }

  const hairNotes = typeof input.hairNotes === 'string' ? input.hairNotes.trim() : '';
  if (hairNotes.length > 500) {
    throw new BookingError(400, 'Las observaciones no pueden pasar de 500 caracteres.', 'hairNotes');
  }

  if (!input.consentAt) {
    throw new BookingError(400, 'Debes aceptar la política de tratamiento de datos para agendar.', 'consent');
  }

  const free = getSlots(input.date, service.durationMinutes).some((s) => s.start === input.time);
  if (!free) throw new BookingError(409, 'Ese horario ya no está disponible. Elige otro, por favor.', 'time');

  const endMin = startMin + service.durationMinutes;
  const id = insertAppointment({
    clientName,
    phone,
    serviceId: service.id,
    hairNotes,
    date: input.date,
    startMin,
    endMin,
    source: input.source,
    consentAt: input.consentAt,
    consentVersion: input.consentVersion,
  });

  return { id, service, date: input.date, startMin, endMin, clientName, phone, hairNotes };
}
