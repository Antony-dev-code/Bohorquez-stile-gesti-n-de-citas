// Utilidades compartidas por las pantallas del panel. Todo el texto se pinta con textContent.

export const $ = (id) => document.getElementById(id);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.status = status;
    this.data = data; // cuerpo completo de la respuesta (por ejemplo, la lista de conflictos)
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/admin${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('No pudimos conectar con el servidor. Revisa tu conexión.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || 'Ocurrió un error. Intenta de nuevo.', res.status, data);
  return data;
}

/** Diálogo de confirmación. Devuelve true si la dueña pulsa el botón principal. */
export function ask(title, text, okLabel, cancelLabel = 'Volver') {
  const dialog = $('confirm-dialog');
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text;
  $('dialog-ok').textContent = okLabel;
  $('dialog-cancel').textContent = cancelLabel;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.returnValue = 'cancel';
    dialog.showModal();
    $('dialog-cancel').focus(); // el foco cae en la opción segura
  });
}

/** "9:00 a. m. - 1:00 p. m." para mostrar horas de la API ("09:00"). */
export function timeLabel(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 && h < 24 ? 'p. m.' : 'a. m.';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Texto de fecha en español para una fecha "AAAA-MM-DD": "lunes 14 de diciembre". */
export function longDate(dateStr) {
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${dateStr}T00:00:00Z`),
  );
}

export function shortDate(dateStr) {
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${dateStr}T00:00:00Z`))
    .replace(/\./g, '');
}
