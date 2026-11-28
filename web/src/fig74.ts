/**
 * Processor diagram in the layout of Figure 74 of the course notes
 * ("Estructura de un procesador que utiliza el algoritmo de Tomasulo"):
 * instruction cache and FIFO, address unit, load and store buffers, data
 * cache, floating-point registers (TAG / valor), reservation stations with
 * Oper, Qj, Valor (j), Qk, Valor (k), BUSY, functional units and the CDB.
 *
 * Every cell is filled from the traced snapshot of the current cycle; cells
 * that changed since the previous cycle are highlighted and the CDB lights up
 * when a result travels on it.
 *
 * Values are compact so they fit the figure's cells: "[F4]" is the initial
 * value of F4 and "v#3" the result of instruction 3 of the status table.
 */
import { shortName, type InstSnap, type StepSnap } from './narration.ts';

interface Block {
  op: string;
  prefix: string;
  unit: string;
}

const RS_BLOCKS: Block[] = [
  { op: 'ADD', prefix: 'Add', unit: 'SUMADOR DE PUNTO FLOTANTE' },
  { op: 'MUL', prefix: 'Mult', unit: 'MULTIPLICADOR DE PUNTO FLOTANTE' },
  { op: 'DIV', prefix: 'Div', unit: 'DIVISOR DE PUNTO FLOTANTE' },
  { op: 'INT', prefix: 'Int', unit: 'UNIDAD ENTERA' },
];

const LIVE = new Set(['Issue', 'EXE', 'ExeEnd']);

export interface FigLayout {
  blocks: { op: string; prefix: string; unit: string; rows: number }[];
  loads: number;
  stores: number;
  regs: string[];
  latencies: number[];
}

/** Sizes the diagram once per loaded program (rows never change while stepping). */
export function figLayout(last: StepSnap, archNum: number[], latencies: number[]): FigLayout {
  const maxSlot = (op: string, prefix: string, base: number) => {
    let max = base;
    for (const i of last.insts) {
      const st = last.station[i.abs];
      if (i.op === op && st) max = Math.max(max, parseInt(st.slice(prefix.length), 10) || 0);
    }
    return max;
  };
  const archIdx: Record<string, number> = { ADD: 3, MUL: 4, DIV: 5, INT: 2 };
  const used = new Set(last.insts.map((i) => i.op));
  const blocks = RS_BLOCKS.filter((b) => b.op === 'ADD' || b.op === 'MUL' || used.has(b.op)).map((b) => ({
    ...b,
    rows: Math.min(maxSlot(b.op, b.prefix, archNum[archIdx[b.op]] ?? 3), 8),
  }));
  return {
    blocks,
    loads: Math.min(maxSlot('LOAD', 'Load', archNum[0] ?? 5), 8),
    stores: Math.min(maxSlot('SAVE', 'Store', archNum[1] ?? 3), 8),
    regs: Object.keys(last.regs).slice(0, 14),
    latencies,
  };
}

/* ---------- cell model ---------- */

type Cells = Map<string, string>;

function code(i: InstSnap): string {
  return i.inst.includes(':') ? i.inst.slice(i.inst.indexOf(':') + 1).trim() : i.inst.trim();
}
function operands(i: InstSnap): string[] {
  const c = code(i);
  return c.slice(c.split(/\s+/)[0].length).trim().split(',').map((x) => x.trim());
}
const mnemonic = (i: InstSnap) => code(i).split(/\s+/)[0];
const res = (i: InstSnap) => `v#${i.abs + 1}`;

function written(s: StepSnap, i: InstSnap): boolean {
  return i.writeBack > 0 && i.writeBack <= s.step - 1;
}

/** Value (V) and tag (Q) of a source operand as the station holds it now. */
function operand(s: StepSnap, i: InstSnap, reg: string | null, wait: number | null, literal: string): [string, string] {
  if (reg === null) return [literal, ''];
  if (wait !== null) {
    const p = s.insts.find((x) => x.abs === wait);
    if (p && written(s, p)) return [res(p), ''];
    return ['', s.station[wait] || (p ? `#${p.abs + 1}` : '?')];
  }
  const w = s.insts.filter((x) => x.abs < i.abs && x.dest === reg && x.op !== 'SAVE' && x.op !== 'BRA').pop();
  return [w ? res(w) : `[${reg}]`, ''];
}

