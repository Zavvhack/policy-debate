import { describe, expect, it } from 'vitest';
import { breakChances, makeBracket, parseBracketLines } from '../../src/core/tournament/calc';

describe('breakChances', () => {
  it('undefeated teams clear and winless teams do not', () => {
    const r = breakChances({ teams: 60, rounds: 6, breakSize: 16, sims: 800 });
    expect(r.rows.map((x) => x.record)).toEqual(['6-0', '5-1', '4-2', '3-3', '2-4', '1-5', '0-6']);
    expect(r.rows[0].chance).toBeGreaterThanOrEqual(97);
    expect(r.rows[0].verdict).toBe('clears');
    expect(r.rows[6].chance).toBe(0);
    expect(r.rows[6].verdict).toBe('out');
  });

  it('chances never go up as records get worse', () => {
    const r = breakChances({ teams: 80, rounds: 6, breakSize: 32, sims: 800 });
    for (let i = 1; i < r.rows.length; i++) expect(r.rows[i].chance).toBeLessThanOrEqual(r.rows[i - 1].chance);
  });

  it('the average teams at each record add up to the field', () => {
    const r = breakChances({ teams: 41, rounds: 5, breakSize: 8, sims: 600 });
    const sum = r.rows.reduce((n, x) => n + x.teams, 0);
    expect(sum).toBeGreaterThan(40.5);
    expect(sum).toBeLessThan(41.5);
  });

  it('gives the same answer every time and keeps inputs in range', () => {
    const a = breakChances({ teams: 30, rounds: 4, breakSize: 8, sims: 400 });
    expect(breakChances({ teams: 30, rounds: 4, breakSize: 8, sims: 400 })).toEqual(a);
    const odd = breakChances({ teams: -5, rounds: 99, breakSize: 1000, sims: 1 });
    expect(odd.teams).toBe(2);
    expect(odd.rounds).toBe(12);
    expect(odd.breakSize).toBe(2);
  });
});

describe('makeBracket', () => {
  it('seeds by wins then speaks and gives the top seeds byes', () => {
    const teams = Array.from({ length: 12 }, (_, i) => ({ name: `T${i}`, wins: i % 3, speaks: 100 + i }));
    const b = makeBracket(teams);
    expect(b.size).toBe(16);
    expect(b.byes).toBe(4);
    expect(b.rounds.map((r) => r.name)).toEqual(['Octafinals', 'Quarterfinals', 'Semifinals', 'Finals']);
    const first = b.rounds[0].matches;
    expect(first.filter((m) => m.b === null).map((m) => m.a.seed).sort((x, y) => x - y)).toEqual([1, 2, 3, 4]);
    expect(b.champion?.seed).toBe(1);
  });

  it('pairs 1 v 8, 4 v 5, 2 v 7, 3 v 6 in quarters, so 1 and 2 meet only in the final', () => {
    const b = makeBracket(Array.from({ length: 8 }, (_, i) => ({ name: `Seed ${i + 1}`, wins: 8 - i })));
    expect(b.rounds[0].matches.map((m) => `${m.a.seed}v${m.b?.seed}`)).toEqual(['1v8', '4v5', '2v7', '3v6']);
    expect(b.rounds[1].matches.map((m) => `${m.a.seed}v${m.b?.seed}`)).toEqual(['1v4', '2v3']);
    expect(b.rounds[2].matches[0].a.seed).toBe(1);
    expect(b.rounds[2].matches[0].b?.seed).toBe(2);
  });

  it('handles tiny fields', () => {
    expect(makeBracket([]).rounds).toEqual([]);
    expect(makeBracket([{ name: 'Only' }]).champion?.name).toBe('Only');
    expect(makeBracket([{ name: 'A', wins: 1 }, { name: 'B' }]).rounds[0].name).toBe('Finals');
  });
});

describe('parseBracketLines', () => {
  it('reads commas or tabs and skips blank lines', () => {
    expect(parseBracketLines('Northside AC, 5, 172.5\n\nWest MS\t4\t170')).toEqual([
      { name: 'Northside AC', wins: 5, speaks: 172.5 },
      { name: 'West MS', wins: 4, speaks: 170 },
    ]);
  });
});
