# Bohorquez Style: plan del proyecto

Sistema de citas para un salón pequeño, con dos vías de agendamiento (calendario y chatbot Gemini) y un panel simple para la estilista.

## 1. Alcance

### MVP (fase 1)
1. **Sitio público**: inicio, servicios (con duración y precio), contacto.
2. **Calendario de reservas**: la clienta elige servicio, ve los horarios libres según la disponibilidad de la estilista y envía la solicitud.
3. **Chatbot Gemini** (REQ-01 a REQ-07): asesora sobre servicios y recopila datos para pre-agendar.
4. **Panel de la estilista**: ver, confirmar o rechazar solicitudes; definir horario semanal y bloqueos (vacaciones, días libres).

### Fuera del MVP (después)
Pagos o anticipos, recordatorios por WhatsApp/correo, cuentas de clientas, varias estilistas.

## 2. Decisión clave: se necesita un backend mínimo

Con solo HTML/CSS/JS la API key de Gemini quedaría visible en el navegador, y REQ-07 pide protegerla. Además, la disponibilidad y las citas deben guardarse en un lugar común a todas las clientas.

Propuesta: **frontend en HTML, CSS y JS puro** (como pediste) y un **backend pequeño en Node.js + Express** que:
- guarda la API key en `.env` y hace de intermediario con Gemini,
- calcula los horarios libres y guarda las citas,
- aplica límites de uso y validaciones.

Alternativa: funciones serverless (Netlify/Vercel). Es equivalente en lo funcional y se despliega más fácil. Se puede decidir más adelante.

## 3. Estructura de carpetas

```
Bohorquez Style/
├── docs/
│   └── PLAN.md
├── public/                     # Frontend estático
│   ├── index.html              # Inicio
│   ├── servicios.html
│   ├── reservar.html           # Calendario + formulario
│   ├── admin.html              # Panel de la estilista
│   ├── css/
│   │   ├── tokens.css          # Colores y tipografías (se define con la marca)
│   │   ├── base.css
│   │   ├── calendar.css
│   │   └── chat.css
│   ├── js/
│   │   ├── api.js              # fetch al backend
│   │   ├── calendar.js
│   │   ├── chat.js             # widget del chatbot
│   │   └── admin.js
│   └── img/
├── server/
│   ├── index.js                # Arranque de Express
│   ├── routes/
│   │   ├── services.js
│   │   ├── availability.js
│   │   ├── appointments.js
│   │   ├── chat.js
│   │   └── admin.js
│   ├── services/
│   │   ├── availability.js     # Lógica de huecos libres
│   │   ├── gemini.js           # Cliente de Gemini
│   │   ├── embeddings.js       # Llamadas a la API de embeddings
│   │   ├── retrieval.js        # Similitud coseno, top-K y umbral
│   │   └── guardrails.js       # Filtros previos al modelo
│   ├── scripts/
│   │   └── build-index.js      # Genera embeddings.json
│   ├── data/
│   │   ├── knowledge/          # Documentos del salón (servicios, políticas, FAQ)
│   │   ├── embeddings.json     # Índice vectorial generado
│   │   ├── services.json       # Catálogo (fuente única)
│   │   ├── business.json       # Horario base, datos del salón
│   │   └── salon.db            # SQLite (citas, bloqueos)
│   └── prompts/
│       └── system.md           # systemInstruction
├── .env                        # GEMINI_API_KEY, ADMIN_PASSWORD (no se sube a git)
├── .env.example
├── .gitignore
└── package.json
```

## 4. Modelo de datos (SQLite)

| Tabla | Campos principales |
|---|---|
| `appointments` | id, client_name, phone, service_id, hair_notes, start_at, end_at, status (`pendiente`/`confirmada`/`rechazada`/`cancelada`), source (`web`/`chat`), created_at |
| `weekly_hours` | weekday, open_time, close_time (admite varios tramos por día) |
| `time_off` | id, start_at, end_at, reason |

