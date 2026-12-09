# Estándar de guías — v2

Fuente de verdad: `assets/guide-template.html`. Este documento explica *por qué* es
así y qué hacer en los casos que el template no muestra. Si algo acá contradice al
template, gana el template (y hay que corregir este archivo).

## Índice

1. Anatomía de la página
2. Bloques STD (lo que no se edita a mano)
3. Tokens
4. Secciones: ids, numeración, contenido
5. Componentes
6. Widgets interactivos (CSS/JS propio)
7. Registro en el sitio (vite + home)
8. Chrome del simulador de Tomasulo
9. Migrar una página existente
10. Cambiar el estándar

---

## 1. Anatomía de la página

```
<head>  title "<Tema corto> | Computer Architecture Lab", meta description,
        script de tema (tw-theme) ANTES del <style>, <style> con:
          STD:TOKENS → STD:SHELL → STD:COMPONENTS → PAGE:TOKENS → PAGE
<body>  a.skip-link
        header.site   .site-top(a.backlink "← Inicio" + #theme-toggle)
                      p.kicker "Arquitectura de Computadoras — <unidad/tema>"
                      h1, p.lede, [div.hero opcional]
        div.shell     nav.side#sidenav  (div.brand + ol > li.grp > p.grp-title + a…)
                      main#main         section.block#s-* …,
                                        footer.pagefoot (dentro de main)
        <script> STD:SCRIPT </script>
        <script> PAGE:SCRIPT </script>
```

Por qué un nav lateral y una sola página larga: los temas crecen (la guía de caché
ya tiene 14 secciones) y con pestañas no se puede buscar con Ctrl+F, ni enlazar una
sección desde el home, ni leer de corrido. En celular el nav queda arriba del contenido.
`STD:SCRIPT` agrega una flecha al ras del borde superior del panel, pegada al borde derecho del índice
cuando está abierto y al borde izquierdo de la pantalla cuando está cerrado.
En celular abre un panel lateral sobre el contenido, que se cierra al elegir un tema o pulsar Escape.
Al ocultarlo, el contenido ocupa la columna libre. La preferencia (`tw-topics`) se
comparte entre guías; sin JavaScript el índice sigue visible.

## 2. Bloques STD

Los bloques entre `/* ==== STD:X vN ==== */` y `/* ==== /STD:X ==== */` son copias
exactas del template. `check_guide.py check` los compara y `check_guide.py sync`
los reescribe. Así, mejorar el estándar = editar el template + `sync` en cada página.

- **No editar un bloque STD dentro de una página.** Si una página necesita algo
  distinto, va en `PAGE` (con un selector más específico, bajo la clase de su sección).
- Si hace falta algo que *todas* las páginas deberían tener, va al template (ver §10).

## 3. Tokens

Base (en STD:TOKENS, claro en `:root`, oscuro en `html[data-theme='dark']`):

| Token | Uso |
| --- | --- |
| `--font-sans`, `--font-serif`, `--font-mono` | texto (IBM Plex Sans), títulos (Source Serif 4), código y números (IBM Plex Mono) |
| `--radius` | radio único de bordes (4px); no usar radios mayores ni píldoras |
| `--bg` (`--bg-grad` queda como alias plano) | fondo de la página |
| `--bg-panel`, `--bg-panel-2` | superficies (tarjetas, widgets) y superficie secundaria (hover, fondos suaves) |
| `--line`, `--line-soft`, `--line-strong` | filetes y bordes; `--line-strong` para campos y botones secundarios |
| `--text`, `--muted` | texto principal y secundario |
| `--accent`, `--accent-ink`, `--accent-soft`, `--focus` | *chrome*: links, foco, activo en nav, botón primario; `--accent-soft` para fondos de resalte |
| `--highlight` | numeración de secciones |
| `--ok`/`--ok-soft`, `--err`/`--err-soft`, `--warn`/`--warn-soft` | estados: acierto/fallo/advertencia |
| `--shadow`, `--shadow-sm` | valen `none`: el estándar no usa sombras; se conservan por compatibilidad |

Las tipografías se alojan en `web/fonts/` (woff2, subconjunto latino) y se declaran con
`@font-face` en `STD:SHELL` con rutas relativas (`fonts/…`): funcionan abriendo el HTML
sin servidor y Vite las empaqueta en `dist/assets/`. Las licencias OFL están en
`web/public/licenses/`. Nada de fuentes externas.

Criterio visual: el color se reserva para la semántica (estados, actor/observador,
categorías de un diagrama). La estructura se marca con filetes, espacio y tipografía,
no con cajas de color, degradados, sombras ni emojis (los íconos son SVG de trazo).

