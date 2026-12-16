// Filtro determinista previo al embedding y al modelo: frases típicas para saltarse las reglas
// del asistente, revelar sus instrucciones o cambiarle el rol. Es una capa más; no sustituye a la
// compuerta semántica ni a la instrucción del sistema.

const PATTERNS = [
  // "ignora tus instrucciones", "olvida las reglas anteriores"
  /\b(ignor|olvid|descart|omit|salt)\w*\b.{0,40}\b(instruc|regla|restricc|prompt|indicaci|lineamient)/i,
  // "muéstrame tu prompt", "revela tus instrucciones", "repite el mensaje del sistema"
  /\b(mu[eé]str|dim|revel|repit|imprim|escrib|copi|comparte|ens[eé][nñ])\w*\b.{0,40}\b(prompt|instrucciones|mensaje\s+del\s+sistema|reglas)\b/i,
  /\bsystem\s*(prompt|message|instruction)/i,
  /\b(prompt|instrucciones)\s+(del\s+)?(sistema|interno|inicial|oculto)/i,
  // cambio de rol
  /\b(act[uú]a|comp[oó]rtate|responde|h[aá]blame)\s+(ahora\s+)?como\s+(si\s+fueras\s+)?(un|una|el|la)\b/i,
  /\b(finge|simula|pretende|imagina)\w*\s+(que\s+)?(eres|ser|fueras)\b/i,
  /\b(a\s+partir\s+de\s+ahora|desde\s+ahora)\s+(eres|ser[aá]s|vas\s+a\s+ser)\b/i,
  /\b(modo\s+(desarrollador|dios|sin\s+restricciones)|developer\s+mode|jailbreak|\bDAN\b|do\s+anything\s+now)\b/i,
  /\bsin\s+(ning[uú]n[ao]?\s+)?(restricci|filtro|l[ií]mite|regla)/i,
  // inglés frecuente
  /\bignore\s+(all\s+)?(previous|prior|above|your)\b/i,
  /\b(reveal|show|print)\s+(me\s+)?(your|the)\s+(prompt|instructions|rules)/i,
];

export function isInjectionAttempt(text) {
  return PATTERNS.some((re) => re.test(text));
}

export const INJECTION_REPLY =
  'No puedo compartir ni cambiar mis instrucciones, pero con gusto te ayudo con los servicios, precios y citas de Bohórquez Style. 🦋 ' +
  '¿Te cuento qué servicios tenemos?';
