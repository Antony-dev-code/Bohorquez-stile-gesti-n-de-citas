// Cliente mínimo de la API REST de Gemini (sin SDK). La clave viaja solo en el encabezado
// x-goog-api-key y nunca se escribe en logs.
import { config } from '../config.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0 } = {}) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** "Please retry in 14h3m3.29s" -> milisegundos. */
function parseRetryAfter(message = '') {
  const m = /retry in ((?:\d+h)?(?:\d+m)?(?:[\d.]+s)?)/i.exec(message);
  if (!m || !m[1]) return 0;
  const h = /(\d+)h/.exec(m[1])?.[1] ?? 0;
  const min = /(\d+)m/.exec(m[1])?.[1] ?? 0;
  const s = /([\d.]+)s/.exec(m[1])?.[1] ?? 0;
  return (Number(h) * 3600 + Number(min) * 60 + Number(s)) * 1000;
}

async function post(path, body, timeoutMs) {
  if (!config.geminiApiKey) throw new GeminiError('Falta GEMINI_API_KEY en .env', { status: 0 });
  let res;
  try {
    res = await fetch(`${BASE}/${path}`, {
      method: 'POST',
      headers: { 'x-goog-api-key': config.geminiApiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new GeminiError(err.name === 'TimeoutError' ? 'timeout' : 'network', { status: 0 });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const message = json?.error?.message ?? res.statusText;
    throw new GeminiError(message, { status: res.status, retryAfterMs: parseRetryAfter(message) });
  }
  return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------- Embeddings ---------------------------------- */

function normalize(values) {
  // Con dimensiones reducidas el vector no viene normalizado: se normaliza para usar coseno.
  const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0)) || 1;
  return values.map((v) => v / norm);
}

/** Embeddings de varios textos. Devuelve vectores unitarios de `embeddingDims` dimensiones. */
export async function embedTexts(texts) {
  const model = config.embeddingModel;
  const out = [];
  for (let i = 0; i < texts.length; i += 50) {
    const batch = texts.slice(i, i + 50);
    const body = {
      requests: batch.map((text) => ({
        model: `models/${model}`,
        content: { parts: [{ text }] },
        outputDimensionality: config.embeddingDims,
      })),
    };
    let json;
    for (let attempt = 0; ; attempt++) {
      try {
        json = await post(`models/${model}:batchEmbedContents`, body, 20000);
        break;
      } catch (err) {
        const retryable = [0, 429, 500, 503].includes(err.status) && err.message !== 'Falta GEMINI_API_KEY en .env';
        // Una espera larga solo tiene sentido si el cupo es por minuto (la API indica cuánto esperar).
        const wait = err.retryAfterMs || 1000 * 2 ** attempt;
        if (!retryable || attempt >= 3 || wait > 65_000) throw err;
        await sleep(wait + 500);
      }
    }
    out.push(...json.embeddings.map((e) => normalize(e.values)));
  }
  return out;
}

/* ---------------------------------- Generación ---------------------------------- */

// Modelos en pausa: 503 (saturado) unos segundos, 429 (cupo) según indique la API, 404 por un buen rato.
const cooldownUntil = new Map();

function coolDown(model, err) {
  let ms = 30_000;
  if (err.status === 429) ms = Math.max(err.retryAfterMs, 60_000);
  if (err.status === 404) ms = 60 * 60_000;
  cooldownUntil.set(model, Date.now() + ms);
}

async function callModel(model, { systemInstruction, contents, tools, maxOutputTokens }, timeoutMs) {
  const body = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens,
      thinkingConfig: { thinkingLevel: 'low' },
    },
  };
  if (tools) body.tools = tools;
  const json = await post(`models/${model}:generateContent`, body, timeoutMs);
  const candidate = json.candidates?.[0];
  return {
    model,
    content: candidate?.content ?? null,
    finishReason: candidate?.finishReason ?? json.promptFeedback?.blockReason ?? 'UNKNOWN',
    usage: json.usageMetadata ?? {},
  };
}

/**
 * Genera una respuesta. Recorre la cadena de modelos hasta que uno responda.
 * `pinnedModel` fuerza un modelo (necesario dentro de un mismo turno con herramientas, porque
 * las firmas de razonamiento de una llamada a función solo valen para el modelo que las emitió).
 */
export async function generate(request, { pinnedModel = null, timeoutMs = 25000 } = {}) {
  const maxOutputTokens = request.maxOutputTokens ?? 900;
  const candidates = pinnedModel ? [pinnedModel] : config.geminiModels;
  const errors = [];

  for (const model of candidates) {
    if (!pinnedModel && (cooldownUntil.get(model) ?? 0) > Date.now()) continue;
    for (let attempt = 0; attempt < (pinnedModel ? 2 : 1); attempt++) {
      try {
        return await callModel(model, { ...request, maxOutputTokens }, timeoutMs);
      } catch (err) {
        errors.push(`${model}: ${err.status || err.message}`);
        if (err.status === 400) throw err; // error nuestro (petición mal formada): no tiene sentido probar otro modelo
        coolDown(model, err);
        if (pinnedModel && attempt === 0 && [0, 503].includes(err.status)) {
          await sleep(800);
          continue;
        }
        break;
      }
    }
  }
  const err = new GeminiError(`Ningún modelo disponible (${errors.join('; ') || 'todos en pausa'})`, { status: 503 });
  throw err;
}

/** Estado de los modelos, para diagnóstico. */
export function modelStatus() {
  const now = Date.now();
  return config.geminiModels.map((m) => ({
    model: m,
    pausedSeconds: Math.max(0, Math.round(((cooldownUntil.get(m) ?? 0) - now) / 1000)),
  }));
}
