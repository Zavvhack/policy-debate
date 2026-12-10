// The connection between two partners' apps: a direct WebRTC data channel.
//
// There is no server. The two apps swap an invite code and a reply code (by
// text message, or any way the partners like), then talk directly. With the
// "public STUN server" option on, each app also asks Google's public STUN
// server what its internet address is, so partners on different networks can
// connect; that request carries no flow data. With it off, only partners on
// the same network can connect.

import { decodeSignal, encodeSignal } from '../../core/partner/codes';

export const STUN_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/** Largest piece sent at once (data channels in every browser handle this size). */
const PIECE = 16000;
/** Largest message accepted from the partner. */
const MAX_MESSAGE = 8 * 1024 * 1024;

export type LinkState = 'connecting' | 'open' | 'closed';

export function partnerFlowSupported(): boolean {
  return typeof RTCPeerConnection === 'function';
}

/** Wait until the app knows every address it can be reached on (or a few seconds pass). */
function gathered(pc: RTCPeerConnection, ms = 5000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const timer = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

export class PartnerLink {
  private pc: RTCPeerConnection;
  private channel: RTCDataChannel | null = null;
  private parts = new Map<string, { n: number; got: string[]; size: number }>();
  private closedByUs = false;
  onMessage: (msg: unknown) => void = () => {};
  onState: (state: LinkState) => void = () => {};

  private constructor(useStun: boolean) {
    this.pc = new RTCPeerConnection({ iceServers: useStun ? STUN_SERVERS : [] });
    this.pc.addEventListener('connectionstatechange', () => {
      const s = this.pc.connectionState;
      if (s === 'failed' || s === 'closed' || s === 'disconnected') this.onState('closed');
    });
    this.pc.addEventListener('datachannel', (e) => this.useChannel(e.channel));
  }

  /** Start: make an invite code to send to the partner. */
  static async invite(useStun: boolean): Promise<{ link: PartnerLink; code: string }> {
    const link = new PartnerLink(useStun);
    link.useChannel(link.pc.createDataChannel('flow', { ordered: true }));
    await link.pc.setLocalDescription(await link.pc.createOffer());
    await gathered(link.pc);
    return { link, code: await encodeSignal({ kind: 'invite', sdp: link.pc.localDescription!.sdp }) };
  }

  /** Join: read the partner's invite code and make the reply code to send back. */
  static async accept(inviteCode: string, useStun: boolean): Promise<{ link: PartnerLink; code: string }> {
    const invite = await decodeSignal(inviteCode, 'invite');
    const link = new PartnerLink(useStun);
    try {
      await link.pc.setRemoteDescription({ type: 'offer', sdp: invite.sdp });
      await link.pc.setLocalDescription(await link.pc.createAnswer());
    } catch {
      link.close();
      throw new Error('That invite code could not be used. Ask your partner to make a new one.');
    }
    await gathered(link.pc);
    return { link, code: await encodeSignal({ kind: 'reply', sdp: link.pc.localDescription!.sdp }) };
  }

  /** The inviting partner: read the reply code. The connection opens shortly after. */
  async finish(replyCode: string): Promise<void> {
    const reply = await decodeSignal(replyCode, 'reply');
    try {
      await this.pc.setRemoteDescription({ type: 'answer', sdp: reply.sdp });
    } catch {
      throw new Error('That reply code does not match this invite. Make a new invite and send it again.');
    }
  }

  private useChannel(ch: RTCDataChannel) {
    this.channel = ch;
    ch.addEventListener('open', () => this.onState('open'));
    ch.addEventListener('close', () => !this.closedByUs && this.onState('closed'));
    ch.addEventListener('message', (e) => typeof e.data === 'string' && this.receive(e.data));
  }

  get isOpen(): boolean {
    return this.channel?.readyState === 'open';
  }

  send(msg: unknown): void {
    const ch = this.channel;
    if (!ch || ch.readyState !== 'open') return;
    const text = JSON.stringify(msg);
    if (text.length > MAX_MESSAGE) return;
    if (text.length <= PIECE) {
      ch.send(text);
      return;
    }
    const id = Math.random().toString(36).slice(2, 10);
    const n = Math.ceil(text.length / PIECE);
    for (let i = 0; i < n; i++) ch.send(JSON.stringify({ part: id, i, n, d: text.slice(i * PIECE, (i + 1) * PIECE) }));
  }

  private receive(raw: string) {
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const p = msg as { part?: unknown; i?: unknown; n?: unknown; d?: unknown };
    if (typeof p?.part !== 'string') {
      this.onMessage(msg);
      return;
    }
    // A piece of a long message: collect them, then read the whole message.
    const { part, i, n, d } = p;
    if (typeof i !== 'number' || typeof n !== 'number' || typeof d !== 'string' || !Number.isInteger(i) || !Number.isInteger(n) || n < 1 || n > MAX_MESSAGE / PIECE + 1 || i < 0 || i >= n) return;
    let buf = this.parts.get(part);
    if (!buf) {
      if (this.parts.size > 8) this.parts.clear(); // a partner sending junk cannot fill the memory
      buf = { n, got: new Array(n), size: 0 };
      this.parts.set(part, buf);
    }
    if (buf.n !== n || buf.got[i] !== undefined) return;
    buf.got[i] = d;
    buf.size += 1;
    if (buf.size < n) return;
    this.parts.delete(part);
    this.receive(buf.got.join(''));
  }

  close(): void {
    this.closedByUs = true;
    try {
      this.channel?.close();
      this.pc.close();
    } catch {
      /* already closed */
    }
  }
}