function cellsOf(s: StepSnap, L: FigLayout): Cells {
  const m: Cells = new Map();
  const holder = new Map<string, InstSnap>();
  for (const i of s.insts) {
    const st = s.station[i.abs];
    if (st && LIVE.has(i.state)) holder.set(st, i);
  }
  for (const b of L.blocks) {
    for (let n = 1; n <= b.rows; n++) {
      const name = b.prefix + n;
      const i = holder.get(name);
      if (!i) {
        m.set(`${name}.busy`, 'NO');
        continue;
      }
      const ops = operands(i);
      const [vj, qj] = operand(s, i, i.src1, i.w1, ops[1] ?? '');
      const [vk, qk] = operand(s, i, i.src2, i.w2, ops[2] ?? '');
      m.set(`${name}.op`, mnemonic(i));
      m.set(`${name}.qj`, qj);
      m.set(`${name}.vj`, vj);
      m.set(`${name}.qk`, qk);
      m.set(`${name}.vk`, vk);
      m.set(`${name}.busy`, 'YES');
    }
  }
  for (let n = 1; n <= L.loads; n++) {
    const name = 'Load' + n;
    const i = holder.get(name);
    m.set(`${name}.dir`, i ? operands(i)[1] ?? '' : '');
    m.set(`${name}.busy`, i ? 'YES' : 'NO');
  }
  for (let n = 1; n <= L.stores; n++) {
    const name = 'Store' + n;
    const i = holder.get(name);
    if (!i) {
      m.set(`${name}.busy`, 'NO');
      continue;
    }
    const [, q] = operand(s, i, i.dest, i.wd, '');
    m.set(`${name}.qi`, q);
    m.set(`${name}.dir`, operands(i)[1] ?? '');
    m.set(`${name}.busy`, 'YES');
  }
  for (const r of L.regs) {
    const reg = s.regs[r];
    if (reg && !reg.ready) {
      m.set(`${r}.tag`, s.station[reg.occ] || `#${reg.occ + 1}`);
      m.set(`${r}.val`, '');
    } else {
      const w = s.insts.filter((x) => x.dest === r && x.op !== 'SAVE' && x.op !== 'BRA' && written(s, x)).pop();
      m.set(`${r}.tag`, '0');
      m.set(`${r}.val`, w ? res(w) : `[${r}]`);
    }
  }
  return m;
}

/* ---------- drawing helpers ---------- */

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ROW = 26;

function text(x: number, y: number, t: string, cls = '', anchor = 'middle'): string {
  return `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${esc(t)}</text>`;
}
function rect(x: number, y: number, w: number, h: number, cls: string, rx = 0): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${cls}"${rx ? ` rx="${rx}"` : ''}/>`;
}
function line(pts: [number, number][], cls: string, arrow = '', dash = false): string {
  const d = pts.map(([x, y], k) => `${k ? 'L' : 'M'}${x} ${y}`).join(' ');
  return `<path d="${d}" class="${cls}"${arrow ? ` marker-end="url(#${arrow})"` : ''}${dash ? ' stroke-dasharray="8 6"' : ''}/>`;
}

/** A table drawn like the figure: column headers on top, row names on the left. */
function table(
  x: number, y: number, cols: { key: string; label: string; w: number }[], rows: string[],
  cells: Cells, prev: Cells | null, opts: { tagCols?: string[]; busyKey?: string } = {},
): string {
  let out = '';
  const w = cols.reduce((a, c) => a + c.w, 0);
  let cx = x;
  for (const c of cols) {
    out += text(cx + c.w / 2, y - 8, c.label, 'f-head');
    cx += c.w;
  }
  rows.forEach((r, k) => {
    const ry = y + k * ROW;
    const busy = opts.busyKey ? cells.get(`${r}.${opts.busyKey}`) === 'YES' : false;
    out += text(x - 8, ry + ROW / 2 + 5, r.toUpperCase(), 'f-rowname', 'end');
    let x0 = x;
    for (const c of cols) {
      const id = `${r}.${c.key}`;
      const v = cells.get(id) ?? '';
      const changed = prev !== null && (prev.get(id) ?? '') !== v;
      const cls = ['f-cell', busy ? 'busy' : '', changed ? 'chg' : ''].filter(Boolean).join(' ');
      out += rect(x0, ry, c.w, ROW, cls);
      if (v) {
        const tcls = opts.tagCols?.includes(c.key) && v !== '0' ? 'f-val tag' : c.key === 'busy' && v === 'NO' ? 'f-val off' : 'f-val';
        out += text(x0 + c.w / 2, ry + ROW / 2 + 5, v, tcls);
      }
      x0 += c.w;
    }
  });
  out += rect(x, y, w, rows.length * ROW, 'f-frame');
  return out;
}

