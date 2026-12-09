import { describe, expect, it } from 'vitest';
import { eventsUrl, filterUpcoming, parseEvents, parseUpcoming, startDate } from '../../src/core/tabroom/upcoming';

// The shape of Tabroom's public upcoming list (table#tournlist), trimmed.
const row = (id: string, dates: string, name: string, city: string, where: string, reg: string, extra = '') => `
  <tr>
    <td class="centeralign smallish nowrap">${dates}</td>
    <td class="nospace"><a href="/index/tourn/main.mhtml?tourn_id=${id}">${name}</a>${extra ? `<div>${extra}</div>` : ''}</td>
    <td class="smallish padvertno smallhide">${city}</td>
    <td class="centeralign"><a href="/index/index.mhtml?state=${where}">${where}</a></td>
    <td class="nowrap centeralign"></td>
    <td class="nowrap"><a href="/index/tourn/main.mhtml?tourn_id=${id}">${reg}</a></td>
    <td class="centeralign limitthird"></td>
  </tr>`;

const PAGE = `<html><body><table id="tournlist"><tbody>
  ${row('101', '12/18 - 12/21', 'John Edie Holiday Debates', 'Minneapolis', 'MN', 'Due 12/14 9:00 PM CST')}
  ${row('102', '12/11 - 12/12', 'NSDA Three Trails', 'Overland Park', 'KS', 'Closed', 'Policy')}
  ${row('103', '1/8 - 1/10', 'Sunvite', '', 'FL', 'Due 1/7 5:00 PM EST')}
  ${row('101', '12/18 - 12/21', 'John Edie Holiday Debates', 'Minneapolis', 'MN', 'Closed')}
  <tr><td>broken row</td></tr>
</tbody></table></body></html>`;

const NOW = new Date(2026, 11, 9); // 9 December 2026

describe('parseUpcoming', () => {
  const list = parseUpcoming(PAGE, NOW);

  it('reads each tournament once, sorted by start date', () => {
    expect(list.map((t) => t.id)).toEqual(['102', '101', '103']);
    expect(list[1]).toMatchObject({ name: 'John Edie Holiday Debates', city: 'Minneapolis', where: 'MN', dates: '12/18 - 12/21', registration: 'Due 12/14 9:00 PM CST' });
  });

  it('puts January in the next year', () => {
    expect(new Date(list[2].start).getFullYear()).toBe(2027);
    expect(new Date(list[1].start).getFullYear()).toBe(2026);
  });

  it('spots "Policy" written under a name', () => {
    expect(list.find((t) => t.id === '102')?.policyInName).toBe(true);
    expect(list.find((t) => t.id === '101')?.policyInName).toBe(false);
  });

  it('returns nothing for a page without the list', () => {
    expect(parseUpcoming('<p>Down for maintenance</p>')).toEqual([]);
  });
});

describe('filterUpcoming', () => {
  const list = parseUpcoming(PAGE, NOW);
  it('filters by place, words and policy', () => {
    expect(filterUpcoming(list, { where: 'mn', now: NOW }).map((t) => t.id)).toEqual(['101']);
    expect(filterUpcoming(list, { query: 'edie minneapolis', now: NOW }).map((t) => t.id)).toEqual(['101']);
    expect(filterUpcoming(list, { policyOnly: true, now: NOW }).map((t) => t.id)).toEqual(['102']);
  });
  it('drops tournaments more than a week past', () => {
    expect(filterUpcoming(list, { now: new Date(2027, 0, 30) }).map((t) => t.id)).toEqual([]);
  });
});

describe('parseEvents', () => {
  it('lists event links and ignores the "Privacy Policy" footer', () => {
    const html = `<div class="sidenote">
      <a href="events.mhtml?event_id=1&tourn_id=101">Lincoln Douglas</a>
      <a href="events.mhtml?event_id=2&tourn_id=101">Policy Debate</a>
    </div><span><a href="/privacy-policy">Privacy Policy</a></span>`;
    expect(parseEvents(html)).toEqual({ events: ['Lincoln Douglas', 'Policy Debate'], hasPolicy: true });
    expect(parseEvents('<a href="/privacy-policy">Privacy Policy</a><a href="x?event_id=3">Public Forum</a>').hasPolicy).toBe(false);
  });
});

describe('helpers', () => {
  it('reads start dates and builds safe links', () => {
    expect(startDate('nonsense', NOW)).toBe(0);
    expect(startDate('13/40', NOW)).toBe(0);
    expect(eventsUrl('12&x=1')).toBe('https://www.tabroom.com/index/tourn/events.mhtml?tourn_id=12%26x%3D1');
  });
});
