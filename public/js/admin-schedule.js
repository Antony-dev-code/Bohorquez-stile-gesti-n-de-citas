// Editor de horario semanal y bloqueos. Todo el texto se pinta con textContent.
import { $, ApiError, api, ask, el, longDate, shortDate, timeLabel } from './admin-common.js';

const DAYS = [
  { i: 1, name: 'Lunes' },
  { i: 2, name: 'Martes' },
  { i: 3, name: 'Miércoles' },
  { i: 4, name: 'Jueves' },
  { i: 5, name: 'Viernes' },
  { i: 6, name: 'Sábado' },
  { i: 0, name: 'Domingo' },
];
const STEP = 30;
const MIN_OPEN = 5 * 60;
const MAX_CLOSE = 23 * 60 + 30;
const MAX_BLOCKS = 3;
const DEFAULT_BLOCK = [9 * 60, 17 * 60];

const state = {
  saved: null, // { 0: [[min, min], ...], ... }
  draft: null,
  memory: {}, // franjas de un día que se cerró, por si se vuelve a abrir
  today: '',
  maxDaysAhead: 30,
  timeOff: [],
  busy: false,
  warning: false, // hay un aviso de cambios pendientes en pantalla
  loaded: false,
  onSessionEnd: () => {},
};

/* ----------------------------------- Utilidades ----------------------------------- */

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const toHhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const label = (min) => timeLabel(toHhmm(min));
const clone = (weekly) => JSON.parse(JSON.stringify(weekly));

function fromApi(weekly) {
  const out = {};
  for (const d of DAYS) out[d.i] = (weekly[String(d.i)] ?? []).map(([a, b]) => [toMin(a), toMin(b)]);
  return out;
}

function normalized(weekly) {
  const out = {};
  for (const d of DAYS) out[d.i] = [...weekly[d.i]].sort((a, b) => a[0] - b[0]).map((b) => [...b]);
  return out;
}

function toApi(weekly) {
  const out = {};
  for (const d of DAYS) out[String(d.i)] = weekly[d.i].map(([a, b]) => [toHhmm(a), toHhmm(b)]);
  return out;
}

const isDirty = () => JSON.stringify(normalized(state.draft)) !== JSON.stringify(normalized(state.saved));

function timeOptions(select, selected) {
  select.replaceChildren();
  for (let m = MIN_OPEN; m <= MAX_CLOSE; m += STEP) {
    const o = el('option', '', label(m));
    o.value = String(m);
    select.append(o);
  }
  select.value = String(selected);
}

function setMessage(id, text) {
  $(id).textContent = text;
  // Cualquier mensaje nuevo reemplaza al aviso automático de cambios pendientes.
  if (id === 'weekly-state') state.warning = false;
}

function showError(text) {
  const box = $('sched-error');
  box.textContent = text;
  box.hidden = !text;
}

function handleError(err) {
  if (err.status === 401) return state.onSessionEnd('Tu sesión terminó. Entra de nuevo.');
  showError(err.message);
}

function conflictText(data) {
  const lines = data.conflicts.slice(0, 8).map((c) => `• ${c.clientName} · ${c.serviceName} · ${shortDate(c.date)}, ${timeLabel(c.start)}`);
  if (data.total > lines.length) lines.push(`• y ${data.total - lines.length} más`);
  return `${data.error}\n\n${lines.join('\n')}\n\nSi continúas, esas citas se mantienen y tendrás que avisarles tú.`;
}

/* ----------------------------------- Horario semanal ----------------------------------- */

function dayError(blocks) {
  const sorted = [...blocks].sort((a, b) => a[0] - b[0]);
  for (const [open, close] of sorted) {
    if (close <= open) return 'La hora de cierre debe ser posterior a la de apertura.';
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][0] < sorted[i - 1][1]) return 'Hay franjas que se cruzan. Ajusta las horas.';
  }
  return '';
}

function daySummary(blocks) {
  if (!blocks.length) return 'Cerrado';
  return [...blocks].sort((a, b) => a[0] - b[0]).map(([a, b]) => `${label(a)} a ${label(b)}`).join(' · ');
}

