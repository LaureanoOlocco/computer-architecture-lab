/**
 * Main UI controller: loads example programs into an editable code preview,
 * builds the engine from the editor content on demand, and renders the canvas
 * diagram, timing table, and register list.
 *
 * Flow: selecting an example (or a file) loads its source into the editor
 * WITHOUT running. The user can edit it, then presses "Cargar / Simular" to
 * build the simulation from whatever is in the editor.
 *
 * On load the whole run is traced once (narration.ts): one snapshot per
 * cycle. That trace powers the per-cycle narration, the register status (Qi)
 * table and the cycle slider. Going backwards rebuilds the engine and replays
 * it up to the target cycle (the engine itself only moves forward).
 */
import './style.css';
import { MainLogic } from './engine/mainLogic.ts';
import { parseFile } from './engine/parseFile.ts';
import { drawDiagram } from './diagram.ts';
import { EXAMPLES } from './examples.ts';
import { narrate, programRegisters, shortName, snapshot, type CycleEvent, type StepSnap } from './narration.ts';
import { cdbView, instRows, layoutFrom, stationTables, type ViewTable } from './view.ts';
import { drawFig74, figLayout, type FigLayout } from './fig74.ts';

const MAX_CYCLES = 500;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const exampleSelect = $<HTMLSelectElement>('example-select');
const fileInput = $<HTMLInputElement>('file-input');
const editor = $<HTMLTextAreaElement>('source-editor');
const btnLoad = $<HTMLButtonElement>('btn-load');
const editorStatus = $<HTMLSpanElement>('editor-status');
const btnStep = $<HTMLButtonElement>('btn-step');
const btnMulti = $<HTMLButtonElement>('btn-multi');
const btnRun = $<HTMLButtonElement>('btn-run');
const btnReset = $<HTMLButtonElement>('btn-reset');
const btnPrev = $<HTMLButtonElement>('btn-prev');
const btnEvent = $<HTMLButtonElement>('btn-event');
const stationsEl = $<HTMLDivElement>('stations');
const cdbEl = $<HTMLDivElement>('cdb');
const figEl = $<HTMLDivElement>('fig74');
const figZoom = $<HTMLSelectElement>('fig-zoom');
const figFocus = $<HTMLSelectElement>('fig-focus');
const fullscreenButton = $<HTMLButtonElement>('fig-fullscreen');
const main = $<HTMLElement>('main');
const cycleRange = $<HTMLInputElement>('cycle-range');
const cycleRangeVal = $<HTMLElement>('cycle-range-val');
const narrationEl = $<HTMLDivElement>('narration');
const qiBody = $<HTMLTableSectionElement>('qi-body');
const qiSummary = $<HTMLDListElement>('qi-summary');
const multiNum = $<HTMLInputElement>('multi-num');
const latLd = $<HTMLInputElement>('lat-ld');
const latSd = $<HTMLInputElement>('lat-sd');
const latInt = $<HTMLInputElement>('lat-int');
const latAdd = $<HTMLInputElement>('lat-add');
const latMul = $<HTMLInputElement>('lat-mul');
const latDiv = $<HTMLInputElement>('lat-div');
const statusEl = $<HTMLParagraphElement>('status');
const canvas = $<HTMLCanvasElement>('diagram');
const timingBody = $<HTMLTableSectionElement>('timing-body');

let logic: MainLogic | null = null;
let loadedSource = ''; // source currently loaded into the simulation
let textLines: string[] = []; // .text lines of the loaded source
let latencies: number[] = []; // latencies the loaded simulation was built with
let trace: StepSnap[] = []; // trace[k] = state after k cycles
let step = 0; // cycles simulated in `logic`
let layout: { op: string; rows: number }[] = []; // station tables to show
let figL: FigLayout | null = null; // figure 74 sizing for the loaded program

function baseUrl(): string {
  return import.meta.env.BASE_URL;
}

function populateExamples(): void {
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '— Elegí un ejemplo —';
  exampleSelect.appendChild(placeholder);
  for (const ex of EXAMPLES) {
    const opt = document.createElement('option');
    opt.value = ex.file;
    opt.textContent = ex.label;
    opt.title = ex.description;
    exampleSelect.appendChild(opt);
  }
}

/** Fetch an example into the editor for preview/edit (does NOT run it). */
async function previewExample(file: string): Promise<void> {
  const url = `${baseUrl()}asm/${file}`;
  const res = await fetch(url);
  if (!res.ok) {
    setEditorStatus(`No se pudo cargar ${file} (HTTP ${res.status})`, true);
    return;
  }
  editor.value = await res.text();
  setEditorStatus('Código cargado en el editor. Editá y pulsá "Cargar / Simular".');
}

