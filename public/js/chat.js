// Widget del asistente virtual. Se inserta solo en cualquier página que cargue este módulo.
// Todo el texto (propio y del modelo) se pinta con textContent: nunca como HTML.

const STORAGE_SESSION = 'bs-chat-session';
const STORAGE_LOG = 'bs-chat-log';
const MAX_STORED = 60;
const MAX_LENGTH = 500;

const GREETING =
  '¡Hola! Soy la asistente virtual de Bohórquez Style 🦋 Te cuento de nuestros servicios, precios y cuidados, y te ayudo a dejar lista tu solicitud de cita.';
const CHIPS = ['¿Qué servicios tienen?', 'Quiero agendar una cita', '¿Cuánto dura un tinte?', '¿Cuál es el horario?'];
const ACCEPT_TEXT = 'Acepto el tratamiento de mis datos personales.';
const REFUSE_TEXT = 'No acepto el tratamiento de mis datos.';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  sessionId: sessionStorage.getItem(STORAGE_SESSION),
  log: [], // { type: 'user' | 'bot' | 'consent' | 'appointment', ... }
  busy: false,
  lastText: '',
  open: false,
};

/* ----------------------------------- Utilidades ----------------------------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Texto con **negritas**, listas "- " y saltos de línea, sin HTML. */
function renderRich(container, text) {
  const lines = text.split('\n');
  let list = null;
  for (const raw of lines) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(raw);
    if (bullet) {
      if (!list) {
        list = el('ul', 'msg__list');
        container.append(list);
      }
      const li = el('li');
      inline(li, bullet[1]);
      list.append(li);
      continue;
    }
    list = null;
    if (!raw.trim()) continue;
    const p = el('p');
    inline(p, raw);
    container.append(p);
  }
}

function inline(parent, text) {
  text.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (part.startsWith('**') && part.endsWith('**')) parent.append(el('strong', '', part.slice(2, -2)));
    else parent.append(document.createTextNode(part));
  });
}

