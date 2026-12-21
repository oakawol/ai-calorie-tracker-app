import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mentionIds } from './server-round5.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = {
  'user-1': 'round42-chat-token-one',
  'user-2': 'round42-chat-token-two',
};

test('round42 bare domain mentions skip member and everyone', () => {
  const members = [
    { user_id: 'a', display_name: 'Aviral', nickname: '' },
    { user_id: 'b', display_name: 'Sam', nickname: '' },
    { user_id: 'sender', display_name: 'Sender', nickname: '' },
  ];
  for (const text of [
    'see example.com/@Aviral',
    'see www.example.com/@everyone',
    'see sub.example.co.in/path/@Sam?next=@everyone',
    'see example.com:8080/@Aviral',
    'see example.com?next=@everyone',
    'see example.com#@Aviral',
    '(example.com/@Aviral)',
    'see 203.0.113.9/@everyone',
  ]) {
    assert.deepEqual(mentionIds(text, members, 'sender'), [], text);
  }
  assert.deepEqual(mentionIds('example.com/@Sam hi @Aviral', members, 'sender'), ['a']);
  assert.deepEqual(mentionIds('example.com/path hi @everyone', members, 'sender'), ['a', 'b']);
  assert.deepEqual(mentionIds('mail dost@example.com @everyone', members, 'sender'), ['a', 'b']);
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round42-chat-'));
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
      AUTH_SECRET: 'round42-chat-test-secret-with-enough-length',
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
      if (res.ok) return base;
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function call(base, token, method, route, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('round42 music invite keeps current song position and status', async t => {
  const base = await startServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', {
    name: 'Round42 room', displayName: 'One',
  });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', {
    code: room.inviteCode, displayName: 'Two',
  });
  const song = id => ({
    input: id,
    song: {
      songId: id,
      title: `Track ${id}`,
      authorName: 'Oakawol',
      thumbnailUrl: null,
      streamUrl: `https://aac.saavncdn.com/${id}.mp4`,
      durationMs: 180000,
    },
  });
  let res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/request`, song('round42a'));
  assert.equal(res.status, 201);
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.positionMs, 0);
  const currentId = res.body.music.currentQueueId;
  assert.ok(currentId);
  assert.ok(res.body.music.invite);

  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/control`, {
    type: 'seek', positionMs: 45000,
  });
  assert.equal(res.status, 200);
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/control`, { type: 'pause' });
  assert.equal(res.status, 200);
  assert.equal(res.body.music.status, 'paused');
  const paused = res.body.music;
  assert.ok(paused.positionMs >= 45000);

  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/request`, { queueId: currentId });
  assert.equal(res.status, 201);
  assert.equal(res.body.music.currentQueueId, currentId);
  assert.equal(res.body.music.status, 'paused');
  assert.equal(res.body.music.positionMs, paused.positionMs);
  assert.equal(res.body.music.updatedAt, paused.updatedAt);
  assert.ok(res.body.music.version > paused.version);
  assert.ok(res.body.music.invite);

  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/control`, { type: 'play' });
  assert.equal(res.status, 200);
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/control`, {
    type: 'seek', positionMs: 60000,
  });
  assert.equal(res.status, 200);
  const playing = res.body.music;
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/request`, { queueId: currentId });
  assert.equal(res.status, 201);
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.positionMs, playing.positionMs);
  assert.equal(res.body.music.updatedAt, playing.updatedAt);

  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/queue`, song('round42b'));
  assert.equal(res.status, 201);
  const nextId = res.body.music.queue.find(item => item.songId === 'round42b')?.id;
  assert.ok(nextId);
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/request`, { queueId: nextId });
  assert.equal(res.status, 201);
  assert.equal(res.body.music.currentQueueId, nextId);
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.positionMs, 0);

  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/control`, { type: 'stop' });
  assert.equal(res.status, 200);
  assert.equal(res.body.music.status, 'idle');
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/request`, { queueId: nextId });
  assert.equal(res.status, 201);
  assert.equal(res.body.music.status, 'idle');
  assert.equal(res.body.music.positionMs, 0);
});
