import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ChatError, chatTurn, recordConsent, resetSession } from '../services/chat.js';

const router = Router();

const tooMany = { error: 'Estás escribiendo muy rápido. Espera unos segundos e intenta de nuevo.' };
const perMinute = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: tooMany });
const perHour = rateLimit({ windowMs: 60 * 60_000, limit: 150, standardHeaders: 'draft-7', legacyHeaders: false, message: tooMany });

const MAX_MESSAGE = 500;
const validSessionId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);

function cleanMessage(value) {
  if (typeof value !== 'string') return null;
  // Quita caracteres de control (menos salto de línea y tabulación) y normaliza espacios.
  const text = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim();
  return text.length >= 1 && text.length <= MAX_MESSAGE ? text : null;
}

function handle(res, err) {
  if (err instanceof ChatError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  return res.status(500).json({ error: 'Ocurrió un error. Intenta de nuevo.' });
}

// POST /api/chat  { sessionId?, message }
router.post('/chat', perMinute, perHour, async (req, res) => {
  const body = req.body ?? {};
  const message = cleanMessage(body.message);
  if (!message) {
    return res.status(400).json({ error: `Escribe un mensaje de hasta ${MAX_MESSAGE} caracteres.` });
  }
  try {
    const out = await chatTurn({ sessionId: validSessionId(body.sessionId) ? body.sessionId : null, message });
    res.json(out);
  } catch (err) {
    handle(res, err);
  }
});

// POST /api/chat/consent  { sessionId, accepted }  (botón "Acepto" / "No acepto" del chat)
router.post('/chat/consent', perMinute, (req, res) => {
  const body = req.body ?? {};
  if (typeof body.accepted !== 'boolean') return res.status(400).json({ error: 'Respuesta no válida.' });
  res.json(recordConsent(validSessionId(body.sessionId) ? body.sessionId : null, body.accepted));
});

// POST /api/chat/reset  { sessionId }
router.post('/chat/reset', perMinute, (req, res) => {
  if (validSessionId(req.body?.sessionId)) resetSession(req.body.sessionId);
  res.json({ ok: true });
});

export default router;
