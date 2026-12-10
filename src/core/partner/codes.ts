// The two codes partners swap to connect (an "invite" and a "reply").
//
// A code is the WebRTC connection offer (which says how to reach this
// computer), compressed and written as letters and digits so it can be sent
// by text message. It contains no flow, no names and no notes.

export interface PartnerSignal {
  kind: 'invite' | 'reply';
  /** The WebRTC session description. */
  sdp: string;
}

const ZIP = 'PD1z.';
const PLAIN = 'PD1p.';
const MAX_SDP = 40000;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

export async function encodeSignal(sig: PartnerSignal): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ k: sig.kind === 'invite' ? 'i' : 'r', s: sig.sdp }));
  if (canZip()) return ZIP + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
  return PLAIN + toBase64Url(json);
}

/** Read a pasted code. Throws an Error with a message for the debater if it is not a code. */
export async function decodeSignal(pasted: string, expect: PartnerSignal['kind']): Promise<PartnerSignal> {
  const code = pasted.replace(/\s+/g, '');
  const wrong = new Error(expect === 'invite' ? 'That is not an invite code. Ask your partner to copy the whole code again.' : 'That is not a reply code. Ask your partner to copy the whole code again.');
  let bytes: Uint8Array;
  try {
    if (code.startsWith(ZIP)) {
      if (!canZip()) throw new Error('This browser cannot read compressed codes. Update it, or use the desktop app.');
      bytes = await pipe(fromBase64Url(code.slice(ZIP.length)), new DecompressionStream('deflate-raw'));
    } else if (code.startsWith(PLAIN)) bytes = fromBase64Url(code.slice(PLAIN.length));
    else throw wrong;
  } catch (err) {
    throw err instanceof Error && err !== wrong && /browser/.test(err.message) ? err : wrong;
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw wrong;
  }
  const d = data as { k?: unknown; s?: unknown };
  const kind = d?.k === 'i' ? 'invite' : d?.k === 'r' ? 'reply' : null;
  if (!kind || typeof d.s !== 'string' || d.s.length > MAX_SDP || !d.s.startsWith('v=0')) throw wrong;
  if (kind !== expect) {
    throw new Error(expect === 'reply' ? 'That is your own invite code. Paste the REPLY code your partner sends back.' : 'That is a reply code. Paste the INVITE code your partner sent you.');
  }
  return { kind, sdp: d.s };
}
