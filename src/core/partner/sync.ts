// Partner flow: keeping two partners' flows the same.
//
// Each partner keeps a "shared" copy of the flow as many small registers: one
// for the order of the sheets, one per sheet (name, kind, columns), one per
// cell (text, column, the argument it answers, marks) and one per ordered list
// (a sheet's top-level arguments, or the answers to one argument). Every
// register carries a stamp; when the partners' copies are merged, the newer
// stamp wins, register by register. So:
//   - edits to different cells never clash, and
//   - both partners end up with exactly the same flow, whatever order the
//     messages arrive in (merging is order-independent and can be repeated).
// If both type in the SAME cell at the same moment, the later edit wins.
//
// Plain data and pure functions; no screen or network code. The connection
// lives in src/features/partner/.

import { SPEECHES } from '../debate/formats';
import { repairSheet, type ColumnId, type FlowCell, type FlowSheet, type SheetKind } from '../flow/model';

/** A Lamport stamp: `t` counts up, `p` (the partner's random id) breaks ties. */
export interface Stamp {
  t: number;
  p: string;
}

export interface Reg<T> {
  v: T;
  s: Stamp;
}

export type CellData = Omit<FlowCell, 'kids'>;
export interface SheetMeta {
  name: string;
  kind: SheetKind;
  columns: ColumnId[];
}

export interface Shared {
  order: Reg<string[]>;
  /** null = the sheet was deleted. */
  sheets: Record<string, Reg<SheetMeta | null>>;
  /** Key: "sheetId/cellId". null = the cell was deleted. */
  cells: Record<string, Reg<CellData | null>>;
  /** Key: "sheetId/" for top-level arguments, "sheetId/cellId" for the answers to a cell. */
  lists: Record<string, Reg<string[]>>;
}

const ZERO: Stamp = { t: 0, p: '' };

export function emptyShared(): Shared {
  return { order: { v: [], s: ZERO }, sheets: {}, cells: {}, lists: {} };
}

/** Is stamp a newer than stamp b? */
export function later(a: Stamp, b: Stamp): boolean {
  return a.t !== b.t ? a.t > b.t : a.p > b.p;
}

/** The highest time in a shared copy, so the next change can be stamped after it. */
export function clockOf(sh: Shared): number {
  let t = sh.order.s.t;
  for (const map of [sh.sheets, sh.cells, sh.lists] as Record<string, Reg<unknown>>[]) for (const r of Object.values(map)) if (r.s.t > t) t = r.s.t;
  return t;
}

interface Flat {
  order: string[];
  sheets: Record<string, SheetMeta>;
  cells: Record<string, CellData>;
  lists: Record<string, string[]>;
}

function cellData(c: FlowCell): CellData {
  const out: CellData = { id: c.id, col: c.col, parent: c.parent, text: c.text };
  if (c.dropped !== undefined) out.dropped = c.dropped;
  if (c.star) out.star = true;
  if (c.turn) out.turn = true;
  return out;
}

function flatten(sheets: readonly FlowSheet[]): Flat {
  const flat: Flat = { order: sheets.map((s) => s.id), sheets: {}, cells: {}, lists: {} };
  for (const s of sheets) {
    flat.sheets[s.id] = { name: s.name, kind: s.kind, columns: [...s.columns] };
    if (s.roots.length) flat.lists[`${s.id}/`] = [...s.roots];
    for (const c of Object.values(s.cells)) {
      flat.cells[`${s.id}/${c.id}`] = cellData(c);
      if (c.kids.length) flat.lists[`${s.id}/${c.id}`] = [...c.kids];
    }
  }
  return flat;
}

/** JSON with object keys sorted, so two equal flows always give the same text. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/**
 * Record this partner's own changes: compare their flow with what the shared
 * copy shows, and stamp whatever differs. Returns the shared copy unchanged
 * (the same object) if nothing changed.
 */
