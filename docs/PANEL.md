# Panel de la estilista

Se entra en `http://localhost:3000/admin` (hay un enlace "Acceso estilista" en el pie de la portada). La contraseña es el valor de `ADMIN_PASSWORD` en `.env`. Para cambiarla, edita ese valor y reinicia el servidor.

## Qué permite

| Pestaña | Contenido |
|---|---|
| Por confirmar | Solicitudes pendientes, de la más cercana a la más lejana. Las de fecha pasada se marcan "Vencida". Botones **Confirmar** y **Rechazar**. |
| Próximas | Citas confirmadas de hoy en adelante. Botón **Cancelar cita**. |
| Historial | Citas pasadas, rechazadas y canceladas, de la más reciente a la más antigua. Solo lectura. |

Cada tarjeta muestra clienta, celular (toca el número para llamar), servicio, precio, horario, observaciones del cabello y si la solicitud llegó por la web o por el chat. La lista se actualiza sola cada minuto.

Rechazar y cancelar piden confirmación. Al rechazar o cancelar, el horario queda libre de inmediato para otras clientas. Los estados finales (rechazada, cancelada) no se pueden reactivar.

## Horario y bloqueos

Se abre desde `#horario` en el panel ("Horario y bloqueos").

**Horario semanal.** Para cada día se activa o se apaga el interruptor y se definen hasta 3 franjas (por ejemplo, mañana y tarde con una pausa de almuerzo en medio). Las horas van de 30 en 30 minutos, entre las 5:00 a. m. y las 11:30 p. m. "Copiar a los demás días abiertos" repite un día en el resto. Guardar y Descartar solo se habilitan si hay cambios, y los errores (franjas que se cruzan, cierre antes de la apertura) se marcan en el día afectado.

Cada servicio debe caber completo dentro de una franja: una pausa entre dos franjas nunca se cruza, y las clientas solo ven horarios dentro de lo que se defina aquí.

**Bloqueos.** Sirven para vacaciones, citas personales o días libres. Se elige "Desde" y, si son varios días, "Hasta" (máximo 60 días seguidos, hasta un año hacia adelante). Pueden ser de todo el día o de un rango de horas, con un motivo opcional que solo ve la dueña. Los días seguidos con el mismo motivo se muestran como un solo renglón y se quitan juntos.

**Qué se actualiza al guardar el horario.** Todo a la vez: el calendario de reservas, el formulario, la portada, el resumen mensual de disponibilidad y el asistente de chat (que cita el horario vigente). Del asistente solo se vuelve a indexar el fragmento del horario.

**Citas que ya existen.** Si un cambio de horario o un bloqueo deja fuera citas pendientes o confirmadas, el panel muestra la lista y pide confirmación ("Guardar de todos modos" / "Bloquear de todos modos"). Esas citas **no se cancelan solas**: hay que avisarles a las clientas y cancelarlas desde la pestaña Próximas.

El horario inicial sale de `server/data/business.json`; una vez guardado desde el panel manda el valor de la base de datos. Las reglas de reserva (anticipación mínima de 12 horas, 30 días hacia adelante, inicios cada 30 minutos) siguen en ese archivo.

## Seguridad

- Contraseña comparada en tiempo constante. Máximo 5 intentos fallidos cada 15 minutos por dirección IP; pasado el límite, ni la contraseña correcta entra hasta que termine la espera.
- Sesión de 8 horas con una cookie aleatoria `httpOnly`, `SameSite=Strict`, limitada a `/api/admin` y con `Secure` cuando el sitio va por HTTPS. El servidor guarda solo su hash.
- Las acciones que modifican datos exigen que la petición venga de este mismo sitio y sea JSON (defensa contra CSRF).
- Las respuestas del panel no se guardan en caché y la página lleva `noindex`.
- El texto de las clientas se muestra siempre como texto, nunca como HTML.

## Limitaciones

- Las sesiones están en memoria: al reiniciar el servidor hay que volver a entrar.
- Hay una sola contraseña y una sola cuenta, sin recuperación de contraseña.
- Las reglas de reserva (anticipación, días hacia adelante, intervalo de inicios) todavía se cambian en `server/data/business.json` y requieren reiniciar el servidor.
- Los bloqueos son de una sola persona: no hay varias estilistas ni varios puestos.
- Antes de publicar en internet hay que servir el sitio por HTTPS y cambiar la contraseña por una larga y única.
