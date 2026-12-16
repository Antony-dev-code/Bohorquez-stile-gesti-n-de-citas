// Interfaz del laboratorio de embeddings. Todo el texto se pinta con textContent (nunca como HTML).
import { MAX_TEXT, VectorStore, terminosActivos } from './vector-db.js';

const $ = (id) => document.getElementById(id);
const store = new VectorStore();
let ultimaConsulta = '';

/* ----------------------------------- Utilidades ----------------------------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const pct = (x) => `${(x * 100).toFixed(1).replace('.', ',')} %`;
const num = (x) => x.toLocaleString('es-CO', { maximumFractionDigits: 3 });

function setStatus(id, text, kind = 'info') {
  const box = $(id);
  box.textContent = text;
  box.className = `status${text ? ` status--${kind}` : ''}`;
}

function chip(text, kind = '') {
  return el('span', `chip${kind ? ` chip--${kind}` : ''}`, text);
}

/** Confirmación con el diálogo nativo. El foco empieza en la opción segura. */
function confirmar() {
  const dialog = $('confirm-dialog');
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.returnValue = 'cancel';
    dialog.showModal();
    $('dialog-cancel').focus();
  });
}

/* ----------------------------------- Pintado ----------------------------------- */

function renderMetrics() {
  $('m-docs').textContent = `${store.docs.length}`;
  $('m-dims').textContent = `${store.vocabulario.length}`;
  const kb = store.bytes / 1024;
  $('m-size').textContent = `${kb < 10 ? kb.toFixed(1).replace('.', ',') : Math.round(kb)} KB`;
  $('clear-btn').disabled = store.docs.length === 0;
  $('vocab-count').textContent = `${store.vocabulario.length}`;
}

function renderVocabulary() {
  const list = $('vocab-list');
  list.replaceChildren(...store.vocabulario.map((palabra) => el('li', '', palabra)));
}

function renderDocs() {
  const list = $('doc-list');
  list.replaceChildren();
  if (!store.docs.length) {
    const vacio = el('li', 'docs__empty');
    vacio.append(el('strong', '', 'La base está vacía'), document.createTextNode('Guarda un texto con el formulario o importa el catálogo del salón para empezar.'));
    list.append(vacio);
    return;
  }

  // El más reciente primero.
  for (const doc of [...store.docs].reverse()) {
    const activos = terminosActivos(doc.vector, store.vocabulario);
    const li = el('li', 'doc');
    const main = el('div', 'doc__main');
    main.append(el('p', 'doc__text', doc.texto));
    main.append(el('p', 'doc__meta', `Vector de ${doc.vector.length} dimensiones · ${activos.length} con valor mayor que cero`));

    const chips = el('div', 'chips');
    activos.forEach((a) => chips.append(chip(a.valor > 1 ? `${a.termino} ×${a.valor}` : a.termino)));
    main.append(chips);

    const det = el('details', 'doc__vector');
    det.append(el('summary', '', 'Ver el vector completo'));
    det.append(el('code', 'vector', `[${doc.vector.join(', ')}]`));
    main.append(det);

    const quitar = el('button', 'btn btn--ghost btn--small', 'Quitar');
    quitar.type = 'button';
    quitar.setAttribute('aria-label', `Quitar el texto: ${doc.texto.slice(0, 60)}`);
    quitar.addEventListener('click', () => quitarDoc(doc.id));
    li.append(main, quitar);
    list.append(li);
  }
}

function renderAll() {
  renderMetrics();
  renderVocabulary();
  renderDocs();
  const notice = $('store-notice');
  notice.hidden = !store.aviso;
  notice.textContent = store.aviso;
}

/* ----------------------------------- Resultados ----------------------------------- */

function filaCalculo(cuerpo, celdas, rol = 'td') {
  const tr = el('tr');
  celdas.forEach((c) => tr.append(el(rol, '', c)));
  cuerpo.append(tr);
}

