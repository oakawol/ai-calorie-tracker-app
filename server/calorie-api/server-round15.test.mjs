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
const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const TOKEN = 'round15-test-token';
const TOKEN2 = 'round15-test-token-two';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');

test('round15 source wiring stays in place', () => {
  // Music payload reuses one context and both read routes are capped.
  assert.match(serverSource, /const ctx = repairMusicSession\(room\);/);
  assert.match(serverSource, /invite: latestMusicInvite\(room\.id, state\.currentQueueId, ctx\)/);
  assert.match(serverSource, /memoryRateLimit\(`room-music-get:\$\{user\.id\}`, 240, 60000\)/);
  // Round17 moved the cap into the music host allowlist helper.
  assert.match(serverSource, /normalizeMusicThumbnailUrl/);
  assert.match(serverSource, /memoryRateLimit\(`room-unread-total:\$\{user\.id\}`, ROOM_UNREAD_TOTAL_RATE_LIMIT, 60000\)/);
  // Game broadcast builds the shared message context once.
  assert.match(serverSource, /const messageCtx = buildRoomMessageContext\(roomId, \[broadcastRow\], members\);/);
  assert.match(serverSource, /serializeRoomMessage\(broadcastRow, members, member\.user_id, messageCtx\)/);
  // Profile sweeps run at startup and hourly.
  assert.match(serverSource, /sweepStaleTempFiles\(PHOTO_DIR\)/);
  assert.match(serverSource, /setInterval\(\(\) => \{ void sweepOrphanProfilePhotos\(\)\.catch\(\(\) => \{\}\); \}, 3600000\)/);
  // Session/generation checked before synchronous replacement, and
  // publication has no asynchronous gap that can delete an old avatar.
  const renameAt = serverSource.indexOf('const profileOutcome = await profilePhotoLock.run');
  const commit = serverSource.slice(renameAt, renameAt + 2000);
  assert.match(commit, /!sessionStillExists\(user\) \|\| !mutation.current\(\)/);
  assert.match(commit, /fs\.renameSync\(tempPath, finalPath\)/);
  assert.doesNotMatch(commit, /await fs\.promises\.rename/);
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round15-'));
  const dbPath = path.join(dir, 'calorie.db');
  const photoDir = path.join(dir, 'photos');
  const profileDir = path.join(photoDir, 'profile');
  fs.mkdirSync(profileDir, { recursive: true });
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const knownPath = path.join(profileDir, `${sha('user-1')}.jpg`);
  const orphanOldPath = path.join(profileDir, 'orphan-old.jpg');
  const orphanFreshPath = path.join(profileDir, 'orphan-fresh.jpg');
  const staleTempPath = path.join(profileDir, 'abc.jpg.tmp-999999-abcdef');
  for (const file of [knownPath, orphanOldPath, orphanFreshPath, staleTempPath]) {
    fs.writeFileSync(file, 'x');
  }
  for (const file of [knownPath, orphanOldPath, staleTempPath]) fs.utimesSync(file, old, old);

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE profile_photos (user_id TEXT PRIMARY KEY, bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run('user-1', 'one@example.com', Date.now());
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run('user-2', 'two@example.com', Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha(TOKEN), 'user-1', Date.now() + 86400000, Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha(TOKEN2), 'user-2', Date.now() + 86400000, Date.now());
  db.prepare('INSERT INTO profile_photos (user_id, bytes, width, height, updated_at) VALUES (?, 1, 1, 1, ?)')
    .run('user-1', Date.now());
  db.close();

  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: photoDir,
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'test-auth-secret-at-least-32-characters-long',
      GEMINI_API_KEY: '',
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      EXA_API_KEY: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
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
      if (res.ok) return { base, dbPath, knownPath, orphanOldPath, orphanFreshPath, staleTempPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('health is minimal in public and for a session, full only for direct loopback', async t => {
  const { base, knownPath, orphanOldPath, orphanFreshPath, staleTempPath } = await startServer(t);

  const publicHealth = await (await fetch(`${base}/health`, {
    headers: { 'x-forwarded-for': '203.0.113.9' },
  })).json();
  assert.deepEqual(Object.keys(publicHealth).sort(), ['ok', 'service']);
  assert.equal(publicHealth.ok, true);
  assert.equal(publicHealth.service, 'oakawol-calorie-api');

  const badSessionHealth = await (await fetch(`${base}/health`, {
    headers: { 'x-forwarded-for': '203.0.113.9', Authorization: 'Bearer not-a-session' },
  })).json();
  assert.deepEqual(Object.keys(badSessionHealth).sort(), ['ok', 'service']);

  // A normal signed in user gets no recon from health. The storage
  // fact Settings shows lives on its own authed route.
  const authedHealth = await (await fetch(`${base}/health`, {
    headers: { 'x-forwarded-for': '203.0.113.9', Authorization: `Bearer ${TOKEN}` },
  })).json();
  assert.deepEqual(Object.keys(authedHealth).sort(), ['ok', 'service']);
  const storage = await (await fetch(`${base}/storage/status`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })).json();
  assert.deepEqual(Object.keys(storage.videoStorage).sort(), ['alertLevel', 'configured', 'freeBytes', 'usedBytes']);

  const loopbackHealth = await (await fetch(`${base}/health`)).json();
  assert.equal(loopbackHealth.scannerConfigured, false);
  assert.ok('pushTokenCounts' in loopbackHealth);

  // Startup sweeps: old orphan and stale temp go, known and fresh stay.
  for (let attempt = 0; attempt < 30 && fs.existsSync(orphanOldPath); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(fs.existsSync(orphanOldPath), false);
  assert.equal(fs.existsSync(staleTempPath), false);
  assert.equal(fs.existsSync(knownPath), true);
  assert.equal(fs.existsSync(orphanFreshPath), true);
});

test('unread total caps at 100 while room summary stays exact, and music thumbnail is capped', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Round15 room', displayName: 'One' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Two' }),
  });

  const db = new DatabaseSync(dbPath);
  const insert = db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, created_at)
    VALUES (?, ?, 'user-2', 'Two', 'text', 'hello', ?)`);
  for (let index = 0; index < 150; index += 1) {
    insert.run(crypto.randomUUID(), room.id, Date.now() + index);
  }
  db.close();

  const total = await (await fetch(`${base}/rooms/unread-total`, { headers: h1 })).json();
  assert.equal(total.unread, 100);
  const rooms = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(rooms.rooms[0].unread, 150);

  const longThumb = `https://c.saavncdn.com/${'a'.repeat(3000)}.jpg`;
  const exactThumb = `https://c.saavncdn.com/${'b'.repeat(2048 - 'https://c.saavncdn.com/'.length - '.jpg'.length)}.jpg`;
  assert.equal(exactThumb.length, 2048);
  for (const [songId, thumbnailUrl] of [['round15a', longThumb], ['round15b', exactThumb]]) {
    const res = await fetch(`${base}/rooms/${room.id}/music/queue`, {
      method: 'POST', headers: h1,
      body: JSON.stringify({
        input: songId,
        song: {
          songId,
          title: `Track ${songId}`,
          authorName: 'Oakawol',
          thumbnailUrl,
          streamUrl: `https://aac.saavncdn.com/${songId}.mp4`,
          durationMs: 180000,
        },
      }),
    });
    assert.equal(res.status, 201);
  }
  const music = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: h1 })).json();
  assert.equal(music.music.queue.length, 2);
  assert.equal(music.music.queue[0].thumbnailUrl, null);
  assert.equal(music.music.queue[1].thumbnailUrl, exactThumb);
  assert.equal(music.music.currentQueueId, music.music.queue[0].id);
  assert.equal(music.music.hostName, 'One');
  assert.equal(music.music.recipientCount, 1);
});