/** Build the simulation from whatever is currently in the editor. */
function loadFromEditor(): void {
  const source = editor.value;
  if (source.trim().length === 0) {
    setEditorStatus('El editor está vacío. Pegá o elegí un programa.', true);
    return;
  }
  const lines = parseFile(source).textLines;
  if (lines.length === 0) {
    setEditorStatus('No se encontraron instrucciones en la sección .text.', true);
    return;
  }
  loadedSource = source;
  textLines = lines;
  latencies = readLatencies();
  buildTrace();
  logic = null; // A reload at step 0 must also replace the previous engine.
  goTo(0);
  const selectedPart = figFocus.value || 'Registros';
  figFocus.length = 1;
  for (const group of figEl.querySelectorAll<SVGGElement>('[data-part]')) {
    figFocus.add(new Option(group.dataset.part));
  }
  figFocus.value = Array.from(figFocus.options).some(option => option.value === selectedPart) ? selectedPart : 'Registros';
  applyFigureZoom();
  setEditorStatus(`Simulación cargada: ${lines.length} líneas de .text, ${trace.length - 1} ciclos.`);
  cycleRange.focus({ preventScroll: true });
  cycleRange.closest('section')?.scrollIntoView({ block: 'start' });
}

/** Read the latency inputs in engine order {ld, sd, int, fpAdd, fpMul, fpDiv}. */
function readLatencies(): number[] {
  const val = (el: HTMLInputElement, def: number) => {
    const n = parseInt(el.value, 10);
    return Number.isFinite(n) && n >= 1 ? n : def;
  };
  return [
    val(latLd, 2),
    val(latSd, 2),
    val(latInt, 1),
    val(latAdd, 2),
    val(latMul, 10),
    val(latDiv, 40),
  ];
}

function newEngine(): MainLogic {
  const engine = new MainLogic(textLines, { architectureCycle: latencies });
  engine.initLabelMap();
  return engine;
}

const isDone = (engine: MainLogic) => engine.isEnd && engine.allEnded();

/**
 * Cycle shown to the user. The engine stamps the events of its k-th step with
 * cycle k - 1 (the first issue happens in cycle 0), so every view (figure,
 * narration, status, slider, timing table) uses that same number.
 */
const cycleLabel = (k: number) => (k === 0 ? 'inicio' : String(k - 1));

/** Run the loaded program once to the end, keeping a snapshot per cycle. */
function buildTrace(): void {
  const engine = newEngine();
  const regs = programRegisters(textLines);
  trace = [snapshot(engine, 0, regs, null)];
  for (let k = 1; k <= MAX_CYCLES && !isDone(engine); k++) {
    engine.parseStep();
    trace.push(snapshot(engine, k, regs, trace[k - 1]));
  }
  cycleRange.max = String(trace.length - 1);
  layout = layoutFrom(trace[trace.length - 1], engine.architectureNum);
  figL = figLayout(trace[trace.length - 1], engine.architectureNum, latencies);
}

/** Show the state after `target` cycles. Backwards = rebuild and replay. */
function goTo(target: number): void {
  if (trace.length === 0) return;
  const k = Math.max(0, Math.min(trace.length - 1, Math.round(target)));
  if (!logic || k < step) {
    logic = newEngine();
    step = 0;
  }
  while (step < k) {
    logic.parseStep();
    step++;
  }
  render();
}

function stepOnce(): void {
  goTo(step + 1);
}

function stepBack(): void {
  goTo(step - 1);
}

/** Jump to the next cycle in which something is issued, starts, ends or writes. */
function nextEvent(): void {
  let k = step + 1;
  while (k < trace.length - 1 && narrate(trace[k - 1], trace[k], latencies).length === 0) k++;
  goTo(k);
}

function multiStep(): void {
  goTo(step + Math.max(1, parseInt(multiNum.value, 10) || 1));
}

function runAll(): void {
  goTo(trace.length - 1);
}

/** Reset goes back to cycle 0 of the last loaded program and latencies. */
function resetSimulation(): void {
  if (loadedSource.trim().length === 0) return;
  goTo(0);
}

function setStatus(msg: string): void {
  statusEl.textContent = msg;
}

function setEditorStatus(msg: string, isError = false): void {
  editorStatus.textContent = msg;
  editorStatus.classList.toggle('error', isError);
}

