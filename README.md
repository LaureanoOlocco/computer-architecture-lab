# Computer Architecture Lab

Simuladores y guías interactivas de arquitectura de computadoras, pensados para
estudiar tocando: todo corre en el navegador y se despliega en **GitHub Pages**.

**Sitio:** <https://agustin130a.github.io/computer-architecture-lab/>

| Página | Qué es |
| --- | --- |
| [Inicio](web/index.html) | Índice del sitio: una tarjeta por página con enlaces directos a cada sección. |
| [Coloquio](web/coloquio.html) | Modalidad del coloquio y una lista de posibles temas recopilada, no oficial (marcando los que más salen), cada uno con resumen y enlace a la sección donde se desarrolla. |
| [Rendimiento y consumo](web/rendimiento.html) | Unidad 1: escalado tecnológico, potencia y energía (power wall, técnicas power aware), tiempo de CPU, CPI y MIPS, benchmarks, ley de Amdahl, multicore heterogéneo y costo del chip, con calculadoras. |
| [Segmentación y riesgos](web/pipeline.html) | Monociclo y multiciclo, pipeline y rendimiento, riesgos estructurales y de datos, cortocircuito y load-use, predicción de saltos (estática, contadores, historia local y global, híbridos) y excepciones precisas en orden. |
| [Paralelismo y ejecución avanzada](web/paralelismo.html) | Dependencias, planificación estática y dinámica, unrolling y software pipelining, renombrado en Tomasulo con un ejemplo interactivo, especulación y excepciones precisas con ROB y paralelismo de datos. |
| [Lanzamiento múltiple y multithreading](web/lanzamiento.html) | Unidad 4: superescalares, VLIW, EPIC, límites del ILP y paralelismo entre hilos. Incluye simuladores de emisión en dos vías, empaquetado VLIW y ocupación por hilos, con ejemplos en RISC-V. |
| [Simulador de Tomasulo](web/tomasulo.html) | Planificación dinámica fuera de orden, ciclo a ciclo (Issue → Execute → Write Back). |
| [Coherencia de caché](web/coherencia.html) | Unidad 6: snoopy (dos estados, MSI, MESI, con diagrama de estados y saturación del bus) y coherencia con directorio (red de cuatro nodos, mensajes y sobrecarga), más consistencia de memoria y sincronización (primitivas atómicas, LL/SC, spin locks), con simuladores. |
| [Jerarquía de memoria y caché](web/cache.html) | Unidad 5: [lectura por byte](web/cache.html#s-terminologia-lectura), [mapa de emplazamiento](web/cache.html#s-emplazamiento), [lecturas paso a paso](web/cache.html#s-directa-paso) y [comparación de las tres políticas](web/cache.html#s-comparacion). Incluye caché víctima, las 3 C, [localidad y compilación](web/cache.html#s-compilador), [caché multinivel y tiempo medio de acceso](web/cache.html#s-multinivel), memoria virtual y bancos de memoria principal. |

## Simulador de Tomasulo

Port a web (TypeScript + Canvas) de **Tomasulo-Visual**. La aplicación original
de escritorio (Java Swing) se conserva como referencia en
[`reference-java/`](reference-java/); su motor no puede ejecutarse en un
navegador, por eso el motor de simulación fue **reescrito en TypeScript**
replicando ciclo a ciclo el comportamiento del original.

- **Selector de ejemplos**: los programas `.s` incluidos se eligen desde un
  desplegable. También se puede cargar un archivo `.s` propio o editar el código.
- **Latencias configurables** por unidad funcional.
- **Controles**: avanzá o retrocedé con las flechas ← y →, saltá al próximo evento
  o elegí un ciclo en la barra. Cada ciclo tiene una explicación de lo que pasó.
- **Figura 74 interactiva**: el diagrama muestra la cola de instrucciones, estaciones,
  registros y CDB en el ciclo elegido. Con **Ampliar etiquetas** podés recorrer el
  dibujo en detalle dentro del recuadro mientras la barra de ciclos sigue a mano.
- **Estaciones y buffers**: seguí los operandos pendientes y mirá qué resultado
  difunde el CDB y quién lo recibe. El diagrama original se puede desplegar debajo.
- **Tablas de tiempos y registros**: consultá Issue / Exe / Write Back y el campo
  Qi de cada registro usado para ver qué estación va a escribirlo.

### Fidelidad del motor

El motor TypeScript (`web/src/engine/`) es un port estructural de
`MainLogic.java`. Se valida contra la salida del motor Java de referencia
(`HeadlessTest`) para los 7 programas de ejemplo: la tabla de tiempos por
instrucción y el número total de ciclos coinciden **exactamente**.

```
npm test    # en web/  → 7/7 samples match the Java golden output
```

Nota: los *valores* numéricos de registros/memoria no son reproducibles porque
el motor Java inicializa la memoria con valores aleatorios; sólo se verifica la
temporización (que es lo relevante para Tomasulo).

## Guías interactivas

`coloquio.html`, `pipeline.html`, `paralelismo.html`, `lanzamiento.html`, `cache.html`, `coherencia.html` y `rendimiento.html` son páginas HTML **autocontenidas** (CSS y JS
inline, sin dependencias externas): se pueden abrir directamente sin compilar.
Comparten con el resto del sitio el tema claro/oscuro (`localStorage['tw-theme']`).

El recorrido **Procesador y paralelismo** tiene tres guías: Segmentación y riesgos
(incluida la [predicción de saltos](web/pipeline.html#s-pred-problema)), Paralelismo
y ejecución avanzada, y Lanzamiento múltiple y multithreading. `predictores.html` conserva las
direcciones anteriores y redirige a la sección correspondiente; los enlaces
históricos `pipeline.html#s-tomasulo`, `#s-rob` y `#s-loop` llevan a Paralelismo.
Los enlaces a `#s-vliw` y `#s-mt` desde Pipeline o Paralelismo llevan a la guía de la unidad 4.

La sección de **caché y memoria virtual** (`cache.html#s-virtual`) incluye tres
widgets:

- **Las tres variantes en el tiempo**: línea de tiempo TLB / caché / memoria para
  direccionamiento físico, parcial (solapamiento) y total, en acierto y en fallo.
- **Virtual total**: dos procesos, con y sin PID en el tag, para provocar
  homónimos (falsos aciertos) y sinónimos (copias incoherentes).
- **Virtual parcial**: configurás página, caché, bloque y asociatividad y ves si
  el índice cabe en el desplazamiento (caché ≤ página × asociatividad), con un
  recorrido paso a paso de accesos.

## Estructura

```
.claude/skills/guia-arquitectura/  # skill: template, estándar y validador de guías
web/                 # sitio (TypeScript + Vite, multi-page)
  index.html         # inicio: índice de todas las páginas (standalone)
  tomasulo.html      # simulador de Tomasulo (usa src/main.ts)
  predictores.html   # redirección compatible hacia la predicción integrada en pipeline.html
  cache.html         # guía interactiva de jerarquía de memoria y caché (standalone)
  coherencia.html    # guía interactiva de coherencia de caché: snoopy y directorios (standalone)
  pipeline.html      # segmentación, riesgos, predicción de saltos y excepciones en orden
  paralelismo.html   # planificación, Tomasulo, ROB y DLP
  lanzamiento.html  # unidad 4: superescalares, VLIW, EPIC, límites del ILP y multithreading
  rendimiento.html   # guía interactiva de rendimiento, potencia y costo: unidad 1 (standalone)
  coloquio.html      # modalidad del coloquio y temas frecuentes, con enlaces a cada guía (standalone)
  src/engine/        # port del motor (mainLogic.ts, parseFile.ts)
  src/               # UI del simulador: main.ts, fig74.ts, diagram.ts, narration.ts, view.ts, examples.ts, style.css
  public/asm/        # corpus de ejemplos .s (assets estáticos)
  test/              # test de fidelidad vs golden de Java
reference-java/      # app original Java Swing (referencia, no se ejecuta en web)
.github/workflows/   # despliegue a GitHub Pages
```

Cada página HTML de nivel superior debe registrarse en `web/vite.config.ts`
(`rollupOptions.input`) para que el build la incluya, y enlazarse desde el
inicio (`index.html`).

## Agregar temas

Las guías siguen un estándar común (header, índice lateral, secciones numeradas,
componentes y tema claro/oscuro) definido en la skill de Claude Code del repo,
[`.claude/skills/guia-arquitectura/`](.claude/skills/guia-arquitectura/):

- `assets/guide-template.html`: template de una guía nueva (fuente de verdad del estándar).
- `references/standard.md`: reglas, catálogo de componentes, cómo migrar una página.
- `scripts/check_guide.py`: valida todas las páginas (`check`) y re-sincroniza los
  bloques comunes desde el template (`sync`).

```bash
python3 .claude/skills/guia-arquitectura/scripts/check_guide.py check
```

## Desarrollo

```bash
cd web
npm install
npm run dev       # servidor de desarrollo
npm test          # test de fidelidad
npm run build     # build de producción (VITE_BASE=/computer-architecture-lab/ en CI)
```

## Despliegue

Cada push a `main` dispara el workflow de GitHub Actions
(`.github/workflows/deploy.yml`), que corre los tests, construye con la base
`/computer-architecture-lab/` y publica en GitHub Pages. Habilitá Pages con
origen **GitHub Actions** en la configuración del repositorio.

El repo se llamaba `tomasulo-web`; la URL vieja de Pages
(`agustin130a.github.io/tomasulo-web/`) ya no se sirve.

## Créditos

El simulador de Tomasulo está basado en Tomasulo-Visual (proyecto de curso
UMass ENG668). Este repositorio es material de estudio con fines educativos.
