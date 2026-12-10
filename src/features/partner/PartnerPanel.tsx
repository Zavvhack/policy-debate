// The "Partner" button in Round Mode and the steps to connect.

import { useState } from 'preact/hooks';
import { settings } from '../../data/store';
import { openDialog, toast } from '../../ui/kit';
import { partnerFlowSupported } from './link';
import { acceptInvite, finishInvite, partner, startInvite, stopPartner } from './session';

async function copy(text: string, box: HTMLTextAreaElement | null): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied. Send it to your partner.', { kind: 'success' });
  } catch {
    // Some browsers block the clipboard for files opened from disk: select it for Ctrl+C instead.
    box?.focus();
    box?.select();
    toast('Press Ctrl+C (or Cmd+C) to copy the selected code.');
  }
}

function CodeBox({ code, label }: { code: string; label: string }) {
  let box: HTMLTextAreaElement | null = null;
  return (
    <div class="partner-code">
      <textarea
        class="input textarea"
        rows={3}
        readOnly
        aria-label={label}
        value={code}
        ref={(el) => {
          box = el;
        }}
        onFocus={(e) => (e.target as HTMLTextAreaElement).select()}
      />
      <button class="btn btn-primary" onClick={() => copy(code, box)}>
        Copy code
      </button>
    </div>
  );
}

function PasteBox({ label, button, onSubmit }: { label: string; button: string; onSubmit: (code: string) => Promise<string | null | void> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      class="partner-code"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError((await onSubmit(code)) || '');
        setBusy(false);
      }}
    >
      <textarea class="input textarea" rows={3} aria-label={label} placeholder="Paste it here" value={code} onInput={(e) => setCode((e.target as HTMLTextAreaElement).value)} />
      <button type="submit" class="btn btn-primary" disabled={!code.trim() || busy}>
        {button}
      </button>
      {error && (
        <p class="warn-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function PartnerSteps({ close }: { close: () => void }) {
  const p = partner.value;
  const stun = settings.value.online.partnerStun;
  return (
    <>
      <h2 class="dialog-title">Partner flow</h2>
      <div class="dialog-body form-grid">
        {(p.status === 'off' || p.status === 'lost') && (
          <>
            {p.status === 'lost' && (
              <p class="warn-text" role="alert">
                {p.why}
              </p>
            )}
            <p>Share this round's flow with your partner: you both see every sheet and cell, and each of you can write in it.</p>
            <ol class="partner-how">
              <li>One of you presses <strong>Invite my partner</strong> and sends the code (by text message, chat, anything).</li>
              <li>The other presses <strong>Join my partner</strong>, pastes it, and sends back the reply code.</li>
              <li>The first pastes the reply. Done: the flows stay the same from then on.</li>
            </ol>
            <div class="row-tight">
              <button class="btn btn-primary" onClick={() => startInvite(stun)}>
                Invite my partner
              </button>
              <button class="btn" onClick={() => (partner.value = { status: 'working', what: 'join' })}>
                Join my partner
              </button>
            </div>
            <p class="field-hint">
              Only the flow is shared: not timers, CX notes or your files. The two apps connect directly; nothing goes through a server.
              {stun ? ' To find each other across different networks, each app asks a public STUN server (Google) for its internet address.' : ' The public STUN server is off, so this only works on the same network.'} If you
              both type in the same cell at the same moment, the later one wins.
            </p>
          </>
        )}
        {p.status === 'working' && p.what === 'join' && (
          <>
            <p>
              <strong>Step 1.</strong> Paste the invite code your partner sent you.
            </p>
            <PasteBox label="Invite code" button="Make my reply code" onSubmit={(code) => acceptInvite(code, stun)} />
            <button class="btn btn-quiet" onClick={() => (partner.value = { status: 'off' })}>
              Back
            </button>
          </>
        )}
        {p.status === 'working' && p.what !== 'join' && <p role="status">{p.what}</p>}
        {p.status === 'inviting' && (
          <>
            <p>
              <strong>Step 1.</strong> Send this invite code to your partner.
            </p>
            <CodeBox code={p.code} label="Your invite code" />
            <p>
              <strong>Step 2.</strong> Paste the reply code they send back.
            </p>
            <PasteBox label="Reply code" button="Connect" onSubmit={finishInvite} />
          </>
        )}
        {p.status === 'joining' && (
          <>
            <p>
              <strong>Step 2.</strong> Send this reply code back to your partner. You are connected as soon as they paste it.
            </p>
            <CodeBox code={p.code} label="Your reply code" />
            <p class="muted" role="status">
              Waiting for your partner…
            </p>
          </>
        )}
        {p.status === 'connected' && (
          <>
            <p class="good-text" role="status">
              <strong>Connected.</strong> Your flows update live on both computers.
            </p>
            <p class="field-hint">Ending the round, or pressing Stop sharing, disconnects. Each of you keeps the flow as it is.</p>
          </>
        )}
      </div>
      <div class="dialog-actions">
        {p.status !== 'off' && p.status !== 'lost' && (
          <button class="btn" onClick={stopPartner}>
            Stop sharing
          </button>
        )}
        <button class="btn btn-primary" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}

/** The button in Round Mode. Shown only when partner flow is turned on in Settings. */
export function PartnerButton() {
  if (!settings.value.online.partnerFlow) return null;
  const status = partner.value.status;
  const on = status === 'connected';
  if (!partnerFlowSupported()) {
    return (
      <span class="muted partner-na" title="This computer's web engine cannot make direct connections. Use the browser version in Chrome, Edge or Firefox.">
        Partner flow not available here
      </span>
    );
  }
  return (
    <button class={`btn btn-quiet partner-btn ${on ? 'is-on' : ''}`} onClick={() => openDialog((close) => <PartnerSteps close={() => close()} />)} aria-label={on ? 'Partner flow: connected' : 'Partner flow'}>
      <span class={`partner-dot ${on ? 'is-on' : status === 'lost' ? 'is-lost' : ''}`} aria-hidden="true" />
      {on ? 'Partner connected' : status === 'lost' ? 'Partner disconnected' : 'Partner'}
    </button>
  );
}
