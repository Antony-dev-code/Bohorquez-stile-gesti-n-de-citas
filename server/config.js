import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Carga .env si existe (no pisa variables ya definidas en el entorno).
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

const readJson = (file) =>
  JSON.parse(readFileSync(path.join(ROOT, 'server', 'data', file), 'utf8'));

export const business = readJson('business.json');
export const services = readJson('services.json').services;

const list = (value, fallback) =>
  (value || fallback).split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: Number(process.env.PORT) || 3000,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  dbPath: path.join(ROOT, 'server', 'data', 'salon.db'),
  publicDir: path.join(ROOT, 'public'),

  // Chatbot. Los modelos se prueban en orden: si uno está saturado (503) o sin cupo (429),
  // se pasa al siguiente. Cada modelo tiene su propio cupo diario en el plan gratuito.
  geminiModels: list(
    process.env.GEMINI_MODELS,
    'gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-flash-lite-latest',
  ),
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
  embeddingDims: 768,
  // 'prefixed' = instrucciones de tarea dentro del texto (recomendado para gemini-embedding-2).
  // 'plain' = texto tal cual. Se elige con scripts/calibrate.mjs.
  embedFormat: process.env.EMBED_FORMAT || 'prefixed',
  retrievalTopK: 4,
  // Similitud coseno mínima para considerar una pregunta como del dominio del salón.
  // 0.68 sale de scripts/calibrate.mjs (ver docs/CALIBRACION.md).
  gateThreshold: Number(process.env.CHAT_GATE_THRESHOLD) || 0.68,
  knowledgeDir: path.join(ROOT, 'server', 'data', 'knowledge'),
  indexPath: path.join(ROOT, 'server', 'data', 'embeddings.json'),
  promptPath: path.join(ROOT, 'server', 'prompts', 'system.md'),
};