export function record(sh: Shared, sheets: readonly FlowSheet[], peer: string): Shared {
  const base = flatten(materialize(sh));
  const now = flatten(sheets);
  const s: Stamp = { t: clockOf(sh) + 1, p: peer };
  let changed = false;
  const out: Shared = { order: sh.order, sheets: { ...sh.sheets }, cells: { ...sh.cells }, lists: { ...sh.lists } };
  if (!same(base.order, now.order)) {
    out.order = { v: now.order, s };
    changed = true;
  }
  const diff = <T>(target: Record<string, Reg<T>>, before: Record<string, T>, after: Record<string, T>, gone: T) => {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const value = key in after ? after[key] : gone;
      const old = key in before ? before[key] : gone;
      if (!same(old, value)) {
        target[key] = { v: value, s };
        changed = true;
      }
    }
  };
  diff<SheetMeta | null>(out.sheets, base.sheets, now.sheets, null);
  diff<CellData | null>(out.cells, base.cells, now.cells, null);
  diff<string[]>(out.lists, base.lists, now.lists, []);
  return changed ? out : sh;
}

function mergeMap<T>(a: Record<string, Reg<T>>, b: Record<string, Reg<T>>): Record<string, Reg<T>> {
  const out = { ...a };
  for (const [k, r] of Object.entries(b)) if (!out[k] || later(r.s, out[k].s)) out[k] = r;
  return out;
}

/** Combine two shared copies. The result is the same whichever order they are given in. */
export function merge(a: Shared, b: Shared): Shared {
  return {
    order: later(b.order.s, a.order.s) ? b.order : a.order,
    sheets: mergeMap(a.sheets, b.sheets),
    cells: mergeMap(a.cells, b.cells),
    lists: mergeMap(a.lists, b.lists),
  };
}

const splitKey = (key: string): [string, string] => {
  const at = key.indexOf('/');
  return at < 0 ? [key, ''] : [key.slice(0, at), key.slice(at + 1)];
};

/** Turn a shared copy back into sheets, fixing anything two partners' edits could have tangled. */
export function materialize(sh: Shared): FlowSheet[] {
  const live = Object.keys(sh.sheets).filter((id) => sh.sheets[id].v);
  const ids = [...new Set(sh.order.v.filter((id) => live.includes(id)))];
  for (const id of live.sort()) if (!ids.includes(id)) ids.push(id);

  const cellsBySheet = new Map<string, Record<string, FlowCell>>();
  // Sorted, so both partners build their cells in the same order.
  for (const key of Object.keys(sh.cells).sort()) {
    const r = sh.cells[key];
    if (!r.v) continue;
    const [sid, cid] = splitKey(key);
    if (!cellsBySheet.has(sid)) cellsBySheet.set(sid, {});
    cellsBySheet.get(sid)![cid] = { ...r.v, id: cid, kids: [] };
  }

  return ids.map((sid) => {
    const meta = sh.sheets[sid].v!;
    const cells = cellsBySheet.get(sid) ?? {};
    // Children of each argument, from the cells' own "answers" links.
    const children = new Map<string, string[]>();
    for (const c of Object.values(cells)) {
      const p = c.parent && cells[c.parent] ? c.parent : '';
      if (!children.has(p)) children.set(p, []);
      children.get(p)!.push(c.id);
    }
    // Put them in the order of the newest list; any the list does not mention go at the end.
    const ordered = (p: string) => {
      const mine = children.get(p) ?? [];
      const list = (sh.lists[`${sid}/${p}`]?.v ?? []).filter((id, i, all) => mine.includes(id) && all.indexOf(id) === i);
      return [...list, ...mine.filter((id) => !list.includes(id)).sort()];
    };
    for (const c of Object.values(cells)) {
      c.kids = ordered(c.id);
      if (c.parent && !cells[c.parent]) c.parent = null;
    }
    return repairSheet({ id: sid, name: meta.name, kind: meta.kind, columns: [...meta.columns], roots: ordered(''), cells });
  });
}

/** True if two lists of sheets hold the same flow. */
export function sameSheets(a: readonly FlowSheet[], b: readonly FlowSheet[]): boolean {
  return a === b || same(flatten(a), flatten(b));
}

/**
 * Re-use the objects of the old flow wherever nothing changed, so the flow on
 * screen only re-draws (and only disturbs typing in) the cells that really changed.
 */
export function keepIdentity(prev: readonly FlowSheet[], next: FlowSheet[]): FlowSheet[] {
  if (sameSheets(prev, next)) return prev as FlowSheet[];
  return next.map((n) => {
    const p = prev.find((s) => s.id === n.id);
    if (!p) return n;
    if (same(p, n)) return p;
    const cells: Record<string, FlowCell> = {};
    for (const [id, c] of Object.entries(n.cells)) cells[id] = p.cells[id] && same(p.cells[id], c) ? p.cells[id] : c;
    return { ...n, cells };
  });
}

