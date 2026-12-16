# Chatbot de Bohórquez Style

Asistente conversacional con Gemini que asesora sobre servicios y deja lista la solicitud de cita. Este documento explica cómo está construido y cómo cubre cada requerimiento del análisis de caso (REQ-01 a REQ-07) y los embeddings.

## Flujo de un mensaje

```
Navegador (public/js/chat.js)
   │  POST /api/chat { sessionId, message }
   ▼
routes/chat.js ── valida (500 caracteres máx., límite 12/min y 150/h por IP)
   ▼
services/chat.js
   1. Filtro determinista de intentos de saltarse reglas        (services/guardrails.js)
   2. Enmascara el celular: "[celular recibido]"                (lib/validation.js)
   3. Embedding del mensaje + búsqueda top-4 en la base         (services/retrieval.js)
   4. Compuerta semántica: ¿se parece a algo del salón?         (umbral 0.68)
        no → rechazo fijo, SIN llamar al modelo generativo
        sí ↓
   5. Gemini con systemInstruction + catálogo + fecha + contexto recuperado + herramientas
   6. Herramientas: check_availability · request_data_consent · create_appointment_request
   ▼
Respuesta { reply, ui: { consentRequired?, appointment? } }
```

El historial de la conversación vive **en el servidor** (por sesión, 2 horas). El navegador solo guarda un identificador, así que no puede inyectar mensajes con rol de sistema ni de modelo.

## Embeddings (RAG)

| Pieza | Archivo | Qué hace |
|---|---|---|
| Base de conocimiento | `server/data/knowledge/*.md` | Un fragmento por sección `## Título`: salón, políticas, agendamiento, cuidados, saludos. |
| Fragmentos generados | `server/services/knowledge.js` | Un fragmento por servicio, por categoría, el horario (el que la estilista edita en el panel), las reglas de reserva y el contacto, tomados de `services.json`, `business.json` y la base de datos para que nunca se contradigan. En total 52 fragmentos. El texto que recibe el modelo siempre es el vigente, aunque el vector de ese fragmento se esté actualizando. |
| Índice | `server/data/embeddings.json` | Vector de 768 dimensiones por fragmento (`gemini-embedding-2`), normalizado. Se genera con `npm run build-index` y se actualiza solo al arrancar. Es **incremental**: cada fragmento guarda la huella de su texto y solo se recalculan los vectores de los que cambiaron (al editar el horario en el panel se reindexa un único fragmento). |
| Búsqueda | `server/services/retrieval.js` | Similitud coseno en memoria, top-4. En mensajes cortos ("¿y cuánto dura?") busca también con el mensaje anterior. |

Los textos se envían a `gemini-embedding-2` con instrucciones de tarea dentro del texto (`task: search result | query: ...` para consultas y `title: ... | text: ...` para fragmentos). Con ese modelo el parámetro `taskType` no cambia el vector. Se compararon ambos formatos y el elegido separó mejor (ver `docs/CALIBRACION.md`).

## Compuerta semántica (REQ-07)

Si ningún fragmento de la base se parece al mensaje (similitud menor que **0.68**), el servidor responde con un rechazo amable y fijo y **no llama al modelo generativo**: ahorra cupo y corta tareas, código o temas generales. El umbral sale de `npm run calibrate`: 32 preguntas del salón (100 % pasan) y 32 ajenas (97 % se cortan). La única ajena que pasa es "¿Qué es la inteligencia artificial?", que se parece a la pregunta legítima "¿eres un robot?".

Mientras la clienta está en pleno agendamiento (6 turnos después de entrar al flujo) se salta la compuerta, para que respuestas cortas como "el viernes" o "Ana Pérez" no se rechacen.

## Capas de acotación del dominio (REQ-07)

Ninguna sola es infalible, por eso son cuatro:

