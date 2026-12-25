import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKEN = 'round47-token-one';

async function startServer(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round47-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
    .run('user-1', 'user-1@example.com', now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha(TOKEN), 'user-1', now + 86400000, now);
  db.close();

  // Pause a selected asynchronous file read AFTER bytes have been read,
  // deterministically emulating a logout/deletion while the response is pending.
  const hookPath = path.join(dir, 'media-hook.mjs');
  fs.writeFileSync(hookPath, `import fs from 'node:fs';
    import { setTimeout as delay } from 'node:timers/promises';
    const localFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.hostname !== '127.0.0.1') throw new Error('External network disabled in round47 tests');
      return localFetch(input, init);
    };
    const readFile = fs.promises.readFile.bind(fs.promises);
    fs.promises.readFile = async (filename, ...args) => {
      const value = await readFile(filename, ...args);
      if (typeof filename === 'string' && fs.existsSync(process.env.MEDIA_GATE + '.target')
        && filename === fs.readFileSync(process.env.MEDIA_GATE + '.target', 'utf8')) {
        fs.writeFileSync(process.env.MEDIA_GATE + '.read', '1');
        for (let i = 0; i < 500 && !fs.existsSync(process.env.MEDIA_GATE + '.release'); i++) await delay(10);
      }
      return value;
    };`);
  const gate = path.join(dir, 'gate');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['--import', hookPath, path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      MEDIA_GATE: gate,
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'round47-test-secret-long-enough-value',
      GEMINI_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      NTFY_ADMIN_TOKEN: '',
      NTFY_PUBLISHER_TOKEN: '',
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
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dbPath, dir, gate };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function call(base, method, route, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}


async function pauseRead(context, file, route) {
  fs.writeFileSync(context.gate + '.target', file);
  const pending = fetch(context.base + route, { headers: { Authorization: `Bearer ${TOKEN}` } });
  for (let i = 0; i < 200 && !fs.existsSync(context.gate + '.read'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(fs.existsSync(context.gate + '.read'), 'file bytes ready');
  return { pending, release: () => fs.writeFileSync(context.gate + '.release', '1') };
}
test('round47 deleted-for-me thumbnail cannot finish a pending read', async t => {
  const c = await startServer(t);
  const created = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  assert.equal(created.status, 201);
  const roomId = created.body.room.id;
  const mid = 'image-test';
  const db = new DatabaseSync(c.dbPath);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, created_at, mime_type, media_status, media_metadata_version)
    VALUES (?, ?, 'user-1', 'One', 'image', '', ?, 'image/jpeg', 'ready', 1)`).run(mid, roomId, Date.now());
  const file = path.join(c.dir, 'chat-media', mid + '.thumb-q95-v4.jpg');
  fs.writeFileSync(file, 'thumbnail bytes');
  const p = await pauseRead(c, file, `/rooms/${roomId}/messages/${mid}/thumb`);
  // Use the same public action as a phone.
  const hidden = await call(c.base, 'POST', `/rooms/${roomId}/messages/${mid}/delete-for-me`, {});
  assert.equal(hidden.status, 200);
  p.release();
  assert.equal((await p.pending).status, 404);
  db.close();
});
test('round47 logout revokes a pending private meal photo read', async t => {
  const c = await startServer(t);
  const db = new DatabaseSync(c.dbPath);
  const photoId = crypto.randomUUID(), dir = path.join(c.dir, 'photos', sha('user-1'));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, photoId + '.jpg');
  fs.writeFileSync(file, 'photo bytes');
  db.prepare(`INSERT INTO photos (id, user_id, sha256, mime_type, bytes, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(photoId, 'user-1', 'digest', 'image/jpeg', 11, 2, 2, Date.now());
  db.close();
  const p = await pauseRead(c, file, '/photos/' + photoId);
  assert.equal((await call(c.base, 'POST', '/auth/logout')).status, 200);
  p.release();
  assert.equal((await p.pending).status, 404);
});

test('round47 ntfy setup provisioned during account deletion cleans remote user instead of resurrecting companion', async t => {
  let callProvision;
  const provisionReached = new Promise(r => { callProvision = r; });
  let releaseProvision;
  const wait = new Promise(r => { releaseProvision = r; });
  const users = new Set();
  const mock = http.createServer(async (req, res) => {
    let chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (req.method === 'POST' && req.url === '/v1/users') {
      users.add(body.username);
      callProvision();
      await wait;
    } else if (req.method === 'DELETE' && req.url === '/v1/users') {
      users.delete(body.username);
    }
    res.writeHead(200);
    res.end();
  });
  await new Promise(r => mock.listen(0, '127.0.0.1', r));
  t.after(() => { releaseProvision(); mock.closeAllConnections(); mock.close(); });
  const c = await startServer(t, {
    NTFY_INTERNAL_BASE_URL: `http://127.0.0.1:${mock.address().port}`,
    NTFY_ADMIN_TOKEN: 'tk_mock_admin',
    NTFY_PUBLISHER_TOKEN: 'tk_mock_publish',
    NTFY_CREDENTIAL_SECRET: 'round47-fake-secret-only-for-test',
  });
  const pending = call(c.base, 'POST', '/rooms/ntfy/setup', {});
  await Promise.race([provisionReached, new Promise((_, rej) => {
    const timer = setTimeout(() => rej(Error('mock provision did not start')), 3000);
    timer.unref();
  })]);
  assert.equal(users.size, 1);
  assert.equal((await call(c.base, 'DELETE', '/account')).status, 200);
  releaseProvision();
  const result = await pending;
  assert.equal(result.status, 401);
  assert.equal('password' in result.body, false);
  assert.equal(users.size, 0);
  const db = new DatabaseSync(c.dbPath, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ntfy_companions').get().count, 0);
  db.close();
});

test('round47 concurrent same-generation part retries cannot silently replace acknowledged bytes', async t => {
  const c = await startServer(t);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  assert.equal(room.status, 201);
  const route = `/rooms/${room.body.room.id}/messages/video-uploads`;
  const session = await call(c.base, 'POST', route, {
    clientMessageId: 'video47test', totalBytes: 1024 * 1024, durationMs: 1000, fileName: 'clip.mp4', mimeType: 'video/mp4',
  });
  assert.equal(session.status, 201, JSON.stringify(session.body));
  const id = session.body.uploadId;
  const signedUrl = new URL(session.body.partUrls[0]);
  const signedRoute = `/video-uploads/${id}/parts/1${signedUrl.search}`;
  const directory = path.join(c.dir, 'chat-media', 'video-uploads', id);
  function upload(byte) {
    let finish;
    const result = new Promise((resolve, reject) => {
      const req = http.request(c.base + signedRoute, { method: 'PUT', headers: { 'Content-Length': String(1024 * 1024) } }, async res => {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) });
      });
      req.on('error', reject);
      req.write(Buffer.alloc(1024, byte));
      finish = () => req.end(Buffer.alloc(1024 * 1024 - 1024, byte));
    });
    return { finish, result };
  }
  const first = upload(1);
  const second = upload(2);
  // Both uploads must have entered the absent-part branch and opened temp files.
  for (let i = 0; i < 200 && fs.readdirSync(directory).filter(name => name.includes('.tmp-')).length < 2; i++) {
    await new Promise(r => setTimeout(r, 10));
  }
  assert.equal(fs.readdirSync(directory).filter(name => name.includes('.tmp-')).length, 2);
  first.finish();
  assert.equal((await first.result).status, 200);
  second.finish();
  const conflicting = await second.result;
  assert.equal(conflicting.status, 409);
  assert.deepEqual(conflicting.body.receivedParts, []);
  assert.equal(fs.existsSync(path.join(directory, '0001.part')), false);
  assert.deepEqual(fs.readdirSync(directory), []);
  const retried = await fetch(c.base + signedRoute, { method: 'PUT', body: Buffer.alloc(1024 * 1024, 2) });
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).sha256, sha(Buffer.alloc(1024 * 1024, 2)));
  const duplicate = await fetch(c.base + signedRoute, { method: 'PUT', body: Buffer.alloc(1024 * 1024, 2) });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).deduped, true);
});

