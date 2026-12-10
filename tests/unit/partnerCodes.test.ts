import { describe, expect, it } from 'vitest';
import { decodeSignal, encodeSignal } from '../../src/core/partner/codes';

const SDP = 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'.repeat(3);

describe('partner codes', () => {
  it('round-trips an invite and a reply, and survives spaces and line breaks from pasting', async () => {
    const invite = await encodeSignal({ kind: 'invite', sdp: SDP });
    expect(invite).toMatch(/^PD1[zp]\.[A-Za-z0-9_-]+$/);
    expect(invite.length).toBeLessThan(SDP.length);
    const pasted = `  ${invite.slice(0, 20)}\n${invite.slice(20)} `;
    expect(await decodeSignal(pasted, 'invite')).toEqual({ kind: 'invite', sdp: SDP });
    const reply = await encodeSignal({ kind: 'reply', sdp: SDP });
    expect((await decodeSignal(reply, 'reply')).kind).toBe('reply');
  });

  it('says clearly when the wrong code is pasted', async () => {
    const invite = await encodeSignal({ kind: 'invite', sdp: SDP });
    await expect(decodeSignal(invite, 'reply')).rejects.toThrow(/your own invite code/);
    await expect(decodeSignal('hello', 'invite')).rejects.toThrow(/not an invite code/);
    await expect(decodeSignal('PD1z.!!!!', 'invite')).rejects.toThrow(/not an invite code/);
    await expect(decodeSignal(invite.slice(0, 30), 'invite')).rejects.toThrow(/not an invite code/);
  });
});
