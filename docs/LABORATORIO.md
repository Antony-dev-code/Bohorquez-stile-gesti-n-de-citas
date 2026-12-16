# Laboratorio de embeddings

Módulo aparte del sitio, en `http://localhost:3000/laboratorio` (enlace en el pie de la portada). Es una base de datos vectorial de referencia que vive en el navegador: no usa el servidor ni la API de Gemini.

## Qué hace

1. **Guardar un texto.** El formulario "Guardar un texto" tokeniza el texto, lo convierte en un vector y lo guarda en `localStorage` (clave `bohorquez_vectores_v1`).
2. **Buscar coincidencias.** La consulta se vectoriza igual y se compara con cada vector guardado con la similitud coseno. Se muestran hasta 5 resultados con su porcentaje, las palabras en común y el cálculo paso a paso.
3. **Ver la base.** Cada texto con su vector (dimensiones, palabras activas y vector completo), el vocabulario y los contadores (textos, dimensiones, espacio usado).
4. **Importar catálogo.** Un botón agrega los 16 servicios del salón (nombre, descripción y categoría) para tener datos reales con un clic.

## Cómo se calcula

```
similitud(A, B) = (A · B) / (‖A‖ × ‖B‖)
A · B = a₁·b₁ + a₂·b₂ + …      ‖A‖ = √(a₁² + a₂² + …)
```

El vector es una "bolsa de palabras": cada dimensión es una palabra del vocabulario y el valor es cuántas veces aparece. Ejemplo: la consulta "hidratación del cabello" contra "Hidratación capilar para cabello seco" comparte 2 palabras: `2 ÷ (√2 × 2) = 0,707` → **70,7 %**.

Las palabras de la consulta que no están en la base cuentan en la longitud de la consulta, así que bajan el porcentaje (comportamiento del ejemplo de referencia).

## Archivos

| Archivo | Papel |
|---|---|
| `public/js/vector-db.js` | Lógica pura (sin DOM): tokenizador, embedding, coseno, y la clase `VectorStore` con la persistencia. |
| `public/js/vector-lab.js` | Interfaz: formularios, resultados, lista y diálogo de confirmación. |
| `public/laboratorio.html`, `public/css/lab.css` | Página y estilos con la identidad de la marca. |

## Diferencias respecto al ejemplo de referencia

- **Los vectores se guardan.** El ejemplo solo guardaba los textos y recalculaba los vectores en cada vista. Aquí se guardan junto con el vocabulario. Cuando un texto nuevo trae palabras nuevas, el vocabulario crece al final y a los vectores anteriores se les agregan ceros (una palabra que no aparecía vale 0), así que no hay que recalcularlos. Al quitar un texto sí se recalcula todo, para que el vocabulario no conserve palabras que ya nadie usa.
- **Texto seguro.** Todo se pinta con `textContent`; el ejemplo usaba `innerHTML`, que ejecutaría HTML escrito por quien use la página.
- **Validaciones.** Rechaza textos vacíos, solo de palabras vacías, duplicados (aunque cambien tildes o mayúsculas), de más de 500 caracteres o cuando la base ya tiene 200 textos.
- **Signos.** "corte/peinado" se separa en dos palabras en lugar de pegarse en una.
- **Palabras vacías.** Se agregaron unas pocas más a la lista original (al, lo, mi, tu, como, pero…).
- **Datos dañados.** Si lo guardado no se puede leer, la página abre vacía, avisa y deja una copia en `bohorquez_vectores_v1_descartado`. Si solo los vectores no cuadran con el vocabulario, se recalculan desde los textos.
- **Almacenamiento lleno.** Si `localStorage` no deja guardar, se avisa y no se cambia nada.
- **Otra pestaña.** Si cambias los datos en otra pestaña, esta se actualiza sola.

## Limitaciones

- Solo detecta palabras iguales. "Tinte" y "color" son palabras distintas y no se reconocen como parecidas; el chatbot usa los embeddings de Gemini para eso.
- Los datos quedan en el navegador y en el origen exacto donde se guardaron (`localhost:3000` y `127.0.0.1:3000` no comparten datos). Otro equipo o navegador empieza vacío.
- `localStorage` permite unos 5 MB. Con el catálogo completo (16 textos, 126 dimensiones) la base ocupa unos 21 KB.
- No hay conexión con el backend: lo que se guarda aquí no llega al chatbot.