// ---------------------------------------------------------------------------
// Checking what the partner sends. It comes over the network, so every field
// is checked and anything odd is dropped before it can reach the flow.
// ---------------------------------------------------------------------------

export const LIMITS = { sheets: 60, cells: 20000, text: 5000, idLength: 64, lists: 25000 } as const;

const KINDS: readonly SheetKind[] = ['case', 'da', 'cp', 'k', 't', 'theory', 'other'];
const COLUMNS: readonly string[] = [...SPEECHES, 'BLOCK'];
const RESERVED = new Set(['__proto__', 'constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf']);
const isId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= LIMITS.idLength && /^[^/\s"'<>`\\]+$/.test(v) && !RESERVED.has(v);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function stamp(v: unknown): Stamp | null {
  if (!isObj(v)) return null;
  const t = v.t;
  const p = v.p;
  if (typeof t !== 'number' || !Number.isInteger(t) || t < 0 || t > 1e12) return null;
  if (typeof p !== 'string' || p.length > LIMITS.idLength) return null;
  return { t, p };
}

function idList(v: unknown, max: number): string[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  return v.every(isId) ? [...v] : null;
}

function sheetMeta(v: unknown): SheetMeta | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  if (typeof v.name !== 'string' || !KINDS.includes(v.kind as SheetKind)) return undefined;
  if (!Array.isArray(v.columns) || !v.columns.length || v.columns.length > 9 || !v.columns.every((c) => COLUMNS.includes(c as string))) return undefined;
  return { name: v.name.slice(0, 80), kind: v.kind as SheetKind, columns: v.columns as ColumnId[] };
}

function cell(v: unknown, cid: string): CellData | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  if (typeof v.text !== 'string' || typeof v.col !== 'number' || !Number.isInteger(v.col) || v.col < 0 || v.col > 8) return undefined;
  if (v.parent !== null && !isId(v.parent)) return undefined;
  const out: CellData = { id: cid, col: v.col, parent: v.parent as string | null, text: v.text.slice(0, LIMITS.text) };
  if (typeof v.dropped === 'boolean') out.dropped = v.dropped;
  if (v.star === true) out.star = true;
  if (v.turn === true) out.turn = true;
  return out;
}

/** Check a shared copy received from the partner. Returns null if it is not usable at all. */
export function validateShared(input: unknown): Shared | null {
  if (!isObj(input) || !isObj(input.order) || !isObj(input.sheets) || !isObj(input.cells) || !isObj(input.lists)) return null;
  const orderStamp = stamp(input.order.s);
  const order = idList(input.order.v, LIMITS.sheets * 4);
  if (!orderStamp || !order) return null;
  const out: Shared = { order: { v: order, s: orderStamp }, sheets: {}, cells: {}, lists: {} };

  const sheetEntries = Object.entries(input.sheets);
  if (sheetEntries.length > LIMITS.sheets * 4) return null;
  for (const [id, r] of sheetEntries) {
    if (!isId(id) || !isObj(r)) continue;
    const s = stamp(r.s);
    const v = sheetMeta(r.v);
    if (s && v !== undefined) out.sheets[id] = { v, s };
  }
  const cellEntries = Object.entries(input.cells);
  if (cellEntries.length > LIMITS.cells) return null;
  for (const [key, r] of cellEntries) {
    const [sid, cid] = splitKey(key);
    if (!isId(sid) || !isId(cid) || !isObj(r)) continue;
    const s = stamp(r.s);
    const v = cell(r.v, cid);
    if (s && v !== undefined) out.cells[key] = { v, s };
  }
  const listEntries = Object.entries(input.lists);
  if (listEntries.length > LIMITS.lists) return null;
  for (const [key, r] of listEntries) {
    const [sid, cid] = splitKey(key);
    if (!isId(sid) || (cid !== '' && !isId(cid)) || !isObj(r)) continue;
    const s = stamp(r.s);
    const v = idList(r.v, 2000);
    if (s && v) out.lists[key] = { v, s };
  }
  return out;
}

/** Does this flow have anything written in it? (An untouched new round does not.) */
export function hasContent(sheets: readonly FlowSheet[]): boolean {
  return sheets.some((s) => Object.values(s.cells).some((c) => c.text.trim()));
}