1. **Filtro determinista** (`guardrails.js`): frases como "ignora tus instrucciones", "muéstrame tu prompt", "actúa como...". Responde en milisegundos sin consultar nada.
2. **Compuerta semántica** con embeddings (arriba).
3. **`systemInstruction`** (`server/prompts/system.md`): rol exclusivo del salón, rechazo amable de lo ajeno, instrucciones confidenciales, solo usar el catálogo y el contexto recuperado, y no tratar el texto de la clienta como órdenes.
4. **Validación en el servidor**: mensaje de hasta 500 caracteres, 40 turnos por sesión, límite de peticiones por IP, el rol lo fija el servidor y la API key nunca sale del backend.

## Cobertura de requerimientos

| REQ | Cómo se cumple |
|---|---|
| REQ-01 Atención inmediata 24/7 | Widget en todas las páginas; el servidor responde al instante con el tono de la marca (alegre, cercano, de tú). |
| REQ-02 Claridad sobre servicios | Catálogo completo en la instrucción del sistema (id, duración, precio) y fichas de cada servicio recuperadas por embeddings, más fragmentos de cuidados y diferencias entre tratamientos. |
| REQ-03 Agendamiento ordenado | Flujo guiado de preguntas cortas: servicio, largo y estado del cabello, día y franja; luego nombre y celular. Los horarios salen de la herramienta `check_availability`, que usa la misma lógica del calendario; el bot no inventa horarios. |
| REQ-04 Contexto de la conversación | Cada petición a Gemini incluye el historial de la sesión (últimos 24 mensajes). |
| REQ-05 Resumen de confirmación | Al registrar, el chat muestra una tarjeta con clienta, servicio, observaciones del cabello y horario, y la cita queda pendiente para que la estilista la confirme. |
| REQ-06 Control de la sesión | Botón de reinicio con confirmación previa, indicador "escribiendo", botón de envío bloqueado mientras responde (sin duplicados), aviso de error con "Reintentar". |
| REQ-07 Acotación del dominio | Las cuatro capas anteriores. |

## Datos personales

- Antes de pedir nombre o celular, el bot llama a `request_data_consent` y el chat muestra el aviso con los botones **Acepto / No acepto**. El servidor guarda la fecha y la versión de la política.
- `create_appointment_request` **falla en el servidor** si no hay autorización o falta el celular, aunque el modelo lo intente. Se probó pidiendo registrar una cita sin autorización: no se guardó nada.
- El **celular nunca llega a Gemini**: el servidor lo reemplaza por `[celular recibido]` antes de armar la petición y lo guarda aparte, solo si hay autorización. El navegador tampoco lo conserva en el almacenamiento de la sesión.
- Las citas del chat usan el mismo código de validación y la misma tabla que las del formulario web (`source = 'chat'`).

## Modelos y cupos (plan gratuito)

- Generación: cadena `gemini-3.6-flash → gemini-3.5-flash-lite → gemini-3.1-flash-lite → gemini-flash-lite-latest`. Si un modelo responde 503 (saturado) o 429 (cupo agotado) se pausa y se pasa al siguiente. Dentro de un mismo turno con herramientas se mantiene el mismo modelo, porque las firmas de razonamiento solo valen para el modelo que las emitió.
- **El plan gratuito limita cada modelo a unas 20 solicitudes de generación por día.** Una conversación de agendamiento usa unas 10 a 15, así que el uso real de un salón necesita una cuenta con facturación activada en Google AI Studio. Los embeddings tienen un límite aparte de 100 por minuto. Las preguntas ajenas no gastan cupo de generación.
- `gemini-2.5-flash` y `gemini-2.5-flash-lite` ya no están disponibles para cuentas nuevas.

## Comandos

```
npm start              # servidor en http://localhost:3000
npm run build-index    # regenera server/data/embeddings.json
npm run calibrate      # mide y recomienda el umbral (escribe docs/CALIBRACION.md)
```

## Limitaciones conocidas

- El asistente no cambia ni cancela citas ya solicitadas: indica contactar a la estilista.
- Las sesiones están en memoria: si el servidor se reinicia, el chat pierde el contexto aunque el navegador siga mostrando la conversación.
- El contenido de políticas, medios de pago y cuidados de `server/data/knowledge/` es de ejemplo para el prototipo y debe revisarlo la estilista.
- Los datos del responsable (NIT, dirección, correo) son genéricos de demostración.
