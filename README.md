# Bohórquez Style

Sitio web para un salón de belleza pequeño: reserva de citas con calendario, asistente virtual con Gemini y panel para la estilista. Proyecto personal en desarrollo (prototipo).

## Qué incluye

- **Sitio público:** portada con carrusel del salón, catálogo de 16 servicios en pesos colombianos y horario.
- **Reserva con calendario** (`/reservar`): la clienta elige servicio, día y hora libres según la disponibilidad de la estilista. Cada servicio ocupa su duración completa y nunca cruza una pausa del horario.
- **Asistente virtual** (widget en todas las páginas): responde sobre servicios, precios y cuidados, y deja lista una solicitud de cita. Usa embeddings de Gemini para recuperar solo el contexto relevante y rechazar lo que no es del salón. Detalles en [`docs/CHATBOT.md`](docs/CHATBOT.md).
- **Panel de la estilista** (`/admin`): login con contraseña, confirmar o rechazar solicitudes, editar el horario semanal y bloquear fechas. Ver [`docs/PANEL.md`](docs/PANEL.md).
- **Laboratorio de embeddings** (`/laboratorio`): base de datos vectorial de referencia que vive en el navegador y mide coincidencias con la similitud coseno. Ver [`docs/LABORATORIO.md`](docs/LABORATORIO.md).
- **Datos personales:** autorización previa y política de tratamiento de datos (Ley 1581 de 2012, Colombia). El celular no se envía a la inteligencia artificial.

## Tecnología

HTML, CSS y JavaScript sin frameworks en el frontend. Backend en Node.js con Express y SQLite (módulo `node:sqlite` incluido en Node). Gemini (`gemini-embedding-2` y modelos Flash) por su API REST, sin SDK.

## Requisitos

- Node.js **22.13 o superior**.
- Una clave de la API de Gemini ([Google AI Studio](https://aistudio.google.com/)) para el asistente. Sin ella el resto del sitio funciona.

## Puesta en marcha

```bash
npm install
cp .env.example .env      # en Windows (PowerShell): Copy-Item .env.example .env
# Edita .env: GEMINI_API_KEY y ADMIN_PASSWORD
npm start
```

Abre <http://localhost:3000>. Al arrancar por primera vez, el servidor crea la base de datos (`server/data/salon.db`) y genera el índice de embeddings del asistente (unas 50 llamadas a la API, una sola vez).

| Comando | Qué hace |
|---|---|
| `npm start` | Inicia el servidor. |
| `npm run dev` | Inicia el servidor y lo reinicia al cambiar el código. |
| `npm run build-index` | Regenera el índice de embeddings del asistente. |
| `npm run calibrate` | Mide la compuerta semántica del asistente y escribe `docs/CALIBRACION.md`. |

> En PowerShell, si `npm` falla por la política de ejecución de scripts, usa `npm.cmd` o ejecuta una vez `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

## Estructura

```
public/            Frontend estático (páginas, CSS, JS, imágenes)
server/
  routes/          Rutas de la API (servicios, disponibilidad, citas, chat, panel)
  services/        Lógica: disponibilidad, reservas, chat, embeddings, horario, login
  data/            Catálogo (services.json), datos del negocio, base de conocimiento del asistente
  prompts/         Instrucción del sistema del asistente
scripts/           Utilidades: índice de embeddings, calibración, optimización de imágenes
docs/              Plan, marca, asistente, panel y laboratorio
```

## Configuración

- **Servicios, precios y duraciones:** `server/data/services.json`.
- **Datos del negocio y reglas de reserva** (zona horaria, anticipación mínima, días hacia adelante, datos legales): `server/data/business.json`. Los datos legales son genéricos de demostración.
- **Horario semanal y bloqueos:** se editan desde el panel (`/admin#horario`).
- **Conocimiento del asistente:** `server/data/knowledge/*.md`. Los textos de políticas, pagos y cuidados son de ejemplo y deben revisarse antes de usarse con clientas reales.

## Seguridad y datos

- `.env` (clave de Gemini y contraseña del panel) y la base de datos **no se suben al repositorio**.
- El panel limita los intentos de acceso, usa cookie `httpOnly` y exige origen y formato JSON en las acciones que modifican datos.
- Antes de publicar en internet: servir por HTTPS, usar una contraseña larga y única, y reemplazar los datos legales de demostración.

## Limitaciones conocidas

- El plan gratuito de Gemini limita cada modelo a unas 20 solicitudes de generación por día; para uso real hay que activar facturación.
- Las sesiones del chat y del panel están en memoria: se pierden al reiniciar el servidor.
- El asistente no cambia ni cancela citas ya solicitadas.
- Las imágenes del salón son ilustrativas.

## Imágenes

Las versiones web están en `public/img`. Los originales pesados (unos 25 MB) no se incluyen en el repositorio; `scripts/optimize-images.ps1` genera las versiones web desde una carpeta `assets-originales/`.
