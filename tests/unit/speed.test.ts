import { describe, expect, it } from 'vitest';
import { DRILL_STYLES, drillText, drillWords, pacerMs, summarize, wpm } from '../../src/core/practice/speed';
import { defaultSettings, mergeSettings } from '../../src/core/debate/topics';
import type { SpeedResult } from '../../src/data/schema';

const r = (wpmValue: number, style = 'plain'): SpeedResult => ({ at: 1, words: 100, seconds: 20, wpm: wpmValue, style });

describe('speed drills', () => {
  it('counts words and reverses for the backwards drill', () => {
    expect(drillWords('  single  payer\nsaves money ')).toEqual(['single', 'payer', 'saves', 'money']);
    expect(drillText('one two three', 'backwards')).toBe('three two one');
    expect(drillText('one  two three', 'pen')).toBe('one two three');
  });

  it('works out words per minute and pacer speed', () => {
    expect(wpm(150, 30)).toBe(300);
    expect(wpm(10, 0)).toBe(0);
    expect(pacerMs(300)).toBe(200);
    expect(pacerMs(5)).toBe(2000); // clamped to 30 wpm
  });

  it('summarizes only clean reads for speed', () => {
    const log = [r(200), r(210), r(220), r(230), r(240), r(100, 'pen'), r(300), r(310), r(320), r(330), r(340)];
    const s = summarize(log);
    expect(s.drills).toBe(11);
    expect(s.best).toBe(340);
    expect(s.recent).toBe(320);
    expect(s.change).toBe(320 - 220);
    expect(summarize([]).best).toBe(0);
  });

  it('has a unique id for every style', () => {
    expect(new Set(DRILL_STYLES.map((d) => d.id)).size).toBe(DRILL_STYLES.length);
  });
});

describe('settings for new features', () => {
  it('keeps online features off unless the saved value is exactly true', () => {
    expect(defaultSettings().online.tabroom).toBe(false);
    expect(mergeSettings({ online: { tabroom: 'yes' } }).online.tabroom).toBe(false);
    expect(mergeSettings({ online: { tabroom: true } }).online.tabroom).toBe(true);
    expect(mergeSettings({}).online.tabroom).toBe(false);
    expect(defaultSettings().online.partnerFlow).toBe(false);
    expect(mergeSettings({ online: { partnerFlow: 1 } }).online.partnerFlow).toBe(false);
    expect(mergeSettings({ online: { partnerFlow: true } }).online.partnerFlow).toBe(true);
    expect(mergeSettings({}).online.partnerStun).toBe(true);
    expect(mergeSettings({ online: { partnerStun: false } }).online.partnerStun).toBe(false);
  });

  it('cleans the speed log and target', () => {
    const s = mergeSettings({ speed: { targetWpm: 9999, log: [r(300), { at: 'x' }, null, r(Number.NaN)] } });
    expect(s.speed.targetWpm).toBe(600);
    expect(s.speed.log).toEqual([r(300)]);
    expect(mergeSettings({ speed: 'nope' }).speed).toEqual(defaultSettings().speed);
  });
});
