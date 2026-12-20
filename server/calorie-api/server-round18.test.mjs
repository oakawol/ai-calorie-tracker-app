import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ApnsSessionPool, ApnsTokenCache, GLOBAL_USER_MEDIA_QUOTA_SQL,
  ROOM_LIST_RATE_LIMIT, ROOM_SUMMARY_UNREAD_CAP, SECRET_PUSH_TYPE,
  USER_MEDIA_MAX_BYTES, globalUserMediaQuotaDenied, healthDetailAllowed,
  isSecretPushData, minimalStoragePayload, parseHealthAdminEmails,
  safeCursorInt, safeDeclaredBytes, safeDimension, safeDurationMs,
  safeLimit, scrubMessageReplyQuote, secretPushData, svgDimensionsSafe,
} from './server-round18.mjs';
import { isSafeSvg } from './room-media-formats.mjs';
import { QuotaReservations } from './server-round9.mjs';
import { apnsPayload, fcmPayload, sendPushMessages } from './push.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = { 'user-1': 'round18-token-one', 'user-2': 'round18-token-two' };

test('global user media quota counts every room and reservations', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE room_messages (
    id TEXT, room_id TEXT, user_id TEXT, kind TEXT, mime_type TEXT,
    bytes INTEGER, media_original_bytes INTEGER, media_preview_bytes INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX room_messages_user_media_quota ON room_messages(user_id, kind, media_original_bytes, bytes, media_preview_bytes)
      WHERE mime_type IS NOT NULL AND deleted = 0;`);
  const insert = db.prepare('INSERT INTO room_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const gib = 1024 * 1024 * 1024;
  insert.run('a', 'room-1', 'user-1', 'image', 'image/jpeg', 3 * gib, 3 * gib, 100, 0);
  insert.run('b', 'room-2', 'user-1', 'document', 'text/plain', gib, gib, 999999, 0);
  insert.run('c', 'room-2', 'user-1', 'image', 'image/jpeg', 500, 500, 0, 1);
  insert.run('d', 'room-2', 'user-2', 'image', 'image/jpeg', 500, 500, 0, 0);
  const totals = db.prepare(GLOBAL_USER_MEDIA_QUOTA_SQL).get('user-1');
  assert.equal(totals.user_count, 2);
  // Document preview bytes never count. Deleted rows never count.
  assert.equal(totals.user_bytes, 4 * gib + 100);
  db.close();

  assert.equal(USER_MEDIA_MAX_BYTES, 4 * gib);
  assert.equal(globalUserMediaQuotaDenied({
    storedBytes: USER_MEDIA_MAX_BYTES - 10, addBytes: 10,
  }), null);
  const denied = globalUserMediaQuotaDenied({
    storedBytes: USER_MEDIA_MAX_BYTES - 10, addBytes: 11,
  });
  assert.equal(denied.status, 507);
  assert.equal(denied.code, 'user_media_quota_full');
  assert.match(denied.error, /across all chats/);
  assert.ok(globalUserMediaQuotaDenied({ storedCount: 10000, addBytes: 1 }));
  assert.ok(globalUserMediaQuotaDenied({
    storedBytes: USER_MEDIA_MAX_BYTES - 100, reservedBytes: 100, addBytes: 1,
  }));

  const reservations = new QuotaReservations();
  reservations.reserve('room-1', 'user-1', 100);
  const own = reservations.reserve('room-2', 'user-1', 50);
  reservations.reserve('room-2', 'user-2', 999);
  assert.deepEqual(reservations.totalsForUser('user-1'), { userBytes: 150, userCount: 2 });
  assert.deepEqual(reservations.totalsForUser('user-1', own.id), { userBytes: 100, userCount: 1 });
  assert.match(serverSource, /GLOBAL_USER_MEDIA_QUOTA_SQL/);
  assert.match(serverSource, /room_messages_user_media_quota/);
});

test('apns token cache mints once for parallel rejected retries', () => {
  const cache = new ApnsTokenCache();
  let mints = 0;
  const mint = () => { mints += 1; return `token-${mints}`; };
  const first = cache.get({ cacheKey: 'team:key', mint, nowMs: 1000 });
  assert.equal(first, 'token-1');
  assert.equal(cache.get({ cacheKey: 'team:key', mint, nowMs: 2000 }), 'token-1');
  // Apple rejects token-1. Ten parallel retries arrive with it.
  cache.invalidate(first);
  const retries = Array.from({ length: 10 }, () => cache.get({
    cacheKey: 'team:key', forceFresh: true, rejectedToken: first, mint, nowMs: 3000,
  }));
  assert.deepEqual([...new Set(retries)], ['token-2']);
  assert.equal(mints, 2);
  // A late retry that never invalidated still reuses token-2.
  assert.equal(cache.get({
    cacheKey: 'team:key', forceFresh: true, rejectedToken: first, mint, nowMs: 4000,
  }), 'token-2');
  assert.equal(mints, 2);
  // Age and key change both mint again.
  assert.equal(cache.get({ cacheKey: 'team:key', mint, nowMs: 3000 + 46 * 60 * 1000 }), 'token-3');
  assert.equal(cache.get({ cacheKey: 'team:other', mint, nowMs: 3000 }), 'token-4');
});

test('apns session pool evicts without destroying active streams', () => {
  const clients = [];
  const pool = new ApnsSessionPool(host => {
    const client = new EventEmitter();
    client.host = host;
    client.destroyed = false;
    client.closed = false;
    client.destroy = () => { client.destroyed = true; };
    clients.push(client);
    return client;
  });
  const first = pool.acquire('https://api.push.apple.com');
  const second = pool.acquire('https://api.push.apple.com');
  assert.equal(first, second);
  assert.equal(pool.activeCount(first), 2);
  // One stream errors. The session leaves the pool but stays alive
  // for the stream still running on it.
  pool.evict('https://api.push.apple.com', first);
  assert.equal(first.destroyed, false);
  const third = pool.acquire('https://api.push.apple.com');
  assert.notEqual(third, first);
  pool.release(first);
  assert.equal(first.destroyed, false);
  pool.release(second);
  assert.equal(first.destroyed, true);
  pool.release(third);
  assert.equal(third.destroyed, false);
});

function fakeApnsClient(onRequest) {
  const client = new EventEmitter();
  client.destroyed = false;
  client.closed = false;
  client.destroy = () => { client.destroyed = true; };
  client.request = headers => {
    const request = new EventEmitter();
    request.setEncoding = () => {};
    request.close = () => {};
    request.end = body => onRequest(headers, body, request, client);
    return request;
  };
  return client;
}

function apnsConfig() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    apns: {
      key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      keyId: 'KEYID12345',
      teamId: 'TEAMID1234',
      bundleId: 'app.reshape.nutrition',
      host: 'https://api.push.apple.com',
    },
    fcm: null,
    expo: false,
  };
}

const apnsMessage = to => ({
  to, platform: 'ios', tokenType: 'native',
  title: 'Check your steps.', body: 'Check your steps.',
  categoryId: 'oakawol-health', channelId: 'oakawol-steps',
  data: secretPushData(),
  ackRoomId: 'room-1', ackMessageId: 'msg-1', ackCreatedAt: 123,
});

test('apns stream error does not destroy the session under other sends', async () => {
  let client;
  let destroyedWhenSecondEnded = null;
  const connect = () => {
    client = fakeApnsClient((headers, body, request) => {
      if (headers[':path'].includes('token-a')) {
        setTimeout(() => request.emit('error', new Error('stream reset')), 10);
      } else {
        setTimeout(() => {
          destroyedWhenSecondEnded = client.destroyed;
          request.emit('response', { ':status': 200 });
          request.emit('end');
        }, 40);
      }
    });
    return client;
  };
  const result = await sendPushMessages(
    [apnsMessage('token-a-1234567890'), apnsMessage('token-b-1234567890')],
    { config: apnsConfig(), apnsConnect: connect, logger: () => {} },
  );
  assert.equal(result.accepted, 1);
  assert.equal(destroyedWhenSecondEnded, false);
  // Evicted and idle once both settled, so it is closed by now.
  assert.equal(client.destroyed, true);
});

test('apns parallel provider token rejection mints one fresh jwt', async () => {
  const authorizations = [];
  const connect = () => fakeApnsClient((headers, body, request) => {
    authorizations.push(headers.authorization);
    const firstToken = authorizations.length <= 5;
    setTimeout(() => {
      if (firstToken && headers.authorization === authorizations[0]) {
        request.emit('response', { ':status': 403 });
        request.emit('data', JSON.stringify({ reason: 'ExpiredProviderToken' }));
      } else {
        request.emit('response', { ':status': 200 });
      }
      request.emit('end');
    }, 5);
  });
  const messages = Array.from({ length: 5 }, (_, index) => apnsMessage(`token-${index}-1234567890`));
  const result = await sendPushMessages(messages, {
    config: apnsConfig(), apnsConnect: connect, logger: () => {},
  });
  assert.equal(result.accepted, 5);
  assert.equal(new Set(authorizations).size, 2);
});

test('svg canvas cap covers attrs style viewbox units and nesting', () => {
  const safe = [
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
    '<svg width="10000" height="10000"></svg>',
    '<svg width="100%" height="100%" viewBox="0 0 800 600"></svg>',
    '<svg width="100" viewBox="0 0 100000 100000"></svg>',
    '<svg width="2in" height="1in"></svg>',
  ];
  for (const svg of safe) assert.equal(isSafeSvg(Buffer.from(svg)), true, svg);
  const unsafe = [
    '<svg width="100000" height="100000"></svg>',
    '<svg width="10001" height="10000"></svg>',
    '<svg width="20001" height="10"></svg>',
    '<svg viewBox="0 0 100000 100000"></svg>',
    '<svg width="100%" height="100%" viewBox="0 0 50000 50000"></svg>',
    '<svg style="width:100000px;height:100000px"></svg>',
    '<svg width="300in" height="300in"></svg>',
    '<svg width="&#49;00000" height="100000"></svg>',
    '<svg width="100" height="100"><svg width="100000" height="100000"></svg></svg>',
    '<svg width="-5" height="10"></svg>',
  ];
  for (const svg of unsafe) assert.equal(isSafeSvg(Buffer.from(svg)), false, svg);
  assert.equal(svgDimensionsSafe('not an svg'), false);
  assert.doesNotMatch(serverSource, /image\/svg\+xml'\) return true/);
});

test('nan limit duration cursor and declared guards land finite', () => {
  assert.equal(safeLimit('abc', 30, 60), 30);
  assert.equal(safeLimit('2.9', 30, 60), 2);
  assert.equal(safeLimit('Infinity', 30, 60), 30);
  assert.equal(safeLimit('-5', 30, 60), 30);
  assert.equal(safeLimit('9999', 30, 60), 60);
  assert.equal(safeLimit(null, 50, 100), 50);
  assert.equal(safeDurationMs('abc', 600000), 0);
  assert.equal(safeDurationMs(NaN, 600000), 0);
  assert.equal(safeDurationMs(Infinity, 600000), 0);
  assert.equal(safeDurationMs('1234.9', 600000), 1234);
  assert.equal(safeDurationMs(99999999, 600000), 600000);
  assert.equal(safeDurationMs(-1, 600000), 0);
  assert.equal(safeCursorInt('abc'), 0);
  assert.equal(safeCursorInt('42.9'), 42);
  assert.equal(safeDeclaredBytes('abc'), 0);
  assert.equal(safeDeclaredBytes('2048'), 2048);
  assert.equal(safeDimension('abc'), null);
  assert.equal(safeDimension(Infinity), null);
  assert.equal(safeDimension(99999), 20000);
  assert.doesNotMatch(serverSource, /Math\.min\(ROOM_VIDEO_MAX_DURATION_MS, Math\.max\(0, Number/);
  assert.doesNotMatch(serverSource, /Math\.min\(100, Math\.max\(1, Number\(url\.searchParams\.get\('limit'\)/);
});

test('health detail needs loopback or admin and storage stays minimal', () => {
  const adminEmails = parseHealthAdminEmails(' Admin@Example.com, bad, two@example.com ');
  assert.deepEqual([...adminEmails].sort(), ['admin@example.com', 'two@example.com']);
  assert.equal(healthDetailAllowed({ remoteAddress: '127.0.0.1' }), true);
  assert.equal(healthDetailAllowed({ remoteAddress: '::ffff:127.0.0.1' }), true);
  assert.equal(healthDetailAllowed({ remoteAddress: '127.0.0.1', forwardedFor: '203.0.113.9' }), false);
  assert.equal(healthDetailAllowed({
    remoteAddress: '10.0.0.2', forwardedFor: '203.0.113.9', email: 'user@example.com', adminEmails,
  }), false);
  assert.equal(healthDetailAllowed({
    remoteAddress: '10.0.0.2', forwardedFor: '203.0.113.9', email: 'ADMIN@example.com', adminEmails,
  }), true);
  assert.deepEqual(minimalStoragePayload({
    configured: true, usedBytes: 123.9, freeBytes: 1000, alertLevel: 'high',
    missing: ['x'], cloudVideos: 9, reservedBytes: 5,
  }), {
    ok: true,
    videoStorage: { configured: true, usedBytes: 123, freeBytes: 1000, alertLevel: 'high' },
  });
  assert.deepEqual(minimalStoragePayload(null).videoStorage, {
    configured: false, usedBytes: 0, freeBytes: 0, alertLevel: null,
  });
});

test('secret push payload is distinct on every provider', () => {
  const data = secretPushData();
  assert.deepEqual(data, { url: '/', type: SECRET_PUSH_TYPE, secret: true });
  assert.equal(data.type, SECRET_PUSH_TYPE);
  assert.equal(data.url, '/');
  assert.equal(isSecretPushData(data), true);
  // Stringified on the wire, the type marker still identifies it.
  assert.equal(isSecretPushData({ type: 'secret_steps', secret: 'true' }), true);
  assert.equal(isSecretPushData({ roomId: 'room-1' }), false);
  const message = { ...apnsMessage('token-1234567890'), badge: 3 };
  const apns = apnsPayload(message);
  assert.equal(apns.type, SECRET_PUSH_TYPE);
  assert.equal(apns.secret, 'true');
  assert.equal(apns.aps['thread-id'], 'oakawol-health');
  assert.equal(apns.aps.category, 'oakawol-health');
  const fcm = fcmPayload({ ...message, channelId: 'oakawol-steps' });
  assert.equal(fcm.message.data.type, SECRET_PUSH_TYPE);
  assert.equal(fcm.message.data.secret, 'true');
  assert.equal(fcm.message.data.url, '/');
  assert.equal(fcm.message.android.notification.channel_id, 'oakawol-steps');
  assert.equal((serverSource.match(/type: 'secret_steps'/g) || []).length, 3);
});

test('scrubbed reply quote keeps no content shape', () => {
  const message = {
    id: 'reply-1',
    replyTo: {
      id: 'target-1', userId: 'user-2', senderName: 'Two', kind: 'document',
      text: 'private', deleted: false, durationMs: 5000, bytes: 999,
      fileName: 'secret.pdf', mimeType: 'application/pdf',
    },
  };
  const scrubbed = scrubMessageReplyQuote(message);
  assert.deepEqual(scrubbed.replyTo, {
    id: 'target-1', userId: 'user-2', senderName: 'Two', kind: 'deleted',
    text: '', deleted: true, durationMs: 0, bytes: 0,
  });
  assert.equal(message.replyTo.text, 'private');
  assert.equal(ROOM_SUMMARY_UNREAD_CAP, 1000);
  assert.equal(ROOM_LIST_RATE_LIMIT, 60);
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round18-'));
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
      AUTH_SECRET: 'round18-test-auth-secret-0123456789',
      GEMINI_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      HEALTH_ADMIN_EMAILS: 'user-1@example.com',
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
async function call(base, token, method, route, body, extraHeaders = {}) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { ...headers(token), ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('round18 health storage reply quote nan unread and global cap', async t => {
  const { base, dbPath } = await startServer(t);
  const forwarded = { 'x-forwarded-for': '203.0.113.9' };

  // Health detail: normal user minimal, admin full, loopback full.
  const normalHealth = await call(base, TOKENS['user-2'], 'GET', '/health', undefined, forwarded);
  assert.deepEqual(Object.keys(normalHealth.body).sort(), ['ok', 'service']);
  const adminHealth = await call(base, TOKENS['user-1'], 'GET', '/health', undefined, forwarded);
  assert.ok('pushTokenCounts' in adminHealth.body);
  const loopbackHealth = await (await fetch(`${base}/health`)).json();
  assert.ok('pushTokenCounts' in loopbackHealth);
  const publicHealth = await (await fetch(`${base}/health`, { headers: forwarded })).json();
  assert.deepEqual(Object.keys(publicHealth).sort(), ['ok', 'service']);

  // Storage status: authed, minimal, no recon keys.
  const anonStorage = await fetch(`${base}/storage/status`);
  assert.equal(anonStorage.status, 401);
  const storage = await call(base, TOKENS['user-2'], 'GET', '/storage/status');
  assert.equal(storage.status, 200);
  assert.deepEqual(Object.keys(storage.body).sort(), ['ok', 'videoStorage']);
  assert.deepEqual(
    Object.keys(storage.body.videoStorage).sort(),
    ['alertLevel', 'configured', 'freeBytes', 'usedBytes'],
  );

  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round18 room', displayName: 'One' });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Two' });

  // Delete for me hides the reply quote for that viewer only.
  const target = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'quote me not',
  });
  assert.equal(target.status, 201);
  const reply = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'replying', replyTo: target.body.message.id,
  });
  assert.equal(reply.body.message.replyTo.text, 'quote me not');
  const hidden = await call(
    base, TOKENS['user-1'], 'POST',
    `/rooms/${room.id}/messages/${target.body.message.id}/delete-for-me`, {},
  );
  assert.equal(hidden.status, 200);
  const mine = await call(base, TOKENS['user-1'], 'GET', `/rooms/${room.id}/messages?limit=abc`);
  assert.equal(mine.status, 200);
  const myReply = mine.body.messages.find(message => message.id === reply.body.message.id);
  assert.equal(myReply.replyTo.deleted, true);
  assert.equal(myReply.replyTo.text, '');
  assert.equal(myReply.replyTo.kind, 'deleted');
  const theirs = await call(base, TOKENS['user-2'], 'GET', `/rooms/${room.id}/messages?limit=2.9`);
  assert.equal(theirs.status, 200);
  assert.ok(theirs.body.messages.length <= 2);
  const theirReply = theirs.body.messages.find(message => message.id === reply.body.message.id);
  assert.equal(theirReply.replyTo.text, 'quote me not');
  // Room summary last message quote is scrubbed for the viewer too.
  const myRooms = await call(base, TOKENS['user-1'], 'GET', '/rooms');
  const mySummary = myRooms.body.rooms.find(entry => entry.id === room.id);
  assert.equal(mySummary.lastMessage.replyTo.deleted, true);
  assert.equal(mySummary.lastMessage.replyTo.text, '');

  // NaN duration on a video upload session stores zero, not NaN.
  const videoSession = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages/video-uploads`, {
    clientMessageId: 'round18-video-1', totalBytes: 2048, durationMs: 'abc',
    fileName: 'clip.mp4', mimeType: 'video/mp4',
  });
  assert.ok([200, 201].includes(videoSession.status), JSON.stringify(videoSession.body));
  {
    const db = new DatabaseSync(dbPath);
    const row = db.prepare('SELECT duration_ms FROM room_video_uploads WHERE client_message_id = ?')
      .get('round18-video-1');
    assert.equal(row.duration_ms, 0);
    db.close();
  }

  // Huge SVG canvas is refused at upload.
  const bigSvg = await fetch(`${base}/rooms/${room.id}/messages/image?name=big.svg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/svg+xml', Authorization: `Bearer ${TOKENS['user-1']}` },
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="100000"><rect width="10" height="10"/></svg>'),
  });
  assert.equal(bigSvg.status, 400);

  // Unread summary caps at 1000 with batched members and avatars.
  const created2 = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round18 busy', displayName: 'One' });
  const busyRoom = created2.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: busyRoom.inviteCode, displayName: 'Two' });
  {
    const db = new DatabaseSync(dbPath);
    const insert = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, created_at, mentions_json)
      VALUES (?, ?, 'user-2', 'Two', 'text', 'hello', ?, ?)`);
    const at = Date.now();
    for (let index = 0; index < 1005; index += 1) {
      insert.run(crypto.randomUUID(), busyRoom.id, at + index, index < 3 ? '["user-1"]' : '[]');
    }
    db.prepare(`INSERT INTO profile_photos (user_id, bytes, width, height, updated_at)
      VALUES ('user-2', 100, 10, 10, 4242)
      ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at`).run();
    db.close();
  }
  const rooms = await call(base, TOKENS['user-1'], 'GET', '/rooms');
  const busy = rooms.body.rooms.find(entry => entry.id === busyRoom.id);
  assert.equal(busy.unread, ROOM_SUMMARY_UNREAD_CAP);
  assert.equal(busy.unreadCapped, true);
  assert.equal(busy.mentionUnread, 3);
  assert.equal(busy.members.find(member => member.userId === 'user-2').avatarId, 'photo:4242');

  // Global media cap across rooms: 3 GiB in one room plus 1 GiB in
  // another leaves no room for a small document in either, even
  // though each room alone is under the old per room cap.
  const gib = 1024 * 1024 * 1024;
  {
    const db = new DatabaseSync(dbPath);
    const insert = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, mime_type, bytes,
       media_original_bytes, media_preview_bytes, created_at)
      VALUES (?, ?, 'user-1', 'One', 'document', '', 'text/plain', ?, ?, 0, ?)`);
    insert.run(crypto.randomUUID(), room.id, 3 * gib, 3 * gib, Date.now());
    insert.run(crypto.randomUUID(), busyRoom.id, gib, gib, Date.now());
    db.close();
  }
  const denied = await fetch(`${base}/rooms/${busyRoom.id}/messages/document?name=note.txt`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Authorization: `Bearer ${TOKENS['user-1']}` },
    body: Buffer.from('hello media cap'),
  });
  assert.equal(denied.status, 507);
  const deniedBody = await denied.json();
  assert.match(deniedBody.error, /across all chats/);
});
