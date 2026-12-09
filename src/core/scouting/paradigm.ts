// Paradigm reader: paste a judge's paradigm and get a quick read on the policy
// staples (speed, T, kritiks, counterplans, theory...). No AI and no network:
// it finds the sentences about each topic and counts the words that lean for or
// against. The judge's own sentences are always shown, so you can check it.

export type Lean = 'positive' | 'negative' | 'mixed';

export interface ParadigmPoint {
  topic: string;
  lean: Lean;
  /** A short phrase for the lean, e.g. "Fine with it" or "Tech over truth". */
  summary: string;
  /** The judge's sentences about it (at most three). */
  quotes: string[];
}

const TOPICS: { topic: string; re: RegExp }[] = [
  { topic: 'Speed', re: /\b(speed|spread\w*|fast|slow(er)? down|clarity|clear)\b/i },
  { topic: 'Kritiks', re: /\b(k|ks|kritik\w*|critiq\w*|alternatives?|alts?|capitalism|cap k|security k|setcol|afropess\w*|baudrillard|psychoanalysis)\b/i },
  { topic: 'K affs and framework', re: /\b(k affs?|kritikal affs?|critical affs?|planless|framework|fw|t-usfg|t ?usfg|clash)\b/i },
  { topic: 'Topicality', re: /\b(topicality|t violations?|t debates?|competing interp\w*|reasonability|limits|ground)\b/i },
  { topic: 'Theory and condo', re: /\b(theory|condo|conditional\w*|perf ?con|pics? bad|disclosure|reject the (team|arg\w*))\b/i },
  { topic: 'Counterplans', re: /\b(counterplans?|cps?|process cps?|consult|agent cps?|states cp|pics?|judge kick\w*)\b/i },
  { topic: 'Disads and politics', re: /\b(disads?|disadvantages?|das?|politics|ptx|elections da|link turns?|uniqueness)\b/i },
  { topic: 'Tech or truth', re: /\b(tech|truth|dropped|conceded?|concessions?)\b/i },
  { topic: 'Evidence', re: /\b(evidence|cards?|read (the )?ev\w*|card quality|highlight\w*|insert\w*)\b/i },
  { topic: 'Cross-ex', re: /\b(cross[- ]?ex\w*|cx|tag[- ]team\w*)\b/i },
];

/** Double negatives that mean "fine with it". Checked first. */
const OKAY = /\b(don'?t mind|do not mind|not opposed|no problem|not against|no strong (feelings|opinions)|won'?t hold it against|doesn'?t bother)\b/i;
const POS = /\b(love|like|enjoy|great|fine|good|happy|comfortable|willing|open to|best|prefer|okay|ok|default to|i'?m down|fan of|persuasive|reward|welcome|appreciate|go for it)\b/i;
const NEG = /\b(dislike|hate|not (a )?fan|skeptic\w*|bad|annoy\w*|tired of|reluctant|hesitant|unlikely|won'?t|do not|don'?t|never|lower (your |my )?speaks|struggle|hard time|frustrat\w*|not great|not persuasive|uncomfortable|unwilling|avoid)\b/i;

function leanOf(sentence: string): number {
  if (OKAY.test(sentence)) return 1;
  return (POS.test(sentence) ? 1 : 0) - (NEG.test(sentence) ? 1 : 0);
}

function sentences(text: string): string[] {
  return (text.replace(/\r/g, '').match(/[^.!?\n]+[.!?]*/g) ?? []).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length > 3);
}

export function readParadigm(text: string): ParadigmPoint[] {
  const all = sentences(text);
  const out: ParadigmPoint[] = [];
  for (const { topic, re } of TOPICS) {
    const hits = all.filter((s) => re.test(s));
    if (!hits.length) continue;
    const joined = hits.join(' ');
    let lean: Lean;
    let summary: string;
    if (topic === 'Tech or truth') {
      const tech = /\btech (over|>|before|above|first)\b|\btech\b[^.]*\bover truth\b/i.test(joined);
      const truth = /\btruth (over|>|before|above|first)\b|\btruth\b[^.]*\bover tech\b/i.test(joined);
      lean = tech && !truth ? 'positive' : truth && !tech ? 'negative' : 'mixed';
      summary = tech && !truth ? 'Tech over truth: dropped arguments are true' : truth && !tech ? 'Truth over tech: bad arguments lose even if dropped' : 'Read their words';
    } else {
      const score = hits.reduce((n, s) => n + leanOf(s), 0);
      lean = score > 0 ? 'positive' : score < 0 ? 'negative' : 'mixed';
      summary = lean === 'positive' ? (topic === 'Speed' ? 'Fine with speed' : 'Open to it') : lean === 'negative' ? (topic === 'Speed' ? 'Slow down / be clear' : 'Wary of it') : 'Mixed or neutral';
    }
    out.push({ topic, lean, summary, quotes: hits.slice(0, 3) });
  }
  return out;
}

/** The read as plain lines, for the judge's Preferences notes. */
export function paradigmToText(points: readonly ParadigmPoint[]): string {
  return points.map((p) => `${p.topic}: ${p.summary}`).join('\n');
}
