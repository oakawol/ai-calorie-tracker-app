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
const TOKENS = ['round24-token-one', 'round24-token-two', 'round24-token-three'];

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round24-chat-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    const id = `user-${index + 1}`;
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .run(id, `round24-${index + 1}@example.com`, Date.now());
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
      AUTH_SECRET: 'round24-test-auth-secret-round24-test-auth-secret-0123456789',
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


test('round 24 delivered and read seq carry exact ticks', async t => {
  const { base } = await startServer(t);
  const headers = TOKENS.map(token => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }));
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers[0],
    body: JSON.stringify({ name: 'Round24', displayName: 'One' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: headers[1],
    body: JSON.stringify({ code: room.inviteCode, displayName: 'Two' }),
  });

  const send = async (text, clientMessageId) => {
    const res = await fetch(`${base}/rooms/${room.id}/messages`, {
      method: 'POST', headers: headers[0],
      body: JSON.stringify({ kind: 'text', text, clientMessageId }),
    });
    assert.ok([200, 201].includes(res.status), `send status ${res.status}`);
    return (await res.json()).message;
  };
  const rows = [
    await send('one', 'round24-client-0'),
    await send('two', 'round24-client-1'),
    await send('three', 'round24-client-2'),
  ];
  for (const row of rows) assert.equal(typeof row.seq, 'number');
  assert.ok(rows[0].seq < rows[1].seq && rows[1].seq < rows[2].seq);

  // Delivered carries the second message seq. The third message
  // shares the burst time window but must stay one tick.
  const delivered = await (await fetch(`${base}/rooms/${room.id}/delivered`, {
    method: 'POST', headers: headers[1],
    body: JSON.stringify({ at: rows[1].createdAt, seq: rows[1].seq }),
  })).json();
  assert.equal(delivered.seq, rows[1].seq);
  const deliveredReceipt = delivered.receipts.find(receipt => receipt.userId === 'user-2');
  assert.equal(deliveredReceipt.deliveredSeq, rows[1].seq);
  assert.equal(deliveredReceipt.readSeq, 0);

  let page = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: headers[0] })).json();
  const byId = new Map(page.messages.map(message => [message.id, message]));
  assert.equal(byId.get(rows[0].id).delivered, true);
  assert.equal(byId.get(rows[1].id).delivered, true);
  assert.equal(byId.get(rows[2].id).delivered, false);
  assert.equal(byId.get(rows[1].id).read, false);

  // Read carries the first message seq only. Delivered stays at
  // the second, read never jumps to the burst end.
  const readRes = await fetch(`${base}/rooms/${room.id}/read`, {
    method: 'POST', headers: headers[1],
    body: JSON.stringify({ at: rows[0].createdAt, seq: rows[0].seq }),
  });
  assert.equal(readRes.status, 200);
  page = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: headers[0] })).json();
  const afterRead = new Map(page.messages.map(message => [message.id, message]));
  assert.equal(afterRead.get(rows[0].id).read, true);
  assert.equal(afterRead.get(rows[1].id).read, false);
  assert.equal(afterRead.get(rows[1].id).delivered, true);
  assert.equal(afterRead.get(rows[2].id).delivered, false);
});

test('round 24 delivered seq wiring stays in server source', () => {
  assert.match(serverSource, /last_delivered_seq/);
  assert.match(serverSource, /deliveredSeq: Math\.max\(member\.last_delivered_seq/);
  assert.match(serverSource, /type: 'delivered', roomId, userId, at: storedAt, seq: storedSeq/);
});
