// Base de datos vectorial de referencia (todo ocurre en el navegador, sin servidor).
//
//   texto --tokenizar--> palabras --generarEmbedding--> vector de conteos --localStorage-->
//   consulta --generarEmbedding--> vector --similitudCoseno contra cada vector guardado--> % de coincidencia
//
// Es un modelo "bolsa de palabras": cada dimensión del vector es una palabra del vocabulario y su
// valor es cuántas veces aparece en el texto. Solo detecta palabras en común: no entiende sinónimos
// (a diferencia de los embeddings de Gemini que usa el chatbot).
//
// Este archivo no toca el DOM, así que se puede probar con Node.

export const STORAGE_KEY = 'bohorquez_vectores_v1';
export const MAX_DOCS = 200;
export const MAX_TEXT = 500;
export const TOP_K = 5;

// Palabras vacías en español: se ignoran porque aparecen en casi todo y no distinguen un texto de otro.
const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del',
  'y', 'o', 'en', 'a', 'que', 'es', 'son', 'por', 'para', 'con', 'se', 'su',
  // añadidas respecto al ejemplo original
  'al', 'lo', 'le', 'les', 'me', 'mi', 'mis', 'tu', 'tus', 'te', 'sus',
  'como', 'pero', 'muy', 'hay', 'esta', 'este', 'ese', 'esa', 'ya',
]);

/* --------------------------------- Matemática --------------------------------- */

/** Limpia tildes y signos y devuelve las palabras relevantes (minúsculas, sin vacías). */
export function tokenizar(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // quita tildes (ñ queda como n)
    .replace(/[^a-z0-9\s]/g, ' ') // signos fuera ("corte/peinado" no se pega en una sola palabra)
    .split(/\s+/)
    .filter((p) => p.length > 1 && !STOPWORDS.has(p));
}

/** Texto -> vector: cuántas veces aparece cada palabra del vocabulario. */
export function generarEmbedding(texto, vocabulario) {
  const conteo = new Map();
  for (const p of tokenizar(texto)) conteo.set(p, (conteo.get(p) ?? 0) + 1);
  return vocabulario.map((termino) => conteo.get(termino) ?? 0);
}

/** cos(θ) = (A · B) / (‖A‖ × ‖B‖). Con conteos, el resultado va de 0 (nada en común) a 1 (idénticos). */
export function similitudCoseno(a, b) {
  const n = Math.max(a.length, b.length);
  let productoPunto = 0;
  let normaA = 0;
  let normaB = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    productoPunto += x * y;
    normaA += x * x;
    normaB += y * y;
  }
  if (normaA === 0 || normaB === 0) return 0;
  return productoPunto / (Math.sqrt(normaA) * Math.sqrt(normaB));
}

/** Desglosa el cálculo del coseno término por término, para mostrarlo paso a paso. */
export function explicarCoseno(vectorConsulta, vectorDoc, vocabulario) {
  const terminos = [];
  let productoPunto = 0;
  let sumaConsulta = 0;
  let sumaDoc = 0;
  for (let i = 0; i < vocabulario.length; i++) {
    const q = vectorConsulta[i] ?? 0;
    const d = vectorDoc[i] ?? 0;
    sumaConsulta += q * q;
    sumaDoc += d * d;
    if (q > 0 && d > 0) {
      terminos.push({ termino: vocabulario[i], consulta: q, documento: d, producto: q * d });
      productoPunto += q * d;
    }
  }
  const normaConsulta = Math.sqrt(sumaConsulta);
  const normaDoc = Math.sqrt(sumaDoc);
  const similitud = normaConsulta && normaDoc ? productoPunto / (normaConsulta * normaDoc) : 0;
  return { terminos, productoPunto, sumaConsulta, sumaDoc, normaConsulta, normaDoc, similitud };
}

