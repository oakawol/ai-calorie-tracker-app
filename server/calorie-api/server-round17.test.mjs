import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = { 'user-1': 'round17-token-one', 'user-2': 'round17-token-two' };

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round17-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  for (const [userId, token] of Object.entries(TOKENS)) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(userId, `${userId}@example.com`, now);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), userId, now + 86400000, now);
  }
  db.close();

  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'round17-test-auth-secret-0123456789',
      GEMINI_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dbPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

const headers = token => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
async function call(base, token, method, route, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: headers(token),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('round17 album reaction deletes mine across the album and broadcasts affected', async t => {
  const { base, dbPath } = await startServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round17 room', displayName: 'One' });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Two' });

  // Album of three photos from user-1. User-2 somehow holds a
  // reaction on two photos. User-1 holds one that must survive.
  const db = new DatabaseSync(dbPath);
  const insert = db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, created_at, album_id, album_index, album_count)
    VALUES (?, ?, 'user-1', 'One', 'image', '', ?, 'album-17', ?, 3)`);
  const baseAt = Date.now();
  insert.run('photo-1', room.id, baseAt, 0);
  insert.run('photo-2', room.id, baseAt + 1, 1);
  insert.run('photo-3', room.id, baseAt + 2, 2);
  const react = db.prepare('INSERT INTO room_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)');
  react.run('photo-2', 'user-2', '👍');
  react.run('photo-3', 'user-2', '😂');
  react.run('photo-2', 'user-1', '🔥');
  db.close();

  // User-1 listens for the broadcasts.
  const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
  t.after(() => { try { ws.close(); } catch {} });
  const events = [];
  ws.addEventListener('message', event => {
    try { events.push(JSON.parse(String(event.data))); } catch { /* ignore */ }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.send(JSON.stringify({ type: 'auth', token: TOKENS['user-1'] }));
  for (let attempt = 0; attempt < 50 && !events.some(event => event.type === 'ready'); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(events.some(event => event.type === 'ready'));

  // Reacting to photo-1 leaves exactly one user-2 reaction, there.
  let res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/messages/photo-1/react`, { emoji: '❤️' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.message.reactions, [{ userId: 'user-2', emoji: '❤️' }]);
  assert.deepEqual(res.body.affectedMessages.map(message => message.id), ['photo-2', 'photo-3']);
  assert.deepEqual(
    res.body.affectedMessages.find(message => message.id === 'photo-2').reactions,
    [{ userId: 'user-1', emoji: '🔥' }],
  );
  assert.deepEqual(
    res.body.affectedMessages.find(message => message.id === 'photo-3').reactions,
    [],
  );

  // Target and both affected siblings are broadcast as updates.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const ids = events.filter(event => event.type === 'message_update').map(event => event.message.id);
    if (['photo-1', 'photo-2', 'photo-3'].every(id => ids.includes(id))) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const updateIds = events.filter(event => event.type === 'message_update').map(event => event.message.id);
  for (const id of ['photo-1', 'photo-2', 'photo-3']) assert.ok(updateIds.includes(id), `broadcast ${id}`);

  // Removing through another photo clears the album copy too.
  res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/messages/photo-3/react`, { emoji: '' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.affectedMessages.map(message => message.id), ['photo-1']);
  const db2 = new DatabaseSync(dbPath);
  const mine = db2.prepare("SELECT message_id FROM room_reactions WHERE user_id = 'user-2'").all();
  const theirs = db2.prepare("SELECT message_id, emoji FROM room_reactions WHERE user_id = 'user-1'").all();
  db2.close();
  assert.deepEqual(mine, []);
  assert.deepEqual(theirs.map(row => ({ ...row })), [{ message_id: 'photo-2', emoji: '🔥' }]);
});

// Round17 media privacy, push, music and health tests. Appended
// below the album reaction tests in the same round file.
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { apnsPayload, fcmPayload, sendPushMessages } from './push.mjs';
import { fetchSaavnSearch } from './room-music.mjs';
import {
  FFPROBE_BOUND_ARGS, FFPROBE_TIMEOUT_MS, SQLITE_BUSY_TIMEOUT_MS,
  apnsErrorCode, apnsProviderTokenRejected, buildMetadataStripArgs,
  cappedPushBadge, mediaDerivativeServable, mediaOriginalServable,
  normalizeMusicThumbnailUrl, normalizeMusicUrl, publicHealthPayload,
} from './server-round17.mjs';

const serverSource17 = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const backupSource17 = fs.readFileSync(new URL('./backup.mjs', import.meta.url), 'utf8');
const weeklySource17 = fs.readFileSync(new URL('./send-weekly-reports.mjs', import.meta.url), 'utf8');
const roomChatSource17 = fs.readFileSync(new URL('../../src/lib/roomChat.ts', import.meta.url), 'utf8');

test('round17 pure rules: badge, music hosts, health, probe bounds, strip args', () => {
  assert.equal(cappedPushBadge(250), 100);
  assert.equal(cappedPushBadge(100), 100);
  assert.equal(cappedPushBadge(3.9), 3);
  assert.equal(cappedPushBadge(-5), 0);
  assert.equal(cappedPushBadge('junk'), 0);
  assert.equal(apnsPayload({ title: 't', body: 'b', badge: 999, data: {} }).aps.badge, 100);
  assert.equal(fcmPayload({ to: 'x', title: 't', body: 'b', badge: 999, data: {} })
    .message.android.notification.notification_count, 100);

  assert.equal(normalizeMusicUrl('http://aac.saavncdn.com/1/track_320.mp4'),
    'https://aac.saavncdn.com/1/track_320.mp4');
  assert.equal(normalizeMusicUrl('https://saavncdn.com/1/track.mp4'),
    'https://saavncdn.com/1/track.mp4');
  assert.equal(normalizeMusicUrl('https://aac.saavncdn.com.evil.example/track.mp4'), null);
  assert.equal(normalizeMusicUrl('https://evilsaavncdn.com/track.mp4'), null);
  assert.equal(normalizeMusicUrl('https://user:pass@aac.saavncdn.com/track.mp4'), null);
  assert.equal(normalizeMusicUrl('https://aac.saavncdn.com:8443/track.mp4'), null);
  assert.equal(normalizeMusicUrl('javascript:alert(1)'), null);
  assert.equal(normalizeMusicUrl(`https://aac.saavncdn.com/${'a'.repeat(5000)}.mp4`), null);
  assert.equal(normalizeMusicThumbnailUrl('http://c.saavncdn.com/1/art-150x150.jpg'),
    'https://c.saavncdn.com/1/art-500x500.jpg');
  assert.equal(normalizeMusicThumbnailUrl('https://images.example.com/art.jpg'), null);

  assert.deepEqual(publicHealthPayload(), { ok: true, service: 'oakawol-calorie-api' });
  assert.equal(FFPROBE_TIMEOUT_MS, 10000);
  assert.deepEqual(FFPROBE_BOUND_ARGS, ['-probesize', '8388608', '-analyzeduration', '5000000']);
  assert.equal(SQLITE_BUSY_TIMEOUT_MS, 5000);

  const videoArgs = buildMetadataStripArgs({
    sourcePath: 'in.mp4', outputPath: 'out.mp4', mimeType: 'video/mp4', kind: 'video',
  });
  assert.ok(videoArgs.includes('copy'));
  assert.ok(!videoArgs.some(arg => String(arg).includes('libx264')));
  assert.equal(videoArgs[videoArgs.indexOf('-map_metadata') + 1], '-1');
  assert.equal(videoArgs[videoArgs.indexOf('-map_chapters') + 1], '-1');
  assert.equal(buildMetadataStripArgs({
    sourcePath: 'in.flv', outputPath: 'out.flv', mimeType: 'video/x-flv', kind: 'video',
  }), null);

  assert.equal(mediaOriginalServable(1), true);
  assert.equal(mediaOriginalServable(2), false);
  assert.equal(mediaOriginalServable(0), false);
  assert.equal(mediaDerivativeServable(2), true);
  assert.equal(mediaDerivativeServable(0), false);

  assert.equal(apnsProviderTokenRejected(403, 'ExpiredProviderToken'), true);
  assert.equal(apnsProviderTokenRejected(403, 'BadDeviceToken'), false);
  assert.equal(apnsErrorCode(410, 'BadDeviceToken'), 'BadDeviceToken');
  assert.equal(apnsErrorCode(500, ''), 'HTTP_500');
  assert.equal(apnsErrorCode(200, ''), '');
});

