// Local-only deterministic tests: mocked providers, no server boot or network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startAttemptRace } from './scanner-race.mjs';
import { createRequestDeadline, readProviderBytes, readProviderJson, safeScannerErrorReason } from './server-round5.mjs';
import { ScannerPrioritySemaphore } from './server-round21.mjs';
const tick = () => new Promise(resolve => setImmediate(resolve));

test('first terminal cancellation reason survives the original deadline and deregisters disconnect', async () => {
  let disconnect; let detached = 0;
  const deadline = createRequestDeadline({ timeoutMs: 15, onDisconnect: fn => {
    disconnect = fn; return () => { detached++; };
  } });
  disconnect();
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(deadline.reason, 'disconnect');
  assert.equal(deadline.signal.reason.message, 'client disconnected');
  assert.equal(detached, 1);
  deadline.dispose();
  assert.equal(detached, 1);
});

test('disposing a completed deadline cannot turn a subsequent disconnect into cancellation', () => {
  let disconnect;
  const deadline = createRequestDeadline({ timeoutMs: 1000, onDisconnect: fn => { disconnect = fn; } });
  deadline.dispose();
  disconnect();
  assert.equal(deadline.expired(), false);
});

test('stream reader lock is released after a complete response', async () => {
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.close(); } });
  assert.deepEqual(await readProviderBytes(new Response(stream), 5), Buffer.from([1, 2]));
  assert.equal(stream.locked, false);
});

test('oversized response cancels and releases the reader without changing the typed error', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(8)); }, cancel() { cancelled = true; } });
  await assert.rejects(readProviderBytes(new Response(stream), 5), error => error.code === 'provider_response_too_large');
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test('broken or malformed streams release reader locks', async () => {
  const failing = new ReadableStream({ start(c) { c.error(new Error('interrupted')); } });
  await assert.rejects(readProviderBytes(new Response(failing), 5), /interrupted/);
  assert.equal(failing.locked, false);
  const malformed = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{')); c.close(); } });
  await assert.rejects(readProviderJson(new Response(malformed)), SyntaxError);
  assert.equal(malformed.locked, false);
});

test('nonfinite scanner limits never create unlimited concurrency', () => {
  const semaphore = new ScannerPrioritySemaphore({ globalMax: Infinity, perUserMax: Infinity, reservedShortSlots: Infinity });
  assert.equal(Number.isFinite(semaphore.globalMax), true);
  assert.equal(Number.isFinite(semaphore.perUserMax), true);
  assert.equal(Number.isFinite(semaphore.reservedShortSlots), true);
});

test('parallel race starts both providers before either settles; abort discards unread loser', async () => {
  const first = Promise.withResolvers(); const second = Promise.withResolvers(); const started = [];
  const race = startAttemptRace([first, second], (attempt, signal) => { started.push({ attempt, signal }); return attempt.promise; });
  await tick();
  assert.equal(started.length, 2);
  first.resolve('first'); second.resolve('second');
  await tick();
  assert.equal(race.pendingCount, 2);
  const winner = await race.next();
  assert.equal(winner.estimate, 'first');
  assert.deepEqual(race.abortOthers(winner.attempt), [second]);
  assert.equal(started[1].signal.aborted, true);
  assert.equal(await race.next(), null);
  assert.equal(race.pendingCount, 0);
});

test('a disposed request cannot start a new child provider attempt', () => {
  const deadline = createRequestDeadline({ timeoutMs: 1000 });
  deadline.dispose();
  assert.equal(deadline.attemptSignal(1000).aborted, true);
});

test('scanner log diagnostics never emit arbitrary provider error bodies', () => {
  const error = new Error('mock sensitive label or secret query');
  error.code = 'untrusted private value';
  assert.equal(safeScannerErrorReason(error), 'provider_error');
  error.code = 'scanner_timeout';
  assert.equal(safeScannerErrorReason(error), 'scanner_timeout');
});

test('a provider whose cancel promise never settles cannot stall an oversized response', async () => {
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(8)); }, cancel() { return new Promise(() => {}); } });
  const result = await Promise.race([
    readProviderBytes(new Response(stream), 5).catch(error => error.code),
    tick().then(() => 'stalled'),
  ]);
  assert.equal(result, 'provider_response_too_large');
  assert.equal(stream.locked, false);
});

test('abortAll removes every pending entry, even a null attempt identifier', async () => {
  const race = startAttemptRace([null, 'b'], () => new Promise(() => {}));
  assert.deepEqual(race.abortAll(), [null, 'b']);
  assert.equal(await race.next(), null);
  assert.equal(race.pendingCount, 0);
});
