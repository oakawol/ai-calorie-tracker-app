import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
const TOKEN = 'round48-token-one';

async function startServer(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round48-'));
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
    import { Readable, Writable } from 'node:stream';
    const createWriteStream = fs.createWriteStream.bind(fs);
    fs.createWriteStream = (filename, ...args) => {
      if (typeof filename === 'string' && filename.includes('.assembled-') && fs.existsSync(process.env.MEDIA_GATE + '.write-fail')) {
        return new Writable({ highWaterMark: 1, write(chunk, encoding, callback) {
          const error = new Error('Injected disk full'); error.code = 'ENOSPC'; callback(error);
        } });
      }
      return createWriteStream(filename, ...args);
    };
    const createReadStream = fs.createReadStream.bind(fs);
    fs.createReadStream = (filename, ...args) => {
      if (typeof filename !== 'string' || !fs.existsSync(process.env.MEDIA_GATE + '.stream')
        || filename !== fs.readFileSync(process.env.MEDIA_GATE + '.stream', 'utf8')) return createReadStream(filename, ...args);
      return Readable.from((async function* () {
        fs.writeFileSync(process.env.MEDIA_GATE + '.read', '1');
        for (let i = 0; i < 500 && !fs.existsSync(process.env.MEDIA_GATE + '.release'); i++) await delay(10);
        yield* createReadStream(filename, ...args);
      })(), { objectMode: false });
    };
    const localFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      // Never send even a synthetic request to a real AI service. Return
      // an in-process mock response for the controlled test gate only.
      if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')
        && fs.existsSync(process.env.MEDIA_GATE + '.gemini')) {
        fs.writeFileSync(process.env.MEDIA_GATE + '.read', '1');
        for (let i = 0; i < 500 && !fs.existsSync(process.env.MEDIA_GATE + '.release'); i++) await delay(10);
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Mock coach reply' }) }] } }] }), { status: 200 });
      }
      if (url.hostname !== '127.0.0.1') throw new Error('External network disabled in round48 tests');
      return localFetch(input, init);
    };
    const unlink = fs.promises.unlink.bind(fs.promises);
    fs.promises.unlink = async (filename, ...args) => {
      if (typeof filename === 'string' && fs.existsSync(process.env.MEDIA_GATE + '.unlink')
        && filename === fs.readFileSync(process.env.MEDIA_GATE + '.unlink', 'utf8')) {
        fs.writeFileSync(process.env.MEDIA_GATE + '.read', '1');
        for (let i = 0; i < 500 && !fs.existsSync(process.env.MEDIA_GATE + '.release'); i++) await delay(10);
      }
      return unlink(filename, ...args);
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
      AUTH_SECRET: 'round48-test-secret-long-enough-value',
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
test('round48 missing or truncated video part clears stale receipt for status, resume and completion', async t => {
  const c = await startServer(t);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  assert.equal(room.status, 201);
  const route = `/rooms/${room.body.room.id}/messages/video-uploads`;
  const payload = { clientMessageId: 'video48missing', totalBytes: 1024 * 1024, durationMs: 1000, fileName: 'clip.mp4', mimeType: 'video/mp4' };
  let created = await call(c.base, 'POST', route, payload);
  assert.equal(created.status, 201);
  const id = created.body.uploadId;
  const statusRoute = `/rooms/${room.body.room.id}/video-uploads/${id}`;
  const partFile = path.join(c.dir, 'chat-media', 'video-uploads', id, '0001.part');
  async function upload() {
    const signed = new URL(created.body.partUrls[0]);
    const result = await fetch(c.base + `/video-uploads/${id}/parts/1${signed.search}`, { method: 'PUT', body: Buffer.alloc(payload.totalBytes, 7) });
    assert.equal(result.status, 200);
  }
  await upload();
  fs.unlinkSync(partFile);
  const status = await call(c.base, 'GET', statusRoute);
  assert.deepEqual(status.body.receivedParts, []);
  assert.deepEqual(status.body.partHashes, {});
  await upload();
  fs.truncateSync(partFile, 128);
  created = await call(c.base, 'POST', route, payload);
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.receivedParts, []);
  await upload();
  fs.unlinkSync(partFile);
  const finish = await call(c.base, 'POST', statusRoute + '/complete');
  assert.equal(finish.status, 409);
  assert.deepEqual(finish.body.receivedParts, []);
  const restored = await call(c.base, 'GET', statusRoute);
  assert.deepEqual(restored.body.partHashes, {});
  assert.equal(restored.body.state, 'uploading');
});

