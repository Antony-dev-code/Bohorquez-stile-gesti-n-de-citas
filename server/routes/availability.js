import { Router } from 'express';
import { services } from '../config.js';
import { isValidDate, isValidMonth } from '../lib/time.js';
import { getMonthSummary, getSlots } from '../services/availability.js';

const router = Router();

function findService(req, res) {
  const service = services.find((s) => s.id === req.query.service);
  if (!service) {
    res.status(400).json({ error: 'Servicio no válido.', field: 'service' });
    return null;
  }
  return service;
}

// GET /api/availability?service=hidratacion&date=2026-12-14
router.get('/availability', (req, res) => {
  const service = findService(req, res);
  if (!service) return;
  const { date } = req.query;
  if (!isValidDate(date)) {
    return res.status(400).json({ error: 'Fecha no válida. Usa AAAA-MM-DD.', field: 'date' });
  }
  res.json({ date, service: service.id, slots: getSlots(date, service.durationMinutes) });
});

// GET /api/availability/month?service=hidratacion&month=2026-12
router.get('/availability/month', (req, res) => {
  const service = findService(req, res);
  if (!service) return;
  const { month } = req.query;
  if (!isValidMonth(month)) {
    return res.status(400).json({ error: 'Mes no válido. Usa AAAA-MM.', field: 'month' });
  }
  res.json({ month, service: service.id, days: getMonthSummary(month, service.durationMinutes) });
});

export default router;
