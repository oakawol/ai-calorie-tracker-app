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
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const TOKENS = ['round23-token-one', 'round23-token-two', 'round23-token-three'];

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round23-chat-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    const id = `user-${index + 1}`;
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .run(id, `round23-${index + 1}@example.com`, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(crypto.createHash('sha256').update(token).digest('hex'), id, Date.now() + 86400000, Date.now());
  });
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
      AUTH_SECRET: 'round23-test-auth-secret-round23-test-auth-secret-0123456789',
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
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dbPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function waitFor(check, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return true;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return check();
}

const jpeg = () => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  crypto.randomBytes(2048),
  Buffer.from([0xff, 0xd9]),
]);

test('round 23 album my reaction state on partial page and hidden identity', async t => {
  const { base } = await startServer(t);
  const headers = TOKENS.map(token => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }));
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers[0],
    body: JSON.stringify({ name: 'Round23', displayName: 'One' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: headers[1],
    body: JSON.stringify({ code: room.inviteCode, displayName: 'Two' }),
  });
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: headers[2],
    body: JSON.stringify({ code: room.inviteCode, displayName: 'Three' }),
  });

  const upload = async (index, caption, clientId) => {
    const params = new URLSearchParams({
      fileName: 'photo.jpg',
      albumId: 'album-round23',
      albumIndex: String(index),
      albumCount: '3',
      caption,
      clientMessageId: clientId,
    });
    const res = await fetch(`${base}/rooms/${room.id}/messages/image?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKENS[0]}` },
      body: jpeg(),
    });
    assert.ok([200, 201].includes(res.status), `upload status ${res.status}`);
    return (await res.json()).message;
  };
  const rows = [
    await upload(0, 'Trip', 'round23-client-0'),
    await upload(1, '', 'round23-client-1'),
    await upload(2, '', 'round23-client-2'),
  ];

  const react = async (who, messageId, emoji) => {
    const res = await fetch(`${base}/rooms/${room.id}/messages/${messageId}/react`, {
      method: 'POST', headers: headers[who], body: JSON.stringify({ emoji }),
    });
    assert.equal(res.status, 200);
    return res.json();
  };

  // User two reacts on the head photo. A partial page that
  // starts after the head still carries my reaction state on
  // every loaded row, tagged with the viewer.
  await react(1, rows[0].id, '❤️');
  const partial = await (await fetch(
    `${base}/rooms/${room.id}/messages?limit=2`,
    { headers: headers[1] },
  )).json();
  assert.deepEqual(partial.messages.map(message => message.id), [rows[1].id, rows[2].id]);
  for (const message of partial.messages) {
    assert.deepEqual(message.albumMyReaction, {
      userId: 'user-2', emoji: '❤️', messageId: rows[0].id,
    });
    assert.deepEqual(message.reactions, []);
  }

  // Another viewer gets their own checked none state, never
  // user two state as theirs.
  const otherPartial = await (await fetch(
    `${base}/rooms/${room.id}/messages?limit=2`,
    { headers: headers[2] },
  )).json();
  for (const message of otherPartial.messages) {
    assert.deepEqual(message.albumMyReaction, {
      userId: 'user-3', emoji: '', messageId: '',
    });
  }

  // Toggle off through the head the state names. The partial
  // page then reads checked none, still tagged.
  const off = await react(1, rows[0].id, '');
  assert.deepEqual(off.message.albumMyReaction, {
    userId: 'user-2', emoji: '', messageId: '',
  });
  const afterOff = await (await fetch(
    `${base}/rooms/${room.id}/messages?limit=2`,
    { headers: headers[1] },
  )).json();
  assert.deepEqual(afterOff.messages[0].albumMyReaction, {
    userId: 'user-2', emoji: '', messageId: '',
  });

  // React again, then hide the head for user two. The album
  // actual state drops my reaction with the hidden photo and
  // the hidden event carries identity only, no content.
  await react(1, rows[0].id, '🔥');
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
  ws.send(JSON.stringify({ type: 'auth', token: TOKENS[1] }));
  assert.ok(await waitFor(() => events.some(event => event.type === 'ready')));
  events.length = 0;

  const hidden = await (await fetch(
    `${base}/rooms/${room.id}/messages/${rows[0].id}/delete-for-me`,
    { method: 'POST', headers: headers[1], body: '{}' },
  )).json();
  assert.equal(hidden.album.albumCount, 2);
  assert.deepEqual(hidden.album.albumMyReaction, {
    userId: 'user-2', emoji: '', messageId: '',
  });
  assert.ok(await waitFor(() => events.some(
    event => event.type === 'message_hidden' && event.hidden === true,
  )));
  const hiddenEvent = events.find(
    event => event.type === 'message_hidden' && event.hidden === true,
  );
  assert.deepEqual(hiddenEvent.identity, {
    id: rows[0].id,
    userId: 'user-1',
    clientMessageId: 'round23-client-0',
    kind: 'image',
  });
  assert.equal(hiddenEvent.message, undefined);
  assert.equal(JSON.stringify(hiddenEvent).includes('Trip'), false);
});

test('round 23 cleanup identities wiring stays in server source', () => {
  assert.match(serverSource, /deletedIdentitiesByRoom/);
  assert.match(serverSource, /identities: \(deletedIdentitiesByRoom\.get\(room\.id\) \|\| \[\]\)\.slice\(index, index \+ 500\)/);
  assert.match(serverSource, /my_reaction_emoji/);
  assert.match(serverSource, /albumMyReaction: albumState\?\.myReaction,/);
});
