// Genera server/data/embeddings.json a partir de la base de conocimiento.
// Uso: npm run build-index
import { config } from '../server/config.js';
import { ensureIndex, getIndex } from '../server/services/retrieval.js';

if (!config.geminiApiKey) {
  console.error('Falta GEMINI_API_KEY en .env');
  process.exit(1);
}

const result = await ensureIndex({ force: true });
const index = getIndex();
console.log(`Índice generado: ${result.count} fragmentos (${result.embedded} vectores calculados)`);
console.log(`Modelo: ${index.meta.model} · ${index.meta.dims} dimensiones · formato "${index.meta.format}"`);
const bySource = {};
for (const c of index.chunks) bySource[c.source] = (bySource[c.source] ?? 0) + 1;
console.log('Por fuente:', Object.entries(bySource).map(([k, v]) => `${k}=${v}`).join(', '));
console.log(`Guardado en ${config.indexPath}`);