/* ---------- the figure ---------- */

export interface FigState {
  cur: StepSnap;
  prev: StepSnap | null;
  layout: FigLayout;
}

export function drawFig74(el: HTMLElement, st: FigState): void {
  const { cur, layout: L } = st;
  const c = cur.step - 1;
  const cells = cellsOf(cur, L);
  const prevCells = st.prev ? cellsOf(st.prev, L) : null;

  const W = 1500;
  const RS_COLS = [
    { key: 'op', label: 'Oper', w: 66 },
    { key: 'qj', label: 'Qj', w: 62 },
    { key: 'vj', label: 'Valor (j)', w: 76 },
    { key: 'qk', label: 'Qk', w: 62 },
    { key: 'vk', label: 'Valor (k)', w: 76 },
    { key: 'busy', label: 'BUSY', w: 54 },
  ];
  const RS_W = RS_COLS.reduce((a, k) => a + k.w, 0);
  const rsX = [600, 1060];
  // column x positions (centers) inside a block
  const colX = (bx: number, key: string) => {
    let x = bx;
    for (const k of RS_COLS) {
      if (k.key === key) return x + k.w / 2;
      x += k.w;
    }
    return x;
  };

  // Vertical layout
  const fifoRows = 6;
  const fifoY = 96, fifoX = 770, fifoW = 140;
  const fifoBottom = fifoY + fifoRows * ROW;
  const regX = 1110, regY = 300;
  const REG_COLS = [{ key: 'tag', label: 'TAG', w: 76 }, { key: 'val', label: 'valor', w: 190 }];
  const regBottom = regY + L.regs.length * ROW;
  const loadX = 250, loadY = 300;
  const loadBottom = loadY + L.loads * ROW;
  const storeY = loadBottom + 80;
  const storeBottom = storeY + L.stores * ROW;
  const dcacheY = storeBottom + 90;
  const rows1 = Math.max(...L.blocks.slice(0, 2).map((b) => b.rows));
  const rs1Y = Math.max(regBottom + 140, fifoBottom + 300);
  const unit1Y = rs1Y + rows1 * ROW + 50;
  const second = L.blocks.slice(2);
  const rows2 = second.length ? Math.max(...second.map((b) => b.rows)) : 0;
  // With a second row of stations, row-1 units write into a CDB branch above it.
  const midBusY = unit1Y + 44 + 52;
  const rs2Y = midBusY + 110;
  const unit2Y = rs2Y + rows2 * ROW + 50;
  const lastUnitBottom = second.length ? unit2Y + 44 : unit1Y + 44;
  const cdbY = Math.max(lastUnitBottom, dcacheY + 44) + 60;
  const H = cdbY + 52;

  // Execution state for the unit boxes
  const execIn = (op: string) => cur.insts.filter((i) => i.op === op && i.exeStart > 0 && i.exeStart <= c && (i.exeEnd === 0 || i.exeEnd > c));
  const latOf: Record<string, number> = { LOAD: L.latencies[0], SAVE: L.latencies[1], INT: L.latencies[2], ADD: L.latencies[3], MUL: L.latencies[4], DIV: L.latencies[5] };
  const execLabel = (list: InstSnap[]) =>
    list.slice(0, 2).map((i) => `#${i.abs + 1} ${shortName(i)} (${Math.min(c - i.exeStart + 1, latOf[i.op] ?? 1)}/${latOf[i.op] ?? 1})`).join(' · ') + (list.length > 2 ? ` +${list.length - 2}` : '');

  // CDB this cycle
  const wb = c >= 1 ? cur.insts.find((i) => i.writeBack === c && i.op !== 'SAVE' && i.op !== 'BRA') : undefined;
  const cdbOn = !!wb;

  let s = `<svg viewBox="0 0 ${W} ${H}" class="fig74${cdbOn ? ' cdb-on' : ''}" role="img" aria-label="Procesador con Tomasulo: ${cur.step === 0 ? 'antes del primer ciclo' : `ciclo ${c}`}">`;
  s += `<defs>
    <marker id="ah-k" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah k"/></marker>
    <marker id="ah-p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah p"/></marker>
    <marker id="ah-y" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah y"/></marker>
    <marker id="ah-o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah o"/></marker>
    <marker id="ah-g" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah g"/></marker>
    <marker id="ah-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah b"/></marker>
    <marker id="ah-rs" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah r"/></marker>
    <marker id="ah-r" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="22" markerHeight="22" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah r"/></marker>
  </defs>`;

  /* --- wires first, boxes on top --- */
  // FIFO -> address unit (LOAD/STORE)
  const auX = 540, auY = fifoY + 52, auW = 140, auH = 48;
  s += line([[fifoX, auY + auH / 2], [auX + auW + 4, auY + auH / 2]], 'w k', 'ah-k');
  s += text((fifoX + auX + auW) / 2, auY + auH / 2 - 26, 'Operaciones', 'f-small');
  s += text((fifoX + auX + auW) / 2, auY + auH / 2 - 11, 'LOAD/STORE', 'f-small');
  // address unit -> load / store buffers
  const busX = 505;
  s += line([[auX, auY + auH / 2], [busX, auY + auH / 2], [busX, storeY + ROW]], 'w k');
  s += line([[busX, loadY + ROW], [loadX + 190 + 6, loadY + ROW]], 'w k', 'ah-k');
  s += line([[busX, storeY + ROW], [loadX + 230 + 6, storeY + ROW]], 'w k', 'ah-k');
  // load buffer -> data cache (address), store buffer -> data cache (dato, dirección)
  const dcX = 180, dcW = 270;
  s += line([[loadX + 190, loadBottom - ROW], [busX + 16, loadBottom - ROW], [busX + 16, dcacheY - 40], [dcX + 190, dcacheY - 40], [dcX + 190, dcacheY - 4]], 'w g', 'ah-g');
  s += line([[loadX + 230, storeBottom - ROW / 2], [busX + 16, storeBottom - ROW / 2]], 'w g');
  s += line([[loadX + 30, storeBottom], [loadX + 30, dcacheY - 4]], 'w b', 'ah-b');
  s += text(loadX + 70, dcacheY - 50, 'Dato', 'f-small');
  s += text(dcX + 230, dcacheY - 50, 'Dirección', 'f-small');

  // FIFO -> reservation stations (Oper), purple
  const fifoMid = fifoX + fifoW / 2;
  const purpleY = rs1Y - 110;
  s += line([[fifoMid, fifoBottom], [fifoMid, purpleY]], 'w p');
  s += text(fifoMid + 70, fifoBottom + 70, 'Operaciones de', 'f-small');
  s += text(fifoMid + 70, fifoBottom + 86, 'punto flotante', 'f-small');
  const opTargets: [number, number][] = [];
  L.blocks.forEach((_b, k) => {
    const bx = rsX[k % 2];
    const by = k < 2 ? rs1Y : rs2Y;
    opTargets.push([colX(bx, 'op'), by]);
  });
  const pxs = opTargets.map(([x]) => x);
  s += line([[Math.min(...pxs, fifoMid, second.length ? rsX[0] - 62 : Infinity), purpleY], [Math.max(...pxs, fifoMid), purpleY]], 'w p');
  for (const [x, y] of opTargets) {
    if (y === rs1Y) s += line([[x, purpleY], [x, y - 26]], 'w p', 'ah-p');
    else s += line([[rsX[0] - 62, purpleY], [rsX[0] - 62, y - 56], [x, y - 56], [x, y - 26]], 'w p', 'ah-p');
  }

  // Registers -> stations: TAG (yellow) to Qj/Qk, valor (orange) to Valor(j)/Valor(k); first row only
  const yLevel = rs1Y - 80, oLevel = rs1Y - 64, rLevel = rs1Y - 48;
  const tagCx = regX + 38, valCx = regX + 76 + 95;
  s += line([[tagCx, regBottom], [tagCx, yLevel]], 'w y');
  s += line([[valCx, regBottom], [valCx, oLevel]], 'w o');
  const top = L.blocks.slice(0, 2).map((_, k) => rsX[k]);
  const yx = top.flatMap((bx) => [colX(bx, 'qj'), colX(bx, 'qk')]);
  const ox = top.flatMap((bx) => [colX(bx, 'vj'), colX(bx, 'vk')]);
  s += line([[Math.min(...yx, tagCx), yLevel], [Math.max(...yx, tagCx), yLevel]], 'w y');
  s += line([[Math.min(...ox, valCx), oLevel], [Math.max(...ox, valCx), oLevel]], 'w o');
  for (const x of yx) s += line([[x, yLevel], [x, rs1Y - 26]], 'w y', 'ah-y');
  for (const x of ox) s += line([[x, oLevel], [x, rs1Y - 26]], 'w o', 'ah-o');

  // CDB: bottom bus, right riser to registers and stations, left riser to store buffer
  const cdbR = W - 30, cdbL = 40;
  s += `<g class="f-bus">`;
  s += line([[cdbL, cdbY], [cdbR, cdbY]], 'bus');
  if (second.length) s += line([[rsX[0] - 40, midBusY], [cdbR, midBusY]], 'bus');
  s += line([[cdbR, cdbY], [cdbR, regY + ROW / 2], [regX + 266 + 8, regY + ROW / 2]], 'bus thin-end', 'ah-r');
  s += line([[cdbL, cdbY], [cdbL, storeY + ROW / 2], [loadX - 78, storeY + ROW / 2]], 'bus thin-end', 'ah-r');
  // thin red feeder to station value fields (dots like the figure)
  const feedX = [...yx, ...ox].sort((a, b) => a - b);
  s += line([[Math.min(...feedX), rLevel], [cdbR, rLevel]], 'bus-thin');
  for (const x of ox) s += `<circle cx="${x}" cy="${rLevel}" r="4.5" class="bus-dot"/>`;
  if (second.length) {
    const feed2 = rs2Y - 40;
    s += line([[colX(rsX[0], 'vj') - 30, feed2], [cdbR, feed2]], 'bus-thin');
    second.forEach((_, k) => {
      const bx = rsX[k];
      for (const key of ['vj', 'vk']) {
        s += `<circle cx="${colX(bx, key)}" cy="${feed2}" r="4.5" class="bus-dot"/>`;
        s += line([[colX(bx, key), feed2], [colX(bx, key), rs2Y - 26]], 'bus-thin', 'ah-rs');
      }
    });
  }
  s += `</g>`;

  /* --- boxes --- */
  // instruction cache + FIFO
  s += '<g data-part="Cola de instrucciones">';
  s += rect(fifoX - 60, 22, fifoW + 120, 46, 'f-green');
  s += text(fifoMid, 41, 'MEMORIA CACHE DE', 'f-boxlabel');
  s += text(fifoMid, 59, 'INSTRUCCIÓN', 'f-boxlabel');
  s += line([[fifoMid, 68], [fifoMid, fifoY - 4]], 'w k', 'ah-k');
  for (let k = 0; k < fifoRows; k++) {
    // next instruction to issue sits at the bottom (it leaves the FIFO first)
    const t = cur.fifo[fifoRows - 1 - k] ?? '';
    s += rect(fifoX, fifoY + k * ROW, fifoW, ROW, 'f-cell' + (t && k === fifoRows - 1 ? ' next' : ''));
    if (t) s += text(fifoX + fifoW / 2, fifoY + k * ROW + ROW / 2 + 5, t.length > 18 ? t.slice(0, 17) + '…' : t, 'f-val small');
  }
  s += rect(fifoX, fifoY, fifoW, fifoRows * ROW, 'f-frame');
  s += text(fifoX + fifoW + 16, fifoY + 50, 'FIFO de', 'f-label', 'start');
  s += text(fifoX + fifoW + 16, fifoY + 70, 'Instrucciones', 'f-label', 'start');
  if (cur.fifo.length > fifoRows) s += text(fifoX + fifoW + 16, fifoY + 92, `+${cur.fifo.length - fifoRows} más`, 'f-small', 'start');
  s += '</g>';

  // cycle box
  s += rect(1360, 40, 90, 50, 'f-cyclebox');
  s += text(1405, 74, cur.step === 0 ? '–' : String(c), 'f-cycle');
  s += text(1405, 112, 'Ciclo', 'f-label');

  // address unit
  s += '<g data-part="Unidad de dirección">';
  s += rect(auX, auY, auW, auH, 'f-box');
  s += text(auX + auW / 2, auY + 20, 'Unidad de', 'f-boxlabel');
  s += text(auX + auW / 2, auY + 38, 'dirección', 'f-boxlabel');
  s += '</g>';

  // load buffer
  const loads = Array.from({ length: L.loads }, (_, k) => 'Load' + (k + 1));
  s += '<g data-part="Buffer de carga">';
  s += text(110, loadY + 40, 'Buffer de', 'f-label');
  s += text(110, loadY + 60, 'Carga', 'f-label');
  s += table(loadX, loadY, [{ key: 'dir', label: 'dir', w: 130 }, { key: 'busy', label: 'BUSY', w: 60 }], loads, cells, prevCells, { busyKey: 'busy' });
  s += '</g>';

  // store buffer
  const stores = Array.from({ length: L.stores }, (_, k) => 'Store' + (k + 1));
  s += '<g data-part="Buffer de almacenamiento">';
  s += text(130, storeY + 70, 'Buffer de', 'f-label');
  s += text(130, storeY + 90, 'almacen', 'f-label');
  s += table(loadX, storeY, [{ key: 'qi', label: 'Qi', w: 60 }, { key: 'dir', label: 'dir', w: 110 }, { key: 'busy', label: 'BUSY', w: 60 }], stores, cells, prevCells, { tagCols: ['qi'], busyKey: 'busy' });
  s += '</g>';

  // data cache
  const memExec = [...execIn('LOAD'), ...execIn('SAVE')];
  s += '<g data-part="Caché de datos">';
  s += rect(dcX, dcacheY, dcW, 44, 'f-green' + (memExec.length ? ' active' : ''));
  s += text(dcX + dcW / 2, dcacheY + 27, 'MEMORIA CACHE DE DATOS', 'f-boxlabel');
  if (memExec.length) s += text(dcX + dcW / 2, dcacheY + 66, 'accede: ' + execLabel(memExec), 'f-exec');
  s += '</g>';
  s += line([[dcX + dcW / 2, dcacheY + 44 + (memExec.length ? 30 : 0)], [dcX + dcW / 2, cdbY - 6]], 'w k', 'ah-k');

  // registers
  s += '<g class="f-registers" data-part="Registros">';
  s += text(regX + 133, regY - 46, 'Registros', 'f-title');
  s += table(regX, regY, REG_COLS, L.regs, cells, prevCells, { tagCols: ['tag'] });
  s += '</g>';

  // reservation stations + functional units
  L.blocks.forEach((b, k) => {
    const bx = rsX[k % 2];
    const by = k < 2 ? rs1Y : rs2Y;
    const uy = k < 2 ? unit1Y : unit2Y;
    const names = Array.from({ length: b.rows }, (_, n) => b.prefix + (n + 1));
    s += `<g data-part="Estaciones ${b.op}">`;
    s += table(bx, by, RS_COLS, names, cells, prevCells, { tagCols: ['qj', 'qk'], busyKey: 'busy' });
    const ex = execIn(b.op);
    const ux = bx + 40, uw = RS_W - 80;
    s += line([[colX(bx, 'vj'), by + b.rows * ROW], [colX(bx, 'vj'), uy - 4]], 'w k', 'ah-k');
    s += line([[colX(bx, 'vk'), by + b.rows * ROW], [colX(bx, 'vk'), uy - 4]], 'w k', 'ah-k');
    s += rect(ux, uy, uw, 44, 'f-cyan' + (ex.length ? ' active' : ''));
    const words = b.unit.split(' ');
    const half = Math.ceil(words.length / 2);
    s += text(ux + uw / 2, uy + 19, words.slice(0, half).join(' '), 'f-boxlabel');
    s += text(ux + uw / 2, uy + 37, words.slice(half).join(' '), 'f-boxlabel');
    if (ex.length) s += text(ux + uw / 2, uy + 64, 'ejecuta: ' + execLabel(ex), 'f-exec');
    s += '</g>';
    const outY = k < 2 && second.length ? midBusY - 6 : cdbY - 6;
    s += line([[ux + uw / 2, uy + 44 + (ex.length ? 30 : 0)], [ux + uw / 2, outY]], 'w k', 'ah-k');
  });

  // CDB label
  const lbl = cdbOn && wb ? `Common Data Bus (CDB): ${cur.station[wb.abs] || '#' + (wb.abs + 1)} + ${res(wb)}` : 'Common Data Bus (CDB) · libre';
  s += '<g data-part="Resultado en el CDB">' + text(cdbL + 10, cdbY + 40, lbl, 'f-cdb', 'start') + '</g>';
  s += `</svg>`;
  el.innerHTML = s;
}
