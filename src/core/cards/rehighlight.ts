// Re-highlighting and weak spots, without AI.
//
// suggestMarks() proposes underlining and highlighting for a card's text. Like
// every other highlighting tool it returns MARKS only: it is given the text but
// never returns or changes it, so it cannot reword evidence.
//
// weakSpots() finds the hedges, contrasts and limits in a card ("may",
// "however", "although", "some experts disagree"...), and says whether the
// highlighting skips them. Those are the first things to ask about in
// cross-examination, and the first things to check before reading a card.

import type { Mark } from '../../data/schema';
import { levelsToMarks, tidyLevels } from './text';

export type Density = 'light' | 'normal' | 'heavy';

/** Share of the words to underline, and of the underlined words to highlight. */
const SHARE: Record<Density, { underline: number; highlight: number }> = {
  light: { underline: 0.35, highlight: 0.45 },
  normal: { underline: 0.5, highlight: 0.55 },
  heavy: { underline: 0.7, highlight: 0.65 },
};

/** Little words that are not worth reading aloud on their own. */
const STOP = new Set(
  (
    'a an the of to in on for and or but is are was were be been being that this these those it its as at by with from which who whom whose ' +
    'there their they them he she his her we our you your i me my so than then also into about over such can could would should will shall do ' +
    'does did has have had very just more most much many some any each other own same too s t'
  ).split(' '),
);

/** Words that usually carry a warrant or an impact. */
const WARRANT =
  /\b(because|caus\w*|leads?|led|results?|means?|key|only|prevent\w*|risks?|extinction|collapse\w*|war|nuclear|escalat\w*|destroy\w*|solv\w*|fail\w*|crisis|threat\w*|undermin\w*|ensur\w*|necessar\w*|critical|inevitabl\w*|outweigh\w*|probab\w*|prov\w*|evidence|stud(y|ies)|data|percent|million|billion|trillion|deaths?|lives|kill\w*|cost\w*|save\w*|increas\w*|decreas\w*|reduc\w*)\b/i;

/** Hedges, contrasts and limits: words that soften or qualify a claim. */
const HEDGE =
  /\b(may|might|could|possibl[ey]|perhaps|unlikely|uncertain\w*|not necessarily|in some cases|some (argue|experts|critics|say)|critics|however|but|although|though|while|despite|yet|on the other hand|unless|depends?|depending|limited|modest|small|slight\w*|rarely|seldom|few|disputed|unclear|speculative|no evidence|too early|remains to be seen|caution\w*|not clear|it is possible)\b/gi;

/** Negations are part of the claim and must be read with it. */
const NEGATION = /^(not|no|never|without|nor|cannot|can't|won't|don't|doesn't|isn't|aren't)$/i;

interface Sentence {
  s: number;
  e: number;
  score: number;
  words: number;
}

/** Split text into sentences (offsets into the text). Line breaks also end a sentence. */
export function sentencesOf(text: string): { s: number; e: number }[] {
  const out: { s: number; e: number }[] = [];
  const re = /[^.!?\n]+(?:[.!?]+["'”’)\]]*)?/g;
  for (let m; (m = re.exec(text)); ) {
    let s = m.index;
    let e = m.index + m[0].length;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ s, e });
  }
  return out;
}

function wordList(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? [];
}

/**
 * Suggested marks for a card. `focus` is usually the tag: words from it count extra.
 * The result is normalised (tidy spaces, merged runs), so it can be saved as-is.
 */
export function suggestMarks(text: string, opts: { density?: Density; focus?: string } = {}): Mark[] {
  const share = SHARE[opts.density ?? 'normal'];
  const focus = new Set(wordList(opts.focus ?? '').filter((w) => w.length > 2 && !STOP.has(w)));
  const sentences: Sentence[] = sentencesOf(text).map(({ s, e }) => {
    const piece = text.slice(s, e);
    const words = wordList(piece);
    const content = words.filter((w) => !STOP.has(w));
    let score = content.filter((w) => focus.has(w)).length * 3;
    score += words.filter((w) => WARRANT.test(w)).length * 2;
    score += Math.min(3, content.length / 8);
    score -= (piece.match(HEDGE) ?? []).length * 1.5;
    HEDGE.lastIndex = 0;
    return { s, e, score, words: words.length };
  });
  const total = sentences.reduce((n, x) => n + x.words, 0);
  const levels = new Uint8Array(text.length);
  if (!total) return [];

  // Underline the best sentences until the share is used up (always at least one).
  let budget = total * share.underline;
  const chosen = [...sentences].sort((a, b) => b.score - a.score || a.s - b.s).filter((x) => {
    if (budget <= 0) return false;
    budget -= x.words;
    return true;
  });

  for (const x of chosen) {
    levels.fill(1, x.s, x.e);
    // Inside it, highlight the words that carry the meaning.
    const words: { s: number; e: number; score: number }[] = [];
    const re = /\S+/g;
    const piece = text.slice(x.s, x.e);
    for (let m; (m = re.exec(piece)); ) {
      const bare = m[0].toLowerCase().replace(/[^\p{L}\p{N}'’]/gu, '');
      let score = 0;
      if (bare && !STOP.has(bare)) score = 1 + (focus.has(bare) ? 2 : 0) + (WARRANT.test(bare) ? 1.5 : 0);
      if (NEGATION.test(bare)) score = 4;
      words.push({ s: x.s + m.index, e: x.s + m.index + m[0].length, score });
    }
    const want = Math.max(1, Math.round(words.length * share.highlight));
    const keep = words
      .filter((w) => w.score > 0)
      .sort((a, b) => b.score - a.score || a.s - b.s)
      .slice(0, want);
    for (const w of keep) levels.fill(2, w.s, w.e);
  }
  return levelsToMarks(tidyLevels(text, levels));
}

export interface WeakSpot {
  /** Offsets of the sentence in the card text. */
  s: number;
  e: number;
  sentence: string;
  /** The qualifying words found, lower case, e.g. ["may", "however"]. */
  hedges: string[];
  /** True if (almost) none of the sentence is read aloud. */
  unread: boolean;
}

/** Hedges and contrasts in the card, the ones the highlighting skips first. */
export function weakSpots(text: string, marks: readonly Mark[], limit = 12): WeakSpot[] {
  const levels = new Uint8Array(text.length);
  for (const m of marks) levels.fill(m.lv, Math.max(0, m.s), Math.min(text.length, m.e));
  const out: WeakSpot[] = [];
  for (const { s, e } of sentencesOf(text)) {
    const sentence = text.slice(s, e);
    const found = [...new Set((sentence.match(HEDGE) ?? []).map((h) => h.toLowerCase()))];
    HEDGE.lastIndex = 0;
    if (!found.length) continue;
    let read = 0;
    for (let i = s; i < e; i++) if (levels[i] >= 2 && !/\s/.test(text[i])) read++;
    const letters = sentence.replace(/\s/g, '').length || 1;
    out.push({ s, e, sentence, hedges: found, unread: read / letters < 0.15 });
  }
  out.sort((a, b) => Number(b.unread) - Number(a.unread) || b.hedges.length - a.hedges.length || a.s - b.s);
  return out.slice(0, limit);
}