test('round17 source wiring: busy timeout, probe bounds, health auth, thumb comments', () => {
  assert.match(serverSource17, /SQLITE_BUSY_TIMEOUT_PRAGMA/);
  assert.match(backupSource17, /SQLITE_BUSY_TIMEOUT_PRAGMA/);
  assert.match(weeklySource17, /SQLITE_BUSY_TIMEOUT_PRAGMA/);
  assert.equal((serverSource17.match(/FFPROBE_BOUND_ARGS/g) || []).length >= 3, true);
  assert.equal((serverSource17.match(/timeout: FFPROBE_TIMEOUT_MS/g) || []).length, 3);
  assert.match(serverSource17, /runMediaMetadataJobs/);
  assert.match(serverSource17, /media_metadata_version/);
  assert.doesNotMatch(serverSource17, /1080px thumbnail/);
  assert.match(roomChatSource17, /oracleSessionToken\(\)\.catch/);
  assert.doesNotMatch(roomChatSource17, /1080px server thumbnail/);
});

function fakeApnsClient(responses, seen) {
  const client = new EventEmitter();
  client.destroyed = false;
  client.closed = false;
  client.destroy = () => { client.destroyed = true; };
  client.close = () => { client.closed = true; };
  client.request = requestHeaders => {
    seen.push(requestHeaders);
    const request = new EventEmitter();
    request.setEncoding = () => {};
    request.close = () => {};
    request.end = () => {
      const next = responses.shift() || { status: 200, body: '' };
      queueMicrotask(() => {
        request.emit('response', { ':status': next.status });
        if (next.body) request.emit('data', next.body);
        request.emit('end');
      });
    };
    return request;
  };
  return client;
}

