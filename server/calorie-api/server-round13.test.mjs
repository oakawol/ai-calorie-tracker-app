import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { ChunkBuffer } from './server-round10.mjs';
import {
  R2ByteReservations, ROOM_MEDIA_QUOTA_SQL, videoUploadOrigin,
} from './server-round13.mjs';
import {
  GEMINI_LIVE_WRITE_BUFFER_MAX_BYTES, GeminiLiveSocket,
} from './coach-voice.mjs';
import { pushConfigFromEnv } from './push.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');

test('chunk buffer consumes many tiny chunks in order and reuses cleanly', () => {
  const buffer = new ChunkBuffer();
  for (let index = 0; index < 5000; index += 1) buffer.push(Buffer.from([index % 251]));
  assert.equal(buffer.length, 5000);
  assert.deepEqual(buffer.head(4), Buffer.from([0, 1, 2, 3]));
  const first = buffer.consume(2500);
  assert.equal(first.length, 2500);
  assert.equal(first[2499], 2499 % 251);
  assert.equal(buffer.length, 2500);
  assert.deepEqual(buffer.head(3), Buffer.from([2500 % 251, 2501 % 251, 2502 % 251]));
  buffer.drop(2499);
  assert.equal(buffer.length, 1);
  assert.equal(buffer.consume(1)[0], 4999 % 251);
  assert.equal(buffer.length, 0);
  buffer.push(Buffer.from('again'));
  assert.equal(buffer.consume(5).toString(), 'again');
  assert.equal(buffer.length, 0);
});

test('r2 byte reservations stay until referenced or released', () => {
  const reservations = new R2ByteReservations();
  assert.equal(reservations.total(), 0);
  assert.equal(reservations.reserve('videos/a.mp4', 100), true);
  assert.equal(reservations.reserve('images/b.jpg', 40), true);
  assert.equal(reservations.reserve('videos/a.mp4', 80), true);
  assert.equal(reservations.size, 2);
  assert.equal(reservations.total(), 140);
  assert.deepEqual(reservations.keys().sort(), ['images/b.jpg', 'videos/a.mp4']);
  assert.equal(reservations.total(new Set(['videos/a.mp4'])), 40);
  assert.equal(reservations.size, 1);
  assert.equal(reservations.release('images/b.jpg'), true);
  assert.equal(reservations.release('images/b.jpg'), false);
  assert.equal(reservations.total(), 0);
  assert.equal(reservations.reserve('', 10), false);
  assert.equal(reservations.reserve('videos/c.mp4', 0), false);
  assert.match(serverSource, /r2ByteReservations\.total\(referencedR2Keys\(r2ByteReservations\.keys\(\)\)\)/);
  assert.doesNotMatch(serverSource, /r2ReservedBytes/);
});

