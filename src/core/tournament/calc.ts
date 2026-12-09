// Tournament maths: which prelim records break, and how the elimination bracket is seeded.
// Pure functions, no screen code: everything here works offline.

/** A small, fast random number generator, so the same inputs always give the same answer. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number): number {
  let u = 0;
  let v = 0;
  while (!u) u = rand();
  while (!v) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface BreakInput {
  /** Teams entered. */
  teams: number;
  /** Preliminary rounds. */
  rounds: number;
  /** Teams that clear to elims. */
  breakSize: number;
  /** Rounds paired at random before power-matching starts (usually 2). */
  randomRounds?: number;
  /** How many tournaments to simulate. More = steadier numbers, slower. */
  sims?: number;
}

export interface BreakRow {
  /** "4-2" */
  record: string;
  wins: number;
  /** Average number of teams that finish with this record. */
  teams: number;
  /** Chance that a team with this record clears, 0-100. */
  chance: number;
  verdict: 'clears' | 'likely' | 'bubble' | 'out';
}

export const BREAK_LIMITS = { teams: [2, 400], rounds: [1, 12], sims: [200, 20000] } as const;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : lo)));

/**
 * Simulate many power-matched tournaments: teams have hidden strengths, win
 * against each other by a logistic chance, are paired within win brackets
 * after the random rounds, and are ranked by wins then speaker points.
 */
export function breakChances(input: BreakInput): { rows: BreakRow[]; teams: number; rounds: number; breakSize: number; sims: number } {
  const teams = clamp(input.teams, BREAK_LIMITS.teams[0], BREAK_LIMITS.teams[1]);
  const rounds = clamp(input.rounds, BREAK_LIMITS.rounds[0], BREAK_LIMITS.rounds[1]);
  const breakSize = clamp(input.breakSize, 1, teams);
  const randomRounds = clamp(input.randomRounds ?? 2, 0, rounds);
  const sims = clamp(input.sims ?? 3000, BREAK_LIMITS.sims[0], BREAK_LIMITS.sims[1]);
  const rand = rng(7 + teams * 131 + rounds * 17 + breakSize);
  const seen = Array.from({ length: rounds + 1 }, () => ({ count: 0, broke: 0 }));
  const skill = new Float64Array(teams);
  const wins = new Int32Array(teams);
  const speaks = new Float64Array(teams);
  const order = Array.from({ length: teams }, (_, i) => i);

  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < teams; i++) {
      skill[i] = normal(rand);
      wins[i] = 0;
      speaks[i] = 0;
    }
    for (let r = 0; r < rounds; r++) {
      if (r < randomRounds) {
        for (let i = teams - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      } else {
        order.sort((a, b) => wins[b] - wins[a] || speaks[b] - speaks[a]);
      }
      for (let i = 0; i + 1 < teams; i += 2) {
        const a = order[i];
        const b = order[i + 1];
        const pa = 1 / (1 + Math.exp(-1.25 * (skill[a] - skill[b])));
        if (rand() < pa) wins[a]++;
        else wins[b]++;
        speaks[a] += 28.5 + 0.35 * skill[a] + 0.3 * normal(rand);
        speaks[b] += 28.5 + 0.35 * skill[b] + 0.3 * normal(rand);
      }
      if (teams % 2) wins[order[teams - 1]]++; // a bye counts as a win
    }
    const ranked = [...order].sort((a, b) => wins[b] - wins[a] || speaks[b] - speaks[a]);
    ranked.forEach((t, place) => {
      seen[wins[t]].count++;
      if (place < breakSize) seen[wins[t]].broke++;
    });
  }

  const rows: BreakRow[] = [];
  for (let w = rounds; w >= 0; w--) {
    const x = seen[w];
    const chance = x.count ? (x.broke / x.count) * 100 : 0;
    rows.push({
      record: `${w}-${rounds - w}`,
      wins: w,
      teams: Math.round((x.count / sims) * 10) / 10,
      chance: Math.round(chance * 10) / 10,
      verdict: chance >= 97 ? 'clears' : chance >= 50 ? 'likely' : chance > 3 ? 'bubble' : 'out',
    });
  }
  return { rows, teams, rounds, breakSize, sims };
}

export interface BracketTeam {
  name: string;
  wins: number;
  speaks: number;
  seed: number;
}

export interface BracketMatch {
  a: BracketTeam;
  /** Null when `a` has a bye. */
  b: BracketTeam | null;
}

export interface Bracket {
  /** The bracket size (a power of two). */
  size: number;
  teams: number;
  byes: number;
  rounds: { name: string; matches: BracketMatch[] }[];
  /** Projected champion if the higher seed always wins. */
  champion: BracketTeam | null;
}

const ROUND_NAMES: Record<number, string> = { 2: 'Finals', 4: 'Semifinals', 8: 'Quarterfinals', 16: 'Octafinals', 32: 'Double-octafinals', 64: 'Triple-octafinals', 128: 'Quad-octafinals' };

/**
 * Seed teams (by wins, then speaker points) into a standard bracket where the
 * 1 seed meets the lowest seed, and the top seeds get byes when the field is
 * not a power of two. Shows the path if the higher seed wins every round.
 */
export function makeBracket(entries: readonly { name: string; wins?: number; speaks?: number }[]): Bracket {
  const list: BracketTeam[] = entries
    .filter((e) => e.name.trim())
    .slice(0, 128)
    .map((e) => ({ name: e.name.trim(), wins: Number(e.wins) || 0, speaks: Number(e.speaks) || 0, seed: 0 }))
    .sort((a, b) => b.wins - a.wins || b.speaks - a.speaks)
    .map((t, i) => ({ ...t, seed: i + 1 }));
  const n = list.length;
  if (n < 2) return { size: n, teams: n, byes: 0, rounds: [], champion: list[0] ?? null };
  let size = 2;
  while (size < n) size *= 2;
  // Standard seeding order: 1 v 16, 8 v 9, 4 v 13, 5 v 12 ... so seeds 1 and 2 can only meet in the final.
  let order = [1];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((s) => [s, total - s]);
  }
  let slots: (BracketTeam | null)[] = order.map((s) => (s <= n ? list[s - 1] : null));
  const rounds: Bracket['rounds'] = [];
  let roundSize = size;
  while (slots.length > 1) {
    const matches: BracketMatch[] = [];
    const next: (BracketTeam | null)[] = [];
    for (let i = 0; i < slots.length; i += 2) {
      const a = slots[i];
      const b = slots[i + 1];
      if (a && b) {
        matches.push(a.seed < b.seed ? { a, b } : { a: b, b: a });
        next.push(a.seed < b.seed ? a : b);
      } else {
        const t = a ?? b;
        if (t) matches.push({ a: t, b: null });
        next.push(t);
      }
    }
    rounds.push({ name: ROUND_NAMES[roundSize] ?? `Round of ${roundSize}`, matches });
    slots = next;
    roundSize /= 2;
  }
  return { size, teams: n, byes: size - n, rounds, champion: slots[0] };
}

/** Read "Name, wins, speaks" lines (commas or tabs) into bracket entries. */
export function parseBracketLines(text: string): { name: string; wins: number; speaks: number }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split(/\t|,/).map((p) => p.trim()))
    .filter((p) => p[0])
    .map(([name, wins, speaks]) => ({ name, wins: Number(wins) || 0, speaks: Number(speaks) || 0 }));
}
