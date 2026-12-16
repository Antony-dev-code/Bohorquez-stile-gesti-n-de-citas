// Validación y normalización de datos de la clienta.

/** Celular colombiano: 10 dígitos que empiezan por 3 (acepta +57, espacios y guiones). */
export function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  let digits = value.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+57')) digits = digits.slice(3);
  else if (digits.startsWith('57') && digits.length === 12) digits = digits.slice(2);
  return /^3\d{9}$/.test(digits) ? digits : null;
}

export function normalizeName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return /^[\p{L}][\p{L}\s'.-]{1,79}$/u.test(name) ? name : null;
}

// Celular escrito dentro de un mensaje: opcional +57, y 10 dígitos con separadores opcionales.
const PHONE_IN_TEXT = /(?<![\d])(?:\+?57[\s.-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?![\d])/g;

/**
 * Reemplaza celulares dentro de un texto por un marcador. Así el número nunca llega al modelo.
 * Devuelve el texto enmascarado y los números normalizados que encontró.
 */
export function maskPhones(text) {
  const phones = [];
  const masked = text.replace(PHONE_IN_TEXT, (match) => {
    const normalized = normalizePhone(match);
    if (!normalized) return match;
    phones.push(normalized);
    return '[celular recibido]';
  });
  return { text: masked, phones };
}