function setControlsEnabled(enabled: boolean): void {
  fullscreenButton.disabled = !enabled;
  const done = enabled && logic ? isDone(logic) || step >= trace.length - 1 : true;
  btnStep.disabled = !enabled || done;
  btnMulti.disabled = !enabled || done;
  btnRun.disabled = !enabled || done;
  btnPrev.disabled = !enabled || step === 0;
  btnEvent.disabled = !enabled || done;
  btnReset.disabled = !enabled;
  cycleRange.disabled = !enabled;
}

function render(): void {
  if (!logic) {
    setStatus('Sin simulación cargada.');
    setControlsEnabled(false);
    return;
  }
  const events = step > 0 ? narrate(trace[step - 1], trace[step], latencies) : [];
  const active = new Set(events.flatMap((e) => e.insts));
  drawDiagram(canvas, logic);
  renderTable(active);
  renderRegisters();
  renderNarration(events);
  renderStations();
  renderCdb();
  renderFigure();
  const done = isDone(logic);
  cycleRange.value = String(step);
  cycleRangeVal.textContent = cycleLabel(step);
  cycleRange.setAttribute('aria-valuetext', step === 0 ? 'Inicio' : `Ciclo ${cycleLabel(step)}`);
  setStatus(
    (step === 0 ? 'Antes del primer ciclo' : `Ciclo ${step - 1} de ${trace.length - 2}`) +
      ` · instrucciones emitidas ${logic.totalInstructionNum}` +
      (done ? ' · finalizado' : step === MAX_CYCLES ? ' · límite de la traza alcanzado' : '')
  );
  setControlsEnabled(true);
}

function td(text: string, cls = ''): HTMLTableCellElement {
  const cell = document.createElement('td');
  cell.textContent = text;
  if (cls) cell.className = cls;
  return cell;
}

/** Instruction status, in program order, with the cells changed this cycle marked. */
function renderTable(active: Set<number>): void {
  timingBody.innerHTML = '';
  const rows = instRows(trace[step]);
  const before = new Map(instRows(trace[Math.max(0, step - 1)]).map((r) => [r.abs, r]));
  rows.forEach((r, idx) => {
    const tr = document.createElement('tr');
    if (active.has(r.abs)) tr.className = 'now';
    const p = before.get(r.abs);
    const mark = (v: string, old: string | undefined) => (step > 0 && v !== (old ?? '') ? 'chg' : '');
    tr.append(
      td(String(idx + 1)),
      td(r.text, 'mono'),
      td(r.station, 'mono'),
      td(r.issue, p ? '' : 'chg'),
      td(r.exe || '—', mark(r.exe, p?.exe)),
      td(r.wb || '—', mark(r.wb, p?.wb)),
      td(r.state, 'state'),
    );
    timingBody.appendChild(tr);
  });
  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const cell = td('Todavía no se emitió ninguna instrucción.');
    cell.colSpan = 7;
    tr.appendChild(cell);
    timingBody.appendChild(tr);
  }
}

/** Reservation stations and load/store buffers as tables, like the course figures. */
function renderStations(): void {
  stationsEl.innerHTML = '';
  const now = stationTables(trace[step], layout);
  const prev = new Map<string, ViewTable>(stationTables(trace[Math.max(0, step - 1)], layout).map((t) => [t.key, t]));
  for (const t of now) {
    const box = document.createElement('div');
    box.className = 'station-box';
    const h = document.createElement('h3');
    h.textContent = t.title;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const table = document.createElement('table');
    table.className = 'rs-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const col of t.head) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = col;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');
    t.rows.forEach((row, ri) => {
      const old = prev.get(t.key)?.rows[ri];
      const tr = document.createElement('tr');
      if (row.busy) tr.className = 'busy';
      row.cells.forEach((v, ci) => {
        const cls = [
          ci === 0 ? 'name' : ci >= 2 ? 'mono' : '',
          row.tagCols.includes(ci) && v ? 'tag-cell' : '',
          step > 0 && ci > 0 && old && old.cells[ci] !== v ? 'chg' : '',
        ].filter(Boolean).join(' ');
        tr.appendChild(td(v, cls));
      });
      tbody.appendChild(tr);
    });
    table.append(thead, tbody);
    wrap.appendChild(table);
    box.append(h, wrap);
    stationsEl.appendChild(box);
  }
  if (now.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Cargá un programa para ver sus estaciones.';
    stationsEl.appendChild(p);
  }
}

