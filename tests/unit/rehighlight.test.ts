import { describe, expect, it } from 'vitest';
import { suggestMarks, weakSpots, sentencesOf } from '../../src/core/cards/rehighlight';
import { cardStats, normalizeMarks, readAloudText } from '../../src/core/cards/text';

const TEXT =
  'National health insurance would cut administrative costs by billions of dollars because a single payer removes duplicate billing. ' +
  'However, some experts argue the savings may be smaller than predicted.\n' +
  'Studies of Medicare show that one public plan prevents medical bankruptcy for millions of families. ' +
  'The plan does not raise total spending, since prices fall when one buyer negotiates for everyone.';

describe('suggestMarks', () => {
  it('returns marks only, inside the text, already tidy', () => {
    const before = TEXT;
    const marks = suggestMarks(TEXT, { focus: 'single payer cuts costs' });
    expect(TEXT).toBe(before);
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      expect(m.s).toBeGreaterThanOrEqual(0);
      expect(m.e).toBeLessThanOrEqual(TEXT.length);
      expect(m.e).toBeGreaterThan(m.s);
      expect([1, 2]).toContain(m.lv);
    }
    expect(normalizeMarks(TEXT, marks)).toEqual(marks);
  });

  it('is the same every time for the same card', () => {
    expect(suggestMarks(TEXT, { focus: 'x' })).toEqual(suggestMarks(TEXT, { focus: 'x' }));
  });

  it('reads more with heavier highlighting', () => {
    const light = cardStats(TEXT, suggestMarks(TEXT, { density: 'light' })).readWords;
    const heavy = cardStats(TEXT, suggestMarks(TEXT, { density: 'heavy' })).readWords;
    expect(heavy).toBeGreaterThan(light);
  });

  it('prefers warranted claims about the tag over the hedge', () => {
    const read = readAloudText(TEXT, suggestMarks(TEXT, { density: 'light', focus: 'single payer cuts administrative costs' }));
    expect(read).toMatch(/administrative|costs|single|payer/i);
    expect(read).not.toMatch(/However/);
  });

  it('keeps a "not" when it highlights the claim it belongs to', () => {
    const text = 'The plan does not raise total spending.';
    const read = readAloudText(text, suggestMarks(text, { density: 'heavy', focus: 'plan raise spending' }));
    expect(read).toMatch(/\bnot\b/);
  });

  it('copes with empty or blank text', () => {
    expect(suggestMarks('')).toEqual([]);
    expect(suggestMarks('   \n  ')).toEqual([]);
  });
});

describe('weakSpots', () => {
  it('finds hedges and says the highlighting skips them', () => {
    const spots = weakSpots(TEXT, []);
    expect(spots.length).toBe(1);
    expect(spots[0].hedges).toEqual(expect.arrayContaining(['however', 'may']));
    expect(spots[0].unread).toBe(true);
    expect(TEXT.slice(spots[0].s, spots[0].e)).toBe(spots[0].sentence);
  });

  it('marks a hedge as read when it is highlighted', () => {
    const [spot] = weakSpots(TEXT, []);
    const read = weakSpots(TEXT, [{ s: spot.s, e: spot.e, lv: 2 }]);
    expect(read[0].unread).toBe(false);
  });

  it('finds nothing in a card with no qualifiers', () => {
    expect(weakSpots('Single payer saves money. It prevents bankruptcy.', [])).toEqual([]);
  });
});

describe('sentencesOf', () => {
  it('splits on full stops and line breaks, trimming spaces', () => {
    const parts = sentencesOf('One. Two!\nThree');
    expect(parts.map((p) => 'One. Two!\nThree'.slice(p.s, p.e))).toEqual(['One.', 'Two!', 'Three']);
  });
});
