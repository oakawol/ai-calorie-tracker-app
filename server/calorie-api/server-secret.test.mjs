import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { publishNtfyMessage } from './ntfy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const round19Source = fs.readFileSync(new URL('./server-round19.mjs', import.meta.url), 'utf8');
const TOKENS = ['secret-test-token-one', 'secret-test-token-two', 'secret-test-token-three'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');

test('secret push game music and ntfy copy says only Check your steps', async () => {
  assert.match(serverSource, /\['secret', 'INTEGER NOT NULL DEFAULT 0'\]/);
  assert.match(serverSource, /secret: room\.secret === 1/);
  assert.match(serverSource, /const SECRET_NOTIFICATION_TEXT = 'Check your steps\.';/);
  // Message, game and music push all use the exact copy, Home url,
  // health category and steps channel. The visible secret data
  // carries no room, message or music ids. Ack ids stay outside it.
  assert.equal((serverSource.match(/title: secret \? SECRET_NOTIFICATION_TEXT/g) || []).length, 3);
  assert.equal((serverSource.match(/body: secret \? SECRET_NOTIFICATION_TEXT/g) || []).length, 3);
  assert.equal((serverSource.match(/categoryId: secret \? 'oakawol-health' : 'oakawol-chat'/g) || []).length, 3);
  assert.equal((serverSource.match(/channelId: secret \? 'oakawol-steps' : 'oakawol-chat'/g) || []).length, 3);
  assert.equal((serverSource.match(/\{ url: '\/', type: 'secret_steps', secret: true \}/g) || []).length, 3);
  assert.doesNotMatch(serverSource, /secretPushData\(\{ roomId: room\.id/);
  assert.match(serverSource, /ackRoomId: room\.id, ackMessageId: message\.id/);
  assert.match(serverSource, /ackRoomId: room\.id, ackMessageId: messageId/);
  assert.match(serverSource, /richContent: !secret && cappedMusicThumbnailUrl/);
  assert.equal((serverSource.match(/click: 'oakawol:\/\/\/',\n\s+secret: true,/g) || []).length, 3);
  // Normal unread excludes secret once. The secret count query and
  // the displayed push badge include secret, so the OS badge matches
  // the Social tab total with the source hidden.
  assert.equal((serverSource.match(/COALESCE\(rooms\.secret, 0\) = 0/g) || []).length, 1);
  assert.equal(
    (serverSource.match(/COALESCE\(rooms\.secret, 0\) = 1/g) || []).length
      + (round19Source.match(/COALESCE\(rooms\.secret, 0\) = 1/g) || []).length,
    2,
  );

  // Even a leaking caller payload is forced to the exact copy, the
  // Home root click, footprints tag and Open app action by ntfy.
  let sent = null;
  const ok = await publishNtfyMessage({
    configured: true,
    internalBaseUrl: 'http://127.0.0.1:2586',
    publisherToken: 'tk_test',
  }, `oakawol-${'a'.repeat(43)}`, {
    title: 'Private room name',
    body: 'Sender: private message',
    click: 'oakawol:///chat?roomId=123e4567-e89b-12d3-a456-426614174000',
    secret: true,
    mentioned: true,
  }, {
    fetchImpl: async (url, options) => {
      sent = { url, body: JSON.parse(options.body) };
      return { ok: true };
    },
  });
  assert.equal(ok, true);
  assert.equal(sent.body.title, 'Check your steps.');
  assert.equal(sent.body.message, 'Check your steps.');
  assert.equal(sent.body.click, 'oakawol:///');
  assert.deepEqual(sent.body.tags, ['footprints']);
  assert.deepEqual(sent.body.actions, [{ action: 'view', label: 'Open app', url: 'oakawol:///', clear: true }]);
  assert.equal(JSON.stringify(sent.body).includes('Private'), false);
  assert.equal(JSON.stringify(sent.body).includes('roomId'), false);
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-secret-'));
  const dbPath = path.join(dir, 'calorie.db');
  const photoDir = path.join(dir, 'photos');
  fs.mkdirSync(photoDir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .run(`user-${index + 1}`, `user${index + 1}@example.com`, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), `user-${index + 1}`, Date.now() + 86400000, Date.now());
  });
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
      AUTH_SECRET: 'secret-test-auth-secret-value-123456',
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
      if (res.ok) return { base, dbPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('any member toggles the whole room, with broadcast and no system message', async t => {
  const { base, dbPath } = await startServer(t);
  const headers = token => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers(TOKENS[0]),
    body: JSON.stringify({ name: 'Secret room', displayName: 'One' }),
  })).json();
  const room = created.room;
  assert.equal(room.secret, false);
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: headers(TOKENS[1]),
    body: JSON.stringify({ code: room.inviteCode, displayName: 'Two' }),
  });

  // Non members cannot toggle, and the value must be a boolean.
  const outsider = await fetch(`${base}/rooms/${room.id}/secret-room`, {
    method: 'POST', headers: headers(TOKENS[2]), body: JSON.stringify({ secret: true }),
  });
  assert.equal(outsider.status, 404);
  const invalid = await fetch(`${base}/rooms/${room.id}/secret-room`, {
    method: 'POST', headers: headers(TOKENS[1]), body: JSON.stringify({ secret: 'yes' }),
  });
  assert.equal(invalid.status, 400);

  // The owner listens. The other member toggles the whole room on.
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
  ws.send(JSON.stringify({ type: 'auth', token: TOKENS[0] }));
  for (let attempt = 0; attempt < 50 && !events.some(event => event.type === 'ready'); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(events.some(event => event.type === 'ready'));

  const on = await (await fetch(`${base}/rooms/${room.id}/secret-room`, {
    method: 'POST', headers: headers(TOKENS[1]), body: JSON.stringify({ secret: true }),
  })).json();
  assert.equal(on.ok, true);
  assert.equal(on.secret, true);
  assert.equal(on.room.secret, true);
  for (let attempt = 0; attempt < 50 && !events.some(event => event.type === 'room_secret'); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.deepEqual(
    events.find(event => event.type === 'room_secret'),
    { type: 'room_secret', roomId: room.id, secret: true },
  );

  // Every member sees the same room wide value.
  const roomsOne = await (await fetch(`${base}/rooms`, { headers: headers(TOKENS[0]) })).json();
  assert.equal(roomsOne.rooms.find(item => item.id === room.id).secret, true);

  // No system message was written for the toggle.
  const db = new DatabaseSync(dbPath);
  const messageCount = db.prepare('SELECT COUNT(*) AS count FROM room_messages WHERE room_id = ?').get(room.id).count;
  assert.equal(messageCount, 0);
  // One unread secret message plus one unread normal message.
  db.prepare(`INSERT INTO room_messages (id, room_id, user_id, sender_name, kind, text, created_at)
    VALUES (?, ?, 'user-2', 'Two', 'text', 'hidden hello', ?)`)
    .run(crypto.randomUUID(), room.id, Date.now());
  db.close();
  const normal = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers(TOKENS[0]),
    body: JSON.stringify({ name: 'Normal room', displayName: 'One' }),
  })).json();
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: headers(TOKENS[1]),
    body: JSON.stringify({ code: normal.room.inviteCode, displayName: 'Two' }),
  });
  const db2 = new DatabaseSync(dbPath);
  db2.prepare(`INSERT INTO room_messages (id, room_id, user_id, sender_name, kind, text, created_at)
    VALUES (?, ?, 'user-2', 'Two', 'text', 'normal hello', ?)`)
    .run(crypto.randomUUID(), normal.room.id, Date.now());
  db2.close();

  // The room summary keeps its exact unread. The normal unread
  // field counts the normal room only, secret rides apart.
  const roomsAfter = await (await fetch(`${base}/rooms`, { headers: headers(TOKENS[0]) })).json();
  assert.equal(roomsAfter.rooms.find(item => item.id === room.id).unread, 1);
  const total = await (await fetch(`${base}/rooms/unread-total`, { headers: headers(TOKENS[0]) })).json();
  assert.equal(total.unread, 1);
  // Exact secret count for the disguised badge, kept out of the
  // normal unread field so the client adds it exactly once. No
  // room id, name or text rides with it.
  assert.equal(total.secretCount, 1);
  assert.equal(total.secretUnread, true);
  assert.equal(total.unread + total.secretCount, 2);
  assert.deepEqual(Object.keys(total).sort(), ['secretCount', 'secretUnread', 'unread']);

  // Any member can turn it back off for everyone.
  const off = await (await fetch(`${base}/rooms/${room.id}/secret-room`, {
    method: 'POST', headers: headers(TOKENS[0]), body: JSON.stringify({ secret: false }),
  })).json();
  assert.equal(off.secret, false);
  assert.equal(off.room.secret, false);
  const totalAfter = await (await fetch(`${base}/rooms/unread-total`, { headers: headers(TOKENS[0]) })).json();
  assert.equal(totalAfter.unread, 2);
  assert.equal(totalAfter.secretCount, 0);
  assert.equal(totalAfter.secretUnread, false);
});