/** What travels on the Common Data Bus this cycle. */
function renderCdb(): void {
  cdbEl.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'cdb-l';
  label.textContent = 'CDB';
  const body = document.createElement('span');
  const v = step > 0 ? cdbView(trace[step - 1], trace[step]) : null;
  cdbEl.classList.toggle('live', !!v);
  if (!v) {
    body.className = 'cdb-muted';
    body.textContent = 'libre en este ciclo';
  } else {
    const tag = document.createElement('b');
    tag.className = 'mono';
    tag.textContent = v.tag;
    const val = document.createElement('span');
    val.className = 'mono';
    val.textContent = v.value;
    body.append(tag, ' + ', val, ` → ${v.to.length ? v.to.join(', ') : 'nadie lo esperaba'}`);
  }
  cdbEl.append(label, body);
}

/** Register status table: Qi = reservation station that will write it. */
function renderRegisters(): void {
  qiBody.innerHTML = '';
  qiSummary.replaceChildren();
  const cur = trace[step];
  const prev = trace[Math.max(0, step - 1)];
  const names = Object.keys(cur.regs);
  if (names.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.textContent = 'El programa no usa registros.';
    tr.appendChild(td);
    qiBody.appendChild(tr);
    return;
  }
  const qiText = (s: StepSnap, r: string) => {
    const reg = s.regs[r];
    if (!reg || reg.ready) return '0';
    const producer = s.insts.find((i) => i.abs === reg.occ);
    return s.station[reg.occ] || (producer ? shortName(producer) : '—');
  };
  const producerOf = (s: StepSnap, r: string) => {
    const reg = s.regs[r];
    const producer = reg && s.insts.find((i) => i.abs === reg.occ);
    return producer ? shortName(producer) : '';
  };
  for (const r of names) {
    const tr = document.createElement('tr');
    const qi = qiText(cur, r);
    const changed = step > 0 && qi !== qiText(prev, r);
    const pending = qi !== '0';
    const chip = document.createElement('div');
    chip.classList.toggle('pending', pending);
    chip.classList.toggle('chg', changed);
    const name = document.createElement('dt');
    name.textContent = r;
    const tag = document.createElement('dd');
    tag.textContent = qi;
    chip.append(name, tag);
    qiSummary.appendChild(chip);
    const cells: [string, string][] = [
      [r, 'mono'],
      [qi, 'mono' + (pending ? ' qi-busy' : '') + (changed ? ' chg' : '')],
      [pending ? `Espera a ${producerOf(cur, r)}` : 'Disponible', pending ? 'qi-wait' : 'qi-ok'],
    ];
    for (const [text, cls] of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      td.className = cls;
      tr.appendChild(td);
    }
    qiBody.appendChild(tr);
  }
}

function tagClass(tag: string): string {
  if (tag.startsWith('LDE')) return 'tag lde';
  if (tag.startsWith('EDL')) return 'tag edl';
  if (tag.startsWith('EDE')) return 'tag ede';
  return 'tag est';
}

/** Per-cycle explanation of what the engine just did. */
function renderNarration(events: CycleEvent[]): void {
  narrationEl.innerHTML = '';
  const h = document.createElement('p');
  h.className = 'narr-h';
  if (step === 0) {
    h.textContent = 'Antes del primer ciclo';
    narrationEl.appendChild(h);
    const p = document.createElement('p');
    p.textContent = 'Todas las estaciones están libres y todos los registros tienen Qi = 0. Avanzá un ciclo para emitir la primera instrucción.';
    narrationEl.appendChild(p);
    return;
  }
  h.textContent = `Qué pasó en el ciclo ${step - 1}`;
  narrationEl.appendChild(h);
  if (events.length === 0) {
    const p = document.createElement('p');
    p.textContent = 'Sin eventos: las instrucciones en curso siguen ejecutando o esperando operandos.';
    narrationEl.appendChild(p);
    return;
  }
  const ul = document.createElement('ul');
  for (const e of events) {
    const li = document.createElement('li');
    li.className = `narr-${e.kind}`;
    const t = document.createElement('span');
    t.className = 'narr-t';
    t.textContent = e.title;
    li.appendChild(t);
    for (const n of e.ideas ?? []) {
      const chip = document.createElement('span');
      chip.className = `idea-chip i${n}`;
      chip.textContent = n === 1 ? 'Idea 1 · estación' : n === 2 ? 'Idea 2 · renombrado' : 'Idea 3 · CDB';
      li.appendChild(chip);
    }
    for (const tag of e.tags) {
      const chip = document.createElement('span');
      chip.className = tagClass(tag);
      chip.textContent = tag;
      li.appendChild(chip);
    }
    const p = document.createElement('p');
    p.textContent = e.text;
    li.appendChild(p);
    ul.appendChild(li);
  }
  narrationEl.appendChild(ul);
}

