# Marca: Bohórquez Style (resumen para desarrollo)

Fuente: manual de identidad de marca. Los valores técnicos están en `public/css/tokens.css`.

## Escritura del nombre
En textos visibles para la clienta se escribe **Bohórquez Style** (con tilde). En archivos, carpetas y código se usa sin tilde.

## Personalidad y tono
- Arquetipo: la creadora cercana (maestría técnica con calidez humana).
- Tono: alegre, cercano, espontáneo y empático, siempre profesional. Se habla de tú.
- El mismo tono va en la `systemInstruction` del chatbot (`server/prompts/system.md`).

## Colores
| Rol | Nombre | HEX | Uso |
|---|---|---|---|
| Primario | Ciruela profundo | `#3B1842` | Cabecera, botones principales, secciones destacadas |
| Secundario | Lavanda suave | `#E6D7EA` | Tarjetas de servicios, fondos de contraste |
| Acento | Dorado champán | `#D4B483` | Bordes finos, íconos, detalles |
| Fondo | Crema marfil | `#FAF7F2` | Fondo general |
| Texto | Carbón cálido | `#2A222B` | Párrafos |

Regla de contraste: el dorado sobre marfil tiene poco contraste. Solo se usa como borde o adorno ahí, nunca como texto. Sobre ciruela sí se puede usar como texto.

## Tipografía (Google Fonts)
- Títulos H1 y H2: Cormorant Garamond, SemiBold o Bold.
- Subtítulos, botones y llamadas a la acción: Montserrat, Medium o SemiBold, mayúsculas con ligero espaciado.
- Párrafos: Plus Jakarta Sans (se elige esta sobre Lato), Regular, 16 a 18 px.

## Aplicaciones
- Botón principal: fondo `#3B1842`, texto `#FAF7F2`, borde fino `#D4B483`.
- Favicon: monograma BS dentro del círculo ciruela.
- Fotografía: luz natural cálida, sonrisas espontáneas, cabello en movimiento.

## Archivos de logo (carpeta `public/img/`)
| Archivo | Qué es | Uso |
|---|---|---|
| `logo.jpg` | Logo completo: mariposa rosa perlada, texto "Bohórquez Style", círculo ciruela | Imagen para compartir, favicon (recortado) |
| `logo-mariposa-perla.png` | Mariposa rosa perlada, sin texto | Fondos oscuros (ciruela) |
| `logo-mariposa-dorada.png` | Mariposa dorada de línea fina, con B y S en lavanda | Fondos claros (marfil), cabecera |
| `salon-1.jpg`, `salon-2.jpg`, `salon-3.jpg` | Fotos del salón (puestos con espejos, recepción) | Carrusel de la portada |

Los originales pesados (2 a 9 MB) están en `assets-originales/`, fuera de `public/`. Las versiones web (de 140 a 500 KB) se generan con `scripts/optimize-images.ps1`. Si cambias un original, vuelve a ejecutar el script.

Las mariposas son PNG de 1024 px con fondo transparente (verificado), no SVG. Si más adelante consigues los vectores, se reemplazan con el mismo nombre.

Nota: al organizar los archivos, los nombres de las dos mariposas estaban cambiados. Ya corregido: `logo-mariposa-dorada.png` es la de línea dorada fina con B y S en lavanda, y `logo-mariposa-perla.png` es la rosa perlada cromada. La dorada se usa en la cabecera y la portada sobre ciruela, donde mejor contrasta. Sobre fondos claros se pone dentro de un círculo ciruela, porque el dorado claro sobre blanco casi no se ve.

## Carrusel del salón
- Tres fotos en formato 16:9, en la portada, bajo el título principal.
- Cambio automático cada 6 segundos, con pausa al pasar el mouse o enfocar con el teclado.
- Flechas anterior y siguiente, puntos indicadores y deslizamiento con el dedo en celular.
- Respeta `prefers-reduced-motion`: sin cambio automático ni transiciones para quien lo pida.
- Texto alternativo por foto, para lectores de pantalla:
  1. "Puestos de trabajo con espejos arqueados dorados y sillones color ciruela, junto a grandes ventanales."
  2. "Vista general del salón con recepción, sala de espera y puestos de estilismo."
  3. "Recepción y sala de espera con sofá ciruela y el logo de Bohórquez Style en la pared."
- Solo la primera foto carga de inmediato. Las otras cargan diferido (`loading="lazy"`).

## Pendientes de marca
- Generar de ahí el favicon (`favicon.ico` y `favicon-32.png`) y una versión sin fondo del monograma para la cabecera.
- Conseguir fotos reales del salón. Mientras tanto, la web usa bloques de color y el logo.
