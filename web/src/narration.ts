/**
 * Cycle trace and per-cycle narration for the Tomasulo simulator UI.
 *
 * The engine (engine/mainLogic.ts) only moves forward and exposes raw state.
 * This module records a snapshot after every parseStep() so the UI can:
 *  - jump to any simulated cycle (forward or backward),
 *  - show the register status table (Qi) with reservation-station names,
 *  - explain in words what happened in each cycle.
 *
 * It only READS engine state; it never changes the engine, so the fidelity
 * test (timing vs. the Java golden) is unaffected.
 *
 * Cycle numbering: parseStep() stamps issue/exe/WB with CycleNumCur BEFORE
 * incrementing it, so the events of step k carry cycle number k - 1 in the
 * timing table.
 */
import type { MainLogic, InstructionInfo } from './engine/mainLogic.ts';

export interface InstSnap {
  abs: number;
  inst: string;
  op: string;
  operation: string;
  dest: string | null;
  src1: string | null;
  src2: string | null;
  w1: number | null;
  w2: number | null;
  wd: number | null;
  jumpLabel: string | null;
  issue: number;
  exeStart: number;
  exeEnd: number;
  writeBack: number;
  state: string;
}

export interface RegSnap {
  ready: boolean;
  occ: number;
}

export interface StepSnap {
  /** Number of parseStep() calls done (0 = before the first cycle). */
  step: number;
  issued: number;
  isEnd: boolean;
  /** Line the engine will try to issue next (before the following step). */
  nextLine: string | null;
  /** Instructions still waiting in the FIFO, next to issue first (up to 8). */
  fifo: string[];
  /** Issued instructions in program (issue) order. */
  insts: InstSnap[];
  /** Register status for every register the program mentions. */
  regs: Record<string, RegSnap>;
  /** Reservation-station name of each issued instruction (by absoluteIndex). */
  station: Record<number, string>;
}

export type EventKind = 'issue' | 'stall' | 'exec' | 'end' | 'cdb' | 'program';

export interface CycleEvent {
  kind: EventKind;
  title: string;
  text: string;
  tags: string[];
  /** Instructions involved (absoluteIndex), for highlighting. */
  insts: number[];
  /** Which of Tomasulo's three ideas the event shows (1 station, 2 renaming, 3 CDB). */
  ideas?: number[];
}

const STATION_PREFIX: Record<string, string> = {
  LOAD: 'Load',
  SAVE: 'Store',
  INT: 'Int',
  ADD: 'Add',
  MUL: 'Mult',
  DIV: 'Div',
};

const LIVE = new Set(['Issue', 'EXE', 'ExeEnd']);

function snapInst(ii: InstructionInfo): InstSnap {
  return {
    abs: ii.absoluteIndex,
    inst: ii.inst,
    op: ii.op,
    operation: ii.operation,
    dest: ii.DestReg,
    src1: ii.SourceReg1,
    src2: ii.SourceReg2,
    w1: ii.waiForIndexReg1,
    w2: ii.waiForIndexReg2,
    wd: ii.waiForIndexDest,
    jumpLabel: ii.jumpLabel,
    issue: ii.issue,
    exeStart: ii.exeStart,
    exeEnd: ii.exeEnd,
    writeBack: ii.writeBack,
    state: ii.state,
  };
}

/** Registers named anywhere in the program text, F first, then R, by number. */
export function programRegisters(lines: string[]): string[] {
  const set = new Set<string>();
  for (const line of lines) {
    const code = line.split(';')[0];
    const body = code.includes(':') ? code.slice(code.indexOf(':') + 1) : code;
    const operands = body.trim().split(/\s+/).slice(1).join(' ');
    for (const m of operands.matchAll(/\b([rRfF])\$?(\d{1,2})\b/g)) {
      set.add(m[1].toUpperCase() + m[2]);
    }
  }
  const key = (r: string) => (r[0] === 'F' ? 0 : 100) + parseInt(r.slice(1), 10);
  return [...set].sort((a, b) => key(a) - key(b));
}

/**
 * Register status as the course defines it: Qi names the LAST issued
 * instruction that writes the register, until that instruction writes back.
 * (The engine marks a register ready when the producer finishes executing,
 * one cycle before the CDB write; the tables follow the textbook instead.)
 */
function regOf(insts: InstSnap[], name: string): RegSnap {
  let last: InstSnap | undefined;
  for (const i of insts) if (i.dest === name && i.op !== 'SAVE' && i.op !== 'BRA') last = i;
  return last ? { ready: last.writeBack > 0, occ: last.abs } : { ready: true, occ: -1 };
}

