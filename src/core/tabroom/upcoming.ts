// Upcoming tournaments from Tabroom.com. OPT-IN and desktop only (see Settings > Online).
//
// Tabroom has no public API, so this reads the same public pages a person sees:
//   - the upcoming list, ONE page, fetched only when you press Refresh;
//   - a tournament's events page, only when you press "Has policy?" on it.
// Nothing is fetched automatically, nothing is sent to Tabroom except the page
// request itself, and no login or cookie is used.

export const TABROOM = 'https://www.tabroom.com';
export const UPCOMING_URL = `${TABROOM}/index/index.mhtml`;

export function tournamentUrl(id: string): string {
  return `${TABROOM}/index/tourn/index.mhtml?tourn_id=${encodeURIComponent(id)}`;
}

export function eventsUrl(id: string): string {
  return `${TABROOM}/index/tourn/events.mhtml?tourn_id=${encodeURIComponent(id)}`;
}

export interface UpcomingTournament {
  id: string;
  name: string;
  /** As Tabroom shows it, e.g. "12/18 - 12/21". */
  dates: string;
  /** Start date as a timestamp (local midnight), for sorting and filtering. 0 if unreadable. */
  start: number;
  city: string;
  /** Two-letter state or country code, or a time zone for online tournaments. */
  where: string;
  /** "Closed", "Due 12/14 9:00 PM CST", "Open 1/11", ... */
  registration: string;
  /** The name says Policy or CX. Other tournaments may still have policy: check their events. */
  policyInName: boolean;
}

const POLICY = /\b(policy|cx)\b/i;
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "12/18 - 12/21" -> the start date, picking the year so the date is at most two months in the past. */
export function startDate(dates: string, now = new Date()): number {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(dates);
  if (!m) return 0;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  if (month > 11 || day < 1 || day > 31) return 0;
  let d = new Date(now.getFullYear(), month, day);
  if (d.getTime() < now.getTime() - 60 * 86400000) d = new Date(now.getFullYear() + 1, month, day);
  else if (d.getTime() > now.getTime() + 300 * 86400000) d = new Date(now.getFullYear() - 1, month, day);
  return d.getTime();
}

/** Read Tabroom's upcoming-tournaments page. */
export function parseUpcoming(html: string, now = new Date()): UpcomingTournament[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: UpcomingTournament[] = [];
  const seen = new Set<string>();
  for (const row of doc.querySelectorAll('#tournlist tbody tr')) {
    const cells = [...row.children] as HTMLElement[];
    if (cells.length < 4) continue;
    const link = cells[1].querySelector<HTMLAnchorElement>('a[href*="tourn_id="]');
    const id = /tourn_id=(\d+)/.exec(link?.getAttribute('href') ?? '')?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = clean(link?.textContent) || clean(cells[1].textContent);
    // Some rows add a line under the name, e.g. "Policy Debate" for NSDA district tournaments.
    const extra = clean(cells[1].textContent).replace(name, '').trim();
    const dates = clean(cells[0].textContent);
    out.push({
      id,
      name,
      dates,
      start: startDate(dates, now),
      city: clean(cells[2]?.textContent),
      where: clean(cells[3]?.textContent),
      registration: clean(cells[5]?.textContent),
      policyInName: POLICY.test(name) || POLICY.test(extra),
    });
  }
  return out.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
}

/** The event names on a tournament's events page, and whether any is policy. */
export function parseEvents(html: string): { events: string[]; hasPolicy: boolean } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const events = [
    ...new Set(
      [...doc.querySelectorAll<HTMLAnchorElement>('a[href*="event_id="]')]
        .map((a) => clean(a.textContent))
        .filter(Boolean),
    ),
  ];
  return { events, hasPolicy: events.some((e) => POLICY.test(e)) };
}

/** Filter by place and words in the name; past tournaments are dropped. */
export function filterUpcoming(list: readonly UpcomingTournament[], opts: { where?: string; query?: string; policyOnly?: boolean; now?: Date }): UpcomingTournament[] {
  const where = (opts.where ?? '').trim().toUpperCase();
  const words = (opts.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const today = new Date(opts.now ?? new Date());
  today.setHours(0, 0, 0, 0);
  return list.filter(
    (t) =>
      (!t.start || t.start >= today.getTime() - 7 * 86400000) &&
      (!where || t.where.toUpperCase() === where) &&
      (!opts.policyOnly || t.policyInName) &&
      words.every((w) => `${t.name} ${t.city}`.toLowerCase().includes(w)),
  );
}
