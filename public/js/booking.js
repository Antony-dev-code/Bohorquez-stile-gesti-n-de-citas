import { api, ApiError } from './api.js';
import {
  addDays,
  addMonths,
  formatDate,
  formatDuration,
  formatMonth,
  formatPrice,
  formatTime,
  todayIn,
} from './format.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  services: [],
  today: '',
  minMonth: '',
  maxMonth: '',
  service: null,
  month: '',
  days: new Map(),
  date: null,
  slot: null,
  submitting: false,
};

// Evita que una respuesta lenta pise a una más reciente.
let monthRequest = 0;
let dayRequest = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function scrollTo(node) {
  node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

/* ---------- Paso 1: servicios ---------- */

function renderServices() {
  const box = $('service-select');
  box.replaceChildren();

  const byCategory = new Map();
  for (const s of state.services) {
    if (!byCategory.has(s.category)) byCategory.set(s.category, []);
    byCategory.get(s.category).push(s);
  }

  for (const [category, items] of byCategory) {
    const group = el('fieldset', 'service-group');
    group.append(el('legend', '', category));
    const options = el('div', 'service-options');
    for (const s of items) {
      const wrap = el('div', 'service-option');
      const input = el('input');
      input.type = 'radio';
      input.name = 'service';
      input.id = `svc-${s.id}`;
      input.value = s.id;
      input.addEventListener('change', () => selectService(s.id));
      const label = el('label');
      label.htmlFor = input.id;
      label.append(el('span', 'service-option__name', s.name));
      label.append(el('span', 'service-option__meta', `${formatPrice(s)} · ${formatDuration(s.durationMinutes)}`));
      wrap.append(input, label);
      options.append(wrap);
    }
    group.append(options);
    box.append(group);
  }
}

function selectService(id) {
  state.service = state.services.find((s) => s.id === id) ?? null;
  state.date = null;
  state.slot = null;
  if (!state.service) return;

  $('step-date').classList.remove('step--locked');
  $('date-locked-hint').hidden = true;
  $('schedule').hidden = false;
  $('step-data').hidden = true;
  resetSlotsPanel();

  state.month = state.minMonth;
  loadMonth();
}

/* ---------- Paso 2: calendario y horarios ---------- */

async function loadMonth() {
  const request = ++monthRequest;
  renderCalendar(true);
  try {
    const data = await api.month(state.service.id, state.month);
    if (request !== monthRequest) return;
    state.days = new Map(data.days.map((d) => [d.date, d]));
    renderCalendar(false);
  } catch (err) {
    if (request !== monthRequest) return;
    state.days = new Map();
    renderCalendar(false);
    $('slots').replaceChildren(el('p', 'field__error', err.message));
  }
}

function renderCalendar(loading) {
  $('cal-title').textContent = formatMonth(state.month);
  $('cal-prev').disabled = state.month <= state.minMonth;
  $('cal-next').disabled = state.month >= state.maxMonth;

  const grid = $('cal-grid');
  grid.replaceChildren();
  grid.setAttribute('aria-busy', String(loading));

  for (const d of ['L', 'M', 'M', 'J', 'V', 'S', 'D']) {
    const cell = el('div', 'cal__dow', d);
    cell.setAttribute('aria-hidden', 'true');
    grid.append(cell);
  }

  const first = new Date(`${state.month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7; // semana desde el lunes
  for (let i = 0; i < offset; i++) grid.append(el('span', 'cal__empty'));

  const total = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  for (let n = 1; n <= total; n++) {
    const date = `${state.month}-${String(n).padStart(2, '0')}`;
    const info = state.days.get(date);
    const btn = el('button', 'cal__day', String(n));
    btn.type = 'button';
    btn.dataset.date = date;
    const available = !loading && info?.available;
    btn.disabled = !available;
    btn.setAttribute(
      'aria-label',
      available ? `${formatDate(date)}, ${info.count} horarios disponibles` : `${formatDate(date)}, sin horarios`,
    );
    btn.setAttribute('aria-pressed', String(date === state.date));
    if (date === state.today) btn.classList.add('cal__day--today');
    btn.addEventListener('click', () => selectDate(date));
    grid.append(btn);
  }
}

function resetSlotsPanel() {
  $('slots-title').textContent = 'Horarios';
  $('slots').replaceChildren(el('p', 'slots__hint', 'Elige un día en el calendario.'));
}

async function selectDate(date) {
  state.date = date;
  state.slot = null;
  $('step-data').hidden = true;
  document.querySelectorAll('.cal__day').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.date === date)));

  $('slots-title').textContent = formatDate(date);
  $('slots').replaceChildren(el('p', 'slots__hint', 'Buscando horarios…'));

  const request = ++dayRequest;
  try {
    const data = await api.day(state.service.id, date);
    if (request !== dayRequest) return;
    renderSlots(data.slots);
  } catch (err) {
    if (request !== dayRequest) return;
    $('slots').replaceChildren(el('p', 'field__error', err.message));
  }
}

function renderSlots(slots) {
  const box = $('slots');
  box.replaceChildren();
  if (!slots.length) {
    box.append(el('p', 'slots__hint', 'Ya no quedan horarios este día. Prueba con otro.'));
    return;
  }
  const groups = [
    ['Mañana', slots.filter((s) => Number(s.start.slice(0, 2)) < 12)],
    ['Tarde', slots.filter((s) => Number(s.start.slice(0, 2)) >= 12)],
  ];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    const group = el('div', 'slots__group');
    group.append(el('h5', '', title));
    const row = el('div', 'slots__list');
    for (const s of list) {
      const b = el('button', 'slot', formatTime(s.start));
      b.type = 'button';
      b.dataset.start = s.start;
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', `${formatTime(s.start)} a ${formatTime(s.end)}`);
      b.addEventListener('click', () => selectSlot(s));
      row.append(b);
    }
    group.append(row);
    box.append(group);
  }
}

function selectSlot(slot) {
  state.slot = slot;
  document.querySelectorAll('.slot').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.start === slot.start)));
  renderSummary($('summary'));
  hideFormError();
  $('step-data').hidden = false;
  scrollTo($('step-data'));
  $('clientName').focus({ preventScroll: true });
}

function renderSummary(box) {
  const { service, date, slot } = state;
  box.replaceChildren();
  box.append(el('strong', '', service.name));
  box.append(el('p', '', formatDate(date)));
  box.append(el('p', '', `${formatTime(slot.start)} a ${formatTime(slot.end)} (${formatDuration(service.durationMinutes)})`));
  box.append(el('p', '', formatPrice(service)));
}

/* ---------- Paso 3: formulario ---------- */

const form = $('booking-form');
const FIELDS = ['clientName', 'phone', 'hairNotes', 'consent'];

function setFieldError(field, message) {
  const wrap = form.querySelector(`[data-field="${field}"]`);
  const input = $(field);
  const out = $(`${field}-error`);
  if (!wrap || !out) return;
  wrap.classList.add('field--error');
  out.textContent = message;
  out.hidden = false;
  input.setAttribute('aria-invalid', 'true');
}

function clearFieldError(field) {
  const wrap = form.querySelector(`[data-field="${field}"]`);
  const out = $(`${field}-error`);
  if (!wrap || !out) return;
  wrap.classList.remove('field--error');
  out.hidden = true;
  out.textContent = '';
  $(field).removeAttribute('aria-invalid');
}

function showFormError(message) {
  const box = $('form-error');
  box.textContent = message;
  box.hidden = false;
}
function hideFormError() {
  $('form-error').hidden = true;
}

FIELDS.forEach((f) => $(f).addEventListener('input', () => clearFieldError(f)));
$('consent').addEventListener('change', () => clearFieldError('consent'));

function validate() {
  FIELDS.forEach(clearFieldError);
  hideFormError();
  let firstInvalid = null;
  const fail = (field, message) => {
    setFieldError(field, message);
    firstInvalid ??= field;
  };

  const name = $('clientName').value.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || !/^[\p{L}][\p{L}\s'.-]*$/u.test(name)) fail('clientName', 'Escribe tu nombre completo.');

  let digits = $('phone').value.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+57')) digits = digits.slice(3);
  else if (digits.startsWith('57') && digits.length === 12) digits = digits.slice(2);
  if (!/^3\d{9}$/.test(digits)) fail('phone', 'Escribe un celular de 10 dígitos que empiece por 3, por ejemplo 300 123 4567.');

  if ($('hairNotes').value.length > 500) fail('hairNotes', 'Máximo 500 caracteres.');
  if (!$('consent').checked) fail('consent', 'Necesitamos tu autorización para guardar tus datos y agendar la cita.');

  if (firstInvalid) $(firstInvalid).focus();
  return !firstInvalid;
}

function setSubmitting(on) {
  state.submitting = on;
  const btn = $('submit-btn');
  btn.disabled = on;
  btn.replaceChildren();
  if (on) {
    btn.append(el('span', 'spinner'), document.createTextNode(' Enviando…'));
  } else {
    btn.textContent = 'Solicitar cita';
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.submitting) return;
  if (!state.service || !state.date || !state.slot) return;
  if (!validate()) return;

  setSubmitting(true);
  try {
    const result = await api.book({
      serviceId: state.service.id,
      date: state.date,
      time: state.slot.start,
      clientName: $('clientName').value.trim(),
      phone: $('phone').value.trim(),
      hairNotes: $('hairNotes').value.trim(),
      consent: $('consent').checked,
    });
    showDone(result);
  } catch (err) {
    handleSubmitError(err);
  } finally {
    setSubmitting(false);
  }
});

function handleSubmitError(err) {
  if (err instanceof ApiError && err.field && FIELDS.includes(err.field)) {
    setFieldError(err.field, err.message);
    $(err.field).focus();
    return;
  }
  if (err instanceof ApiError && err.status === 409) {
    // El horario se ocupó mientras llenabas el formulario: refresca el calendario y los horarios.
    refreshAfterConflict(err.message);
    return;
  }
  showFormError(err.message);
  $('form-error').scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
}

async function refreshAfterConflict(message) {
  const date = state.date;
  state.slot = null;
  $('step-data').hidden = true;
  await loadMonth();
  if (date) await selectDate(date);
  const note = el('p', 'field__error', message);
  note.setAttribute('role', 'alert');
  $('slots').prepend(note);
  scrollTo($('step-date'));
}

$('back-btn').addEventListener('click', () => {
  $('step-data').hidden = true;
  scrollTo($('step-date'));
});

/* ---------- Confirmación ---------- */

function showDone(result) {
  $('booking-flow').hidden = true;
  $('done-message').textContent = result.message;
  renderSummary($('done-summary'));
  const done = $('done');
  done.hidden = false;
  scrollTo(done);
  done.focus({ preventScroll: true });
}

$('again-btn').addEventListener('click', () => {
  form.reset();
  FIELDS.forEach(clearFieldError);
  hideFormError();
  state.service = state.date = state.slot = null;
  document.querySelectorAll('input[name="service"]').forEach((i) => (i.checked = false));
  $('step-date').classList.add('step--locked');
  $('date-locked-hint').hidden = false;
  $('schedule').hidden = true;
  $('step-data').hidden = true;
  $('done').hidden = true;
  $('booking-flow').hidden = false;
  scrollTo(document.querySelector('.booking__head'));
});

/* ---------- Calendario: navegación ---------- */

$('cal-prev').addEventListener('click', () => {
  if (state.month <= state.minMonth) return;
  state.month = addMonths(state.month, -1);
  loadMonth();
});
$('cal-next').addEventListener('click', () => {
  if (state.month >= state.maxMonth) return;
  state.month = addMonths(state.month, 1);
  loadMonth();
});

/* ---------- Arranque ---------- */

try {
  const [{ services }, business] = await Promise.all([api.services(), api.business()]);
  state.services = services;
  state.today = todayIn(business.timezone);
  state.minMonth = state.today.slice(0, 7);
  state.maxMonth = addDays(state.today, business.maxDaysAhead).slice(0, 7);
  renderServices();

  const wanted = new URLSearchParams(location.search).get('servicio');
  const preset = wanted && services.find((s) => s.id === wanted);
  if (preset) {
    const input = $(`svc-${preset.id}`);
    input.checked = true;
    selectService(preset.id);
  }
} catch (err) {
  $('service-select').replaceChildren(el('p', 'field__error', err.message));
}