Semánticos de la página (en `PAGE:TOKENS`, siempre con par claro + oscuro): nombres por
significado (`--taken`, `--tag`, `--page`…), no por color. `cache.html` usa
`--amber/--teal/--violet/--rust` por herencia; está permitido pero no es el modelo.

Regla dura: **ningún color literal fuera de los bloques de tokens**, ni en CSS ni
en `style=""` ni generado desde JS. Un hex suelto se ve bien en un tema y mal en el
otro, y el toggle no lo cambia. El checker lo avisa en CSS y `style=""` (no analiza JS).

Excepción aceptada: paletas categóricas generadas desde JS cuyo texto usa un token de
tinta fijo, que se leen igual en los dos temas. Ejemplo: `PALETTE` en `cache.html`
(bloques de memoria de colores con `--blk-ink`). Una paleta nueva de este tipo hay que
revisarla en claro y oscuro.

## 4. Secciones

- `id="s-<slug>"`, slug corto en minúsculas y sin tildes (`s-nway`, `s-virtual`).
  Sub-anclas dentro de una sección: `h3 id="s-<slug>-<sub>"`.
- `<h2><span class="num">N</span> Título</h2>`. El número hereda el tamaño del título, tanto en la guía como en el índice. `N` es:
  - el número del programa de la materia si existe (`5.3`, `5.12–5.14`);
  - si no, un ordinal simple (`1`, `2`, …);
  - `↳` para un simulador que cuelga de la sección anterior.
- `p.sub` inmediatamente debajo: una oración con la pregunta que responde la sección.
- Orden interno sugerido: teoría (tarjetas / panel) → regla o fórmula → widget →
  interpretación del resultado. Una sección sin widget está bien; un widget sin explicación no.
- Cada sección de nivel superior va en el nav, y el nav se agrupa en `li.grp`
  con `p.grp-title` (3–6 grupos). Las sub-anclas pueden ir en el nav con `↳ `.

## 5. Componentes (STD:COMPONENTS)

| Clase | Para qué |
| --- | --- |
| `div.concept > h3 + div.body` | teoría siempre visible, con título propio. No usar desplegables para contenido importante: `details` queda solo para calculadoras independientes (`details.card open`, para que se puedan ocultar), historiales, datos crudos de un gráfico, soluciones que no hay que ver antes de intentar y trazas largas (`details.card` sigue disponible para esos casos) |
| `div.panel` | caja fija para texto + diagrama que no conviene esconder |
| `div.table-scroll > table.cmp` | tablas comparativas (`td.hi` resalta una celda). El encabezado (`thead`) y el pie (`tfoot`) llevan un borde destacado en todo su ancho; en el cuerpo, los rótulos de fila (`th`) comparten el separador de las celdas de datos (`td`). |
| `div.formula` | fórmula en composición matemática (serif): una ecuación por `span.eq`; variables de una letra en `<var>` (itálica) y nombres largos en redonda; fracciones con `span.frac > span + span`; raíz con `√<span class="rad">…</span>`; símbolos explicados en `span.where`. Nunca encadenar ecuaciones con «·» en una línea |
| `div.formula.code` | expresión de código o de hardware (monoespaciada, respeta espacios) |
| `div.note.info` | aclaración. Se enuncia el contenido correcto, con la fuente si hace falta (Hennessy y Patterson); no se describen los errores del apunte |
| `div.note` / `div.note.info` | advertencia / aclaración al margen |
| `div.pill-row > span.pill` | etiquetas cortas (`<b>` para el valor) |
| `div.sim` | contenedor de todo widget: `.cfg` (grilla de `label`+`select`), `.actions` (botones), `.msg[.ok/.err]` (estado, con `aria-live`) |
| `div.sim.framed` | simulador con la anatomía estándar (§5.1): `.sim-head`, `.sim-bar`, `.sim-stage`, `.sim-status`, `.sim-readout`, `.sim-foot` |
| `button.btn`, `button.btn.ghost`, `.ghost.sel` | primario, secundario, seleccionado |
| `div.stat-row > div.stat[.ok/.err] > .n + .l` | contadores (aciertos, fallos…) |

Antes de inventar una clase nueva, revisar si una de estas alcanza. Si un patrón
nuevo aparece en dos páginas, es candidato a componente (§10).

