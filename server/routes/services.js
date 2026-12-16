import { Router } from 'express';
import { business, services } from '../config.js';
import { describeHours, getWeeklyHours } from '../services/schedule.js';

const router = Router();

router.get('/services', (_req, res) => {
  res.json({ currency: business.currency, services });
});

router.get('/business', (_req, res) => {
  res.json({
    name: business.name,
    timezone: business.timezone,
    currency: business.currency,
    weeklyHours: getWeeklyHours(),
    hours: describeHours(),
    minNoticeHours: business.minNoticeHours,
    maxDaysAhead: business.maxDaysAhead,
    dataPolicyVersion: business.legal.dataPolicyVersion,
  });
});

export default router;