const PHONE_IN_TEXT = /(?<!\d)(?:\+?57[\s.-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;

function save() {
  // El celular no se guarda en el almacenamiento del navegador.
  const safe = state.log.slice(-MAX_STORED).map((e) => (e.type === 'user' ? { ...e, text: e.text.replace(PHONE_IN_TEXT, '[celular]') } : e));
  try {
    sessionStorage.setItem(STORAGE_LOG, JSON.stringify(safe));
    if (state.sessionId) sessionStorage.setItem(STORAGE_SESSION, state.sessionId);
  } catch {
    /* almacenamiento lleno o deshabilitado */
  }
}

/* ----------------------------------- Estructura ----------------------------------- */

const root = el('div', 'chat-root');
root.innerHTML = `
  <button type="button" class="chat-fab" id="chat-fab" aria-expanded="false" aria-controls="chat-panel" aria-label="Abrir asistente virtual de Bohórquez Style">
    <img src="/img/logo-mariposa-dorada.png" alt="" width="34" height="34">
    <span>Asistente</span>
  </button>
  <section class="chat" id="chat-panel" role="dialog" aria-label="Asistente virtual de Bohórquez Style" hidden>
    <header class="chat__head">
      <img src="/img/logo-mariposa-dorada.png" alt="" width="36" height="36">
      <div class="chat__title"><strong>Asistente Bohórquez Style</strong><small>Responde al instante, a toda hora</small></div>
      <button type="button" class="chat__icon" id="chat-reset" aria-label="Reiniciar conversación" title="Reiniciar conversación">&#8634;</button>
      <button type="button" class="chat__icon" id="chat-close" aria-label="Cerrar el asistente" title="Cerrar">&times;</button>
    </header>
    <div class="chat__confirm" id="chat-confirm" role="alertdialog" aria-labelledby="chat-confirm-text" hidden>
      <p id="chat-confirm-text">¿Borrar esta conversación y empezar de nuevo?</p>
      <div>
        <button type="button" class="chat__btn" id="chat-confirm-yes">Sí, reiniciar</button>
        <button type="button" class="chat__btn chat__btn--ghost" id="chat-confirm-no">Cancelar</button>
      </div>
    </div>
    <div class="chat__log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
    <div class="chat__error" id="chat-error" role="alert" hidden>
      <span id="chat-error-text"></span>
      <button type="button" class="chat__btn chat__btn--small" id="chat-retry">Reintentar</button>
    </div>
    <div class="chat__chips" id="chat-chips"></div>
    <form class="chat__form" id="chat-form" autocomplete="off">
      <label for="chat-input" class="visually-hidden">Escribe tu mensaje</label>
      <textarea id="chat-input" rows="1" maxlength="${MAX_LENGTH}" placeholder="Escribe tu mensaje…"></textarea>
      <button type="submit" class="chat__send" id="chat-send" aria-label="Enviar mensaje">&#10148;</button>
    </form>
    <p class="chat__foot">Asistente con inteligencia artificial: puede equivocarse. La estilista confirma cada cita. <a href="/politica-datos" target="_blank" rel="noopener">Política de datos</a></p>
  </section>`;
document.body.append(root);

const $ = (id) => root.querySelector(`#${id}`);
const fab = $('chat-fab');
const panel = $('chat-panel');
const logBox = $('chat-log');
const form = $('chat-form');
const input = $('chat-input');
const sendBtn = $('chat-send');
const chips = $('chat-chips');
const errorBox = $('chat-error');
const confirmBox = $('chat-confirm');

/* ----------------------------------- Mensajes ----------------------------------- */

function scrollDown() {
  logBox.scrollTo({ top: logBox.scrollHeight, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

function bubble(role, text) {
  const wrap = el('div', `msg msg--${role}`);
  const body = el('div', 'msg__bubble');
  if (role === 'bot') renderRich(body, text);
  else body.textContent = text;
  const who = el('span', 'visually-hidden', role === 'bot' ? 'Asistente: ' : 'Tú: ');
  wrap.append(who, body);
  return wrap;
}

function consentCard(entry) {
  const card = el('div', 'card-chat card-chat--consent');
  card.append(el('strong', '', 'Autorización para tratar tus datos'));
  card.append(
    el(
      'p',
      '',
      'Bohórquez Style S.A.S. usará tu nombre, celular y las notas de tu cabello solo para gestionar tu cita y contactarte. No los usamos para publicidad ni los compartimos con terceros. Tu celular no se envía a la inteligencia artificial.',
    ),
  );
  const link = el('a', '', 'Leer la política completa');
  link.href = '/politica-datos';
  link.target = '_blank';
  link.rel = 'noopener';
  card.append(link);

  if (entry.status === 'pending') {
    const actions = el('div', 'card-chat__actions');
    const yes = el('button', 'chat__btn', 'Acepto');
    yes.type = 'button';
    const no = el('button', 'chat__btn chat__btn--ghost', 'No acepto');
    no.type = 'button';
    yes.addEventListener('click', () => answerConsent(entry, true));
    no.addEventListener('click', () => answerConsent(entry, false));
    actions.append(yes, no);
    card.append(actions);
  } else {
    card.append(el('p', 'card-chat__done', entry.status === 'accepted' ? '✓ Autorización registrada' : 'No autorizaste el tratamiento de datos'));
  }
  return card;
}

function appointmentCard(entry) {
  const a = entry.data;
  const card = el('div', 'card-chat card-chat--appointment');
  card.append(el('strong', '', 'Resumen de tu solicitud de cita'));
  const dl = el('dl');
  const row = (label, value) => {
    if (!value) return;
    dl.append(el('dt', '', label), el('dd', '', value));
  };
  row('Clienta', a.clientName);
  row('Celular', `terminado en ${a.phoneEnd}`);
  row('Servicio', a.service);
  row('Día', a.date);
  row('Hora', a.time);
  row('Precio', a.price);
  row('Observaciones del cabello', a.hairNotes);
  row('Estado', a.status);
  card.append(dl);
  return card;
}

function renderEntry(entry) {
  switch (entry.type) {
    case 'consent': return wrapCard(consentCard(entry));
    case 'appointment': return wrapCard(appointmentCard(entry));
    default: return bubble(entry.type, entry.text);
  }
}

function wrapCard(card) {
  const wrap = el('div', 'msg msg--bot msg--card');
  wrap.append(card);
  return wrap;
}

function append(entry, { persist = true } = {}) {
  state.log.push(entry);
  logBox.append(renderEntry(entry));
  if (persist) save();
  scrollDown();
}

function redrawAll() {
  logBox.replaceChildren(bubble('bot', GREETING), ...state.log.map(renderEntry));
  chips.hidden = state.log.some((e) => e.type === 'user');
  scrollDown();
}

function renderChips() {
  chips.replaceChildren();
  for (const text of CHIPS) {
    const b = el('button', 'chat__chip', text);
    b.type = 'button';
    b.addEventListener('click', () => send(text));
    chips.append(b);
  }
}

/* ----------------------------------- Envío ----------------------------------- */

function setBusy(on) {
  state.busy = on;
  sendBtn.disabled = on;
  input.setAttribute('aria-busy', String(on));
  logBox.querySelector('.msg--typing')?.remove();
  if (on) {
    const typing = el('div', 'msg msg--bot msg--typing');
    typing.append(el('span', 'visually-hidden', 'La asistente está escribiendo'), el('span', 'dot'), el('span', 'dot'), el('span', 'dot'));
    logBox.append(typing);
    scrollDown();
  }
}

function showError(message, retryable = true) {
  $('chat-error-text').textContent = message;
  $('chat-retry').hidden = !retryable;
  errorBox.hidden = false;
}

async function post(path, body) {
  let res;
  try {
    res = await fetch(`/api/chat${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: state.sessionId, ...body }),
    });
  } catch {
    throw new Error('No pudimos conectar. Revisa tu conexión e intenta de nuevo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Ocurrió un error. Intenta de nuevo.');
  if (data.sessionId) state.sessionId = data.sessionId;
  return data;
}

async function send(text, { echo = true } = {}) {
  const message = text.trim();
  if (!message || state.busy) return;
  errorBox.hidden = true;
  chips.hidden = true;
  state.lastText = message;

  if (echo) append({ type: 'user', text: message });
  input.value = '';
  autoGrow();
  setBusy(true);

  try {
    const data = await post('', { message });
    setBusy(false);
    append({ type: 'bot', text: data.reply });
    if (data.ui?.consentRequired && !state.log.some((e) => e.type === 'consent' && e.status === 'pending')) {
      append({ type: 'consent', status: 'pending' });
    }
    if (data.ui?.appointment) append({ type: 'appointment', data: data.ui.appointment });
  } catch (err) {
    setBusy(false);
    showError(err.message);
  } finally {
    if (state.open && !state.busy) input.focus({ preventScroll: true });
  }
}

async function answerConsent(entry, accepted) {
  if (state.busy) return;
  errorBox.hidden = true;
  setBusy(true);
  try {
    await post('/consent', { accepted });
    entry.status = accepted ? 'accepted' : 'refused';
    save();
    redrawAll();
  } catch (err) {
    setBusy(false);
    showError(err.message, false);
    return;
  }
  setBusy(false);
  await send(accepted ? ACCEPT_TEXT : REFUSE_TEXT);
}

/* ----------------------------------- Eventos ----------------------------------- */

function autoGrow() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  send(input.value);
});
input.addEventListener('input', autoGrow);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(input.value);
  }
});
$('chat-retry').addEventListener('click', () => {
  errorBox.hidden = true;
  // El mensaje del usuario ya está en pantalla: se reenvía sin repetirlo en el historial visible.
  send(state.lastText, { echo: false });
});

function setOpen(open) {
  state.open = open;
  panel.hidden = !open;
  fab.setAttribute('aria-expanded', String(open));
  root.classList.toggle('chat-root--open', open);
  if (open) {
    autoGrow(); // mide el campo ya visible (oculto mediría 0 px)
    scrollDown();
    input.focus({ preventScroll: true });
  } else {
    confirmBox.hidden = true;
  }
}

fab.addEventListener('click', () => setOpen(!state.open));
$('chat-close').addEventListener('click', () => {
  setOpen(false);
  fab.focus();
});
panel.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    setOpen(false);
    fab.focus();
  }
});

// Reinicio con confirmación previa.
$('chat-reset').addEventListener('click', () => {
  confirmBox.hidden = false;
  $('chat-confirm-yes').focus();
});
$('chat-confirm-no').addEventListener('click', () => {
  confirmBox.hidden = true;
  input.focus();
});
$('chat-confirm-yes').addEventListener('click', async () => {
  confirmBox.hidden = true;
  const id = state.sessionId;
  state.log = [];
  state.sessionId = null;
  state.lastText = '';
  sessionStorage.removeItem(STORAGE_SESSION);
  sessionStorage.removeItem(STORAGE_LOG);
  errorBox.hidden = true;
  setBusy(false);
  redrawAll();
  input.focus();
  if (id) {
    fetch('/api/chat/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: id }),
    }).catch(() => {});
  }
});

/* ----------------------------------- Arranque ----------------------------------- */

try {
  state.log = JSON.parse(sessionStorage.getItem(STORAGE_LOG) || '[]');
} catch {
  state.log = [];
}
renderChips();
redrawAll();
