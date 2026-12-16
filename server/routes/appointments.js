import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { business } from '../config.js';
import { BookingError, createAppointment } from '../services/booking.js';

const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Prueba de nuevo en unos minutos.' },
});

// POST /api/appointments
router.post('/appointments', limiter, (req, res) => {
  const body = req.body ?? {};
  try {
    const appointment = createAppointment({
      serviceId: body.serviceId,
      date: body.date,
      time: body.time,
      clientName: body.clientName,
      phone: body.phone,
      hairNotes: body.hairNotes,
      consentAt: body.consent === true ? new Date().toISOString() : null,
      consentVersion: business.legal.dataPolicyVersion,
      source: 'web',
    });
    res.status(201).json({
      id: appointment.id,
      status: 'pendiente',
      message: 'Recibimos tu solicitud. La estilista te contactará para confirmar tu cita.',
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.status).json({ error: err.message, field: err.field });
    }
    throw err;
  }
});

export default router;
