import express from 'express';
import { config } from './config.js';
import appointments from './routes/appointments.js';
import availability from './routes/availability.js';
import admin from './routes/admin.js';
import chat from './routes/chat.js';
import services from './routes/services.js';

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});

app.use(express.json({ limit: '10kb' }));

app.use('/api', services, availability, appointments, chat, admin);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

// El panel no debe aparecer en buscadores ni quedar en caché.
app.use(['/admin', '/admin.html'], (_req, res, next) => {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' });
  next();
});

app.use(express.static(config.publicDir, { extensions: ['html'] }));

// JSON mal formado, cuerpo demasiado grande y errores inesperados.
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'La petición es demasiado grande.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Error interno. Intenta de nuevo más tarde.' });
});