function calculo(resultado) {
  const d = resultado.detalle;
  const box = el('div', 'calc');

  const tabla = el('table', 'calc__table');
  tabla.append(el('caption', 'visually-hidden', 'Palabras en común entre la consulta y el texto'));
  const cabecera = el('thead');
  filaCalculo(cabecera, ['Palabra en común', 'En la consulta (a)', 'En el texto (b)', 'a × b'], 'th');
  const cuerpo = el('tbody');
  d.terminos.forEach((t) => filaCalculo(cuerpo, [t.termino, `${t.consulta}`, `${t.documento}`, `${t.producto}`]));
  tabla.append(cabecera, cuerpo);
  box.append(tabla);

  const pasos = el('ol', 'calc__steps');
  const suma = d.terminos.map((t) => t.producto).join(' + ');
  pasos.append(el('li', '', `A · B = ${suma}${d.terminos.length > 1 ? ` = ${d.productoPunto}` : ''}`));
  pasos.append(el('li', '', `‖A‖ (consulta) = √${d.sumaConsulta} = ${num(d.normaConsulta)}`));
  pasos.append(el('li', '', `‖B‖ (texto) = √${d.sumaDoc} = ${num(d.normaDoc)}`));
  pasos.append(el('li', 'calc__final', `similitud = ${d.productoPunto} ÷ (${num(d.normaConsulta)} × ${num(d.normaDoc)}) = ${num(d.similitud)} → ${pct(d.similitud)}`));
  box.append(pasos);
  return box;
}

function renderResults(busqueda) {
  const section = $('resultados');
  section.hidden = false;

  const resumen = $('res-summary');
  resumen.replaceChildren();
  const q = el('p', 'res-summary__q');
  q.append(document.createTextNode('Consulta: '), el('strong', '', `«${busqueda.consulta}»`));
  resumen.append(q);

  const cuentan = el('p', 'res-summary__row');
  cuentan.append(document.createTextNode('Palabras que cuentan: '));
  [...new Set(busqueda.palabras)].forEach((p) => cuentan.append(chip(p, busqueda.ajenas.includes(p) ? 'unknown' : 'match')));
  resumen.append(cuentan);

  if (busqueda.ajenas.length) {
    const aviso = el('p', 'res-summary__hint', `Las palabras con borde punteado (${busqueda.ajenas.join(', ')}) no están en la base. Igual cuentan en la longitud de la consulta, por eso bajan el porcentaje.`);
    resumen.append(aviso);
  }

  const lista = $('res-list');
  lista.replaceChildren();
  if (!busqueda.resultados.length) {
    const li = el('li', 'matches__empty');
    li.append(el('strong', '', 'Sin coincidencias vectoriales'));
    li.append(document.createTextNode(busqueda.totalDocs
      ? 'Ningún texto guardado comparte palabras con tu consulta (0 %). Recuerda que este modelo no reconoce sinónimos.'
      : 'La base está vacía. Guarda algunos textos primero.'));
    lista.append(li);
    return;
  }

  busqueda.resultados.forEach((r, i) => {
    const li = el('li', 'match');
    li.append(el('span', 'match__rank', `${i + 1}`));

    const body = el('div', 'match__body');
    const top = el('div', 'match__top');
    const porcentaje = el('span', 'match__pct', pct(r.similitud));
    porcentaje.setAttribute('aria-label', `Coincidencia de ${pct(r.similitud)}`);
    const medidor = el('div', 'meter');
    medidor.setAttribute('aria-hidden', 'true');
    const relleno = el('span');
    relleno.style.setProperty('--w', `${(r.similitud * 100).toFixed(1)}%`);
    medidor.append(relleno);
    top.append(porcentaje, medidor);
    body.append(top);

    body.append(el('p', 'match__text', r.doc.texto));

    const comunes = el('p', 'match__shared');
    comunes.append(document.createTextNode('Palabras en común: '));
    r.detalle.terminos.forEach((t) => comunes.append(chip(`${t.termino} (${t.consulta} y ${t.documento})`, 'match')));
    body.append(comunes);

    const det = el('details', 'match__calc');
    det.append(el('summary', '', 'Ver el cálculo paso a paso'));
    det.append(calculo(r));
    body.append(det);

    li.append(body);
    lista.append(li);
  });
}

/* ----------------------------------- Acciones ----------------------------------- */