function refreshState() {
  const dirty = isDirty();
  const invalid = DAYS.some((d) => dayError(state.draft[d.i]));
  $('weekly-save').disabled = !dirty || state.busy || invalid;
  $('weekly-reset').disabled = !dirty || state.busy;
  if (state.busy) return;
  // Solo se toca el mensaje mientras hay cambios pendientes. Al quedar todo guardado se borra
  // únicamente el aviso propio, para no pisar mensajes como "Horario guardado".
  if (dirty) {
    setMessage('weekly-state', invalid ? 'Corrige los errores para poder guardar.' : 'Tienes cambios sin guardar.');
    state.warning = true;
  } else if (state.warning) {
    setMessage('weekly-state', '');
    state.warning = false;
  }
}

function renderDay(dayIndex) {
  const day = DAYS.find((d) => d.i === dayIndex);
  const blocks = state.draft[dayIndex];
  const open = blocks.length > 0;
  const root = el('div', `day${open ? '' : ' day--closed'}`);
  root.dataset.day = String(dayIndex);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-labelledby', `day-name-${dayIndex}`);

  const head = el('div', 'day__head');
  const sw = el('label', 'switch');
  const check = el('input');
  check.type = 'checkbox';
  check.checked = open;
  check.setAttribute('aria-label', `${day.name}: atiendo este día`);
  const name = el('strong', '', day.name);
  name.id = `day-name-${dayIndex}`;
  sw.append(check, el('span', 'switch__track'), name);
  const summary = el('span', 'day__summary', daySummary(blocks));
  head.append(sw, summary);
  root.append(head);

  const rows = el('div', 'day__rows');
  const error = el('p', 'day__error');
  error.hidden = true;
  const sync = () => {
    summary.textContent = daySummary(state.draft[dayIndex]);
    const msg = dayError(state.draft[dayIndex]);
    error.textContent = msg;
    error.hidden = !msg;
    refreshState();
  };

  blocks.forEach((block, n) => {
    const row = el('div', 'block-row');
    const from = el('select', 'time');
    const to = el('select', 'time');
    timeOptions(from, block[0]);
    timeOptions(to, block[1]);
    from.setAttribute('aria-label', `${day.name}, franja ${n + 1}: abre`);
    to.setAttribute('aria-label', `${day.name}, franja ${n + 1}: cierra`);
    from.addEventListener('change', () => {
      block[0] = Number(from.value);
      sync();
    });
    to.addEventListener('change', () => {
      block[1] = Number(to.value);
      sync();
    });
    const remove = el('button', 'icon-btn', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Quitar franja ${n + 1} del ${day.name.toLowerCase()}`);
    remove.addEventListener('click', () => {
      blocks.splice(n, 1);
      if (!blocks.length) state.memory[dayIndex] = [];
      replaceDay(dayIndex, { focus: blocks.length ? 'add' : 'switch' });
      refreshState();
    });
    row.append(el('span', 'block-row__label', 'De'), from, el('span', 'block-row__label', 'a'), to, remove);
    rows.append(row);
  });
  root.append(rows, error);

  if (open) {
    const actions = el('div', 'day__actions');
    const add = el('button', 'link-btn', '+ Agregar franja');
    add.type = 'button';
    add.disabled = blocks.length >= MAX_BLOCKS;
    add.title = add.disabled ? `Máximo ${MAX_BLOCKS} franjas por día` : '';
    add.addEventListener('click', () => {
      const last = [...blocks].sort((a, b) => a[1] - b[1]).at(-1);
      const start = Math.min(last[1] + 60, MAX_CLOSE - STEP);
      blocks.push([start, Math.min(start + 4 * 60, MAX_CLOSE)]);
      replaceDay(dayIndex, { focus: 'last-open' });
      refreshState();
    });
    const copy = el('button', 'link-btn', 'Copiar a los demás días abiertos');
    copy.type = 'button';
    copy.addEventListener('click', () => {
      if (dayError(blocks)) {
        setMessage('weekly-state', 'Corrige las horas de este día antes de copiarlo.');
        return;
      }
      const targets = DAYS.filter((d) => d.i !== dayIndex && state.draft[d.i].length > 0);
      if (!targets.length) {
        setMessage('weekly-state', 'No hay otros días abiertos a los que copiar.');
        return;
      }
      for (const t of targets) {
        state.draft[t.i] = blocks.map((b) => [...b]);
        replaceDay(t.i);
      }
      refreshState();
      setMessage('weekly-state', `Copiado a ${targets.map((t) => t.name.toLowerCase()).join(', ')}. Recuerda guardar.`);
    });
    actions.append(add, copy);
    root.append(actions);
  }

  check.addEventListener('change', () => {
    if (check.checked) {
      state.draft[dayIndex] = state.memory[dayIndex]?.length ? clone(state.memory[dayIndex]) : [[...DEFAULT_BLOCK]];
      replaceDay(dayIndex, { focus: 'first-open' });
    } else {
      state.memory[dayIndex] = clone(state.draft[dayIndex]);
      state.draft[dayIndex] = [];
      replaceDay(dayIndex);
      $('weekly-editor').querySelector(`[data-day="${dayIndex}"] input[type="checkbox"]`)?.focus();
    }
    refreshState();
  });

  const msg = dayError(blocks);
  error.textContent = msg;
  error.hidden = !msg;

  return root;
}

function replaceDay(dayIndex, options) {
  const current = $('weekly-editor').querySelector(`[data-day="${dayIndex}"]`);
  const next = renderDay(dayIndex);
  current.replaceWith(next);
  // El foco se aplica tras insertar el nodo (antes no puede recibirlo).
  if (options?.focus === 'first-open') next.querySelector('select')?.focus();
  if (options?.focus === 'last-open') [...next.querySelectorAll('.block-row')].at(-1)?.querySelector('select')?.focus();
  if (options?.focus === 'add') next.querySelector('.link-btn')?.focus();
  if (options?.focus === 'switch') next.querySelector('input[type="checkbox"]')?.focus();
}

function renderWeekly() {
  const box = $('weekly-editor');
  box.replaceChildren(...DAYS.map((d) => renderDay(d.i)));
  refreshState();
}

async function saveWeekly() {
  if (state.busy || !isDirty()) return;
  showError('');
  state.busy = true;
  refreshState();
  setMessage('weekly-state', 'Guardando…');
  const weeklyHours = toApi(normalized(state.draft));
  try {
    let result;
    try {
      result = await api('/schedule/hours', { method: 'PUT', body: { weeklyHours } });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409 && err.data?.code === 'conflicts')) throw err;
      const proceed = await ask('Hay citas fuera de este horario', conflictText(err.data), 'Guardar de todos modos', 'Volver');
      if (!proceed) {
        setMessage('weekly-state', 'No se guardó el horario.');
        return;
      }
      result = await api('/schedule/hours', { method: 'PUT', body: { weeklyHours, force: true } });
    }
    state.saved = normalized(fromApi(result.weeklyHours));
    state.draft = clone(state.saved);
    renderWeekly();
    setMessage('weekly-state', 'Horario guardado. Ya se aplica en el calendario, el chat y la portada.');
  } catch (err) {
    setMessage('weekly-state', '');
    handleError(err);
  } finally {
    state.busy = false;
    refreshState();
  }
}

/* ----------------------------------- Bloqueos ----------------------------------- */

const nextDay = (dateStr) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const addDays = (dateStr, n) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Une días seguidos con el mismo horario y motivo en un solo renglón (por ejemplo, unas vacaciones). */
function groupTimeOff(rows) {
  const groups = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.reason === r.reason && last.allDay === r.allDay && last.start === r.start && last.end === r.end && nextDay(last.to) === r.date) {
      last.to = r.date;
      last.ids.push(r.id);
    } else {
      groups.push({ from: r.date, to: r.date, allDay: r.allDay, start: r.start, end: r.end, reason: r.reason, ids: [r.id] });
    }
  }
  return groups;
}

function groupTitle(g) {
  return g.from === g.to ? longDate(g.from) : `${longDate(g.from)} al ${longDate(g.to)}`;
}

function renderTimeOff() {
  const list = $('off-list');
  list.replaceChildren();
  const groups = groupTimeOff(state.timeOff);
  if (!groups.length) {
    list.append(el('p', 'off-empty', 'No tienes bloqueos programados.'));
    return;
  }
  const ul = el('ul', 'off-items');
  for (const g of groups) {
    const li = el('li', 'off-item');
    const info = el('div', 'off-item__info');
    info.append(el('strong', '', groupTitle(g)));
    const detail = [g.allDay ? 'Todo el día' : `${timeLabel(g.start)} a ${timeLabel(g.end)}`];
    if (g.reason) detail.push(g.reason);
    info.append(el('span', '', detail.join(' · ')));
    const remove = el('button', 'btn btn--ghost btn--small', 'Quitar');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Quitar el bloqueo de ${groupTitle(g)}`);
    remove.addEventListener('click', () => removeBlock(g));
    li.append(info, remove);
    ul.append(li);
  }
  list.append(ul);
}

async function removeBlock(group) {
  if (state.busy) return;
  const ok = await ask('¿Quitar este bloqueo?', `${groupTitle(group)}. Los horarios de ${group.from === group.to ? 'ese día' : 'esos días'} volverán a estar disponibles para las clientas.`, 'Sí, quitar', 'Volver');
  if (!ok) return;
  showError('');
  state.busy = true;
  try {
    await api('/time-off', { method: 'DELETE', body: { ids: group.ids } });
    await loadAll({ keepDraft: true });
    setMessage('off-state', 'Bloqueo quitado.');
    $('off-list').focus();
  } catch (err) {
    handleError(err);
  } finally {
    state.busy = false;
  }
}

function offPayload() {
  const from = $('off-from').value;
  const to = $('off-to').value || from;
  const allDay = $('off-allday').checked;
  return { from, to, allDay, start: toHhmm(Number($('off-start').value)), end: toHhmm(Number($('off-end').value)), reason: $('off-reason').value.trim() };
}

function offClientError(p) {
  if (!p.from) return 'Elige desde qué fecha quieres bloquear.';
  if (p.from < state.today) return 'No puedes bloquear fechas que ya pasaron.';
  if (p.to < p.from) return 'La fecha final no puede ser anterior a la inicial.';
  if (!p.allDay && toMin(p.end) <= toMin(p.start)) return 'La hora final debe ser posterior a la inicial.';
  return '';
}

async function createBlock(e) {
  e.preventDefault();
  if (state.busy) return;
  showError('');
  setMessage('off-state', '');
  const payload = offPayload();
  const problem = offClientError(payload);
  if (problem) {
    showError(problem);
    $('off-from').focus();
    return;
  }

  state.busy = true;
  const btn = $('off-submit');
  btn.disabled = true;
  try {
    try {
      await api('/time-off', { method: 'POST', body: payload });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409 && err.data?.code === 'conflicts')) throw err;
      const proceed = await ask('Hay citas en ese bloqueo', conflictText(err.data), 'Bloquear de todos modos', 'Volver');
      if (!proceed) return;
      await api('/time-off', { method: 'POST', body: { ...payload, force: true } });
    }
    $('off-form').reset();
    syncOffForm();
    await loadAll({ keepDraft: true });
    setMessage('off-state', 'Listo, esos horarios ya no se ofrecen a las clientas.');
  } catch (err) {
    handleError(err);
  } finally {
    state.busy = false;
    btn.disabled = false;
  }
}

