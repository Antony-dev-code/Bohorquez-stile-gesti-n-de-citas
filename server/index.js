import { app } from './app.js';
import { config } from './config.js';
import { ensureIndex } from './services/retrieval.js';

app.listen(config.port, () => {
  console.log(`Bohórquez Style en http://localhost:${config.port}`);
  if (!config.adminPassword) console.warn('Aviso: falta ADMIN_PASSWORD en .env (el panel no podrá abrirse).');

  if (!config.geminiApiKey) {
    console.warn('Aviso: falta GEMINI_API_KEY en .env (el chatbot no funcionará).');
    return;
  }
  // Carga el índice de embeddings. Solo calcula los vectores de los fragmentos que cambiaron.
  ensureIndex()
    .then((r) => {
      const nuevos = r.embedded ? ` (${r.embedded} indexados ahora)` : '';
      console.log(`Chatbot listo: ${r.count} fragmentos${nuevos}, modelos: ${config.geminiModels.join(' > ')}`);
    })
    .catch((err) => console.warn(`Aviso: no se pudo cargar el índice del chatbot (${err.status || err.message}).`));
});