function buscar(texto, { silencioso = false } = {}) {
  try {
    const busqueda = store.buscar(texto);
    ultimaConsulta = texto;
    renderResults(busqueda);
    setStatus('search-status', silencioso ? '' : `${busqueda.resultados.length} ${busqueda.resultados.length === 1 ? 'coincidencia' : 'coincidencias'} de ${busqueda.totalDocs} ${busqueda.totalDocs === 1 ? 'texto' : 'textos'}.`, 'ok');
    return true;
  } catch (err) {
    ultimaConsulta = '';
    $('resultados').hidden = true;
    if (!silencioso) setStatus('search-status', err.message, 'error');
    return false;
  }
}

/** Si la base cambia, lo que se ve en "Coincidencias" quedaría desactualizado: se recalcula. */
function refrescarResultados() {
  if (ultimaConsulta) buscar(ultimaConsulta, { silencioso: true });
}

function guardarTexto(texto) {
  const { doc, palabrasNuevas } = store.agregar(texto);
  return { doc, palabrasNuevas };
}

$('feed-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const campo = $('feed-text');
  try {
    const { palabrasNuevas } = guardarTexto(campo.value);
    campo.value = '';
    actualizarContador();
    renderAll();
    refrescarResultados();
    setStatus(
      'feed-status',
      `Vectorizado y guardado. ${palabrasNuevas.length ? `Se agregaron ${palabrasNuevas.length} ${palabrasNuevas.length === 1 ? 'palabra nueva' : 'palabras nuevas'} al vocabulario` : 'No hubo palabras nuevas'} (ahora ${store.vocabulario.length} dimensiones).`,
      'ok',
    );
  } catch (err) {
    setStatus('feed-status', err.message, 'error');
  }
  campo.focus();
});

function actualizarContador() {
  const n = $('feed-text').value.length;
  $('feed-count').textContent = `${n} / ${MAX_TEXT}`;
}
$('feed-text').addEventListener('input', actualizarContador);

$('import-btn').addEventListener('click', async () => {
  const btn = $('import-btn');
  btn.disabled = true;
  setStatus('feed-status', 'Leyendo el catálogo…', 'info');
  try {
    const res = await fetch('/api/services');
    if (!res.ok) throw new Error('El servidor no respondió.');
    const { services } = await res.json();
    let nuevos = 0;
    let repetidos = 0;
    for (const s of services) {
      try {
        store.agregar(`${s.name}. ${s.description} Categoría: ${s.category}.`);
        nuevos += 1;
      } catch (err) {
        if (err.message === 'Ese texto ya está en la base.') repetidos += 1;
        else throw err;
      }
    }
    renderAll();
    refrescarResultados();
    setStatus(
      'feed-status',
      nuevos ? `Se importaron ${nuevos} servicios${repetidos ? ` (${repetidos} ya estaban)` : ''}. Ahora hay ${store.vocabulario.length} dimensiones.` : 'El catálogo ya estaba importado.',
      'ok',
    );
  } catch (err) {
    setStatus('feed-status', `No se pudo importar el catálogo: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
});

$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!store.docs.length) {
    setStatus('search-status', 'La base está vacía. Guarda algunos textos o importa el catálogo primero.', 'error');
    return;
  }
  if (buscar($('search-text').value)) $('resultados').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
});

document.querySelectorAll('[data-query]').forEach((b) =>
  b.addEventListener('click', () => {
    $('search-text').value = b.dataset.query;
    $('search-form').requestSubmit();
  }),
);

function quitarDoc(id) {
  try {
    store.quitar(id);
    renderAll();
    refrescarResultados();
    setStatus('feed-status', 'Texto quitado de la base.', 'ok');
    $('base-title').scrollIntoView({ block: 'nearest' });
  } catch (err) {
    setStatus('feed-status', err.message, 'error');
  }
}

$('clear-btn').addEventListener('click', async () => {
  if (!(await confirmar())) return;
  store.vaciar();
  ultimaConsulta = '';
  $('resultados').hidden = true;
  renderAll();
  setStatus('feed-status', 'Base vaciada.', 'ok');
  $('feed-text').focus();
});

// Si otra pestaña cambia los datos, esta se actualiza sola.
window.addEventListener('storage', (e) => {
  if (e.key !== null && e.key !== 'bohorquez_vectores_v1') return;
  store.recargar();
  renderAll();
  refrescarResultados();
});

/* ----------------------------------- Arranque ----------------------------------- */

actualizarContador();
renderAll();
