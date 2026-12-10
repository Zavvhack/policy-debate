// Live partner flow during a round: connects the partners' flows.
//
// Only the flow's sheets are shared: not timers, CX notes, docs, cards or
// anything from Prep. Everything the partner sends is checked
// (validateShared) before it touches the flow. Nothing here can reach the AI.

import { signal } from '@preact/signals';
import { newId } from '../../core/ids';
import type { FlowSheet } from '../../core/flow/model';
import { emptyShared, hasContent, keepIdentity, materialize, merge, record, validateShared, type Shared } from '../../core/partner/sync';
import { PartnerLink } from './link';

export type PartnerStatus =
  | { status: 'off' }
  | { status: 'working'; what: string }
  | { status: 'inviting'; code: string }
  | { status: 'joining'; code: string }
  | { status: 'connected'; since: number }
  | { status: 'lost'; why: string };

export const partner = signal<PartnerStatus>({ status: 'off' });

/** How the session reads and writes the round's sheets. Round Mode provides it. */
export interface FlowAccess {
  get: () => FlowSheet[];
  /** Replace the sheets because of the partner. Must NOT call localChanged. */
  set: (sheets: FlowSheet[]) => void;
}

let access: FlowAccess | null = null;
let link: PartnerLink | null = null;
let shared: Shared = emptyShared();
let me = '';
let joined = false; // true for the partner who accepted the invite
let firstSync = true;
let sendTimer: ReturnType<typeof setTimeout> | undefined;

export function connectFlow(a: FlowAccess | null): void {
  access = a;
}

function reset(): void {
  clearTimeout(sendTimer);
  link?.close();
  link = null;
  shared = emptyShared();
  me = newId();
  firstSync = true;
}

function sendState(): void {
  link?.send({ type: 'flow', shared });
}

function wire(l: PartnerLink): void {
  link = l;
  l.onState = (s) => {
    if (link !== l) return;
    if (s === 'open') {
      partner.value = { status: 'connected', since: Date.now() };
      if (access) shared = record(shared, access.get(), me);
      sendState();
    } else if (s === 'closed' && partner.value.status !== 'off') {
      partner.value = { status: 'lost', why: 'The connection to your partner was lost. Your flow is safe on this computer. To share again, make new codes.' };
      link?.close();
      link = null;
    }
  };
  l.onMessage = (msg) => {
    if (link !== l || !access) return;
    const m = msg as { type?: unknown; shared?: unknown };
    if (m?.type !== 'flow') return;
    const remote = validateShared(m.shared);
    if (!remote) return;
    receive(remote);
  };
}

function receive(remote: Shared): void {
  if (!access) return;
  const cur = access.get();
  const before = shared;
  shared = record(shared, cur, me); // anything typed here that was not sent yet
  let mustReply = shared !== before;
  if (firstSync) {
    firstSync = false;
    mustReply = true;
    const theirs = materialize(remote);
    // A partner whose round is still empty takes the other partner's flow, instead of
    // ending up with two empty "Case" sheets. (If both are empty, the one who joined does.)
    const adopt = !hasContent(cur) && (hasContent(theirs) || joined);
    if (adopt) shared = record(shared, [], me); // marks our own empty sheets as deleted
  }
  shared = merge(shared, remote);
  const next = keepIdentity(cur, materialize(shared));
  if (next !== cur) access.set(next);
  if (mustReply) sendState();
}

/** Round Mode calls this whenever the flow changes on this computer. */
export function localChanged(): void {
  if (partner.value.status !== 'connected' || !access) return;
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    if (!access || !link) return;
    const next = record(shared, access.get(), me);
    if (next !== shared) {
      shared = next;
      sendState();
    }
  }, 150);
}

async function step(what: string, run: () => Promise<void>): Promise<void> {
  partner.value = { status: 'working', what };
  try {
    await run();
  } catch (err) {
    reset();
    partner.value = { status: 'lost', why: err instanceof Error ? err.message : String(err) };
  }
}

/** Partner 1: make an invite code. */
export function startInvite(useStun: boolean): Promise<void> {
  return step('Making an invite code…', async () => {
    reset();
    joined = false;
    const { link: l, code } = await PartnerLink.invite(useStun);
    wire(l);
    partner.value = { status: 'inviting', code };
  });
}

/** Partner 1: paste the reply code. */
export async function finishInvite(replyCode: string): Promise<string | null> {
  if (!link || partner.value.status !== 'inviting') return 'Make an invite code first.';
  try {
    await link.finish(replyCode);
    if (partner.value.status === 'inviting') partner.value = { status: 'working', what: 'Connecting…' };
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Partner 2: paste the invite code and make a reply code. */
export function acceptInvite(inviteCode: string, useStun: boolean): Promise<void> {
  return step('Reading the invite…', async () => {
    reset();
    joined = true;
    const { link: l, code } = await PartnerLink.accept(inviteCode, useStun);
    wire(l);
    if (partner.value.status !== 'connected') partner.value = { status: 'joining', code };
  });
}

/** Stop sharing. The flow stays as it is on this computer. */
export function stopPartner(): void {
  reset();
  partner.value = { status: 'off' };
}
