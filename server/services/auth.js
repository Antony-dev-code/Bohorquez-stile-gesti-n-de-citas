import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/*
 * Autenticación de la dueña. Una sola contraseña (ADMIN_PASSWORD en .env) y sesiones en memoria:
 *  - El navegador recibe una cookie aleatoria (httpOnly, SameSite=Strict, solo para /api/admin).
 *  - El servidor guarda solo el hash de la cookie, nunca el valor.
 *  - Al reiniciar el servidor las sesiones se pierden y hay que entrar de nuevo.
 */

export const COOKIE_NAME = 'bs_admin';
export const COOKIE_PATH = '/api/admin';
export const SESSION_MS = 8 * 60 * 60 * 1000; // 8 horas
const MAX_SESSIONS = 10;

const sessions = new Map(); // sha256(token) -> { expiresAt }

const sha256 = (value) => createHash('sha256').update(value).digest();
const keyOf = (token) => sha256(token).toString('hex');

/** Comparación en tiempo constante (se comparan hashes del mismo largo). */
export function checkPassword(input) {
  if (!config.adminPassword || typeof input !== 'string' || input.length === 0 || input.length > 200) return false;
  return timingSafeEqual(sha256(input), sha256(config.adminPassword));
}

export function createSession() {
  const now = Date.now();
  for (const [key, s] of sessions) if (s.expiresAt <= now) sessions.delete(key);
  while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);

  const token = randomBytes(32).toString('base64url');
  sessions.set(keyOf(token), { expiresAt: now + SESSION_MS });
  return token;
}

function readToken(req) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE_NAME) return part.slice(i + 1).trim();
  }
  return null;
}

export function isAuthenticated(req) {
  const token = readToken(req);
  if (!token) return false;
  const key = keyOf(token);
  const session = sessions.get(key);
  if (!session) return false;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(key);
    return false;
  }
  return true;
}

export function destroySession(req) {
  const token = readToken(req);
  if (token) sessions.delete(keyOf(token));
}

export function requireAdmin(req, res, next) {
  if (!isAuthenticated(req)) return res.status(401).json({ error: 'Necesitas iniciar sesión.' });
  next();
}

/**
 * Defensa contra CSRF en peticiones que modifican datos (además de SameSite=Strict):
 * el origen debe ser este mismo sitio y el cuerpo debe ser JSON, algo que un formulario de otra
 * página no puede enviar sin permiso del navegador.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try {
      host = new URL(origin).host;
    } catch {
      /* origen ilegible */
    }
    if (host !== req.get('host')) return res.status(403).json({ error: 'Origen no permitido.' });
  }
  if (!req.is('application/json')) return res.status(415).json({ error: 'Formato no permitido.' });
  next();
}