function apnsConfig(host) {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    expo: false,
    fcm: null,
    apns: {
      key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      keyId: 'KEYID12345',
      teamId: 'TEAMID1234',
      bundleId: 'app.reshape.nutrition',
      host,
    },
  };
}

const iosMessage = {
  to: 'ios-token-value', platform: 'ios', tokenType: 'native',
  title: 'Room', body: 'Friend: Hello', ttl: 3600, badge: 250,
  data: { url: '/chat', roomId: 'room-1', messageId: 'message-1' },
};

test('apns reuses one session and retries once with a fresh provider token', async () => {
  const seen = [];
  const responses = [
    { status: 403, body: JSON.stringify({ reason: 'ExpiredProviderToken' }) },
    { status: 200, body: '' },
    { status: 200, body: '' },
  ];
  let connects = 0;
  const apnsConnect = () => { connects += 1; return fakeApnsClient(responses, seen); };
  const config = apnsConfig('https://apns-retry.round17.test');
  const first = await sendPushMessages([iosMessage], { config, apnsConnect });
  assert.equal(first.accepted, 1);
  assert.deepEqual(first.failures, {});
  assert.equal(seen.length, 2);
  assert.notEqual(seen[0].authorization, seen[1].authorization);
  const second = await sendPushMessages([iosMessage], { config, apnsConnect });
  assert.equal(second.accepted, 1);
  assert.equal(connects, 1);
  assert.equal(seen.length, 3);
});

test('apns error code surfaces and invalid token is deleted', async () => {
  const seen = [];
  const responses = [{ status: 410, body: JSON.stringify({ reason: 'BadDeviceToken' }) }];
  const deleted = [];
  const result = await sendPushMessages([iosMessage], {
    config: apnsConfig('https://apns-error.round17.test'),
    apnsConnect: () => fakeApnsClient(responses, seen),
    deleteToken: token => deleted.push(token),
  });
  assert.equal(result.accepted, 0);
  assert.deepEqual(result.failures, { BadDeviceToken: 1 });
  assert.deepEqual(deleted, ['ios-token-value']);
});

test('music provider answers are host allowlisted and normalised', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        results: [
          {
            id: 'good1', name: 'Good', duration: 180,
            image: [{ quality: '500x500', url: 'http://c.saavncdn.com/1/art-500x500.jpg' }],
            downloadUrl: [{ quality: '320kbps', url: 'http://aac.saavncdn.com/1/track_320.mp4' }],
            artists: { primary: [{ name: 'Singer' }] },
          },
          {
            id: 'evil1', name: 'Evil', duration: 180,
            image: [{ quality: '500x500', url: 'https://images.example.com/art.jpg' }],
            downloadUrl: [{ quality: '320kbps', url: 'https://evil.example.com/track.mp4' }],
            artists: { primary: [{ name: 'Singer' }] },
          },
        ],
      },
    }),
  });
  const found = await fetchSaavnSearch('good', fetchImpl, 'https://saavn.example.test');
  assert.equal(found.results.length, 1);
  assert.equal(found.results[0].streamUrl, 'https://aac.saavncdn.com/1/track_320.mp4');
  assert.equal(found.results[0].thumbnailUrl, 'https://c.saavncdn.com/1/art-500x500.jpg');
});

