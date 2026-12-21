import { isUtf8 } from 'node:buffer';

// RFC 6455 §§5.2–5.5, 7.4 and 8.1. Inbound client frames must be
// masked, use defined opcodes and valid fragmentation; no extensions
// have been negotiated by these handlers.
export const WS_COACH_MAX_MESSAGE_BYTES = 6 * 1024 * 1024;
export const WS_TRANSCRIBE_MAX_MESSAGE_BYTES = 1024 * 1024;
export const WS_ROOM_MAX_MESSAGE_BYTES = 64 * 1024;
export const WS_MAX_FRAGMENTS = 256;
export const WS_FRAGMENT_TIMEOUT_MS = 30000;

export function readClientWsFrameHeader(header, maxBytes) {
  if (header.length < 2) return { status: 'pending' };
  const fin = (header[0] & 0x80) !== 0;
  const opcode = header[0] & 0x0f;
  const masked = (header[1] & 0x80) !== 0;
  const marker = header[1] & 0x7f;
  const control = opcode === 0x8 || opcode === 0x9 || opcode === 0xa;
  if (!masked || (header[0] & 0x70) !== 0
      || (![0, 1, 2, 8, 9, 10].includes(opcode))
      || (control && (!fin || marker > 125))) {
    return { status: 'protocol_error' };
  }
  let length = marker;
  let offset = 2;
  if (marker === 126) {
    if (header.length < 4) return { status: 'pending' };
    length = header.readUInt16BE(2);
    if (length < 126) return { status: 'protocol_error' };
    offset = 4;
  } else if (marker === 127) {
    if (header.length < 10) return { status: 'pending' };
    const big = header.readBigUInt64BE(2);
    if (big < 65536n || (big & (1n << 63n)) !== 0n) return { status: 'protocol_error' };
    if (big > BigInt(maxBytes)) return { status: 'too_large' };
    length = Number(big);
    offset = 10;
  }
  if (length > maxBytes) return { status: 'too_large' };
  return { status: 'ready', fin, opcode, length, offset, maskLength: 4 };
}

export function validateWsClosePayload(payload) {
  if (!payload.length) return 'ok';
  if (payload.length === 1) return 'protocol_error';
  const code = payload.readUInt16BE(0);
  const standard = code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code);
  if (!standard && !(code >= 3000 && code <= 4999)) return 'protocol_error';
  return isUtf8(payload.subarray(2)) ? 'ok' : 'invalid_utf8';
}

export class WsMessageReassembler {
  constructor(maxBytes, maxFragments = WS_MAX_FRAGMENTS, { timeoutMs = WS_FRAGMENT_TIMEOUT_MS, onTimeout } = {}) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || !Number.isSafeInteger(maxFragments) || maxFragments <= 0) throw new RangeError('Invalid WebSocket limits.');
    this.maxBytes = maxBytes;
    this.maxFragments = maxFragments;
    this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : WS_FRAGMENT_TIMEOUT_MS;
    this.onTimeout = onTimeout;
    this.fragmentTimer = null;
    this.reset();
  }

  reset() {
    if (this.fragmentTimer !== null) clearTimeout(this.fragmentTimer);
    this.fragmentTimer = null;
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = 0;
  }

  // The caller handles control frames separately; those may interleave
  // with fragments without creating a new data message.
  push(fin, opcode, payload) {
    const inProgress = this.fragmentOpcode !== 0;
    if ((opcode === 0 && !inProgress) || ((opcode === 1 || opcode === 2) && inProgress)
        || (opcode !== 0 && opcode !== 1 && opcode !== 2)) {
      this.reset();
      return { status: 'protocol_error' };
    }
    if (!inProgress) this.fragmentOpcode = opcode;
    if (this.fragments.length + 1 > this.maxFragments) {
      this.reset();
      return { status: 'too_many_fragments' };
    }
    if (this.fragmentBytes + payload.length > this.maxBytes) {
      this.reset();
      return { status: 'too_large' };
    }
    this.fragments.push(payload);
    this.fragmentBytes += payload.length;
    if (!fin) {
      // A total message deadline, not an idle timeout reset by a drip
      // of continuations. Always free buffers even when no more arrive.
      if (!this.fragmentTimer) {
        this.fragmentTimer = setTimeout(() => {
          this.reset();
          this.onTimeout?.();
        }, this.timeoutMs);
        this.fragmentTimer.unref?.();
      }
      return { status: 'pending' };
    }
    const full = this.fragments.length === 1 ? this.fragments[0] : Buffer.concat(this.fragments, this.fragmentBytes);
    const fullOpcode = this.fragmentOpcode;
    this.reset();
    if (fullOpcode === 1 && !isUtf8(full)) return { status: 'invalid_utf8' };
    return { status: 'complete', opcode: fullOpcode, payload: full };
  }
}

export function wsCloseFrame(code) {
  const frame = Buffer.alloc(4);
  frame[0] = 0x88;
  frame[1] = 0x02;
  frame.writeUInt16BE(code, 2);
  return frame;
}
