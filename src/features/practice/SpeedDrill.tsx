// Speed drills: read a card's highlighted words aloud, with an optional pacer,
// and keep a log of words per minute. Saved with your settings (and backups).

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { readAloudText, tagText } from '../../core/cards/text';
import { DRILL_STYLES, SPEED_BANDS, drillText, drillWords, pacerMs, summarize, wpm } from '../../core/practice/speed';
import { activeTopic, db, settings, updateSettings } from '../../data/store';
import { SPEED_LOG_MAX, type Card } from '../../data/schema';
import { Field, Select, TextArea, Toggle, toast } from '../../ui/kit';
import { cardShortCite } from '../cards/cardService';

function cardReadText(card: Card): string {
  const read = readAloudText(card.text, card.marks).trim();
  return read || card.text;
}

export function SpeedDrillPage() {
  const topicId = activeTopic()?.id;
  const cards = db.cards.list.value.filter((c) => c.topicId === topicId && c.text.trim());
  const [cardId, setCardId] = useState('');
  const [pasted, setPasted] = useState('');
  const [style, setStyle] = useState('plain');
  const [pacer, setPacer] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const [last, setLast] = useState<number | null>(null);
  const target = settings.value.speed.targetWpm;
  const log = settings.value.speed.log;

  const card = cards.find((c) => c.id === cardId);
  const source = card ? cardReadText(card) : pasted;
  const text = useMemo(() => drillText(source, style), [source, style]);
  const words = useMemo(() => drillWords(text), [text]);
  const header = card && style === 'tags' ? `${tagText(card.tag)} — ${cardShortCite(card)}` : '';

  // The pacer lights up one word at a time at the target speed.
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (startedAt === null || !pacer) return;
    setAt(0);
    timer.current = window.setInterval(() => setAt((i) => i + 1), pacerMs(target));
    return () => window.clearInterval(timer.current);
  }, [startedAt, pacer, target]);

  const pickRandom = () => {
    if (!cards.length) return;
    const next = cards[Math.floor(Math.random() * cards.length)];
    setCardId(next.id);
    setLast(null);
  };

  const start = () => {
    if (!words.length) {
      toast('Choose a card or paste some evidence first.', { kind: 'error' });
      return;
    }
    setLast(null);
    setStartedAt(performance.now());
  };

  const finish = () => {
    if (startedAt === null) return;
    const seconds = Math.round((performance.now() - startedAt) / 100) / 10;
    setStartedAt(null);
    if (seconds < 2) {
      toast('That was under two seconds, so it was not saved.');
      return;
    }
    const result = { at: Date.now(), words: words.length, seconds, wpm: wpm(words.length, seconds), style };
    setLast(result.wpm);
    updateSettings((s) => ({ ...s, speed: { ...s.speed, log: [...s.speed.log, result].slice(-SPEED_LOG_MAX) } }));
  };

  const summary = summarize(log);
  const styleInfo = DRILL_STYLES.find((d) => d.id === style)!;
  const running = startedAt !== null;

  return (
    <div class="page">
      <h1>Speed drills</h1>
      <p class="lead">Read a card's highlighted words out loud. Press Start, read, press Done: the app works out your words per minute and keeps a log.</p>

      <div class="card form-grid">
        <div class="row">
          <Field label="Card">
            <Select
              value={cardId}
              disabled={running}
              onChange={(id) => (setCardId(id), setLast(null))}
              options={[
                { value: '', label: cards.length ? 'Paste text instead…' : 'No cards yet: paste text below' },
                ...cards.slice(0, 500).map((c) => ({ value: c.id, label: `${tagText(c.tag).slice(0, 70) || '(no tag)'} · ${cardShortCite(c)}` })),
              ]}
            />
          </Field>
          <button class="btn" disabled={!cards.length || running} onClick={pickRandom}>
            Random card
          </button>
        </div>
        {!card && <TextArea value={pasted} onChange={setPasted} rows={4} placeholder="Paste evidence to read…" ariaLabel="Text to read" />}
        <div class="row">
          <Field label="Drill">
            <Select value={style} disabled={running} onChange={setStyle} options={DRILL_STYLES.map((d) => ({ value: d.id, label: d.name }))} />
          </Field>
          <Field label={`Pacer speed: ${target} words a minute`}>
            <input
              class="input"
              type="range"
              min={100}
              max={500}
              step={10}
              value={target}
              onInput={(e) => updateSettings((s) => ({ ...s, speed: { ...s.speed, targetWpm: Number((e.target as HTMLInputElement).value) } }))}
            />
          </Field>
        </div>
        <Toggle checked={pacer} onChange={setPacer} label="Use the pacer" hint="Lights up one word at a time at the pacer speed. Try to stay on it." />
        <p class="muted">{styleInfo.how}</p>
      </div>

      <div class="card form-grid speed-stage">
        {header && <p class="speed-header">{header}</p>}
        <p class={`speed-text ${running ? 'is-running' : ''}`} aria-live="off">
          {words.length ? (
            words.map((w, i) => (
              <span key={i} class={running && pacer && i === at ? 'pace-now' : running && pacer && i < at ? 'pace-done' : ''}>
                {w}{' '}
              </span>
            ))
          ) : (
            <span class="muted">The words to read appear here.</span>
          )}
        </p>
        <div class="row-tight">
          {running ? (
            <button class="btn btn-primary" onClick={finish} autofocus>
              Done
            </button>
          ) : (
            <button class="btn btn-primary" onClick={start} disabled={!words.length}>
              Start
            </button>
          )}
          <span class="muted">{words.length} words</span>
          {last !== null && (
            <strong class="speed-result" role="status">
              {last} words a minute
            </strong>
          )}
        </div>
      </div>

      <div class="card form-grid">
        <h2>Your progress</h2>
        {log.length ? (
          <>
            <p>
              {summary.drills} drill{summary.drills === 1 ? '' : 's'} · best clean read <strong>{summary.best}</strong> wpm · last five average <strong>{summary.recent}</strong> wpm
              {summary.change ? ` (${summary.change > 0 ? '+' : ''}${summary.change} since you started)` : ''}
            </p>
            <p class="field-hint">For reference: {SPEED_BANDS.map((b) => `${b.label} ≈ ${b.wpm}`).join(' · ')} wpm.</p>
            <table class="calc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Drill</th>
                  <th scope="col">Words</th>
                  <th scope="col">Seconds</th>
                  <th scope="col">wpm</th>
                </tr>
              </thead>
              <tbody>
                {[...log]
                  .reverse()
                  .slice(0, 15)
                  .map((r) => (
                    <tr key={r.at}>
                      <td>{new Date(r.at).toLocaleString()}</td>
                      <td>{DRILL_STYLES.find((d) => d.id === r.style)?.name ?? r.style}</td>
                      <td>{r.words}</td>
                      <td>{r.seconds}</td>
                      <td>{r.wpm}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </>
        ) : (
          <p class="muted">No drills yet. Your results appear here.</p>
        )}
      </div>
    </div>
  );
}