// --- Wire events ---
populateExamples();

exampleSelect.addEventListener('change', () => {
  if (exampleSelect.value) void previewExample(exampleSelect.value);
});

fileInput.addEventListener('change', async () => {
  const f = fileInput.files?.[0];
  if (!f) return;
  editor.value = await f.text();
  exampleSelect.value = '';
  setEditorStatus(`Archivo "${f.name}" cargado en el editor. Pulsá "Cargar / Simular".`);
});

btnLoad.addEventListener('click', loadFromEditor);
btnStep.addEventListener('click', stepOnce);
btnPrev.addEventListener('click', stepBack);
btnEvent.addEventListener('click', nextEvent);
function renderFigure(): void {
  if (!figL) return;
  drawFig74(figEl, { cur: trace[step], prev: step > 0 ? trace[step - 1] : null, layout: figL });
  if (!main.classList.contains('diagram-fullscreen') || !figFocus.value) return;
  const part = figEl.querySelector<SVGGElement>(`g[data-part="${CSS.escape(figFocus.value)}"]`);
  if (!part) return;
  const svg = part.ownerSVGElement!;
  part.classList.add('focused-part');
  svg.classList.add('focused');
  const { x, y, width, height } = part.getBBox();
  svg.setAttribute('viewBox', `${x - 8} ${y - 8} ${width + 16} ${height + 16}`);
  svg.setAttribute('aria-label', `${figFocus.value}, ${svg.getAttribute('aria-label')}`);
}
figFocus.addEventListener('change', renderFigure);

function applyFigureZoom(): void {
  const svg = figEl.querySelector('svg');
  if (!svg) return;
  const fit = figZoom.value === 'fit' || main.classList.contains('diagram-fullscreen');
  figEl.classList.toggle('reading-size', !fit);
  figEl.style.width = fit ? '' : `${svg.viewBox.baseVal.width * Number(figZoom.value)}px`;
  if (fit) return;
  const regs = figEl.querySelector('.f-registers');
  const panel = figEl.parentElement;
  if (!regs || !panel) return;
  const r = regs.getBoundingClientRect(), p = panel.getBoundingClientRect();
  panel.scrollBy(r.left - p.left - Math.max(0, (p.width - r.width) / 2), r.top - p.top - Math.max(0, (p.height - r.height) / 2));
}
figZoom.addEventListener('change', applyFigureZoom);

function setDiagramFullscreen(active: boolean): void {
  main.classList.toggle('diagram-fullscreen', active);
  const label = active ? 'Salir de pantalla completa' : 'Pantalla completa';
  fullscreenButton.setAttribute('aria-label', label);
  fullscreenButton.title = label;
  fullscreenButton.querySelector('span')!.textContent = active ? ' Salir' : ' Pantalla completa';
  renderFigure();
  applyFigureZoom();
  fullscreenButton.focus({ preventScroll: true });
}

fullscreenButton.addEventListener('click', async () => {
  if (main.classList.contains('diagram-fullscreen')) {
    if (document.fullscreenElement === main) await document.exitFullscreen();
    else setDiagramFullscreen(false);
    return;
  }
  if (document.fullscreenEnabled) {
    try {
      await main.requestFullscreen();
      return;
    } catch {
      // An embedded page may only be allowed to fill its own viewport.
    }
  }
  setDiagramFullscreen(true);
});
document.addEventListener('fullscreenchange', () => setDiagramFullscreen(document.fullscreenElement === main));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.fullscreenElement && main.classList.contains('diagram-fullscreen')) {
    setDiagramFullscreen(false);
    return;
  }
  const t = e.target as HTMLElement | null;
  if (!logic || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || t?.isContentEditable || t?.closest('input, textarea, select, .fig-scroll')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); stepOnce(); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepBack(); }
});
cycleRange.addEventListener('input', () => goTo(parseInt(cycleRange.value, 10) || 0));
btnMulti.addEventListener('click', multiStep);
btnRun.addEventListener('click', runAll);
btnReset.addEventListener('click', resetSimulation);

// Startup: preview the first example in the editor (do not run yet).
setControlsEnabled(false);
setStatus('Sin simulación cargada. Elegí un ejemplo y pulsá "Cargar / Simular".');
void previewExample(EXAMPLES[0].file).then(() => {
  exampleSelect.value = EXAMPLES[0].file;
});