test('room media quota query counts user and room in one scan', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE room_messages (
    room_id TEXT, user_id TEXT, kind TEXT, mime_type TEXT, deleted INTEGER,
    bytes INTEGER, media_original_bytes INTEGER, media_preview_bytes INTEGER
  )`);
  db.exec(`CREATE INDEX room_messages_media_quota ON room_messages(room_id, user_id, kind, media_original_bytes, bytes, media_preview_bytes) WHERE mime_type IS NOT NULL AND deleted = 0`);
  const insert = db.prepare('INSERT INTO room_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insert.run('room-1', 'user-1', 'image', 'image/jpeg', 0, 10, 100, 20);
  insert.run('room-1', 'user-1', 'document', 'application/pdf', 0, 10, 50, 999);
  insert.run('room-1', 'user-2', 'video', 'video/mp4', 0, null, null, 30);
  insert.run('room-1', 'user-1', 'image', 'image/jpeg', 1, 10, 1000, 1000);
  insert.run('room-1', 'user-1', 'text', null, 0, 10, 1000, 1000);
  insert.run('room-2', 'user-1', 'image', 'image/jpeg', 0, 10, 1000, 1000);
  const totals = db.prepare(ROOM_MEDIA_QUOTA_SQL).get('user-1', 'user-1', 'room-1');
  assert.equal(totals.user_count, 2);
  assert.equal(totals.user_bytes, 170);
  assert.equal(totals.room_count, 3);
  assert.equal(totals.room_bytes, 200);
  db.close();
  assert.match(serverSource, /db\.prepare\(ROOM_MEDIA_QUOTA_SQL\)\.get\(userId, userId, roomId\)/);
});

test('video upload origin only trusts known hosts', () => {
  assert.deepEqual(videoUploadOrigin({ host: 'oakawol.online', 'x-forwarded-proto': 'http' }), {
    protocol: 'https', host: 'oakawol.online', prefix: '/calorie-api',
  });
  assert.deepEqual(videoUploadOrigin({ 'x-forwarded-host': 'www.oakawol.online' }), {
    protocol: 'https', host: 'www.oakawol.online', prefix: '/calorie-api',
  });
  assert.deepEqual(videoUploadOrigin({ host: 'calorie.oakawol.online' }), {
    protocol: 'https', host: 'calorie.oakawol.online', prefix: '',
  });
  assert.deepEqual(videoUploadOrigin({ host: '127.0.0.1:8793', 'x-forwarded-proto': 'http' }), {
    protocol: 'http', host: '127.0.0.1:8793', prefix: '',
  });
  assert.deepEqual(videoUploadOrigin({ host: 'evil.example', 'x-forwarded-proto': 'http' }), {
    protocol: 'https', host: 'oakawol.online', prefix: '/calorie-api',
  });
  assert.deepEqual(videoUploadOrigin({ host: 'oakawol.online.evil.example' }), {
    protocol: 'https', host: 'oakawol.online', prefix: '/calorie-api',
  });
  assert.deepEqual(videoUploadOrigin({}), {
    protocol: 'https', host: 'oakawol.online', prefix: '/calorie-api',
  });
});

test('gemini live socket stops when upstream write buffer grows too large', () => {
  const errors = [];
  const live = new GeminiLiveSocket({
    apiKey: 'test',
    onEvent: () => {},
    onClose: () => {},
    onError: error => errors.push(error.message),
  });
  let writes = 0;
  live.socket = {
    destroyed: false,
    writable: true,
    writableLength: GEMINI_LIVE_WRITE_BUFFER_MAX_BYTES + 1,
    write() { writes += 1; },
    destroy() { this.destroyed = true; },
  };
  assert.equal(live.sendJson({ hello: 'world' }), false);
  assert.equal(writes, 0);
  assert.equal(live.socket.destroyed, true);
  assert.deepEqual(errors, ['Gemini Live stopped reading voice data']);

  const healthy = new GeminiLiveSocket({
    apiKey: 'test',
    onEvent: () => {},
    onClose: () => {},
    onError: () => {},
  });
  healthy.socket = {
    destroyed: false,
    writable: true,
    writableLength: 0,
    write() { writes += 1; },
    destroy() { this.destroyed = true; },
  };
  assert.equal(healthy.sendJson({ hello: 'world' }), true);
  assert.equal(writes, 1);
  assert.equal(healthy.socket.destroyed, false);
});

test('push secret files reload after rotation and clear after removal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-secret-'));
  const filePath = path.join(dir, 'fcm.json');
  const writeAccount = email => {
    fs.writeFileSync(filePath, JSON.stringify({
      client_email: email,
      private_key: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
      project_id: 'demo',
    }));
  };
  try {
    writeAccount('one@example.com');
    assert.equal(pushConfigFromEnv({ FCM_SERVICE_ACCOUNT_FILE: filePath }).fcm.clientEmail, 'one@example.com');
    writeAccount('two@example.com');
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, later, later);
    assert.equal(pushConfigFromEnv({ FCM_SERVICE_ACCOUNT_FILE: filePath }).fcm.clientEmail, 'two@example.com');
    fs.unlinkSync(filePath);
    assert.equal(pushConfigFromEnv({ FCM_SERVICE_ACCOUNT_FILE: filePath }).fcm, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('expiry cleanup indexes exist in server setup', () => {
  assert.match(serverSource, /CREATE INDEX IF NOT EXISTS link_preview_cache_expires ON link_preview_cache\(expires_at\)/);
  assert.match(serverSource, /CREATE INDEX IF NOT EXISTS packet_search_cache_expires ON packet_search_cache\(expires_at\)/);
});