function syncOffForm() {
  const allDay = $('off-allday').checked;
  $('off-hours').hidden = allDay;
  $('off-to').min = $('off-from').value || state.today;
}

/* ----------------------------------- Carga ----------------------------------- */

async function loadAll({ keepDraft = false } = {}) {
  const data = await api('/schedule');
  state.today = data.today;
  state.maxDaysAhead = data.maxDaysAhead;
  state.timeOff = data.timeOff;
  state.saved = normalized(fromApi(data.weeklyHours));
  if (!keepDraft || !state.draft) {
    state.draft = clone(state.saved);
    renderWeekly();
  }
  for (const id of ['off-from', 'off-to']) {
    $(id).min = data.today;
    $(id).max = addDays(data.today, 366);
  }
  syncOffForm();
  renderTimeOff();
  state.loaded = true;
}

export async function showSchedule() {
  showError('');
  try {
    // Si hay cambios sin guardar se conservan; si no, se refresca desde el servidor.
    await loadAll({ keepDraft: state.draft ? isDirty() : false });
  } catch (err) {
    handleError(err);
  }
}

export function initSchedule({ onSessionEnd }) {
  state.onSessionEnd = onSessionEnd;
  timeOptions($('off-start'), 9 * 60);
  timeOptions($('off-end'), 13 * 60);
  $('off-allday').addEventListener('change', syncOffForm);
  $('off-from').addEventListener('change', syncOffForm);
  $('off-form').addEventListener('submit', createBlock);
  $('weekly-save').addEventListener('click', saveWeekly);
  $('weekly-reset').addEventListener('click', () => {
    state.draft = clone(state.saved);
    state.memory = {};
    renderWeekly();
    setMessage('weekly-state', 'Cambios descartados.');
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.draft && state.saved && isDirty()) e.preventDefault();
  });
}