/** Capture the engine state after `step` parseStep() calls. */
export function snapshot(logic: MainLogic, step: number, regNames: string[], prev: StepSnap | null): StepSnap {
  const insts = logic.OperationInfoStation.map(snapInst).sort((a, b) => a.abs - b.abs);
  const station: Record<number, string> = prev ? { ...prev.station } : {};
  // Slots held by instructions that were already issued and are still in a station.
  const used: Record<string, Set<string>> = {};
  for (const s of insts) {
    if (station[s.abs] && LIVE.has(s.state)) {
      (used[s.op] ??= new Set()).add(station[s.abs]);
    }
  }
  for (const s of insts) {
    if (station[s.abs] !== undefined) continue;
    const prefix = STATION_PREFIX[s.op];
    if (!prefix) {
      station[s.abs] = '';
      continue;
    }
    const taken = (used[s.op] ??= new Set());
    let i = 1;
    while (taken.has(prefix + i)) i++;
    station[s.abs] = prefix + i;
    taken.add(prefix + i);
  }
  const regs: Record<string, RegSnap> = {};
  for (const r of regNames) regs[r] = regOf(insts, r);
  const nextLine = logic.isEnd ? null : logic.InstructionFullList[logic.instructionLineCur] ?? null;
  const fifo: string[] = [];
  if (!logic.isEnd) {
    for (let k = logic.instructionLineCur; k < logic.InstructionFullList.length && fifo.length < 8; k++) {
      const line = (logic.InstructionFullList[k] ?? '').split(';')[0].trim();
      if (line && !/^\w+:\s*$/.test(line)) fifo.push(line);
    }
  }
  return { step, issued: logic.totalInstructionNum, isEnd: logic.isEnd, nextLine, fifo, insts, regs, station };
}

function latencyOf(op: string, cycles: number[]): number {
  switch (op) {
    case 'LOAD': return cycles[0];
    case 'SAVE': return cycles[1];
    case 'INT': return cycles[2];
    case 'ADD': return cycles[3];
    case 'MUL': return cycles[4];
    case 'DIV': return cycles[5];
    default: return 1;
  }
}

/** Mnemonic and destination as written in the program, e.g. "mul.d f0". */
export function shortName(i: InstSnap): string {
  const code = i.inst.includes(':') ? i.inst.slice(i.inst.indexOf(':') + 1) : i.inst;
  const [mnemonic = '', operands = ''] = code.trim().split(/\s+/, 2);
  const first = operands.split(',')[0];
  return i.op === 'BRA' || !first ? code.trim() : `${mnemonic} ${first}`;
}

/** "mul.d f0 (Mult1)": how an instruction is named in the narration. */
function who(s: StepSnap, abs: number): string {
  const i = s.insts.find((x) => x.abs === abs);
  const name = i ? shortName(i) : `instrucción ${abs + 1}`;
  const st = s.station[abs];
  return st ? `${name} (${st})` : name;
}

/** Source operands as (register, producer it waits on or null). */
function sources(i: InstSnap): [string, number | null][] {
  const out: [string, number | null][] = [];
  if (i.op === 'SAVE' && i.dest) out.push([i.dest, i.wd]);
  if (i.src1) out.push([i.src1, i.w1]);
  if (i.src2) out.push([i.src2, i.w2]);
  return out;
}

function writesRegister(i: InstSnap): boolean {
  return i.dest !== null && i.op !== 'SAVE' && i.op !== 'BRA';
}