El catálogo de servicios (nombre, descripción, duración, precio, requiere valoración previa) vive en `services.json`. Lo leen el calendario, el panel y el chatbot, así los datos nunca se contradicen.

## 5. Disponibilidad

Los huecos libres se calculan en el servidor:

```
huecos = horario semanal del día
         − bloqueos (time_off)
         − citas pendientes y confirmadas
         ⟶ cortados en tramos de la duración del servicio elegido
```

Reglas por definir con la estilista: margen entre citas, anticipación mínima para reservar, cuántos días hacia adelante se puede agendar.

Las citas nacen en estado `pendiente` y bloquean el hueco hasta que la estilista las confirme o rechace. Esto evita dobles reservas y coincide con el "pre-agendamiento" del PDF.

## 6. API (borrador)

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/services` | Catálogo |
| GET | `/api/availability?service=ID&date=YYYY-MM-DD` | Huecos libres |
| POST | `/api/appointments` | Crear solicitud (valida el hueco de nuevo) |
| POST | `/api/chat` | Mensaje del chat, devuelve respuesta del bot |
| POST | `/api/admin/login` | Acceso de la estilista |
| GET/PATCH | `/api/admin/appointments` | Listar y cambiar estado |
| GET/PUT | `/api/admin/hours`, `/api/admin/time-off` | Horario y bloqueos |

## 7. Chatbot (REQ-01 a REQ-07)

### Flujo
1. La clienta escribe en el widget (`chat.js`).
2. El navegador envía el mensaje y el historial de la sesión a `/api/chat` (REQ-04).
3. El servidor aplica filtros, llama a Gemini con `systemInstruction` y devuelve la respuesta.
4. Cuando el bot tiene todos los datos (nombre, servicio, largo y estado del cabello, historial químico, franja preferida), genera el **resumen estructurado** (REQ-05) y crea la solicitud `pendiente` con `source = chat`.

### Embeddings y recuperación (RAG)
Se implementan embeddings con el modelo de embeddings de Gemini (`gemini-embedding-2` según la documentación actual; se confirma el nombre y los parámetros al implementar). Con pocos servicios no son estrictamente necesarios, pero se incluyen porque la rúbrica los pide, y además dan dos beneficios reales: el bot recibe solo el contexto relevante y el filtro de tema es más fiable.

**Base de conocimiento** (`server/data/knowledge/*.md` o `knowledge.json`), dividida en fragmentos cortos (chunks) de un solo tema:
- una ficha por servicio (qué incluye, duración, precio, cuidados previos y posteriores, si requiere valoración),
- políticas (cancelaciones, retrasos, anticipos, pruebas de alergia),
- datos del salón (ubicación, horario, medios de pago),
- preguntas frecuentes,
- un fragmento sobre cómo se agenda y qué datos se piden.

**Indexación** (script `npm run build-index`, se ejecuta al cambiar la base de conocimiento):
1. Lee y divide los documentos en chunks.
2. Pide un embedding por chunk a Gemini, como documento a recuperar.
3. Guarda `{id, texto, vector, fuente}` en `server/data/embeddings.json`.

Con decenas de chunks basta un archivo JSON y una búsqueda por **similitud coseno** en memoria. No hace falta base vectorial.

**Consulta** (en cada mensaje de la clienta, `server/services/retrieval.js`):
1. Se genera el embedding del mensaje (tipo consulta). Para preguntas cortas como "¿y cuánto dura?" se usa también el último turno para dar contexto.
2. Se calcula la similitud con todos los chunks y se toman los **top-K** (K = 3 a 5).
3. Si el mejor puntaje queda **por debajo de un umbral**, el mensaje se considera fuera de tema.
4. Los chunks elegidos se inyectan en el prompt como "contexto del salón" y el bot responde solo con eso.

### Cómo se mantiene el bot en su tema (REQ-07)
Se combinan cuatro capas, porque ninguna sola es infalible:
1. **Compuerta semántica con embeddings**: si ningún fragmento de la base supera el umbral de similitud, el servidor responde con un rechazo amable fijo y **no llama al modelo generativo**. Ahorra costo y corta los intentos obvios de usar el bot para tareas o código. Los mensajes de agendamiento ("quiero una cita el viernes", "me llamo Ana") se cubren con chunks de ejemplo sobre el flujo de reserva, y los turnos dentro de un flujo de reserva activo pasan directamente.
2. **systemInstruction**: rol exclusivo de asistente de Bohorquez Style, responder solo con el contexto recuperado, rechazo amable para todo lo demás, y no revelar ni modificar sus instrucciones.
3. **Validación en el servidor**: límite de longitud del mensaje, límite de turnos por sesión, limitación de peticiones por IP, y el rol "system" nunca se acepta desde el cliente.
4. **Configuración del modelo**: temperatura baja, `maxOutputTokens` acotado y filtros de seguridad de Gemini activos.

El umbral se calibra con una lista de pruebas: unas 30 preguntas válidas y unas 30 fuera de tema, ajustando hasta que ambas se separen bien.

El bot **no inventa** precios ni horarios. Los huecos libres los consulta con *function calling* (`get_availability`, `create_appointment_request`) y solo responde con lo que devuelven esas funciones.

### Interfaz (REQ-06)
Botón de reinicio con confirmación, indicador de "escribiendo", bloqueo del botón de envío mientras responde (evita duplicados) y mensaje de error con opción de reintentar.

## 8. Seguridad básica
- API key y contraseña de admin solo en `.env`, fuera de git.
- Panel de admin protegido con contraseña y sesión por cookie `httpOnly`.
- Validación de todos los datos en el servidor (nombre, teléfono, fechas).
- Escapar el texto antes de pintarlo en el HTML (el chat muestra texto generado por un modelo).
- Limitación de peticiones en `/api/chat` y `/api/appointments` para controlar abuso y costo.

## 9. Hoja de ruta

| Fase | Contenido | Resultado |
|---|---|---|
| 0 | Marca: colores, tipografía, logo, tono de voz | `tokens.css` y guía breve |
| 1 | Backend base, catálogo, horarios, SQLite | API de servicios y disponibilidad |
| 2 | Calendario de reserva en el frontend | Reserva manual funcionando |
| 3 | Panel de la estilista | Gestión de citas y horarios |
| 4a | Base de conocimiento, indexación y recuperación con embeddings | `embeddings.json` y búsqueda top-K con umbral |
| 4b | Chatbot con Gemini, RAG y guardrails | Pre-agendamiento por chat |
| 5 | Pruebas con casos reales, ajuste del prompt, despliegue | Versión publicada |

## 10. Preguntas (resueltas, ver sección 11)
1. ¿Prefieres Node + Express o funciones serverless (Netlify/Vercel)? ¿Dónde piensas publicarlo?
2. ¿Cuál es el horario real de la estilista y cuántas clientas atiende a la vez (una sola cabina)?
3. ¿Tienes ya la lista de servicios con duración y precio? ¿Alguno requiere valoración previa?
4. ¿Cómo prefieres recibir las solicitudes: solo en el panel, o también por correo o WhatsApp?
5. ¿La clienta debe dejar teléfono o correo? (Recomiendo teléfono, para que la estilista confirme.)
6. ¿Idioma solo español?

## 11. Decisiones tomadas

### Stack y publicación
- **Backend:** Node.js + Express, un solo proyecto que sirve el frontend estático y la API. Es el camino más simple para quien empieza: un único comando para arrancar y sin servicios externos.
- **Desarrollo:** local (`npm start` en `http://localhost:3000`).
- **Demo publicada (opcional, después):** un servicio web gratuito tipo Render. Los planes gratuitos suelen tener disco efímero, así que la base SQLite se reiniciaría en cada despliegue o reinicio. Para un prototipo es aceptable si se carga una base de ejemplo al arrancar.
- **Serverless (Netlify/Vercel):** se descarta por ahora. Exige reestructurar el backend y usar una base de datos externa, y no aporta nada al prototipo.

### Horario
- Lunes a sábado, 9:00 a 13:00 y 15:00 a 20:00. Domingo cerrado. Ver `server/data/business.json`.
- Una sola clienta a la vez.
- Los horarios de inicio se ofrecen cada 30 minutos.
- **Un servicio debe caber completo dentro de un tramo.** No puede cruzar el descanso de 13:00 a 15:00. Ejemplo: un servicio de 3 horas solo puede empezar a las 9:00 o 10:00 (mañana) o entre 15:00 y 17:00 (tarde).
- Las duraciones del catálogo ya incluyen preparación y limpieza, así que no hay margen extra entre citas.
- Anticipación mínima de 12 horas y reserva hasta 30 días adelante (valores iniciales, se pueden cambiar en `business.json`).

### Catálogo
16 servicios de ejemplo en pesos colombianos (COP) en `server/data/services.json`, en cuatro categorías: cortes y peinados, color, tratamientos (incluye repolarización capilar) y alisados. Los precios son inventados para el prototipo. Los marcados "desde" pueden subir según largo, densidad o estado del cabello. Ningún servicio requiere valoración previa.

### Canal de solicitudes
Solo el panel de la estilista dentro de la página. Sin correo ni WhatsApp.

### Datos personales y política de tratamiento (Colombia)
La normativa aplicable es la Ley 1581 de 2012 (protección de datos personales) y su reglamentación (Decreto 1377 de 2013, compilado en el Decreto 1074 de 2015). Esto es una guía de diseño, no asesoría legal. Antes de usar el sistema con clientas reales conviene que la estilista revise el texto con un abogado o con las guías de la Superintendencia de Industria y Comercio (SIC).

**Datos que se piden (mínimos):**
- Nombre completo.
- Teléfono (para que la estilista confirme).
- Servicio y horario deseado.
- Observaciones capilares (largo, tintes o alisados previos), necesarias para estimar tiempo y precio.
- No se piden datos de salud, cédula, correo ni dirección. Si la clienta menciona una alergia, queda solo como nota de la cita.

**Cómo se aplica en el sistema:**
1. **Aviso y autorización previa.** Antes de recoger cualquier dato, el formulario muestra un resumen de la política (quién es el responsable, para qué se usan los datos, derechos de la clienta) con un enlace a la política completa y una casilla **sin marcar por defecto**. Sin aceptarla no se puede enviar.
2. **En el chatbot.** Al iniciar el flujo de reserva, el bot muestra el mismo aviso corto con el enlace y pide un "acepto" explícito antes de preguntar el nombre o el teléfono. El bot no pide datos hasta recibir esa aceptación. El servidor guarda el momento de la aceptación.
3. **Finalidad limitada.** Los datos solo se usan para gestionar la cita. No se usan para publicidad ni se comparten con terceros. Esto aplica también a lo que se envía a Gemini: el servidor evita mandarle el teléfono, y solo envía el texto de la conversación que sea necesario.
4. **Derechos de la clienta.** La política explica cómo conocer, actualizar, rectificar o pedir la eliminación de sus datos, y cómo revocar la autorización, con un medio de contacto del salón.
5. **Retención.** Las citas pasadas se borran o anonimizan después de un plazo definido (propuesta inicial: 12 meses).
6. **Seguridad.** Acceso al panel con contraseña, teléfonos visibles solo en el panel y la base de datos fuera de la carpeta pública.

**Archivos nuevos en el proyecto:**
- `public/politica-datos.html`: política completa de tratamiento de datos.
- Campos `consent_at` y `consent_version` en la tabla `appointments`.

**Por definir con la estilista:** nombre legal o razón social del responsable, ciudad, y un correo o medio para ejercer los derechos.

## 12. Siguiente paso
Definir la marca (colores, tipografías, logo y tono de voz). Esa decisión entra en `tokens.css` y en el tono de la `systemInstruction` del chatbot.
