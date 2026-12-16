// Panel de la estilista. Todo el texto se pinta con textContent (nunca como HTML).
import { formatTime } from './format.js';

import { $, api, ApiError, ask, el } from './admin-common.js';
import { initSchedule, showSchedule } from './admin-schedule.js';

const REFRESH_MS = 60_000;

const state = {
  appointments: [],
  today: '',
  timezone: 'America/Bogota',
  tab: 'pending',
  busy: false,
  timer: null,
  loadedAt: null,
  view: 'citas',
};

/* ----------------------------------- Vistas ----------------------------------- */

function showLogin(notice = '') {
  stopRefresh();
  $('panel-view').hidden = true;
  $('logout-btn').hidden = true;
  $('login-view').hidden = false;
  $('login-error').hidden = true;
  $('login-notice').hidden = !notice;
  $('login-notice').textContent = notice;
  document.title = 'Acceso | Bohórquez Style';
  state.appointments = [];
  $('list').replaceChildren();
  $('password').focus();
}

async function showPanel() {
  $('login-view').hidden = true;
  $('panel-view').hidden = false;
  $('logout-btn').hidden = false;
  await route();
  startRefresh();
}

/* ----------------------------------- Secciones ----------------------------------- */

// #citas (por defecto) o #horario. El hash permite volver con el botón "atrás" y compartir el enlace.
async function route() {
  const view = location.hash === '#horario' ? 'horario' : 'citas';
  state.view = view;
  $('citas-view').hidden = view !== 'citas';
  $('horario-view').hidden = view !== 'horario';
  for (const [id, name] of [['nav-citas', 'citas'], ['nav-horario', 'horario']]) {
    if (view === name) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  if (view === 'horario') {
    document.title = 'Horario y bloqueos | Bohórquez Style';
    await showSchedule();
  } else {
    document.title = 'Panel de la estilista | Bohórquez Style';
    await load();
  }
}

window.addEventListener('hashchange', () => {
  if (!$('panel-view').hidden) route();
});
/* ----------------------------------- Acceso ----------------------------------- */

$('toggle-pass').addEventListener('click', () => {
  const input = $('password');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('toggle-pass').textContent = show ? 'Ocultar' : 'Mostrar';
  $('toggle-pass').setAttribute('aria-pressed', String(show));
  $('toggle-pass').setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
});

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = $('password').value;
  const error = $('login-error');
  error.hidden = true;
  $('login-notice').hidden = true;

  if (!password) {
    error.textContent = 'Escribe tu contraseña.';
    error.hidden = false;
    $('password').focus();
    return;
  }

  const btn = $('login-btn');
  btn.disabled = true;
  btn.textContent = 'Entrando…';
  try {
    await api('/login', { method: 'POST', body: { password } });
    $('password').value = '';
    $('password').type = 'password';
    $('toggle-pass').textContent = 'Mostrar';
    await showPanel();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    $('password').select();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
});

$('logout-btn').addEventListener('click', async () => {
  try {
    await api('/logout', { method: 'POST', body: {} });
  } catch {
    /* si falla, de todos modos se vuelve a la pantalla de acceso */
  }
  showLogin('Cerraste la sesión.');
});

/* ----------------------------------- Datos ----------------------------------- */

async function load() {
  const error = $('panel-error');
  try {
    const data = await api('/appointments');
    state.appointments = data.appointments;
    state.today = data.today;
    state.loadedAt = new Date();
    error.hidden = true;
    render();
  } catch (err) {
    if (err.status === 401) return showLogin('Tu sesión terminó. Entra de nuevo.');
    error.textContent = err.message;
    error.hidden = false;
  }
}

function startRefresh() {
  stopRefresh();
  state.timer = setInterval(() => {
    if (!document.hidden && !state.busy && state.view === 'citas' && !$('confirm-dialog').open) load();
  }, REFRESH_MS);
}
function stopRefresh() {
  clearInterval(state.timer);
  state.timer = null;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('panel-view').hidden && state.view === 'citas') load();
});
$('refresh-btn').addEventListener('click', load);

/* ----------------------------------- Clasificación ----------------------------------- */

const byTime = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);