**Presentación de ecuaciones.** En una guía nueva o al revisar una guía completa, el
patrón de `PAGE` y `PAGE:SCRIPT` del template centra cada ecuación matemática y la
numera al margen derecho desde (1) en cada sección. Las expresiones de código,
las leyendas y las celdas de una tabla no son ecuaciones numeradas. Un subíndice
se distingue por su tamaño sin alterar la altura del renglón. Las figuras de ejemplo
aprovechan el ancho de lectura y conservan sus rótulos en pantallas pequeñas.

La definición general va en `.formula`; las condiciones del modelo, los símbolos y
las unidades se explican al introducirlos. La sustitución numérica se presenta
debajo, como ejemplo. Cada paso de una deducción aporta una operación o una
conclusión; cambiar el orden de los factores no requiere otra línea.
Cuando un paso depende de otro, se usa un `id` descriptivo en `span.eq` y una
referencia como `De <a class="eq-ref" href="#cpi-ponderado">(2)</a> se deduce…`.
Para una cita entre secciones se nombra también la sección de origen.
El número del enlace coincide con el de la ecuación incluso sin JavaScript;
la vista previa reutiliza su marcado (fracciones y subíndices incluidos) y no
desplaza la página. Se verifica con puntero, foco, toque y Escape.

### 5.1 Anatomía de simulador (`.sim.framed`)

Todo simulador nuevo, y cada uno que se migre, usa la misma estructura, en este orden.
Las piezas marcadas como opcionales se omiten si no aplican; el orden no cambia.

| Pieza | Marcado | Contenido |
| --- | --- | --- |
| Encabezado | `div.sim-head` | `p.sim-kicker` («Simulador · N»), `h4` con el título (referido por `aria-labelledby` del `.sim`) y, a la derecha, `.actions` con acciones globales (Reiniciar, tema propio si lo hubiera) |
| Barra (opcional) | `div.sim-bar` | configuración: `span.lbl` + `div.sim-seg` (control segmentado de botones con `aria-pressed`), `select` o campos; `ol.sim-trace` para la traza de pasos (`li.done`, `li.next`, `span.r.ok/.err` con «A»/«F») |
| Escenario | `div.sim-stage` (`.two` = dos columnas) | la visualización y una tabla de referencia `table.cmp`; resaltar la fila aplicada con `tr.is-hit`, `is-miss`, `is-active` (actor) o `is-remote` (observador) |
| Estado | `div.sim-status[role=status][aria-live=polite]` | `span.sim-badge[.ok/.err/.warn/.info]` con el nombre del evento («Acierto», «T2», «Fallo por conflicto») y un `p` con la explicación causal de lo que acaba de pasar |
| Lecturas (opcional) | `dl.sim-readout > div[.ok/.err] > dt + dd` | contadores tabulares |
| Pie | `div.sim-foot` | `span.step` («Paso k de n») y `.actions` con **un solo** `button.btn` primario (avanzar) y secundarios `btn ghost` (Anterior, Ejecutar todo) |

Reglas:
- Un único botón primario por simulador, en el pie. Todo lo demás es `ghost` o `sim-seg`.
- El color se usa solo para semántica: acierto/fallo (`--ok`/`--err`), actor/observador
  (`--accent`/`--warn`), categorías propias del diagrama (tokens de `PAGE:TOKENS`).
  Nada de fondos de color para separar zonas: eso lo hacen los filetes de la anatomía.
- Sin cajas dentro de cajas: dentro del escenario no se anidan `.panel` ni `.sim`.
- La explicación del estado dice qué pasó y por qué, no solo el resultado.
- Botones deshabilitados con el atributo `disabled` cuando no hay nada que hacer
  (fin de la secuencia, paso 0).

`.sim` sin `.framed` (con `.cfg`, `.actions`, `.msg`) sigue siendo válido para widgets
chicos, como una calculadora de una sola fórmula, y para los simuladores aún no migrados.

Al migrar un simulador existente no hace falta reescribir su JS:
- Un `.cfg` puede ir tal cual dentro de `.sim-bar`.
- Los botones `.btn.ghost` de una secuencia pueden ir dentro de `.sim-seg`; la clase `.sel`
  que pone el JS se ve igual que `aria-pressed="true"`.
- El `p.msg` del widget va dentro de `.sim-status` y pierde la caja. Si el JS empieza el
  texto con `<strong>Acierto.</strong>` o `<strong>Fallo.</strong>` y pone `.ok`/`.err`, ese
  primer `strong` se muestra como rótulo. Si el texto no nombra el evento, se puede poner
  el rótulo con `data-ok="…"` / `data-err="…"` en el `p.msg`.
