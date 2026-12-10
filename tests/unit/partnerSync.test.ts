import { describe, expect, it } from 'vitest';
import { addChild, addRoot, createSheet, removeCell, reparent, updateCell, type FlowSheet } from '../../src/core/flow/model';
import { emptyShared, hasContent, keepIdentity, materialize, merge, record, sameSheets, validateShared, type Shared } from '../../src/core/partner/sync';

/** A small flow: a case sheet with one 1AC argument and one 1NC answer. */
function startFlow(): FlowSheet[] {
  let s = createSheet('Case', 'case', false);
  const a = addRoot(s, 0, null, 'Uninsured advantage');
  s = a.sheet;
  const b = addChild(s, a.id, 'answer', 'No solvency');
  if (!b) throw new Error('no child');
  return [b.sheet];
}

/** Two partners who start from the same flow. */
function pair() {
  const flow = startFlow();
  const shared = record(emptyShared(), flow, 'A');
  return { flow, a: shared, b: JSON.parse(JSON.stringify(shared)) as Shared };
}

const textOf = (sheets: FlowSheet[]) =>
  sheets.map((s) => Object.values(s.cells).map((c) => c.text).sort()).flat();

describe('partner flow sync', () => {
  it('round-trips a flow through the shared copy unchanged', () => {
    const { flow, a } = pair();
    expect(sameSheets(materialize(a), flow)).toBe(true);
    // Recording the same flow again changes nothing.
    expect(record(a, flow, 'A')).toBe(a);
  });

  it('merges edits to different cells from both partners', () => {
    const { flow } = pair();
    let a = record(emptyShared(), flow, 'A');
    let b = a;
    const sheet = flow[0];
    const [root] = sheet.roots;
    const [kid] = sheet.cells[root].kids;
    a = record(a, [updateCell(sheet, root, { text: 'Uninsured advantage: 26 million' })], 'A');
    b = record(b, [updateCell(sheet, kid, { text: 'No solvency: costs' })], 'B');
    const ab = materialize(merge(a, b));
    const ba = materialize(merge(b, a));
    expect(sameSheets(ab, ba)).toBe(true);
    expect(textOf(ab)).toEqual(['No solvency: costs', 'Uninsured advantage: 26 million']);
  });

  it('keeps answers both partners add to the same argument, in the same order on both sides', () => {
    const { flow } = pair();
    const base = record(emptyShared(), flow, 'A');
    const sheet = flow[0];
    const [root] = sheet.roots;
    const a = record(base, [addChild(sheet, root, 'answer', 'Link turn')!.sheet], 'A');
    const b = record(base, [addChild(sheet, root, 'answer', 'Impact defense')!.sheet], 'B');
    const ab = materialize(merge(a, b));
    expect(sameSheets(ab, materialize(merge(b, a)))).toBe(true);
    expect(ab[0].cells[root].kids.map((id) => ab[0].cells[id].text)).toEqual(expect.arrayContaining(['No solvency', 'Link turn', 'Impact defense']));
    expect(ab[0].cells[root].kids).toHaveLength(3);
  });

  it('a delete on one side removes the cell on both', () => {
    const { flow } = pair();
    const base = record(emptyShared(), flow, 'A');
    const sheet = flow[0];
    const kid = sheet.cells[sheet.roots[0]].kids[0];
    const a = record(base, [removeCell(sheet, kid, true)], 'A');
    const merged = materialize(merge(a, base));
    expect(Object.keys(merged[0].cells)).toHaveLength(1);
    expect(materialize(merge(base, a))[0].cells[kid]).toBeUndefined();
  });

  it('the same cell edited by both: the later edit wins on both sides', () => {
    const { flow } = pair();
    const base = record(emptyShared(), flow, 'A');
    const sheet = flow[0];
    const root = sheet.roots[0];
    const a = record(base, [updateCell(sheet, root, { text: 'from A' })], 'A');
    const b = record(record(base, [updateCell(sheet, root, { text: 'B first' })], 'B'), [updateCell(sheet, root, { text: 'from B, later' })], 'B');
    expect(materialize(merge(a, b))[0].cells[root].text).toBe('from B, later');
    expect(materialize(merge(b, a))[0].cells[root].text).toBe('from B, later');
  });

  it('two partners making a loop of links still get a valid flow', () => {
    // The flow model cannot make a loop on one computer, but two partners'
    // edits combined could. Build such a combination by hand.
    const sheet = createSheet('DA', 'da', false);
    const st = { t: 1, p: 'A' };
    const sh: Shared = {
      order: { v: [sheet.id], s: st },
      sheets: { [sheet.id]: { v: { name: 'DA', kind: 'da', columns: sheet.columns }, s: st } },
      cells: {
        [`${sheet.id}/x`]: { v: { id: 'x', col: 0, parent: 'y', text: 'Link' }, s: st },
        [`${sheet.id}/y`]: { v: { id: 'y', col: 1, parent: 'x', text: 'Impact' }, s: st },
      },
      lists: {},
    };
    const x = { id: 'x' };
    const y = { id: 'y' };
    const out = materialize(sh)[0];
    // Both cells are still shown, and the tree has no loop.
    expect(Object.keys(out.cells).sort()).toEqual([x.id, y.id].sort());
    const seen = new Set<string>();
    const walk = (id: string) => {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      out.cells[id].kids.forEach(walk);
    };
    out.roots.forEach(walk);
    expect(seen.size).toBe(2);
  });

  it('new sheets from both partners all appear', () => {
    const { flow } = pair();
    const base = record(emptyShared(), flow, 'A');
    const a = record(base, [...flow, createSheet('Econ DA', 'da', false)], 'A');
    const b = record(base, [...flow, createSheet('States CP', 'cp', false)], 'B');
    expect(materialize(merge(a, b)).map((s) => s.name).sort()).toEqual(['Case', 'Econ DA', 'States CP']);
  });

  it('merging is repeatable and order-independent', () => {
    const { a } = pair();
    expect(merge(a, a)).toEqual(a);
    const b = record(a, [createSheet('K', 'k', false)], 'B');
    expect(merge(merge(a, b), b)).toEqual(merge(a, b));
  });
});