function groups() {
  const { today } = state;
  const pending = state.appointments.filter((a) => a.status === 'pendiente').sort(byTime);
  const upcoming = state.appointments.filter((a) => a.status === 'confirmada' && a.date >= today).sort(byTime);
  const history = state.appointments
    .filter((a) => a.status !== 'pendiente' && !(a.status === 'confirmada' && a.date >= today))
    .sort((a, b) => byTime(b, a));
  return { pending, upcoming, history };
}

/* ----------------------------------- Formato ----------------------------------- */

const dateParts = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const fmt = (opts) => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', ...opts }).format(d).replace('.', '');
  return {
    dow: fmt({ weekday: 'short' }),
    day: String(d.getUTCDate()),
    month: fmt({ month: 'short' }),
    full: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
  };
};

function dayOffset(dateStr) {
  return Math.round((Date.parse(`${dateStr}T00:00:00Z`) - Date.parse(`${state.today}T00:00:00Z`)) / 86400000);
}

const formatPhone = (p) => `${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}`;

const cop = new Intl.NumberFormat('es-CO');
const priceLabel = (p) => (p ? `${p.from ? 'desde ' : ''}$${cop.format(p.cop)}` : '');

function createdLabel(createdAt) {
  const date = new Date(`${createdAt.replace(' ', 'T')}Z`); // SQLite guarda en UTC
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-CO', { timeZone: state.timezone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(date);
}

const STATUS_LABEL = { pendiente: 'Por confirmar', confirmada: 'Confirmada', rechazada: 'Rechazada', cancelada: 'Cancelada' };

/* ----------------------------------- Pintado ----------------------------------- */

function card(a) {
  const parts = dateParts(a.date);
  const offset = dayOffset(a.date);
  const late = a.status === 'pendiente' && offset < 0;

  const root = el('article', `appt appt--${a.status}${late ? ' appt--late' : ''}`);
  root.dataset.id = String(a.id);

  const when = el('div', 'appt__when');
  if (late) when.append(el('span', 'appt__rel', 'Vencida'));
  else if (offset === 0 && a.status !== 'rechazada' && a.status !== 'cancelada') when.append(el('span', 'appt__rel', 'Hoy'));
  else if (offset === 1 && a.status !== 'rechazada' && a.status !== 'cancelada') when.append(el('span', 'appt__rel', 'Mañana'));
  when.append(el('span', 'appt__dow', parts.dow), el('span', 'appt__day', parts.day), el('span', 'appt__month', parts.month));
  when.append(el('span', 'appt__hour', formatTime(a.start)), el('span', 'appt__month', `a ${formatTime(a.end)}`));

  const main = el('div', 'appt__main');
  main.append(el('h3', 'appt__name', a.clientName));
  const service = el('p', 'appt__service', a.serviceName);
  const price = priceLabel(a.servicePrice);
  if (price) service.append(el('span', 'appt__price', ` · ${price}`));
  main.append(service);

  const phone = el('a', 'appt__phone', formatPhone(a.phone));
  phone.href = `tel:+57${a.phone}`;
  phone.setAttribute('aria-label', `Llamar a ${a.clientName} al ${formatPhone(a.phone)}`);
  main.append(phone);

  if (a.hairNotes) {
    const notes = el('p', 'appt__notes');
    notes.append(el('span', '', 'Cabello: '), document.createTextNode(a.hairNotes));
    main.append(notes);
  }

  const meta = el('div', 'appt__meta');
  meta.append(el('span', `badge badge--${a.status}`, STATUS_LABEL[a.status]));
  if (late) meta.append(el('span', 'badge badge--late', 'Fecha pasada'));
  meta.append(el('span', 'badge', a.source === 'chat' ? 'Desde el chat' : 'Desde la web'));
  const created = createdLabel(a.createdAt);
  if (created) meta.append(el('span', 'badge', `Solicitada ${created}`));
  main.append(meta);

  root.append(when, main);

  const actions = el('div', 'appt__actions');
  if (a.status === 'pendiente') {
    actions.append(actionButton('Confirmar', 'btn btn--small', () => change(a, 'confirmada')));
    actions.append(actionButton('Rechazar', 'btn btn--ghost btn--small', () => change(a, 'rechazada', true)));
  } else if (a.status === 'confirmada') {
    actions.append(actionButton('Cancelar cita', 'btn btn--danger btn--small', () => change(a, 'cancelada', true)));
  }
  if (actions.children.length) root.append(actions);
  return root;
}

