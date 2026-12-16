import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { config } from '../config.js';
import { embedTexts } from './gemini.js';
import { documentText, getChunks, queryText } from './knowledge.js';

/*
 * Recuperación semántica (RAG): cada fragmento de la base de conocimiento se convierte en un
 * vector con el modelo de embeddings de Gemini. Para una pregunta se calcula su vector y se
 * buscan los fragmentos más parecidos por similitud coseno (productos punto, porque todos los
 * vectores están normalizados). Con unas decenas de fragmentos no hace falta base vectorial.
 *
 * El índice es incremental: cada fragmento guarda la huella de su texto y solo se vuelven a
 * calcular los vectores de los fragmentos que cambiaron (por ejemplo, el del horario).
 */

let index = null; // { meta, chunks: [{ id, textHash, vector }] }

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

const hashOf = (text) => createHash('sha1').update(text).digest('hex').slice(0, 12);

export function getIndex() {
  return index;
}

function readSaved() {
  if (!existsSync(config.indexPath)) return null;
  try {
    const saved = JSON.parse(readFileSync(config.indexPath, 'utf8'));
    const m = saved.meta ?? {};
    const same = m.model === config.embeddingModel && m.dims === config.embeddingDims && m.format === config.embedFormat;
    return same && Array.isArray(saved.chunks) ? saved : null;
  } catch {
    return null; // archivo dañado: se reconstruye
  }
}

/**
 * Deja el índice al día con la base de conocimiento actual. Reutiliza los vectores de los
 * fragmentos que no cambiaron. Con `force` recalcula todos.
 */
export async function ensureIndex({ force = false } = {}) {
  const chunks = getChunks();
  const saved = force ? null : readSaved();
  const known = new Map((saved?.chunks ?? []).map((c) => [c.id, c]));

  const items = chunks.map((chunk) => {
    const text = documentText(chunk);
    const textHash = hashOf(text);
    const old = known.get(chunk.id);
    return { chunk, text, textHash, vector: old?.textHash === textHash ? old.vector : null };
  });

  const missing = items.filter((i) => !i.vector);
  if (missing.length) {
    const vectors = await embedTexts(missing.map((i) => i.text));
    missing.forEach((item, n) => {
      item.vector = vectors[n].map((v) => Math.round(v * 1e6) / 1e6);
    });
  }

  const unchanged = !missing.length && saved && saved.chunks.length === items.length;
  if (!unchanged) {
    index = {
      meta: {
        model: config.embeddingModel,
        dims: config.embeddingDims,
        format: config.embedFormat,
        createdAt: new Date().toISOString(),
      },
      chunks: items.map((i) => ({
        id: i.chunk.id,
        source: i.chunk.source,
        title: i.chunk.title,
        textHash: i.textHash,
        vector: i.vector,
      })),
    };
    writeFileSync(config.indexPath, JSON.stringify(index));
  } else {
    index = saved;
  }
  return { embedded: missing.length, count: items.length };
}

// Las actualizaciones se encadenan para que nunca corran dos a la vez.
let queue = Promise.resolve();

/** Actualiza el índice en segundo plano (por ejemplo, tras editar el horario). */
export function refreshIndex() {
  queue = queue.then(() => ensureIndex()).catch((err) => {
    console.warn(`[chat] no se pudo actualizar el índice (${err.status || err.message}); se usan los vectores anteriores`);
  });
  return queue;
}

/**
 * Busca los fragmentos más cercanos a una o varias consultas (por ejemplo, el mensaje actual
 * y el mensaje actual junto al anterior). Cada fragmento conserva su mejor puntaje.
 * El texto que se entrega siempre es el vigente, aunque el vector sea del texto anterior.
 */
export async function search(queries, { topK = config.retrievalTopK } = {}) {
  if (!index) throw new Error('El índice de conocimiento no está cargado.');
  const vectors = await embedTexts(queries.map(queryText));
  const live = new Map(getChunks().map((c) => [c.id, c]));

  const best = new Map();
  vectors.forEach((vector) => {
    for (const entry of index.chunks) {
      const chunk = live.get(entry.id);
      if (!chunk) continue; // el fragmento ya no existe
      const score = dot(vector, entry.vector);
      if (score > (best.get(entry.id)?.score ?? -1)) best.set(entry.id, { chunk, score });
    }
  });

  const results = [...best.values()].sort((a, b) => b.score - a.score).slice(0, topK);
  return { results, topScore: results[0]?.score ?? 0 };
}