/** Explain what happened between `prev` and `cur` (one parseStep). */
export function narrate(prev: StepSnap, cur: StepSnap, cycles: number[]): CycleEvent[] {
  const c = cur.step - 1;
  const ev: CycleEvent[] = [];
  const byAbs = new Map(cur.insts.map((i) => [i.abs, i]));

  // 1. Escritura por el CDB
  for (const i of cur.insts) {
    if (c < 1 || i.writeBack !== c || i.op === 'BRA') continue;
    const st = cur.station[i.abs];
    if (i.op === 'SAVE') {
      ev.push({ kind: 'cdb', title: 'Escritura en memoria', tags: [], insts: [i.abs],
        text: `El store ${who(cur, i.abs)} escribe su valor en memoria. ${st} queda libre.` });
      continue;
    }
    const receivers = cur.insts.filter((o) => o.abs > i.abs && (o.w1 === i.abs || o.w2 === i.abs || o.wd === i.abs) && (o.exeStart === 0 || o.exeStart > c));
    const parts = [`${who(cur, i.abs)} difunde su resultado por el CDB con la etiqueta ${st}.`];
    const tags: string[] = [];
    if (receivers.length) {
      parts.push(`Lo ${receivers.length > 1 ? 'reciben' : 'recibe'} ${receivers.map((o) => who(cur, o.abs)).join(', ')}: ${receivers.length > 1 ? 'esperaban' : 'esperaba'} esa etiqueta.`);
      tags.push('LDE resuelto');
    }
    if (i.dest) {
      const before = prev.regs[i.dest];
      if (before && before.occ !== i.abs) {
        parts.push(`${i.dest} no se actualiza: su Qi apunta a ${who(cur, before.occ)}, que lo escribe después.`);
        tags.push('EDE eliminado');
      } else {
        parts.push(`${i.dest} tenía Qi = ${st}: se actualiza y Qi queda en cero.`);
      }
    }
    parts.push(`${st} queda libre.`);
    ev.push({ kind: 'cdb', title: 'Escritura (CDB)', text: parts.join(' '), tags, insts: [i.abs, ...receivers.map((o) => o.abs)] });
  }

  // 2. Inicio y fin de ejecución
  for (const i of cur.insts) {
    if (c >= 1 && i.exeStart === c && i.state !== 'Issue') {
      const waited = sources(i).some(([, w]) => w !== null);
      const lat = i.op === 'BRA' ? 1 : latencyOf(i.op, cycles);
      ev.push({ kind: 'exec', title: 'Ejecución', insts: [i.abs], tags: waited ? ['LDE resuelto'] : [],
        text: `${who(cur, i.abs)} empieza a ejecutar: ${lat} ciclo${lat === 1 ? '' : 's'}.` + (waited ? ' Esperó en su estación hasta tener todos sus operandos.' : '') });
    }
    if (c >= 1 && i.exeEnd === c && i.exeStart !== c) {
      ev.push({ kind: 'end', title: 'Fin de ejecución', insts: [i.abs], tags: [],
        text: i.op === 'BRA'
          ? `El salto ${who(cur, i.abs)} se resuelve${i.jumpLabel ? ` (destino: ${i.jumpLabel.split(',').pop()})` : ''}.`
          : `${who(cur, i.abs)} termina de ejecutar. En el ciclo siguiente escribe su resultado.` });
    }
  }

  // 3. Issue
  const fresh = cur.insts.filter((i) => i.abs >= prev.issued);
  for (const i of fresh) {
    const st = cur.station[i.abs];
    if (i.op === 'BRA') {
      ev.push({ kind: 'issue', title: 'Issue', tags: [], insts: [i.abs], text: `Se emite el salto ${shortName(i)}. En este simulador no ocupa estación de reserva.` });
      continue;
    }
    const parts = [`Se emite ${i.inst.includes(':') ? i.inst.slice(i.inst.indexOf(':') + 1).trim() : i.inst} en ${st}.`];
    const tags: string[] = [];
    for (const [r, w] of sources(i)) {
      if (w !== null) {
        parts.push(`${r} todavía no está: lo produce ${who(cur, w)}, así que la estación guarda la etiqueta ${cur.station[w] || who(cur, w)} y espera.`);
        if (!tags.includes('LDE: espera')) tags.push('LDE: espera');
      } else {
        parts.push(`${r} está disponible: se copia su valor en la estación.`);
      }
    }
    if (writesRegister(i) && i.dest) {
      const before = prev.regs[i.dest];
      if (before && !before.ready && before.occ !== i.abs && byAbs.has(before.occ)) {
        parts.push(`Qi(${i.dest}) pasa de ${cur.station[before.occ] || who(cur, before.occ)} a ${st}: el resultado anterior ya no va a escribir ${i.dest}.`);
        tags.push('EDE eliminado');
      } else {
        parts.push(`Qi(${i.dest}) ← ${st}.`);
      }
      const readers = cur.insts.filter((o) => o.abs < i.abs && LIVE.has(o.state) && sources(o).some(([r, w]) => r === i.dest && w === null));
      if (readers.length) {
        parts.push(`${readers.map((o) => who(cur, o.abs)).join(' y ')} ya ${readers.length > 1 ? 'copiaron' : 'copió'} ${i.dest}, así que esta escritura no ${readers.length > 1 ? 'las' : 'la'} afecta.`);
        tags.push('EDL eliminado');
      }
    }
    ev.push({ kind: 'issue', title: 'Issue', text: parts.join(' '), tags, insts: [i.abs] });
  }

  // 4. Sin emisión
  if (!fresh.length && !prev.isEnd) {
    const line = (prev.nextLine ?? '').split(';')[0].trim();
    const opcode = (line.includes(':') ? line.slice(line.indexOf(':') + 1) : line).trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (cur.isEnd) {
      ev.push({ kind: 'program', title: 'Fin del programa', tags: [], insts: [], text: 'No quedan instrucciones por emitir. Las que están en vuelo siguen hasta terminar.' });
    } else if (opcode === 'nop') {
      ev.push({ kind: 'program', title: 'NOP', tags: [], insts: [], text: 'La NOP se descarta sin ocupar estación.' });
    } else if (line) {
      ev.push({ kind: 'stall', title: 'Issue detenido', tags: ['Estructural'], insts: [],
        text: `No se emite ${line}: hay demasiadas instrucciones en vuelo y la cola de operaciones está llena. Espera a que termine la más antigua.` });
    }
  }
  for (const e of ev) {
    if (e.kind === 'issue') e.ideas = e.title === 'Issue' && !e.text.startsWith('Se emite el salto') ? [1, 2] : [];
    else if (e.kind === 'exec') e.ideas = e.tags.length ? [1] : [];
    else if (e.kind === 'cdb') e.ideas = e.title === 'Escritura (CDB)' ? [3] : [];
    else e.ideas = [];
  }
  return ev;
}