function actionButton(label, className, onClick) {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const EMPTY = {
  pending: ['Todo al día', 'No tienes solicitudes por confirmar.'],
  upcoming: ['Sin citas próximas', 'Cuando confirmes una solicitud aparecerá aquí.'],
  history: ['Sin historial todavía', 'Aquí quedan las citas pasadas, rechazadas y canceladas.'],
};

function render() {
  const g = groups();
  $('count-pending').textContent = String(g.pending.length);
  $('count-pending').classList.toggle('tab__count--alert', g.pending.length > 0);
  $('count-upcoming').textContent = String(g.upcoming.length);
  $('count-history').textContent = String(g.history.length);

  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.tab === state.tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  $('list').setAttribute('aria-labelledby', `tab-${state.tab}`);

  const items = g[state.tab];
  const list = $('list');
  list.replaceChildren();
  if (!items.length) {
    const [title, text] = EMPTY[state.tab];
    const empty = el('div', 'empty');
    empty.append(el('strong', '', title), document.createTextNode(text));
    list.append(empty);
  } else {
    items.forEach((a) => list.append(card(a)));
  }

  if (state.loadedAt) {
    $('updated').textContent = `Actualizado ${new Intl.DateTimeFormat('es-CO', { timeZone: state.timezone, hour: 'numeric', minute: '2-digit' }).format(state.loadedAt)}`;
  }
}

/* ----------------------------------- Pestañas ----------------------------------- */

const TABS = ['pending', 'upcoming', 'history'];
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    state.tab = tab.dataset.tab;
    render();
  });
  tab.addEventListener('keydown', (e) => {
    const i = TABS.indexOf(tab.dataset.tab); // desde la pestaña que tiene el foco
    let next = null;
    if (e.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
    if (e.key === 'ArrowLeft') next = TABS[(i + TABS.length - 1) % TABS.length];
    if (e.key === 'Home') next = TABS[0];
    if (e.key === 'End') next = TABS.at(-1);
    if (!next) return;
    e.preventDefault();
    state.tab = next;
    render();
    $(`tab-${next}`).focus();
  });
});

/* ----------------------------------- Cambios de estado ----------------------------------- */

async function change(a, status, needsConfirm = false) {
  if (state.busy) return;
  const when = `${dateParts(a.date).full}, ${formatTime(a.start)}`;

  if (needsConfirm) {
    const reject = status === 'rechazada';
    const ok = await ask(
      reject ? '¿Rechazar esta solicitud?' : '¿Cancelar esta cita?',
      `${a.clientName} · ${a.serviceName} · ${when}. El horario quedará libre para otras clientas. Recuerda avisarle por teléfono.`,
      reject ? 'Sí, rechazar' : 'Sí, cancelar',
    );
    if (!ok) return;
  }

  state.busy = true;
  document.querySelectorAll('.appt__actions button').forEach((b) => (b.disabled = true));
  $('panel-error').hidden = true;
  try {
    await api(`/appointments/${a.id}`, { method: 'PATCH', body: { status } });
    const target = state.appointments.find((x) => x.id === a.id);
    if (target) target.status = status;
    render();
    const verb = { confirmada: 'confirmada', rechazada: 'rechazada', cancelada: 'cancelada' }[status];
    $('status-msg').textContent = `Cita de ${a.clientName} ${verb}.${status === 'confirmada' ? ` Llámala al ${formatPhone(a.phone)} para avisarle.` : ''}`;
  } catch (err) {
    if (err.status === 401) return showLogin('Tu sesión terminó. Entra de nuevo.');
    $('panel-error').textContent = err.message;
    $('panel-error').hidden = false;
    await load();
  } finally {
    state.busy = false;
    document.querySelectorAll('.appt__actions button').forEach((b) => (b.disabled = false));
    if (!$('panel-view').hidden) $('list').focus({ preventScroll: true });
  }
}

/* ----------------------------------- Arranque ----------------------------------- */

try {
  const business = await fetch('/api/business').then((r) => r.json());
  if (business.timezone) state.timezone = business.timezone;
} catch {
  /* se usa la zona por defecto */
}

initSchedule({ onSessionEnd: (message) => showLogin(message) });

try {
  await api('/me');
  await showPanel();
} catch (err) {
  showLogin(err.status === 401 || err.status === undefined ? '' : err.message);
}
