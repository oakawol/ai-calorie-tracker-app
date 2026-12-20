// WebSocket message reassembly with hard total size and fragment
// count caps. A single frame was already size checked by each socket
// handler, but a client could split one message into many frames and
// grow memory without limit. The reassembler counts every fragment
// toward the same cap and reports overflow so the handler can close
// the socket with code 1009 (message too big).

export const WS_COACH_MAX_MESSAGE_BYTES = 6 * 1024 * 1024;
export const WS_TRANSCRIBE_MAX_MESSAGE_BYTES = 1024 * 1024;
export const WS_ROOM_MAX_MESSAGE_BYTES = 64 * 1024;
export const WS_MAX_FRAGMENTS = 256;

export class WsMessageReassembler {
  constructor(maxBytes, maxFragments = WS_MAX_FRAGMENTS) {
    this.maxBytes = maxBytes;
    this.maxFragments = maxFragments;
    this.reset();
  }

  reset() {
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = 0;
  }

  // Control frames (close, ping, pong) are handled by the caller and
  // may arrive between fragments. Returns one of:
  // { status: 'complete', opcode, payload }
  // { status: 'pending' }
  // { status: 'too_large' } or { status: 'too_many_fragments' }
  push(fin, opcode, payload) {
    if (opcode !== 0x0) {
      // A new data frame starts a new message. Any unfinished prior
      // message is dropped, matching the old handler behaviour.
      this.fragments = [];
      this.fragmentBytes = 0;
      this.fragmentOpcode = opcode;
    } else if (!this.fragments.length) {
      // Continuation with nothing in progress. Ignore it.
      return { status: 'pending' };
    }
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
    if (!fin) return { status: 'pending' };
    const full = this.fragments.length === 1
      ? this.fragments[0]
      : Buffer.concat(this.fragments, this.fragmentBytes);
    const fullOpcode = this.fragmentOpcode;
    this.reset();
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