/** Términos con valor mayor que cero, para mostrar el vector de forma legible. */
export function terminosActivos(vector, vocabulario) {
  const out = [];
  vector.forEach((valor, i) => {
    if (valor > 0) out.push({ termino: vocabulario[i], valor });
  });
  return out;
}

/* ----------------------------------- Base ----------------------------------- */

const nuevoId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
const normalizarTexto = (t) => tokenizar(t).join(' ');

export class VectorStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.vocabulario = [];
    this.docs = [];
    this.aviso = ''; // mensaje si hubo que reparar o descartar datos guardados
    this.cargar();
  }

  /* ---- Persistencia ---- */

  cargar() {
    let crudo = null;
    try {
      crudo = this.storage.getItem(STORAGE_KEY);
    } catch {
      this.aviso = 'El navegador no deja usar el almacenamiento local: lo que guardes se perderá al cerrar la página.';
      return;
    }
    if (!crudo) return;

    let datos;
    try {
      datos = JSON.parse(crudo);
    } catch {
      this.descartar(crudo, 'Los datos guardados estaban dañados y se descartaron.');
      return;
    }

    const docsValidos = datos && datos.version === 1 && Array.isArray(datos.docs) &&
      datos.docs.every((d) => d && typeof d.id === 'string' && typeof d.texto === 'string' && d.texto.length <= MAX_TEXT * 2);
    if (!docsValidos) {
      this.descartar(crudo, 'Los datos guardados no tenían el formato esperado y se descartaron.');
      return;
    }

    const docs = datos.docs.slice(0, MAX_DOCS).map((d) => ({ id: d.id, texto: d.texto, vector: d.vector, creado: d.creado ?? '' }));
    const vocabulario = Array.isArray(datos.vocabulario) ? datos.vocabulario : [];
    const vectoresOk =
      vocabulario.every((t) => typeof t === 'string') &&
      docs.every((d) => Array.isArray(d.vector) && d.vector.length === vocabulario.length && d.vector.every((n) => Number.isInteger(n) && n >= 0));

    this.docs = docs;
    this.vocabulario = vocabulario;
    if (!vectoresOk) {
      // Los textos son la fuente de verdad: si los vectores no cuadran, se recalculan.
      this.reconstruir();
      this.aviso = 'Se recalcularon los vectores guardados porque no coincidían con el vocabulario.';
      try { this.guardar(); } catch { /* se intentará de nuevo en el próximo cambio */ }
    }
  }

  /** Vuelve a leer lo guardado (por ejemplo, si otra pestaña lo cambió). */
  recargar() {
    this.vocabulario = [];
    this.docs = [];
    this.aviso = '';
    this.cargar();
  }

  descartar(crudo, mensaje) {
    this.aviso = mensaje;
    try {
      this.storage.setItem(`${STORAGE_KEY}_descartado`, crudo); // copia por si se quiere recuperar a mano
    } catch { /* sin espacio para la copia */ }
  }

  /** Estado actual a texto. Es lo que realmente se guarda en localStorage. */
  serializar(estado = this) {
    return JSON.stringify({ version: 1, vocabulario: estado.vocabulario, docs: estado.docs });
  }

  guardar(estado = this) {
    try {
      this.storage.setItem(STORAGE_KEY, this.serializar(estado));
    } catch {
      throw new Error('No se pudo guardar: el almacenamiento del navegador está lleno o bloqueado.');
    }
  }

  get bytes() {
    return this.serializar().length * 2; // JavaScript guarda texto en UTF-16: 2 bytes por carácter
  }

  /* ---- Operaciones ---- */

  /** Vocabulario nuevo a partir de todos los textos, en el orden en que se guardaron. */
  reconstruir() {
    const vocabulario = [];
    const visto = new Set();
    for (const d of this.docs) {
      for (const t of tokenizar(d.texto)) {
        if (!visto.has(t)) {
          visto.add(t);
          vocabulario.push(t);
        }
      }
    }
    this.vocabulario = vocabulario;
    this.docs = this.docs.map((d) => ({ ...d, vector: generarEmbedding(d.texto, vocabulario) }));
  }

  /**
   * Guarda un texto con su vector. Si trae palabras nuevas, el vocabulario crece y a los vectores
   * anteriores se les agregan ceros (una palabra que no aparecía vale 0), así que no hay que recalcularlos.
   */
  agregar(texto) {
    const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
    if (!limpio) throw new Error('Escribe un texto para guardar.');
    if (limpio.length > MAX_TEXT) throw new Error(`El texto puede tener máximo ${MAX_TEXT} caracteres.`);
    if (this.docs.length >= MAX_DOCS) throw new Error(`La base llegó al máximo de ${MAX_DOCS} textos. Quita alguno para guardar más.`);

    const palabras = tokenizar(limpio);
    if (!palabras.length) throw new Error('El texto no tiene palabras con significado (solo palabras vacías como "el", "de" o "para").');
    const clave = normalizarTexto(limpio);
    if (this.docs.some((d) => normalizarTexto(d.texto) === clave)) throw new Error('Ese texto ya está en la base.');

    const existentes = new Set(this.vocabulario);
    const nuevos = [...new Set(palabras)].filter((p) => !existentes.has(p));
    const vocabulario = [...this.vocabulario, ...nuevos];
    const ceros = new Array(nuevos.length).fill(0);
    const docs = this.docs.map((d) => ({ ...d, vector: [...d.vector, ...ceros] }));
    const doc = { id: nuevoId(), texto: limpio, vector: generarEmbedding(limpio, vocabulario), creado: new Date().toISOString() };
    docs.push(doc);

    const candidato = { vocabulario, docs };
    this.guardar(candidato); // si falla, no se cambia nada en memoria
    this.vocabulario = vocabulario;
    this.docs = docs;
    return { doc, palabrasNuevas: nuevos };
  }

  quitar(id) {
    const docs = this.docs.filter((d) => d.id !== id);
    if (docs.length === this.docs.length) return false;
    const previo = { vocabulario: this.vocabulario, docs: this.docs };
    this.docs = docs;
    this.reconstruir(); // el vocabulario se reduce a las palabras que aún se usan
    try {
      this.guardar();
    } catch (err) {
      this.vocabulario = previo.vocabulario;
      this.docs = previo.docs;
      throw err;
    }
    return true;
  }

  vaciar() {
    try {
      this.storage.removeItem(STORAGE_KEY);
    } catch { /* no había nada guardado o está bloqueado */ }
    this.vocabulario = [];
    this.docs = [];
  }

  /**
   * Convierte la consulta en vector y la compara con cada texto guardado.
   * Las palabras de la consulta que no están en la base se suman al vocabulario de esa comparación:
   * cuentan en la longitud (norma) de la consulta, por eso bajan el porcentaje, como debe ser.
   */
  buscar(consulta, topK = TOP_K) {
    const texto = String(consulta ?? '').trim();
    const palabras = tokenizar(texto);
    if (!palabras.length) throw new Error('Escribe palabras con significado (no solo "el", "de", "para"...).');

    const conocidas = new Set(this.vocabulario);
    const ajenas = [...new Set(palabras)].filter((p) => !conocidas.has(p));
    const vocabulario = [...this.vocabulario, ...ajenas];
    const vectorConsulta = generarEmbedding(texto, vocabulario);

    const calculados = this.docs.map((doc) => {
      const vector = [...doc.vector, ...new Array(ajenas.length).fill(0)];
      const detalle = explicarCoseno(vectorConsulta, vector, vocabulario);
      return { doc, vector, similitud: detalle.similitud, detalle };
    });
    const resultados = calculados.filter((r) => r.similitud > 0).sort((a, b) => b.similitud - a.similitud).slice(0, topK);
    return { consulta: texto, palabras, ajenas, vocabulario, vectorConsulta, resultados, totalDocs: this.docs.length };
  }
}
