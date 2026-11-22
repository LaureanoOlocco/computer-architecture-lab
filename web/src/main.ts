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
const cycleRange = $<HTMLInputElement>('cycle-range');
const cycleRangeVal = $<HTMLElement>('cycle-range-val');
const narrationEl = $<HTMLDivElement>('narration');
const qiBody = $<HTMLTableSectionElement>('qi-body');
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
  setEditorStatus(`Simulación cargada: ${lines.length} líneas de .text, ${trace.length - 1} ciclos.`);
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
  const done = enabled && logic ? isDone(logic) || step >= trace.length - 1 : true;
  btnStep.disabled = !enabled || done;
  btnMulti.disabled = !enabled || done;
  btnRun.disabled = !enabled || done;
  btnPrev.disabled = !enabled || step === 0;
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
  const done = isDone(logic);
  cycleRange.value = String(step);
  cycleRangeVal.textContent = String(step);
  setStatus(
    `Ciclo ${logic.CycleNumCur} de ${trace.length - 1} · instrucciones emitidas ${logic.totalInstructionNum}` +
      (done ? ' · finalizado' : step === MAX_CYCLES ? ' · límite de la traza alcanzado' : '')
  );
  setControlsEnabled(true);
}

function renderTable(active: Set<number>): void {
  if (!logic) return;
  timingBody.innerHTML = '';
  const insts = logic.OperationInfoStation.slice().reverse();
  insts.forEach((ii, idx) => {
    const tr = document.createElement('tr');
    if (active.has(ii.absoluteIndex)) tr.className = 'now';
    const exe = ii.exeStart === 0 && ii.exeEnd === 0 ? '—' : ii.exeEnd === 0 ? `${ii.exeStart}–…` : `${ii.exeStart}–${ii.exeEnd}`;
    const cells = [
      String(idx + 1),
      ii.inst,
      ii.state ? String(ii.issue) : '—', // issue can be cycle 0
      exe,
      ii.writeBack ? String(ii.writeBack) : '—',
      ii.state || '—',
    ];
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c;
      tr.appendChild(td);
    }
    timingBody.appendChild(tr);
  });
}

/** Register status table: Qi = reservation station that will write it. */
function renderRegisters(): void {
  qiBody.innerHTML = '';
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
    const cells: [string, string][] = [
      [r, 'mono'],
      [qi, 'mono' + (pending ? ' qi-busy' : '') + (changed ? ' chg' : '')],
      [pending ? `lo va a escribir ${producerOf(cur, r)}` : 'valor disponible en el banco', pending ? 'qi-wait' : 'qi-ok'],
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
  h.textContent = `Qué pasó en el ciclo ${step - 1} de la tabla de tiempos`;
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
