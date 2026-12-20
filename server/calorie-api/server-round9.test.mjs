import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  Coalescer, EventBuckets, PendingReferences, QuotaReservations, TrySemaphore,
  assetVariantFileName, drainRequest, linkCacheEvictions, memoizeOnce,
  needsUploadSlotBeforeBuffer, quotaPreviewBytes, remainingUploadBytes,
  retainedUploadBytes, streamRequestToFile, sweepStaleTempFiles,
  transcriptionRefundable, videoCompleteRetryable,
} from './server-round9.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const round19Source = fs.readFileSync(new URL('./server-round19.mjs', import.meta.url), 'utf8');

test('pending references protect shared keys until every holder releases', () => {
  const pending = new PendingReferences();
  const first = pending.hold('images/a.jpg');
  const second = pending.hold('images/a.jpg');
  first();
  assert.equal(pending.has('images/a.jpg'), true);
  second();
  second();
  assert.equal(pending.has('images/a.jpg'), false);
  assert.match(serverSource, /r2PendingReferences\.has\(key\)/);
  assert.match(serverSource, /shared\.created && !job\.shared/);
});

test('stream helper cleans temp file on abort and on too large', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round9-'));
  const abortedPath = path.join(dir, 'a.upload-1-abcdef');
  const req = new EventEmitter();
  req.complete = false;
  req.pipe = out => { req.out = out; };
  req.unpipe = () => {};
  req.destroy = () => {};
  const pending = streamRequestToFile(req, abortedPath, 100);
  req.emit('data', Buffer.from('hello'));
  req.emit('aborted');
  await assert.rejects(pending, /upload aborted/);
  assert.equal(fs.existsSync(abortedPath), false);

  const largePath = path.join(dir, 'b.upload-1-abcdef');
  const req2 = new EventEmitter();
  req2.complete = false;
  req2.pipe = () => {};
  req2.unpipe = () => {};
  req2.destroy = () => {};
  const pending2 = streamRequestToFile(req2, largePath, 3);
  req2.emit('data', Buffer.from('hello'));
  await assert.rejects(pending2, /too large/);
  assert.equal(fs.existsSync(largePath), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('drain helper rejects incomplete bodies', async () => {
  const req = new EventEmitter();
  req.complete = false;
  req.destroy = () => {};
  const pending = drainRequest(req, { maxBytes: 10 });
  req.emit('data', Buffer.from('hi'));
  req.emit('close');
  await assert.rejects(pending, /upload aborted/);
});

test('stale sweep removes old temp files and keeps fresh and real files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round9-'));
  const old = path.join(dir, 'x.upload-999999-abcdef');
  const fresh = path.join(dir, 'y.upload-999999-abcdef');
  const real = path.join(dir, 'photo.jpg');
  for (const file of [old, fresh, real]) fs.writeFileSync(file, 'x');
  const at = Date.now();
  fs.utimesSync(old, new Date(at - 2 * 3600000), new Date(at - 2 * 3600000));
  fs.utimesSync(real, new Date(at - 2 * 3600000), new Date(at - 2 * 3600000));
  assert.equal(sweepStaleTempFiles(dir, { now: at, pid: 123 }), 1);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(real), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('resumable retained bytes and retryable classification', () => {
  const row = { total_bytes: 20, part_bytes: 8, part_count: 3, received_json: '[1,3,3,9]' };
  assert.equal(retainedUploadBytes(row), 12);
  assert.equal(remainingUploadBytes(row), 8);
  assert.equal(videoCompleteRetryable(Object.assign(new Error('full'), { code: 'quota' })), true);
  assert.equal(videoCompleteRetryable(Object.assign(new Error('bad format'), { retryable: false })), false);
  assert.match(serverSource, /state = 'uploading', updated_at = \?, expires_at = MAX/);
  assert.match(serverSource, /retainedUploadBytes\(upload\)/);
});

test('chunked and unknown length bodies need a slot before buffering', () => {
  assert.equal(needsUploadSlotBeforeBuffer({ 'transfer-encoding': 'chunked' }), true);
  assert.equal(needsUploadSlotBeforeBuffer({}), true);
  assert.equal(needsUploadSlotBeforeBuffer({ 'content-length': '100' }), false);
  assert.equal(needsUploadSlotBeforeBuffer({ 'content-length': '70000' }), true);
  assert.match(serverSource, /needsUploadSlotBeforeBuffer\(req\.headers\)/);
});

test('quota reservations and forward semaphore bound concurrent copies', () => {
  const reservations = new QuotaReservations();
  const first = reservations.reserve('room1', 'user1', 100);
  reservations.reserve('room1', 'user2', 50);
  assert.deepEqual(reservations.totals('room1', 'user1'), {
    userBytes: 100, roomBytes: 150, userCount: 1, roomCount: 2,
  });
  assert.equal(reservations.totals('room1', 'user1', first.id).roomBytes, 50);
  assert.equal(reservations.globalBytes(first.id), 50);
  first.release();
  assert.equal(reservations.totals('room1', 'user1').userBytes, 0);

  const semaphore = new TrySemaphore({ maxPerUser: 1, maxGlobal: 2 });
  const release = semaphore.tryAcquire('user1');
  assert.ok(release);
  assert.equal(semaphore.tryAcquire('user1'), null);
  assert.ok(semaphore.tryAcquire('user2'));
  assert.equal(semaphore.tryAcquire('user3'), null);
  release();
  assert.match(serverSource, /copyRoomMediaFilesAsync\(row, copy\)/);
  assert.match(serverSource, /forwardSemaphore\.tryAcquire/);
});

test('event buckets cap each type and presence coalesces trailing state', async () => {
  let at = 1000;
  const buckets = new EventBuckets({
    default: { max: 2, windowMs: 10000 },
    typing: { max: 1, windowMs: 10000 },
  }, () => at);
  assert.equal(buckets.allow('typing'), true);
  assert.equal(buckets.allow('typing'), false);
  at += 10001;
  assert.equal(buckets.allow('typing'), true);

  const calls = [];
  const coalescer = new Coalescer(30);
  coalescer.schedule('room', () => calls.push('first'));
  coalescer.schedule('room', () => calls.push('stale'));
  coalescer.schedule('room', () => calls.push('final'));
  assert.deepEqual(calls, ['first']);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(calls, ['first', 'final']);
  assert.match(serverSource, /ROOM_PREAUTH_GLOBAL_MAX/);
  assert.match(serverSource, /room-ws-auth-ip/);
  assert.match(serverSource, /presenceCoalescer\.schedule/);
});

test('asset variant identity changes with source identity', () => {
  const one = assetVariantFileName('wallpaper', 'room1', { ino: 1, size: 10, mtimeMs: 100 }, 'jpg');
  const two = assetVariantFileName('wallpaper', 'room1', { ino: 2, size: 10, mtimeMs: 100 }, 'jpg');
  assert.notEqual(one, two);
  assert.match(serverSource, /roomAssetLock\.run\(`wallpaper:/);
  assert.match(serverSource, /roomAssetLock\.run\(`icon:/);
});

test('link cache evictions respect count bytes and keep newest job', () => {
  const rows = [
    { url_hash: 'a', fetched_at: 1, bytes: 60 },
    { url_hash: 'b', fetched_at: 2, bytes: 60 },
    { url_hash: 'c', fetched_at: 3, bytes: 60 },
  ];
  assert.deepEqual(linkCacheEvictions(rows, 10, 100, 'c').map(row => row.url_hash), ['a', 'b']);
  assert.deepEqual(linkCacheEvictions(rows, 2, 1000, 'c').map(row => row.url_hash), ['a']);
  assert.match(serverSource, /LINK_PREVIEW_CACHE_MAX_BYTES/);
  assert.match(serverSource, /pruneLinkPreviewCache\(urlHash\)/);
});

test('document preview quota is zero and transcription refund needs not ready', () => {
  assert.equal(quotaPreviewBytes({ kind: 'document', media_preview_bytes: 999 }), 0);
  assert.equal(quotaPreviewBytes({ kind: 'image', media_preview_bytes: 12 }), 12);
  assert.match(serverSource, /media_preview_bytes = 0 WHERE kind = 'document'/);
  assert.equal(transcriptionRefundable(false), true);
  assert.equal(transcriptionRefundable(true), false);
  assert.match(serverSource, /refundIfNotReady/);
});

test('room counts are split capped and badge is once per member', () => {
  // The capped image count and large album reads live in the one
  // room summary aggregate since round 19.
  assert.match(round19Source, /LIMIT 50/);
  assert.match(round19Source, /HAVING COUNT\(\*\) >= 10/);
  assert.match(serverSource, /room_message_hidden\.room_id = room_messages\.room_id AND room_message_hidden\.message_id = room_messages\.id/);
  const cache = new Map();
  let made = 0;
  assert.equal(memoizeOnce(cache, 'user1', () => { made += 1; return 7; }), 7);
  assert.equal(memoizeOnce(cache, 'user1', () => { made += 1; return 9; }), 7);
  assert.equal(made, 1);
  assert.match(serverSource, /badgeFor\(member\.user_id\)/);
});
