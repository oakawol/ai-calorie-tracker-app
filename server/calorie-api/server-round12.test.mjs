import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  ControlFrameLimiter, acquireFileLock, backupArchiveName, diaryVersionEtag,
  linkPruneTargets, orphanNextToken, providerList, trimSavedMessages,
} from './server-round12.mjs';
import { GeminiLiveSocket } from './coach-voice.mjs';
import { decryptSaavnMediaUrl, fetchSaavnSearch } from './room-music.mjs';
import { R2VideoStorage, r2ConfigFromEnv } from './video-storage.mjs';
import { backupRetentionDeletes } from './server-round10.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const backupSource = fs.readFileSync(new URL('./backup.mjs', import.meta.url), 'utf8');

test('saved voice messages keep only the newest hundred', () => {
  const rows = Array.from({ length: 105 }, (_, index) => ({ id: String(index) }));
  const trimmed = trimSavedMessages(rows);
  assert.equal(trimmed.length, 100);
  assert.equal(trimmed[0].id, '5');
  assert.equal(trimmed[99].id, '104');
  assert.deepEqual(trimSavedMessages(null), []);
});

test('provider lists are sliced before mapping', () => {
  assert.deepEqual(providerList([1, 2, 3], 2), [1, 2]);
  assert.deepEqual(providerList('nope', 2), []);
  assert.deepEqual(providerList(undefined, 2), []);
});

test('diary etag uses only the version', () => {
  assert.equal(diaryVersionEtag(1234), '"diary-1234"');
  assert.equal(diaryVersionEtag(0), '"diary-empty"');
  assert.equal(diaryVersionEtag(null), '"diary-empty"');
  assert.match(serverSource, /SELECT updated_at FROM diary WHERE user_id = \?/);
  assert.doesNotMatch(serverSource, /json_length/);
});

test('link prune targets leave headroom only when over cap', () => {
  assert.deepEqual(linkPruneTargets(2000, 200 * 1024 * 1024), {
    maxCount: 1800,
    maxBytes: Math.floor(200 * 1024 * 1024 * 0.9),
  });
  assert.match(serverSource, /const overCap = rows\.length > LINK_PREVIEW_CACHE_MAX_COUNT/);
});

test('control frame limiter bounds ping floods', () => {
  let at = 1000;
  const limiter = new ControlFrameLimiter(3, 60000, () => at);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), false);
  at += 60000;
  assert.equal(limiter.allow(), true);
});

test('orphan cleanup stops on a repeated token or page cap', () => {
  const seen = new Set();
  assert.equal(orphanNextToken(seen, { truncated: true, nextContinuationToken: 'a' }, 0, 1), 'a');
  assert.equal(orphanNextToken(seen, { truncated: true, nextContinuationToken: 'a' }, 0, 2), null);
  assert.equal(orphanNextToken(seen, { truncated: true, nextContinuationToken: 'b' }, 100, 2), null);
  assert.equal(orphanNextToken(seen, { truncated: true, nextContinuationToken: 'b' }, 0, 100), null);
  assert.equal(orphanNextToken(seen, { truncated: false, nextContinuationToken: 'b' }, 0, 2), null);
});

test('backup name avoids a same second overwrite and retention still sees it', () => {
  const existing = new Set(['calorie-api-20261221T000000Z.tar.gz']);
  assert.equal(
    backupArchiveName('calorie-api-20261221T000000Z', entry => existing.has(entry)),
    'calorie-api-20261221T000000Z-2',
  );
  const deletes = backupRetentionDeletes([
    { name: 'calorie-api-20261221T000000Z-2.tar.gz', mtimeMs: 1000 },
    { name: 'calorie-api-20261221T000000Z-2.tar.gz.sha256', mtimeMs: 1000 },
    { name: 'calorie-api-20261222T000000Z.tar.gz', mtimeMs: 2000 },
    { name: 'calorie-api-20261223T000000Z.tar.gz', mtimeMs: 3000 },
    { name: 'calorie-api-20261224T000000Z.tar.gz', mtimeMs: 4000 },
  ], 1500);
  assert.deepEqual(deletes, [
    'calorie-api-20261221T000000Z-2.tar.gz',
    'calorie-api-20261221T000000Z-2.tar.gz.sha256',
  ]);
  assert.match(backupSource, /acquireFileLock\(path\.join\(BACKUP_DIR, '\.backup\.lock'\)\)/);
  assert.match(backupSource, /fsyncFileSync\(tempArchive\)/);
});

