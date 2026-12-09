// Tournament tools: "will my record break?" and an elimination bracket.
// Both run on this computer; nothing is looked up online.

import { useMemo, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { breakChances, makeBracket, parseBracketLines, BREAK_LIMITS } from '../../core/tournament/calc';
import { eventsUrl, filterUpcoming, parseEvents, parseUpcoming, tournamentUrl, UPCOMING_URL, type UpcomingTournament } from '../../core/tabroom/upcoming';
import { newId, now } from '../../core/ids';
import { activeTopic, db, settings } from '../../data/store';
import { platform } from '../../platform';
import { ExternalLink, Field, TextArea, TextInput, Toggle, toast } from '../../ui/kit';

function NumberInput(props: { value: number; onChange: (n: number) => void; min: number; max: number; label: string }) {
  return (
    <Field label={props.label} class="field-small">
      <input
        class="input"
        type="number"
        inputMode="numeric"
        min={props.min}
        max={props.max}
        value={props.value}
        onInput={(e) => {
          const n = Number((e.target as HTMLInputElement).value);
          if (Number.isFinite(n)) props.onChange(Math.max(props.min, Math.min(props.max, Math.floor(n))));
        }}
      />
    </Field>
  );
}

const VERDICT: Record<string, string> = { clears: 'Clears', likely: 'Likely', bubble: 'On the bubble', out: 'Unlikely' };

function BreakCalculator() {
  const [teams, setTeams] = useState(64);
  const [rounds, setRounds] = useState(6);
  const [breakSize, setBreakSize] = useState(16);
  const result = useMemo(() => breakChances({ teams, rounds, breakSize, sims: 2000 }), [teams, rounds, breakSize]);
  return (
    <section class="card form-grid" aria-labelledby="break-h">
      <h2 id="break-h">Will my record break?</h2>
      <p class="muted">Enter the tournament's size. The app plays the tournament {result.sims.toLocaleString()} times with power-matched pairings and counts how often each record clears.</p>
      <div class="row">
        <NumberInput label="Teams entered" value={teams} min={BREAK_LIMITS.teams[0]} max={BREAK_LIMITS.teams[1]} onChange={setTeams} />
        <NumberInput label="Prelim rounds" value={rounds} min={BREAK_LIMITS.rounds[0]} max={BREAK_LIMITS.rounds[1]} onChange={setRounds} />
        <NumberInput label="Teams that break" value={breakSize} min={1} max={teams} onChange={setBreakSize} />
      </div>
      <table class="calc-table">
        <thead>
          <tr>
            <th scope="col">Record</th>
            <th scope="col">Chance to break</th>
            <th scope="col">Teams with it (average)</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={row.record} class={`verdict-${row.verdict}`}>
              <th scope="row">{row.record}</th>
              <td>
                <span class="calc-bar" style={{ width: `${row.chance}%` }} aria-hidden="true" />
                {row.chance}% · {VERDICT[row.verdict]}
              </td>
              <td>{row.teams}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="field-hint">An estimate, not a promise: real tournaments break on speaker points and opponent wins, which depend on who is in the field.</p>
    </section>
  );
}

const SAMPLE = 'Northside AC, 5, 173.5\nWestfield LM, 5, 172\nCentral RB, 4, 174\nLake Park JT, 4, 171.5\nRiverview PS, 4, 170\nHill HS DK, 4, 169';

function BracketBuilder() {
  const [text, setText] = useState('');
  const bracket = useMemo(() => makeBracket(parseBracketLines(text)), [text]);
  return (
    <section class="card form-grid" aria-labelledby="bracket-h">
      <h2 id="bracket-h">Elimination bracket</h2>
      <p class="muted">Paste the teams that broke, one per line: name, wins, speaker points. The app seeds them and shows who meets whom if the higher seed wins every round.</p>
      <Field label="Teams that broke">
        <TextArea value={text} onChange={setText} rows={6} placeholder={SAMPLE} />
      </Field>
      {!text.trim() && (
        <button class="btn" onClick={() => setText(SAMPLE)}>
          Try an example
        </button>
      )}
      {bracket.teams === 1 && <p class="muted">Only one team, so there is no bracket.</p>}
      {bracket.rounds.length > 0 && (
        <>
          <p class="muted">
            {bracket.teams} teams in a bracket of {bracket.size}
            {bracket.byes ? `; the top ${bracket.byes} seed${bracket.byes === 1 ? ' gets a bye' : 's get byes'}` : ''}.
          </p>
          <div class="bracket" role="list">
            {bracket.rounds.map((round) => (
              <div class="bracket-round" role="listitem" key={round.name}>
                <h3>{round.name}</h3>
                {round.matches.map((m) => (
                  <div class="bracket-match" key={`${m.a.seed}-${m.b?.seed ?? 'bye'}`}>
                    <div>
                      <span class="seed">{m.a.seed}</span> {m.a.name}
                    </div>
                    <div class={m.b ? '' : 'muted'}>{m.b ? <><span class="seed">{m.b.seed}</span> {m.b.name}</> : 'Bye'}</div>
                  </div>
                ))}
              </div>
            ))}
            {bracket.champion && (
              <div class="bracket-round" role="listitem">
                <h3>Champion (top seed)</h3>
                <div class="bracket-match">
                  <span class="seed">{bracket.champion.seed}</span> {bracket.champion.name}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// Kept for as long as the app is open, so leaving the page does not fetch again.
const upcoming = signal<{ list: UpcomingTournament[]; at: number } | null>(null);
const eventChecks = signal<Record<string, { events: string[]; hasPolicy: boolean } | 'checking' | 'failed'>>({});

async function fetchText(url: string): Promise<string> {
  const page = await platform.fetchUrl(url);
  if (page.status >= 400) throw new Error(`Tabroom answered ${page.status}.`);
  return new TextDecoder('utf-8').decode(page.bytes);
}

function UpcomingTournaments() {
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState('');
  const [query, setQuery] = useState('');
  const [policyOnly, setPolicyOnly] = useState(false);
  const data = upcoming.value;
  const shown = useMemo(() => (data ? filterUpcoming(data.list, { where, query, policyOnly }).slice(0, 150) : []), [data, where, query, policyOnly]);

  if (!settings.value.online.tabroom) {
    return (
      <section class="card form-grid" aria-labelledby="up-h">
        <h2 id="up-h">Upcoming tournaments</h2>
        <p class="muted">
          Off. To list upcoming tournaments from Tabroom here, turn on <a class="link" href="#/settings/online">Settings → Online features → Tabroom</a>. Or look them up yourself on{' '}
          <ExternalLink href="https://www.tabroom.com">tabroom.com</ExternalLink>.
        </p>
      </section>
    );
  }
  if (!platform.can.fetchUrl) {
    return (
      <section class="card form-grid" aria-labelledby="up-h">
        <h2 id="up-h">Upcoming tournaments</h2>
        <p class="muted">
          Browsers do not let web pages read other sites, so this only works in the desktop app. Use <ExternalLink href="https://www.tabroom.com">tabroom.com</ExternalLink> instead.
        </p>
      </section>
    );
  }

  const refresh = async () => {
    setBusy(true);
    try {
      const list = parseUpcoming(await fetchText(UPCOMING_URL));
      if (!list.length) throw new Error('The Tabroom page had no tournament list. It may have changed or be down.');
      upcoming.value = { list, at: Date.now() };
    } catch (err) {
      toast(`Could not load Tabroom: ${err instanceof Error ? err.message : err}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const checkEvents = async (t: UpcomingTournament) => {
    eventChecks.value = { ...eventChecks.value, [t.id]: 'checking' };
    try {
      eventChecks.value = { ...eventChecks.value, [t.id]: parseEvents(await fetchText(eventsUrl(t.id))) };
    } catch {
      eventChecks.value = { ...eventChecks.value, [t.id]: 'failed' };
    }
  };

  const saveToScouting = (t: UpcomingTournament) => {
    const time = now();
    db.scouting.put({ id: newId(), createdAt: time, updatedAt: time, type: 'tournament', topicId: activeTopic()?.id ?? '', name: t.name, dates: t.dates, url: tournamentUrl(t.id), notes: [t.city, t.where].filter(Boolean).join(', ') });
    toast(`Saved ${t.name} to Scouting.`, { kind: 'success' });
  };

  return (
    <section class="card form-grid" aria-labelledby="up-h">
      <h2 id="up-h">Upcoming tournaments</h2>
      <p class="muted">
        From Tabroom's public list. The app loads it only when you press the button, and checks a tournament's events only when you ask.
        {data && ` Loaded ${new Date(data.at).toLocaleTimeString()}.`}
      </p>
      <div class="row">
        <button class="btn btn-primary" onClick={refresh} disabled={busy}>
          {busy ? 'Loading…' : data ? 'Refresh from Tabroom' : 'Load from Tabroom'}
        </button>
        {data && (
          <>
            <Field label="State or country" class="field-small">
              <TextInput value={where} onChange={setWhere} placeholder="MN" maxLength={4} />
            </Field>
            <Field label="Search">
              <TextInput type="search" value={query} onChange={setQuery} placeholder="Name or city" />
            </Field>
          </>
        )}
      </div>
      {data && <Toggle checked={policyOnly} onChange={setPolicyOnly} label="Only ones with Policy in the name" hint="Most invitationals have policy without saying so: use “Has policy?” to check one." />}
      {data && (
        <>
          <p class="muted">
            {shown.length} of {data.list.length} tournaments{shown.length === 150 ? ' (first 150; narrow the search to see more)' : ''}.
          </p>
          <ul class="upcoming-list">
            {shown.map((t) => {
              const check = eventChecks.value[t.id];
              return (
                <li key={t.id}>
                  <div>
                    <strong>{t.name}</strong>
                    <div class="muted">
                      {t.dates} · {[t.city, t.where].filter(Boolean).join(', ')} · {t.registration || 'Registration not listed'}
                    </div>
                    {check && typeof check === 'object' && (
                      <div class={check.hasPolicy ? 'good-text' : 'muted'}>{check.hasPolicy ? 'Has policy' : 'No policy event'}: {check.events.join(', ') || 'no events listed yet'}</div>
                    )}
                    {check === 'failed' && <div class="warn-text">Could not read its events. Open it on Tabroom.</div>}
                  </div>
                  <div class="row-tight">
                    {t.policyInName ? (
                      <span class="pill pill-good">Policy</span>
                    ) : (
                      <button class="btn btn-quiet" disabled={check === 'checking'} onClick={() => checkEvents(t)}>
                        {check === 'checking' ? 'Checking…' : 'Has policy?'}
                      </button>
                    )}
                    <ExternalLink href={tournamentUrl(t.id)}>Tabroom</ExternalLink>
                    <button class="btn btn-quiet" onClick={() => saveToScouting(t)}>
                      Save to Scouting
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

export function TournamentPage() {
  return (
    <div class="page">
      <h1>Tournament tools</h1>
      <p class="lead">Work out whether a record breaks, and see the elimination bracket. These run on this computer; the Tabroom list is optional and off until you turn it on.</p>
      <BreakCalculator />
      <BracketBuilder />
      <UpcomingTournaments />
    </div>
  );
}
