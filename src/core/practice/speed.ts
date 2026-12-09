// Speed drills: read evidence aloud against a pacer, then log words per minute.
// Pure functions; the screen is src/features/practice/SpeedDrill.tsx.

import type { SpeedResult } from '../../data/schema';

export interface DrillStyle {
  id: string;
  name: string;
  how: string;
}

/** The standard policy speed drills. */
export const DRILL_STYLES: DrillStyle[] = [
  { id: 'plain', name: 'Clean read', how: 'Read the highlighted words as fast as you can while every word stays clear.' },
  { id: 'pen', name: 'Pen drill', how: 'Hold a pen sideways between your teeth and read. Your mouth has to work harder, so it is clearer once the pen is out.' },
  { id: 'overenunciate', name: 'Over-enunciate', how: 'Read slowly and exaggerate every consonant. Then read it again at full speed.' },
  { id: 'backwards', name: 'Backwards', how: 'Read the words from last to first. You cannot guess ahead, so you have to see every word.' },
  { id: 'breath', name: 'Breathing', how: 'Breathe only at full stops. Learn where your breaths go so you do not gasp mid-sentence.' },
  { id: 'tags', name: 'Tag and cite', how: 'Read the tag and cite slower and louder than the card, then speed up for the evidence. Judges flow tags, not text.' },
];

/** Split text into the words a debater reads aloud. */
export function drillWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** The text for a style: "backwards" reverses word order; the others read it as written. */
export function drillText(text: string, style: string): string {
  const words = drillWords(text);
  return (style === 'backwards' ? words.reverse() : words).join(' ');
}

/** Words per minute, rounded. 0 if no time passed. */
export function wpm(words: number, seconds: number): number {
  return seconds > 0 ? Math.round((words * 60) / seconds) : 0;
}

/** How long the pacer takes per word, in milliseconds. */
export function pacerMs(targetWpm: number): number {
  return Math.round(60000 / Math.max(30, Math.min(800, targetWpm)));
}

export interface SpeedSummary {
  drills: number;
  best: number;
  /** Average of the last five clean reads. */
  recent: number;
  /** Change between the first five and the last five clean reads. */
  change: number;
}

/** Totals over the log. Only clean reads count for speed: the other drills are meant to be slower. */
export function summarize(log: readonly SpeedResult[]): SpeedSummary {
  const clean = log.filter((r) => r.style === 'plain' && r.wpm > 0);
  const avg = (rs: readonly SpeedResult[]) => (rs.length ? Math.round(rs.reduce((n, r) => n + r.wpm, 0) / rs.length) : 0);
  const recent = avg(clean.slice(-5));
  return {
    drills: log.length,
    best: clean.reduce((n, r) => Math.max(n, r.wpm), 0),
    recent,
    change: clean.length >= 6 ? recent - avg(clean.slice(0, 5)) : 0,
  };
}

/** Average speeds of competitive policy debaters, for reference on the screen. */
export const SPEED_BANDS = [
  { wpm: 160, label: 'Conversation' },
  { wpm: 250, label: 'Fast for a novice' },
  { wpm: 330, label: 'Varsity' },
  { wpm: 400, label: 'Fast varsity' },
];
