import assert from 'node:assert/strict';
import test from 'node:test';
import { WsMessageReassembler, WS_ROOM_MAX_MESSAGE_BYTES, readClientWsFrameHeader, validateWsClosePayload, wsCloseFrame } from './ws-fragments.mjs';
import { ChunkBuffer } from './server-round10.mjs';

test('unexpected continuation is a protocol error', () => {
  const r = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(r.push(true, 0, Buffer.from('orphan')).status, 'protocol_error');
});
test('new data frame during fragmentation is rejected and released', () => {
  const r = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(r.push(false, 1, Buffer.from('first')).status, 'pending');
  assert.equal(r.push(true, 1, Buffer.from('second')).status, 'protocol_error');
  assert.equal(r.fragmentBytes, 0);
});
test('malformed UTF8 is rejected, valid split code points reassemble', () => {
  const r = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(r.push(true, 1, Buffer.from([0xc3, 0x28])).status, 'invalid_utf8');
  const text = Buffer.from('पोहा ❤️');
  assert.equal(r.push(false, 1, text.subarray(0, 2)).status, 'pending');
  const result = r.push(true, 0, text.subarray(2));
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.payload, text);
});
test('incomplete fragments expire and release payloads', async () => {
  let expired = false;
  const r = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES, 256, { timeoutMs: 10, onTimeout: () => { expired = true; } });
  r.push(false, 1, Buffer.alloc(1000));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(expired, true);
  assert.equal(r.fragmentBytes, 0);
  assert.equal(r.fragments.length, 0);
});
test('partially consumed chunk queue releases full consumed buffer immediately', () => {
  const b = new ChunkBuffer();
  b.push(Buffer.alloc(1000)); b.push(Buffer.from('keep'));
  b.consume(1000);
  assert.equal(b.chunks[0], null);
  assert.equal(b.head(4).toString(), 'keep');
});

test('client headers enforce mask, reserved bits/opcodes and control-frame rules', () => {
  const read = bytes => readClientWsFrameHeader(Buffer.from(bytes), WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(read([0x81, 0x00]).status, 'protocol_error'); // unmasked
  assert.equal(read([0xc1, 0x80]).status, 'protocol_error'); // RSV1
  assert.equal(read([0x83, 0x80]).status, 'protocol_error'); // reserved opcode
  assert.equal(read([0x09, 0x80]).status, 'protocol_error'); // fragmented ping
  assert.equal(read([0x89, 0xfe]).status, 'protocol_error'); // oversized control
  assert.equal(read([0x81, 0xfe, 0, 125]).status, 'protocol_error'); // nonminimal length
  assert.equal(read([0x81, 0xfe]).status, 'pending');
  assert.deepEqual(read([0x81, 0xfe, 0, 126]), { status: 'ready', fin: true, opcode: 1, length: 126, offset: 4, maskLength: 4 });
  assert.equal(read([0x81, 0xff, 0x80, 0, 0, 0, 0, 0, 0, 0]).status, 'protocol_error');
  assert.equal(read([0x81, 0xff, 0, 0, 0, 0, 0, 1, 0, 1]).status, 'too_large');
});

test('control interleaving does not reset a valid fragmented data message', () => {
  const r = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(r.push(false, 1, Buffer.from('hello ')).status, 'pending');
  assert.equal(readClientWsFrameHeader(Buffer.from([0x89, 0x80]), WS_ROOM_MAX_MESSAGE_BYTES).opcode, 9);
  // Handler echoes the ping on its own; it never enters the data reassembler.
  const out = r.push(true, 0, Buffer.from('world'));
  assert.equal(out.status, 'complete');
  assert.equal(out.payload.toString(), 'hello world');
});

test('close frames validate code, length and text before echo', () => {
  assert.equal(validateWsClosePayload(Buffer.alloc(0)), 'ok');
  assert.equal(validateWsClosePayload(wsCloseFrame(1000).subarray(2)), 'ok');
  assert.equal(validateWsClosePayload(wsCloseFrame(1005).subarray(2)), 'protocol_error');
  assert.equal(validateWsClosePayload(Buffer.from([1])), 'protocol_error');
  assert.equal(validateWsClosePayload(Buffer.from([3, 232, 0xc3, 0x28])), 'invalid_utf8');
});

test('message total and fragment caps survive hardening', () => {
  const r = new WsMessageReassembler(5, 2);
  assert.equal(r.push(false, 2, Buffer.alloc(3)).status, 'pending');
  assert.equal(r.push(true, 0, Buffer.alloc(3)).status, 'too_large');
  assert.equal(r.fragmentBytes, 0);
  assert.equal(r.push(false, 2, Buffer.alloc(1)).status, 'pending');
  assert.equal(r.push(false, 0, Buffer.alloc(1)).status, 'pending');
  assert.equal(r.push(true, 0, Buffer.alloc(1)).status, 'too_many_fragments');
  assert.equal(r.fragmentBytes, 0);
});