test('round47 newer profile photo deletion prevents delayed old upload from restoring avatar', async t => {
  const c = await startServer(t);
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8;
  sof.writeUInt16BE(512, 5); sof.writeUInt16BE(512, 7); sof[9] = 3;
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14), sof,
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]), Buffer.alloc(1200, 7), Buffer.from([0xff, 0xd9]),
  ]);
  const data = JSON.stringify({ mimeType: 'image/jpeg', imageBase64: jpeg.toString('base64') });
  const db = new DatabaseSync(c.dbPath);
  let finish;
  const pending = new Promise((resolve, reject) => {
    const req = http.request(c.base + '/profile-photo', { method: 'POST', headers: {
      Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
    } }, async res => {
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) });
    });
    req.on('error', reject);
    req.write(data.slice(0, 12));
    finish = () => req.end(data.slice(12));
  });
  for (let i = 0; i < 200 && !db.prepare('SELECT 1 FROM rate WHERE key = ?').get('profile-photo:user-1'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(db.prepare('SELECT 1 FROM rate WHERE key = ?').get('profile-photo:user-1'));
  assert.equal((await call(c.base, 'DELETE', '/profile-photo')).status, 200);
  finish();
  const stale = await pending;
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'profile_photo_superseded');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM profile_photos').get().count, 0);
  const current = await call(c.base, 'POST', '/profile-photo', JSON.parse(data));
  assert.equal(current.status, 201);
  assert.equal((await fetch(c.base + '/profile-photo/user-1', { headers: { Authorization: `Bearer ${TOKEN}` } })).status, 200);
  db.close();
});

test('round47 delayed scanner body cannot reach cached local estimate or providers after logout', async t => {
  const c = await startServer(t, { GEMINI_API_KEY: 'test-only-not-a-real-key' });
  const data = JSON.stringify({ text: '100 g paneer' });
  const db = new DatabaseSync(c.dbPath);
  let finish;
  const pending = new Promise((resolve, reject) => {
    const req = http.request(c.base + '/scanner/voice', { method: 'POST', headers: {
      Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
    } }, async res => {
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) });
    });
    req.on('error', reject);
    req.write(data.slice(0, 5));
    finish = () => req.end(data.slice(5));
  });
  for (let i = 0; i < 200 && !db.prepare('SELECT 1 FROM rate WHERE key = ?').get('scanner-user-hour:user-1'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(db.prepare('SELECT 1 FROM rate WHERE key = ?').get('scanner-user-hour:user-1'));
  assert.equal((await call(c.base, 'POST', '/auth/logout')).status, 200);
  finish();
  const stale = await pending;
  assert.equal(stale.status, 401);
  assert.equal(stale.body.code, 'session_gone');
  assert.equal(db.prepare('SELECT count FROM rate WHERE key = ?').get('scanner-user-hour:user-1')?.count ?? 0, 0);
  db.close();
});