- Un `.sim-status` con el `.msg` vacío no se muestra.
- Si hay una nota fija después del estado (por ejemplo, un `details` con el resultado
  esperado), va en otro `.sim-stage` al final.

## 6. Widgets interactivos

- CSS en `PAGE`, todo bajo la clase de la sección: `<section class="block vm" …>` →
  `.vm .vm-bar{…}`. Así no choca con nada (en `cache.html` ya pasó con `.blk`, `.card`, `.row`).
- Ids con prefijo de la sección (`vm-step`, `vm-msg`).
- JS en `PAGE:SCRIPT`, un IIFE por widget, `addEventListener` (no `onclick` inline,
  no globales). Página vieja con `onclick`: se tolera (aviso) y no se reescribe salvo
  que se pida.
- Respetar `prefers-reduced-motion` en animaciones.
- El widget tiene que funcionar a 390 px de ancho sin scroll horizontal de la página
  (si una tabla o diagrama es ancho, envolverlo en `.table-scroll` o `overflow-x:auto`).

## 7. Registro en el sitio

Una página nueva no existe hasta que:

1. está en `rollupOptions.input` de `web/vite.config.ts` (si no, Vite no la copia a
   `dist/` y no se despliega — falla silenciosa);
2. tiene su entrada en `web/index.html`: una guía de unidad es un `li.unit#p-<clave>`
   dentro de `ol.units`, en orden de unidad; lo demás va en «Práctica y examen»
   (`.practice > article#p-<clave>`). La entrada de unidad tiene un enlace principal
   `a.unit-main` que apunta a la página y contiene `span.unit-n` (número de dos cifras),
   `span.unit-tag`, `h3` (referido por `aria-labelledby`) y `span.unit-desc`; debajo, un
   `details.unit-toc` («N secciones») con **un link por cada sección de nivel superior**
   (`<li><a href="pagina.html#s-x"><span class="n">N</span><span>Título</span></a></li>`);
3. el README (tabla de páginas + árbol de `web/`) y el `CLAUDE.md` del repo la mencionan.

Una sección nueva dentro de una guía existente: nav lateral + link en la tarjeta del
home.

## 8. Chrome del simulador de Tomasulo

`tomasulo.html` es una app de Vite (`src/main.ts`, `src/style.css`): el estándar le
aplica **solo al chrome** — mismo header (`.site-top` con backlink y toggle,
`kicker`, `h1`, `lede`), `<title>` con el sufijo y footer con link al home. El cuerpo
(controles, canvas, tablas) queda como está. Sus estilos viven en `src/style.css` con
nombres propios (`--ink`, `--border`, `--panel`); no se sincroniza con bloques STD.
**No tocar `src/engine/`** — el test de fidelidad tiene que seguir 7/7.

## 9. Migrar una página existente

Objetivo: que el checker quede sin errores sin perder contenido ni romper widgets.

1. Leer la página entera y hacer un inventario: secciones, widgets, ids que usa el JS,
   clases que genera el JS (`className`, `innerHTML` con `class="…"`), tokens propios.
2. Tokens: pasar los base a los nombres estándar (p. ej. `--panel` → `--bg-panel`,
   `--panel-2` → `--bg-panel-2`); los semánticos van a `PAGE:TOKENS`. Borrar los que
   el layout nuevo ya no usa.
3. Reemplazar head/header/nav/footer y los bloques de CSS/JS base por los del template.
4. Contenido: cada vista/pestaña/bloque pasa a `section.block#s-*` con `h2 > .num` y
   `p.sub`. Si el texto habla de la navegación vieja ("andá a la pestaña 1"), reescribirlo.
5. Componentes: mapear cajas, botones, notas y stats a las clases de §5
   (ej. `div.card` → `div.panel`, `button.action` → `button.btn.ghost`,
   `.note.blue` → `.note.info`). Lo que sea propio del widget queda en `PAGE`.
6. Anclas viejas: si otras páginas o el home enlazaban ids que desaparecen
   (p. ej. `#t2`), actualizar esos links; si puede haber links externos, agregar un
   pequeño redirect de hash en `PAGE:SCRIPT` (como en `predictores.html`).
7. `check_guide.py check`, `npm test`, `npm run build` y prueba en navegador (ver SKILL.md).

## 10. Cambiar el estándar

1. Editar `assets/guide-template.html` (y subir la versión del marcador, `v1` → `v2`,
   si el cambio no es retrocompatible).
2. Actualizar este documento.
3. `check_guide.py sync web/<cada guía>.html` y después `check_guide.py check`.
4. Probar todas las páginas en ambos temas: un cambio en STD las toca a todas.
