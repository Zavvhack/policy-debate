import { describe, expect, it } from 'vitest';
import { paradigmToText, readParadigm } from '../../src/core/scouting/paradigm';

const PARADIGM = `I have judged policy for ten years.
Speed is fine, but clarity matters: if I can't understand you I will say clear.
I don't mind kritiks, but explain the alternative.
I am not a fan of process counterplans. Judge kick is fine.
Condo is good up to two conditional options.
Tech over truth, mostly. A dropped argument is true.
Topicality is a voting issue; I default to competing interpretations.`;

describe('readParadigm', () => {
  const points = readParadigm(PARADIGM);
  const get = (topic: string) => points.find((p) => p.topic === topic);

  it('finds the topics the judge talks about and quotes them', () => {
    expect(points.map((p) => p.topic)).toEqual(expect.arrayContaining(['Speed', 'Kritiks', 'Counterplans', 'Theory and condo', 'Tech or truth', 'Topicality']));
    for (const p of points) {
      expect(p.quotes.length).toBeGreaterThan(0);
      for (const q of p.quotes) expect(PARADIGM.replace(/\s+/g, ' ')).toContain(q);
    }
  });

  it('reads "don\'t mind" as open, not against', () => {
    expect(get('Kritiks')?.lean).toBe('positive');
  });

  it('reads tech over truth', () => {
    expect(get('Tech or truth')?.summary).toMatch(/^Tech over truth/);
  });

  it('reads speed as fine', () => {
    expect(get('Speed')?.lean).not.toBe('negative');
  });

  it('leaves out topics never mentioned', () => {
    expect(get('Cross-ex')).toBeUndefined();
    expect(readParadigm('')).toEqual([]);
  });

  it('reads truth over tech the other way', () => {
    expect(readParadigm('I am truth over tech. Bad arguments lose.').find((p) => p.topic === 'Tech or truth')?.lean).toBe('negative');
  });

  it('makes one line per topic for notes', () => {
    expect(paradigmToText(points).split('\n').length).toBe(points.length);
  });
});