test('round48 cancel tombstone keeps empty receipts and refuses stale completion', async t => {
  const c = await startServer(t);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  const route = `/rooms/${room.body.room.id}/messages/video-uploads`;
  const created = await call(c.base, 'POST', route, {
    clientMessageId: 'video48cancel', totalBytes: 1024 * 1024, durationMs: 1000, fileName: 'clip.mp4', mimeType: 'video/mp4',
  });
  assert.equal(created.status, 201);
  const id = created.body.uploadId, signed = new URL(created.body.partUrls[0]);
  const statusRoute = `/rooms/${room.body.room.id}/video-uploads/${id}`;
  const part = await fetch(c.base + `/video-uploads/${id}/parts/1${signed.search}`, { method: 'PUT', body: Buffer.alloc(1024 * 1024, 8) });
  assert.equal(part.status, 200);
  assert.equal((await call(c.base, 'DELETE', statusRoute)).body.state, 'cancelled');
  const stale = await call(c.base, 'POST', statusRoute + '/complete');
  assert.equal(stale.status, 410);
  const status = await call(c.base, 'GET', statusRoute);
  assert.equal(status.body.state, 'cancelled');
  assert.deepEqual(status.body.receivedParts, []);
  assert.deepEqual(status.body.partHashes, {});
});
test('round48 logout during resumable video assembly cannot send a message', async t => {
  const c = await startServer(t);
  const clip = path.join(c.dir, 'fixture.mp4');
  // Synthetic color video, no third party footage or network.
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=10', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
  const bytes = fs.readFileSync(clip);
  assert.ok(bytes.length >= 1024);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  const route = `/rooms/${room.body.room.id}/messages/video-uploads`;
  const created = await call(c.base, 'POST', route, {
    clientMessageId: 'video48logout', totalBytes: bytes.length, durationMs: 1000, fileName: 'clip.mp4', mimeType: 'video/mp4',
  });
  assert.equal(created.status, 201);
  const id = created.body.uploadId, signed = new URL(created.body.partUrls[0]);
  const statusRoute = `/rooms/${room.body.room.id}/video-uploads/${id}`;
  const part = await fetch(c.base + `/video-uploads/${id}/parts/1${signed.search}`, { method: 'PUT', body: bytes });
  assert.equal(part.status, 200);
  const partFile = path.join(c.dir, 'chat-media', 'video-uploads', id, '0001.part');
  fs.writeFileSync(c.gate + '.stream', partFile);
  const completing = call(c.base, 'POST', statusRoute + '/complete');
  for (let i = 0; i < 200 && !fs.existsSync(c.gate + '.read'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(fs.existsSync(c.gate + '.read'));
  assert.equal((await call(c.base, 'POST', '/auth/logout')).status, 200);
  fs.writeFileSync(c.gate + '.release', '1');
  const result = await completing;
  assert.equal(result.status, 401, JSON.stringify(result.body));
  const db = new DatabaseSync(c.dbPath);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM room_messages WHERE client_message_id = ?").get('video48logout').count, 0);
  assert.equal(db.prepare('SELECT state FROM room_video_uploads WHERE id = ?').get(id).state, 'uploading');
  db.close();
  assert.ok(fs.existsSync(partFile));
});

test('round48 disk write error unblocks video completion and retains received parts', async t => {
  const c = await startServer(t);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  const route = `/rooms/${room.body.room.id}/messages/video-uploads`;
  const session = await call(c.base, 'POST', route, {
    clientMessageId: 'video48disk', totalBytes: 1024 * 1024, durationMs: 1000, fileName: 'clip.mp4', mimeType: 'video/mp4',
  });
  assert.equal(session.status, 201);
  const id = session.body.uploadId, signed = new URL(session.body.partUrls[0]);
  const statusRoute = `/rooms/${room.body.room.id}/video-uploads/${id}`;
  const part = await fetch(c.base + `/video-uploads/${id}/parts/1${signed.search}`, { method: 'PUT', body: Buffer.alloc(1024 * 1024, 8) });
  assert.equal(part.status, 200);
  fs.writeFileSync(c.gate + '.write-fail', '1');
  const response = await fetch(c.base + statusRoute + '/complete', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 409);
  const failure = await response.json();
  assert.equal(failure.retryable, true);
  assert.deepEqual(failure.receivedParts, [1]);
  const status = await call(c.base, 'GET', statusRoute);
  assert.equal(status.body.state, 'uploading');
  assert.deepEqual(status.body.receivedParts, [1]);
  assert.ok(fs.existsSync(path.join(c.dir, 'chat-media', 'video-uploads', id, '0001.part')));
});

test('round48 account deletion during wallpaper cleanup cannot recreate a system message', async t => {
  const c = await startServer(t);
  const room = await call(c.base, 'POST', '/rooms', { name: 'Room', displayName: 'One' });
  assert.equal(room.status, 201);
  const roomId = room.body.room.id;
  const cleanupTarget = path.join(c.dir, 'chat-media', `wallpaper-${roomId}.jpg`);
  fs.writeFileSync(c.gate + '.unlink', cleanupTarget);
  const changing = call(c.base, 'PUT', `/rooms/${roomId}/wallpaper`, { kind: 'preset', id: 'premium-aurora' });
  for (let i = 0; i < 200 && !fs.existsSync(c.gate + '.read'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(fs.existsSync(c.gate + '.read'));
  const removed = await call(c.base, 'DELETE', '/account');
  assert.equal(removed.status, 200);
  fs.writeFileSync(c.gate + '.release', '1');
  const stale = await changing;
  assert.equal(stale.status, 404);
  const db = new DatabaseSync(c.dbPath);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM room_messages WHERE user_id = ?').get('user-1').count, 0);
  db.close();
});

test('round48 late AI reply preserves a renamed conversation and locked title', async t => {
  const c = await startServer(t, { GEMINI_API_KEY: 'in-process-test-not-a-real-key', GEMINI_API_BASE: 'https://generativelanguage.googleapis.com' });
  const created = await call(c.base, 'POST', '/chat/conversations', {});
  assert.equal(created.status, 201);
  const id = created.body.conversation.id;
  fs.writeFileSync(c.gate + '.gemini', '1');
  const pending = call(c.base, 'POST', '/chat', {
    conversationId: id, clientMessageId: 'coachRound48', message: 'Tell me about protein',
  });
  for (let i = 0; i < 700 && !fs.existsSync(c.gate + '.read'); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(fs.existsSync(c.gate + '.read'), 'mock provider receives the in-process call');
  const renamed = await call(c.base, 'PUT', `/chat/conversations/${id}`, { title: 'My own title' });
  assert.equal(renamed.status, 200);
  fs.writeFileSync(c.gate + '.release', '1');
  const reply = await pending;
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assert.equal(reply.body.reply, 'Mock coach reply');
  assert.equal(reply.body.conversation.title, 'My own title');
  const after = await call(c.base, 'GET', `/chat/conversations/${id}`);
  assert.equal(after.body.conversation.title, 'My own title');
  assert.equal(after.body.messages.length, 2);
});