test('backup lock blocks a live owner and clears a dead owner', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-lock-'));
  const lockPath = path.join(dir, '.backup.lock');
  const release = acquireFileLock(lockPath);
  assert.equal(typeof release, 'function');
  assert.equal(acquireFileLock(lockPath), null);
  release();
  assert.equal(fs.existsSync(lockPath), false);
  fs.writeFileSync(lockPath, '999999999:deadbeef');
  const releaseStale = acquireFileLock(lockPath);
  assert.equal(typeof releaseStale, 'function');
  releaseStale();
  fs.rmSync(dir, { recursive: true, force: true });
});

function serverFrame(fin, opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const first = (fin ? 0x80 : 0) | opcode;
  if (body.length <= 125) return Buffer.concat([Buffer.from([first, body.length]), body]);
  const header = Buffer.alloc(4);
  header[0] = first;
  header[1] = 126;
  header.writeUInt16BE(body.length, 2);
  return Buffer.concat([header, body]);
}

test('gemini live socket joins split and fragmented frames', () => {
  const events = [];
  const live = new GeminiLiveSocket({
    apiKey: 'test',
    onEvent: event => events.push(event),
    onClose: () => {},
    onError: error => events.push({ type: 'socket_error', message: error.message }),
  });
  live.socket = { destroyed: false, writable: true, write: () => true, destroy: () => {}, end: () => {} };
  const text = JSON.stringify({ setupComplete: {} });
  const frame = serverFrame(true, 0x1, text);
  live.readFrames(frame.subarray(0, 3));
  live.readFrames(frame.subarray(3));
  assert.deepEqual(events, [{ type: 'setup_complete' }]);
  const half = Math.floor(text.length / 2);
  live.readFrames(serverFrame(false, 0x1, text.slice(0, half)));
  live.readFrames(serverFrame(true, 0x0, text.slice(half)));
  assert.equal(events.length, 2);
  assert.equal(events[1].type, 'setup_complete');
});

test('gemini live socket caps total fragmented bytes and control payloads', () => {
  const errors = [];
  let destroyed = 0;
  const live = new GeminiLiveSocket({
    apiKey: 'test',
    onEvent: () => {},
    onClose: () => {},
    onError: error => errors.push(error.message),
  });
  live.socket = {
    destroyed: false,
    writable: true,
    write: () => true,
    destroy: () => { destroyed += 1; },
    end: () => {},
  };
  const chunk = Buffer.alloc(3 * 1024 * 1024, 97);
  const bigFrame = payload => {
    const header = Buffer.alloc(10);
    header[0] = 0x01;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
    return Buffer.concat([header, payload]);
  };
  live.readFrames(bigFrame(chunk));
  const contHeader = Buffer.alloc(10);
  contHeader[0] = 0x00;
  contHeader[1] = 127;
  contHeader.writeBigUInt64BE(BigInt(chunk.length), 2);
  live.readFrames(Buffer.concat([contHeader, chunk]));
  live.readFrames(Buffer.concat([contHeader, chunk]));
  assert.equal(destroyed, 1);
  assert.match(errors[0], /too large/);
  const live2 = new GeminiLiveSocket({
    apiKey: 'test',
    onEvent: () => {},
    onClose: () => {},
    onError: () => {},
  });
  let destroyed2 = 0;
  live2.socket = { destroyed: false, writable: true, write: () => true, destroy: () => { destroyed2 += 1; }, end: () => {} };
  live2.readFrames(serverFrame(true, 0x9, Buffer.alloc(200)));
  assert.equal(destroyed2, 1);
});

test('saavn decrypt rejects an oversized encrypted url and search is sliced', async () => {
  assert.equal(decryptSaavnMediaUrl('A'.repeat(5000)), null);
  const results = Array.from({ length: 40 }, (_, index) => ({
    id: `song${index}abcd`,
    name: `Song ${index}`,
    duration: 100,
    downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/123/track_320.mp4' }],
  }));
  const found = await fetchSaavnSearch('test', async () => ({
    ok: true,
    json: async () => ({ data: { results } }),
    body: null,
    headers: new Headers(),
  }), 'https://saavn.dev/api');
  assert.equal(found.ok, true);
  assert.equal(found.results.length, 24);
  assert.match(fs.readFileSync(new URL('./room-music.mjs', import.meta.url), 'utf8'), /SAAVN_RESULTS_MAX/);
});