async function startMediaServer(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round17-media-'));
  const dbPath = path.join(dir, 'calorie.db');
  const chatMediaDir = path.join(dir, 'chat-media');
  fs.mkdirSync(chatMediaDir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  for (const [userId, token] of Object.entries(TOKENS)) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(userId, `${userId}@example.com`, now);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), userId, now + 86400000, now);
  }
  db.close();
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: chatMediaDir,
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'round17-test-secret-with-enough-length',
      GEMINI_API_KEY: '', COHERE_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '', POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '', EXA_API_KEY: '', RESEND_API_KEY: '', SMTP_HOST: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dbPath, chatMediaDir, dir };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

function ffmpegFile(dir, name, args) {
  const file = path.join(dir, name);
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, file], { timeout: 60000 });
  return fs.readFileSync(file);
}

function jpegWithExif(dir) {
  const jpeg = ffmpegFile(dir, 'photo.jpg', [
    '-f', 'lavfi', '-i', 'testsrc=size=800x600:rate=1', '-frames:v', '1', '-q:v', '3',
  ]);
  const payload = Buffer.from('Exif\0\0GPSSECRETLOCATION', 'binary');
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff; segment[1] = 0xe1;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

function gifWithComment(dir) {
  const gif = ffmpegFile(dir, 'anim.gif', [
    '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=5:duration=1',
  ]);
  const text = Buffer.from('SECRETCOMMENT', 'ascii');
  const comment = Buffer.concat([
    Buffer.from([0x21, 0xfe, text.length]), text, Buffer.from([0]),
  ]);
  const trailerAt = gif.lastIndexOf(0x3b);
  return Buffer.concat([gif.subarray(0, trailerAt), comment, gif.subarray(trailerAt)]);
}

function insertMediaMessage(dbPath, row) {
  const db = new DatabaseSync(dbPath);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, mime_type, bytes, duration_ms,
     created_at, media_status, media_original_mime, media_original_bytes,
     media_preview_mime, media_preview_bytes, media_format, media_storage,
     media_sha256, media_r2_image_json, media_r2_key)
    VALUES (?, ?, 'user-1', 'One', ?, '', ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.roomId, row.kind, row.mimeType, row.bytes, row.durationMs || 0,
      Date.now(), row.originalMime || row.mimeType, row.originalBytes ?? row.bytes,
      row.previewMime || null, row.previewBytes ?? null, row.format || null,
      row.storage || 'local', row.sha256 || null, row.r2Json || null, row.r2Key || null);
  db.close();
}

function mediaMessageRow(dbPath, id) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const row = db.prepare('SELECT * FROM room_messages WHERE id = ?').get(id);
  db.close();
  return row;
}

