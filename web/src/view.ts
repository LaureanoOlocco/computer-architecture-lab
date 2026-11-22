/**
 * Table view of one traced cycle: reservation stations, load/store buffers,
 * instruction status and what travels on the CDB.
 *
 * Values are shown symbolically, like the course notes do: "Regs[F4]" is the
 * initial value of F4 and "val(mul.d f0)" the result of that instruction. The
 * engine's numbers are not meaningful (memory is filled with a constant).
 */
import { shortName, type InstSnap, type StepSnap } from './narration.ts';

export interface ViewRow {
  name: string;
  busy: boolean;
  cells: string[];
  /** Columns that hold a tag (Q fields) — drawn as "pending". */
  tagCols: number[];
}

export interface ViewTable {
  key: string;
  title: string;
  head: string[];
  rows: ViewRow[];
}

export interface CdbView {
  tag: string;
  value: string;
  to: string[];
}

export interface InstRow {
  abs: number;
  text: string;
  station: string;
  issue: string;
  exe: string;
  wb: string;
  state: string;
}

const GROUPS: { op: string; prefix: string; title: string; arch: number; kind: 'rs' | 'load' | 'store' }[] = [
  { op: 'ADD', prefix: 'Add', title: 'Estaciones del sumador (Add)', arch: 3, kind: 'rs' },
  { op: 'MUL', prefix: 'Mult', title: 'Estaciones del multiplicador (Mult)', arch: 4, kind: 'rs' },
  { op: 'DIV', prefix: 'Div', title: 'Estaciones del divisor (Div)', arch: 5, kind: 'rs' },
  { op: 'INT', prefix: 'Int', title: 'Estaciones de la unidad entera (Int)', arch: 2, kind: 'rs' },
  { op: 'LOAD', prefix: 'Load', title: 'Buffer de carga', arch: 0, kind: 'load' },
  { op: 'SAVE', prefix: 'Store', title: 'Buffer de almacenamiento', arch: 1, kind: 'store' },
];

const LIVE = new Set(['Issue', 'EXE', 'ExeEnd']);

const STATE_TEXT: Record<string, string> = {
  Issue: 'en estación',
  EXE: 'ejecuta',
  ExeEnd: 'espera CDB',
  WB: 'escribió',
  End: 'terminada',
};

function code(i: InstSnap): string {
  return i.inst.includes(':') ? i.inst.slice(i.inst.indexOf(':') + 1).trim() : i.inst.trim();
}

function operands(i: InstSnap): string[] {
  const c = code(i);
  const rest = c.slice(c.split(/\s+/)[0].length).trim();
  return rest.split(',').map((x) => x.trim());
}

function mnemonic(i: InstSnap): string {
  return code(i).split(/\s+/)[0];
}

/** Value or tag of a source operand, as the station holds it at this cycle. */
function operand(s: StepSnap, i: InstSnap, reg: string | null, wait: number | null, literal: string): { v: string; q: string } {
  const c = s.step - 1;
  if (reg === null) return { v: literal, q: '' };
  if (wait !== null) {
    const p = s.insts.find((x) => x.abs === wait);
    if (p && p.writeBack > 0 && p.writeBack <= c) return { v: `val(${shortName(p)})`, q: '' };
    return { v: '', q: s.station[wait] || (p ? shortName(p) : '?') };
  }
  const writer = s.insts
    .filter((x) => x.abs < i.abs && x.dest === reg && x.op !== 'SAVE' && x.op !== 'BRA')
    .pop();
  return { v: writer ? `val(${shortName(writer)})` : `Regs[${reg}]`, q: '' };
}

/** Program-wide info needed to size the tables (from the last snapshot). */
export function layoutFrom(last: StepSnap, archNum: number[]): { op: string; rows: number }[] {
  const out: { op: string; rows: number }[] = [];
  for (const g of GROUPS) {
    if (!last.insts.some((i) => i.op === g.op)) continue;
    let max = archNum[g.arch] ?? 1;
    for (const i of last.insts) {
      const st = last.station[i.abs];
      if (i.op === g.op && st) max = Math.max(max, parseInt(st.slice(g.prefix.length), 10) || 0);
    }
    out.push({ op: g.op, rows: max });
  }
  return out;
}

export function stationTables(s: StepSnap, layout: { op: string; rows: number }[]): ViewTable[] {
  const holder = new Map<string, InstSnap>();
  for (const i of s.insts) {
    const st = s.station[i.abs];
    if (st && LIVE.has(i.state)) holder.set(st, i);
  }
  return layout.map(({ op, rows }) => {
    const g = GROUPS.find((x) => x.op === op)!;
    const head =
      g.kind === 'rs' ? ['Estación', 'Busy', 'Op', 'Vj', 'Vk', 'Qj', 'Qk']
      : g.kind === 'load' ? ['Buffer', 'Busy', 'Op', 'Dir']
      : ['Buffer', 'Busy', 'Dir', 'Vi', 'Qi'];
    const out: ViewRow[] = [];
    for (let n = 1; n <= rows; n++) {
      const name = g.prefix + n;
      const i = holder.get(name);
      if (!i) {
        out.push({ name, busy: false, cells: [name, 'no', ...head.slice(2).map(() => '')], tagCols: [] });
        continue;
      }
      const ops = operands(i);
      if (g.kind === 'rs') {
        const j = operand(s, i, i.src1, i.w1, ops[1] ?? '');
        const k = operand(s, i, i.src2, i.w2, ops[2] ?? '');
        out.push({ name, busy: true, cells: [name, 'sí', mnemonic(i), j.v, k.v, j.q, k.q], tagCols: [5, 6] });
      } else if (g.kind === 'load') {
        const base = operand(s, i, i.src2, i.w2, '');
        out.push({ name, busy: true, cells: [name, 'sí', `${mnemonic(i)} ${ops[0]}`, ops[1] ?? ''], tagCols: base.q ? [3] : [] });
      } else {
        const v = operand(s, i, i.dest, i.wd, '');
        out.push({ name, busy: true, cells: [name, 'sí', ops[1] ?? '', v.v, v.q], tagCols: [4] });
      }
    }
    return { key: op, title: g.title, head, rows: out };
  });
}

export function instRows(s: StepSnap): InstRow[] {
  const c = s.step - 1;
  return s.insts.map((i) => ({
    abs: i.abs,
    text: code(i),
    station: s.station[i.abs] || '—',
    issue: String(i.issue),
    exe: i.exeStart > 0 && i.exeStart <= c ? (i.exeEnd > 0 && i.exeEnd <= c ? `${i.exeStart}–${i.exeEnd}` : `${i.exeStart}–…`) : '',
    wb: i.writeBack > 0 && i.writeBack <= c ? String(i.writeBack) : '',
    state: STATE_TEXT[i.state] ?? i.state,
  }));
}

/** The result on the CDB during this cycle, and who takes it. */
export function cdbView(prev: StepSnap, s: StepSnap): CdbView | null {
  const c = s.step - 1;
  if (c < 1) return null;
  const w = s.insts.find((i) => i.writeBack === c && i.op !== 'SAVE' && i.op !== 'BRA');
  if (!w) return null;
  const to = s.insts
    .filter((o) => o.abs > w.abs && (o.w1 === w.abs || o.w2 === w.abs || o.wd === w.abs) && (o.exeStart === 0 || o.exeStart > c))
    .map((o) => `${s.station[o.abs] || shortName(o)} (${shortName(o)})`);
  if (w.dest && prev.regs[w.dest]?.occ === w.abs) to.push(`registro ${w.dest}`);
  return { tag: s.station[w.abs] || shortName(w), value: `val(${shortName(w)})`, to };
}