test('r2 getFile stops before writing past the expected size', async () => {
  const config = r2ConfigFromEnv({
    R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0',
    R2_BUCKET: 'oakawol-videos',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-getfile-'));
  const file = path.join(dir, 'out.bin');
  const key = 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4';
  const declared = new R2VideoStorage(config, async () => new Response(Buffer.alloc(100), {
    status: 200,
    headers: { 'content-length': '100' },
  }), { retryDelayMs: 0 });
  await assert.rejects(() => declared.getFile(key, file, { bytes: 10 }));
  assert.equal(fs.existsSync(file), false);
  const streamed = new R2VideoStorage(config, async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.alloc(8));
      controller.enqueue(Buffer.alloc(8));
      controller.close();
    },
  }), { status: 200 }), { retryDelayMs: 0 });
  await assert.rejects(() => streamed.getFile(key, file, { bytes: 10 }));
  assert.equal(fs.existsSync(file), false);
  const goodBytes = Buffer.from('hello r2');
  const sha256 = crypto.createHash('sha256').update(goodBytes).digest('hex');
  const good = new R2VideoStorage(config, async () => new Response(goodBytes, { status: 200 }), { retryDelayMs: 0 });
  const got = await good.getFile(key, file, { bytes: goodBytes.length, sha256 });
  assert.equal(got.bytes, goodBytes.length);
  assert.deepEqual(fs.readFileSync(file), goodBytes);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('room indexes make unread and job scans seek instead of scan', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE room_messages (
    id TEXT PRIMARY KEY, room_id TEXT, user_id TEXT, kind TEXT, text TEXT,
    album_id TEXT, deleted INT DEFAULT 0, created_at INT,
    media_status TEXT DEFAULT 'ready', media_storage TEXT DEFAULT 'local',
    media_r2_key TEXT, media_r2_image_json TEXT, media_local_until INT,
    media_r2_next_attempt INT DEFAULT 0, mime_type TEXT,
    link_preview_url_hash TEXT, link_preview_json TEXT);
  CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT,
    PRIMARY KEY(room_id, message_id, user_id));
  CREATE INDEX room_messages_room_created ON room_messages(room_id, created_at DESC);
  CREATE INDEX room_messages_room_seq ON room_messages(room_id, deleted, user_id);
  CREATE INDEX room_messages_room_rowid ON room_messages(room_id);
  CREATE INDEX room_messages_media_r2_key ON room_messages(media_r2_key) WHERE media_r2_key IS NOT NULL;
  CREATE INDEX room_messages_r2_grace ON room_messages(media_local_until) WHERE media_storage = 'r2' AND media_local_until IS NOT NULL;
  CREATE INDEX room_messages_image_sharp_pending ON room_messages(created_at) WHERE kind = 'image' AND deleted = 0 AND media_status = 'ready' AND media_storage = 'r2' AND media_r2_image_json IS NOT NULL AND (json_extract(media_r2_image_json, '$.thumb.version') IS NOT 4 OR json_extract(media_r2_image_json, '$.preview.version') IS NOT 4);
  CREATE INDEX room_messages_image_migration_pending ON room_messages(created_at) WHERE kind = 'image' AND deleted = 0 AND media_status = 'ready' AND (media_storage != 'r2' OR media_r2_image_json IS NULL);
  CREATE INDEX room_messages_video_migration_pending ON room_messages(created_at) WHERE kind = 'video' AND deleted = 0 AND media_status = 'ready' AND mime_type = 'video/mp4' AND media_storage != 'r2';
  CREATE INDEX room_messages_link_loading ON room_messages(link_preview_url_hash) WHERE link_preview_url_hash IS NOT NULL AND deleted = 0 AND link_preview_json LIKE '%"status":"loading"%';`);
  const ins = db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, kind, text, created_at, media_storage, media_r2_key, media_r2_image_json, mime_type)
    VALUES (?, 'r1', ?, ?, 'hi', ?, ?, ?, ?, ?)`);
  const sharpJson = JSON.stringify({ thumb: { version: 4 }, preview: { version: 4 } });
  db.exec('BEGIN');
  for (let i = 0; i < 2000; i += 1) {
    const kind = i % 2 ? 'image' : 'text';
    ins.run(`m${i}`, `u${i % 3}`, kind, 1700000000000 + i, kind === 'image' ? 'r2' : 'local', null, kind === 'image' ? sharpJson : null, kind === 'image' ? 'image/jpeg' : null);
  }
  db.exec('COMMIT');
  const plan = (sql, ...args) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map(row => row.detail).join(' ');
  assert.match(plan(`SELECT COUNT(*) AS count FROM room_messages WHERE room_id = ? AND user_id != ? AND rowid > ? AND deleted = 0
    AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_id = room_messages.room_id AND message_id = room_messages.id AND user_id = ?)`,
  'r1', 'u0', 1990, 'u0'), /room_messages_room_rowid \(room_id=\? AND rowid>\?\)/);
  assert.match(plan(`SELECT * FROM room_messages INDEXED BY room_messages_image_sharp_pending
    WHERE kind = 'image' AND deleted = 0 AND media_status = 'ready' AND media_storage = 'r2'
    AND media_r2_image_json IS NOT NULL AND media_r2_next_attempt <= ?
    AND (json_extract(media_r2_image_json, '$.thumb.version') IS NOT 4
      OR json_extract(media_r2_image_json, '$.preview.version') IS NOT 4)
    ORDER BY created_at ASC, rowid ASC LIMIT 2`, 9999999999999), /room_messages_image_sharp_pending/);
  assert.match(plan(`SELECT * FROM room_messages INDEXED BY room_messages_image_migration_pending
    WHERE kind = 'image' AND deleted = 0 AND media_status = 'ready'
    AND (media_storage != 'r2' OR media_r2_image_json IS NULL) AND media_r2_next_attempt <= ?
    ORDER BY created_at ASC, rowid ASC LIMIT 10`, 9999999999999), /room_messages_image_migration_pending/);
  assert.match(plan(`SELECT * FROM room_messages INDEXED BY room_messages_r2_grace
    WHERE kind = 'image' AND media_storage = 'r2' AND media_r2_image_json IS NOT NULL
    AND media_local_until IS NOT NULL AND media_local_until <= ?
    ORDER BY media_local_until ASC LIMIT 50`, 9999999999999), /room_messages_r2_grace/);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM room_messages INDEXED BY room_messages_image_sharp_pending
    WHERE kind = 'image' AND deleted = 0 AND media_status = 'ready' AND media_storage = 'r2'
    AND media_r2_image_json IS NOT NULL AND media_r2_next_attempt <= ?
    AND (json_extract(media_r2_image_json, '$.thumb.version') IS NOT 4
      OR json_extract(media_r2_image_json, '$.preview.version') IS NOT 4)`).get(9999999999999).count, 0);
  db.close();
});

test('server wiring uses the round twelve guards', () => {
  assert.match(serverSource, /CREATE INDEX IF NOT EXISTS room_messages_room_rowid/);
  assert.match(serverSource, /INDEXED BY room_messages_video_migration_pending/);
  assert.match(serverSource, /signal: scannerSignal\(15000\)/);
  assert.doesNotMatch(serverSource, /signal: AbortSignal\.timeout\(15000\)/);
  assert.match(serverSource, /media_r2_image_json LIKE \?/);
  assert.match(serverSource, /payload\.length > WS_CONTROL_MAX_PAYLOAD/);
  assert.match(serverSource, /eventBuckets\.allow\('control'\)/);
  assert.match(serverSource, /room-search:/);
  assert.match(serverSource, /room-library:/);
  assert.match(serverSource, /room-read:/);
  assert.match(serverSource, /room-delivered:/);
  assert.match(serverSource, /imageCount >= 50 \|\| aggregate\?\.large_album === 1/);
  assert.match(serverSource, /latestRoomSeqAt\(roomId\)/);
  assert.doesNotMatch(serverSource, /MAX\(rowid\) AS seq, MAX\(created_at\) AS at/);
});