test('old image, gif, video and audio originals backfill stripped on first view', async t => {
  const { base, dbPath, chatMediaDir, dir } = await startMediaServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round17 media room', displayName: 'One' });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Two' });
  const auth = { Authorization: `Bearer ${TOKENS['user-2']}` };
  const fetchBytes = async route => {
    const res = await fetch(`${base}${route}`, { headers: auth });
    return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  };

  const publicHealth = await (await fetch(`${base}/health`, {
    headers: { 'x-forwarded-for': '203.0.113.9' },
  })).json();
  assert.deepEqual(publicHealth, { ok: true, service: 'oakawol-calorie-api' });
  const authedHealth = await (await fetch(`${base}/health`, {
    headers: { 'x-forwarded-for': '203.0.113.9', Authorization: `Bearer ${TOKENS['user-1']}` },
  })).json();
  assert.deepEqual(authedHealth, { ok: true, service: 'oakawol-calorie-api' });
  const storage = await (await fetch(`${base}/storage/status`, {
    headers: { Authorization: `Bearer ${TOKENS['user-1']}` },
  })).json();
  assert.ok('videoStorage' in storage);

  const jpeg = jpegWithExif(dir);
  const imageId = crypto.randomUUID();
  fs.writeFileSync(path.join(chatMediaDir, `${imageId}.original.jpg`), jpeg);
  fs.writeFileSync(path.join(chatMediaDir, `${imageId}.preview-v4.jpg`), jpeg);
  insertMediaMessage(dbPath, {
    id: imageId, roomId: room.id, kind: 'image', mimeType: 'image/jpeg',
    bytes: jpeg.length, previewMime: 'image/jpeg', previewBytes: jpeg.length,
    format: 'JPEG', sha256: sha(jpeg),
  });
  let got = await fetchBytes(`/rooms/${room.id}/messages/${imageId}/original`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('GPSSECRET')), false);
  assert.equal(mediaMessageRow(dbPath, imageId).media_metadata_version, 1);
  got = await fetchBytes(`/rooms/${room.id}/messages/${imageId}/preview`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('GPSSECRET')), false);
  got = await fetchBytes(`/rooms/${room.id}/messages/${imageId}/thumb`);
  assert.equal(got.status, 200);
  const thumbFile = path.join(dir, 'thumb-out.jpg');
  fs.writeFileSync(thumbFile, got.bytes);
  const thumbDims = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0', thumbFile,
  ], { timeout: 30000 }).toString().trim().split(',').map(Number);
  assert.ok(Math.max(...thumbDims) <= 720);

  const dupeIds = [crypto.randomUUID(), crypto.randomUUID()];
  for (const id of dupeIds) {
    fs.writeFileSync(path.join(chatMediaDir, `${id}.original.jpg`), jpeg);
    insertMediaMessage(dbPath, {
      id, roomId: room.id, kind: 'image', mimeType: 'image/jpeg',
      bytes: jpeg.length, previewMime: 'image/jpeg', previewBytes: jpeg.length,
      format: 'JPEG', sha256: sha(jpeg),
    });
  }
  got = await fetchBytes(`/rooms/${room.id}/messages/${dupeIds[0]}/original`);
  assert.equal(got.status, 200);
  for (const id of dupeIds) {
    assert.equal(mediaMessageRow(dbPath, id).media_metadata_version, 1);
    assert.equal(fs.readFileSync(path.join(chatMediaDir, `${id}.original.jpg`))
      .includes(Buffer.from('GPSSECRET')), false);
  }

  const gif = gifWithComment(dir);
  const gifId = crypto.randomUUID();
  fs.writeFileSync(path.join(chatMediaDir, `${gifId}.original.gif`), gif);
  fs.writeFileSync(path.join(chatMediaDir, `${gifId}.preview-v4.gif`), gif);
  insertMediaMessage(dbPath, {
    id: gifId, roomId: room.id, kind: 'image', mimeType: 'image/gif',
    bytes: gif.length, previewMime: 'image/gif', previewBytes: gif.length,
    format: 'GIF', sha256: sha(gif),
  });
  got = await fetchBytes(`/rooms/${room.id}/messages/${gifId}/preview`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SECRETCOMMENT')), false);
  got = await fetchBytes(`/rooms/${room.id}/messages/${gifId}/original`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SECRETCOMMENT')), false);

  const video = ffmpegFile(dir, 'clip.mp4', [
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=5:duration=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    '-metadata', 'location=+28.6+77.2/', '-metadata', 'title=SecretPlace',
  ]);
  const videoId = crypto.randomUUID();
  fs.writeFileSync(path.join(chatMediaDir, `${videoId}.original.mp4`), video);
  fs.writeFileSync(path.join(chatMediaDir, `${videoId}.preview.mp4`), video);
  insertMediaMessage(dbPath, {
    id: videoId, roomId: room.id, kind: 'video', mimeType: 'video/mp4',
    bytes: video.length, durationMs: 1000, previewMime: 'video/mp4',
    previewBytes: video.length, format: 'MP4',
  });
  got = await fetchBytes(`/rooms/${room.id}/messages/${videoId}/preview`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SecretPlace')), false);
  got = await fetchBytes(`/rooms/${room.id}/messages/${videoId}/original`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SecretPlace')), false);
  assert.equal(mediaMessageRow(dbPath, videoId).media_metadata_version, 1);
  got = await fetchBytes(`/rooms/${room.id}/messages/${videoId}/thumb`);
  assert.equal(got.status, 200);

  const blockedId = crypto.randomUUID();
  fs.writeFileSync(path.join(chatMediaDir, `${blockedId}.original.flv`), video);
  fs.writeFileSync(path.join(chatMediaDir, `${blockedId}.preview.mp4`), video);
  insertMediaMessage(dbPath, {
    id: blockedId, roomId: room.id, kind: 'video', mimeType: 'video/mp4',
    bytes: video.length, durationMs: 1000, originalMime: 'video/x-flv',
    originalBytes: video.length + 10, previewMime: 'video/mp4',
    previewBytes: video.length, format: 'FLV',
  });
  got = await fetchBytes(`/rooms/${room.id}/messages/${blockedId}/original`);
  assert.equal(got.status, 404);
  assert.equal(mediaMessageRow(dbPath, blockedId).media_metadata_version, 2);
  got = await fetchBytes(`/rooms/${room.id}/messages/${blockedId}/preview`);
  assert.equal(got.status, 200);

  const audio = ffmpegFile(dir, 'song.mp3', [
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-c:a', 'libmp3lame', '-metadata', 'title=SecretSong', '-metadata', 'artist=SecretArtist',
  ]);
  const previewAudio = ffmpegFile(dir, 'song.m4a', [
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'aac',
  ]);
  const audioId = crypto.randomUUID();
  fs.writeFileSync(path.join(chatMediaDir, `${audioId}.original.mp3`), audio);
  fs.writeFileSync(path.join(chatMediaDir, `${audioId}.preview.m4a`), previewAudio);
  insertMediaMessage(dbPath, {
    id: audioId, roomId: room.id, kind: 'voice', mimeType: 'audio/mp4',
    bytes: previewAudio.length, durationMs: 1000, originalMime: 'audio/mpeg',
    originalBytes: audio.length, previewMime: 'audio/mp4',
    previewBytes: previewAudio.length, format: 'MP3',
  });
  got = await fetchBytes(`/rooms/${room.id}/messages/${audioId}/original`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SecretSong')), false);
  assert.equal(got.bytes.includes(Buffer.from('SecretArtist')), false);
  assert.equal(mediaMessageRow(dbPath, audioId).media_metadata_version, 1);

  const upload = await fetch(
    `${base}/rooms/${room.id}/messages/video?name=clip.mp4&caption=hi`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKENS['user-1']}`, 'Content-Type': 'video/mp4' },
      body: video,
    },
  );
  assert.equal(upload.status, 201);
  const uploadedId = (await upload.json()).message.id;
  let uploadedRow = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    uploadedRow = mediaMessageRow(dbPath, uploadedId);
    if (uploadedRow.media_status === 'ready' || uploadedRow.media_status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(uploadedRow.media_status, 'ready');
  assert.equal(uploadedRow.media_metadata_version, 1);
  got = await fetchBytes(`/rooms/${room.id}/messages/${uploadedId}/original`);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.includes(Buffer.from('SecretPlace')), false);

  const db = new DatabaseSync(dbPath);
  const insertSong = db.prepare(`INSERT INTO room_music_queue
    (id, room_id, video_id, title, thumbnail_url, author_name, stream_url, duration_ms, added_by, added_by_name, created_at)
    VALUES (?, ?, ?, ?, ?, 'Singer', ?, 180000, 'user-1', 'One', ?)`);
  insertSong.run(crypto.randomUUID(), room.id, 'evil1', 'Evil',
    'https://images.example.com/art.jpg', 'https://evil.example.com/track.mp4', Date.now());
  insertSong.run(crypto.randomUUID(), room.id, 'good1', 'Good',
    'http://c.saavncdn.com/1/art-150x150.jpg', 'http://aac.saavncdn.com/1/track_320.mp4', Date.now() + 1);
  db.close();
  const music = await call(base, TOKENS['user-1'], 'GET', `/rooms/${room.id}/music`);
  assert.equal(music.status, 200);
  const evil = music.body.music.queue.find(item => item.songId === 'evil1');
  const good = music.body.music.queue.find(item => item.songId === 'good1');
  assert.equal(evil.streamUrl, null);
  assert.equal(evil.thumbnailUrl, null);
  assert.equal(good.streamUrl, 'https://aac.saavncdn.com/1/track_320.mp4');
  assert.equal(good.thumbnailUrl, 'https://c.saavncdn.com/1/art-500x500.jpg');
});

test('old cloud image group dedupes to stripped objects in one update', async t => {
  const objects = new Map();
  const r2 = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = decodeURIComponent(url.pathname.replace(/^\/oakawol-videos\//, ''));
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', chunk => chunks.push(chunk));
      req.on('end', () => {
        const bytes = Buffer.concat(chunks);
        objects.set(key, {
          bytes,
          mimeType: req.headers['content-type'] || 'application/octet-stream',
          sha256: req.headers['x-amz-meta-sha256'] || sha(bytes),
        });
        res.writeHead(200, { ETag: '"etag"' });
        res.end();
      });
      return;
    }
    const object = objects.get(key);
    if (!object) { res.writeHead(404); return res.end(); }
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Length': object.bytes.length,
        'Content-Type': object.mimeType,
        'x-amz-meta-sha256': object.sha256,
      });
      return res.end();
    }
    if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(200, { 'Content-Type': object.mimeType, 'Content-Length': object.bytes.length });
    return res.end(object.bytes);
  });
  await new Promise(resolve => r2.listen(0, '127.0.0.1', resolve));
  t.after(() => r2.close());
  const { base, dbPath, dir } = await startMediaServer(t, {
    R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0', R2_BUCKET: 'oakawol-videos',
    R2_ACCESS_KEY_ID: 'test-access-key', R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_ENDPOINT: `http://127.0.0.1:${r2.address().port}`, R2_ALLOW_LOCAL_ENDPOINT: '1',
    R2_MIGRATION_ENABLED: '0', R2_ORPHAN_CLEANUP_ENABLED: '0',
  });
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Cloud room', displayName: 'One' });
  const room = created.body.room;
  const jpeg = jpegWithExif(dir);
  const variants = {
    original: { key: `images/original/2026/12/${'a'.repeat(32)}.jpg`, bytes: jpeg, mimeType: 'image/jpeg', version: 1 },
    preview: { key: `images/preview/2026/12/${'b'.repeat(32)}.jpg`, bytes: jpeg, mimeType: 'image/jpeg', version: 4 },
    thumb: { key: `images/thumb/2026/12/${'c'.repeat(32)}.jpg`, bytes: jpeg, mimeType: 'image/jpeg', version: 4 },
  };
  const stored = {};
  for (const [variant, item] of Object.entries(variants)) {
    const digest = sha(item.bytes);
    objects.set(item.key, { bytes: item.bytes, mimeType: item.mimeType, sha256: digest });
    stored[variant] = {
      key: item.key, bytes: item.bytes.length, sha256: digest,
      mimeType: item.mimeType, version: item.version,
    };
  }
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  for (const id of ids) {
    insertMediaMessage(dbPath, {
      id, roomId: room.id, kind: 'image', mimeType: 'image/jpeg',
      bytes: jpeg.length, previewMime: 'image/jpeg', previewBytes: jpeg.length,
      format: 'JPEG', storage: 'r2', sha256: sha(jpeg), r2Json: JSON.stringify(stored),
    });
  }
  const res = await fetch(`${base}/rooms/${room.id}/messages/${ids[0]}/original`, {
    headers: { Authorization: `Bearer ${TOKENS['user-1']}` },
    redirect: 'manual',
  });
  assert.equal(res.status, 307);
  const location = decodeURIComponent(res.headers.get('location'));
  assert.equal(location.includes(variants.original.key), false);
  const rows = ids.map(id => mediaMessageRow(dbPath, id));
  for (const row of rows) {
    assert.equal(row.media_metadata_version, 1);
    const parsed = JSON.parse(row.media_r2_image_json);
    assert.notEqual(parsed.original.key, variants.original.key);
    assert.equal(objects.get(parsed.original.key).bytes.includes(Buffer.from('GPSSECRET')), false);
    assert.equal(objects.get(parsed.preview.key).bytes.includes(Buffer.from('GPSSECRET')), false);
  }
  assert.equal(
    JSON.parse(rows[0].media_r2_image_json).original.key,
    JSON.parse(rows[1].media_r2_image_json).original.key,
  );
  assert.equal(objects.has(variants.original.key), false);
  assert.equal(objects.has(variants.preview.key), false);
});