describe('validateShared', () => {
  it('accepts a real shared copy, unchanged', () => {
    const { a } = pair();
    expect(validateShared(JSON.parse(JSON.stringify(a)))).toEqual(a);
  });

  it('rejects junk and drops bad parts', () => {
    expect(validateShared(null)).toBeNull();
    expect(validateShared({ order: 'x' })).toBeNull();
    const { a } = pair();
    const bad = JSON.parse(JSON.stringify(a));
    const [key] = Object.keys(bad.cells);
    bad.cells[key].v.text = 42;
    bad.cells['__proto__/x'] = { v: { text: 'hi', col: 0, parent: null }, s: { t: 1, p: 'Z' } };
    bad.sheets.evil = { v: { name: 'x', kind: 'nope', columns: ['1AC'] }, s: { t: 1, p: 'Z' } };
    bad.cells['s/c'] = { v: { text: 'x', col: 99, parent: null }, s: { t: 1, p: 'Z' } };
    const out = validateShared(bad)!;
    expect(out.cells[key]).toBeUndefined();
    expect(out.cells['s/c']).toBeUndefined();
    expect(out.sheets.evil).toBeUndefined();
    expect(Object.getPrototypeOf(out.cells)).toBe(Object.prototype);
  });

  it('cuts very long text', () => {
    const { a } = pair();
    const big = JSON.parse(JSON.stringify(a));
    const [key] = Object.keys(big.cells);
    big.cells[key].v.text = 'x'.repeat(100000);
    expect(validateShared(big)!.cells[key].v!.text.length).toBe(5000);
  });
});

describe('helpers', () => {
  it('keeps unchanged sheets and cells as the same objects', () => {
    const flow = startFlow();
    const sheet = flow[0];
    const root = sheet.roots[0];
    const kid = sheet.cells[root].kids[0];
    const next = [updateCell(sheet, kid, { text: 'changed' })];
    const kept = keepIdentity(flow, JSON.parse(JSON.stringify(next)));
    expect(kept[0].cells[root]).toBe(sheet.cells[root]);
    expect(kept[0].cells[kid]).not.toBe(sheet.cells[kid]);
    expect(keepIdentity(flow, JSON.parse(JSON.stringify(flow)))).toBe(flow);
  });

  it('knows an untouched round from a flowed one', () => {
    expect(hasContent([createSheet('Case', 'case', false)])).toBe(false);
    expect(hasContent(startFlow())).toBe(true);
  });
});
