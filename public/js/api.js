// Cliente mínimo del backend.

export class ApiError extends Error {
  constructor(message, status, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new ApiError('No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* respuesta sin JSON */
  }
  if (!res.ok) {
    throw new ApiError(data?.error || 'Ocurrió un error. Intenta de nuevo.', res.status, data?.field);
  }
  return data;
}

export const api = {
  services: () => request('/api/services'),
  business: () => request('/api/business'),
  month: (service, month) =>
    request(`/api/availability/month?service=${encodeURIComponent(service)}&month=${month}`),
  day: (service, date) =>
    request(`/api/availability?service=${encodeURIComponent(service)}&date=${date}`),
  book: (payload) =>
    request('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
