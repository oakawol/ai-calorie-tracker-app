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
const TOKENS = ['round22-token-one', 'round22-token-two', 'round22-token-three'];

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round22-chat-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    const id = `user-${index + 1}`;
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .run(id, `round22-${index + 1}@example.com`, Date.now());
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
      AUTH_SECRET: 'round22-test-secret-that-is-long-enough',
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

const jpeg = () => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  crypto.randomBytes(2048),
  Buffer.from([0xff, 0xd9]),
]);

test('round 22 album identity, caption, canonical and actual count are sender scoped', async t => {
  const { base } = await startServer(t);
  const headers = TOKENS.map(token => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }));
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers[0],
    body: JSON.stringify({ name: 'Round22', displayName: 'One' }),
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

  const upload = async (who, index, caption, clientId) => {
    const params = new URLSearchParams({
      fileName: 'photo.jpg',
      albumId: 'album-shared',
      albumIndex: String(index),
      albumCount: '3',
      caption,
      clientMessageId: clientId,
    });
    const res = await fetch(`${base}/rooms/${room.id}/messages/image?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKENS[who]}` },
      body: jpeg(),
    });
    assert.ok([200, 201].includes(res.status), `upload status ${res.status}`);
    return (await res.json()).message;
  };

  // Two senders, same album id and same client ids.
  const mine = [];
  for (let index = 0; index < 3; index += 1) {
    mine.push(await upload(0, index, index === 0 ? 'My trip' : '', 'shared-client'));
  }
  const theirs = [];
  for (let index = 0; index < 3; index += 1) {
    theirs.push(await upload(1, index, index === 0 ? 'Their trip' : '', 'shared-client'));
  }
  // Same client id per sender dedupes only within that sender:
  // each upload above reused it, so rows after the first are the
  // deduped first row. Upload distinct client ids for real rows.
  assert.equal(mine[1].id, mine[0].id);
  assert.equal(theirs[1].id, theirs[0].id);
  assert.notEqual(mine[0].id, theirs[0].id);

  const mineRows = [mine[0]];
  mineRows.push(await upload(0, 1, '', 'mine-client-1'));
  mineRows.push(await upload(0, 2, '', 'mine-client-2'));
  const theirRows = [theirs[0]];
  theirRows.push(await upload(1, 1, '', 'their-client-1'));
  theirRows.push(await upload(1, 2, '', 'their-client-2'));

  // Every row carries its own sender caption and canonical head,
  // so a partial page starting mid album is stable.
  assert.equal(mineRows[2].albumCaption, 'My trip');
  assert.equal(mineRows[2].albumCanonicalId, mineRows[0].id);
  assert.equal(mineRows[2].albumCount, 3);
  assert.equal(theirRows[2].albumCaption, 'Their trip');
  assert.equal(theirRows[2].albumCanonicalId, theirRows[0].id);
  assert.equal(theirRows[2].albumCount, 3);

  // Reacting on my album never clears a reaction on their album.
  const react = async (who, messageId, emoji) => {
    const res = await fetch(`${base}/rooms/${room.id}/messages/${messageId}/react`, {
      method: 'POST', headers: headers[who], body: JSON.stringify({ emoji }),
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  await react(2, theirRows[1].id, '🔥');
  await react(2, mineRows[0].id, '❤️');
  const page = await (await fetch(`${base}/rooms/${room.id}/messages?limit=50`, {
    headers: headers[2],
  })).json();
  const byId = new Map(page.messages.map(message => [message.id, message]));
  assert.deepEqual(byId.get(theirRows[1].id).reactions, [{ userId: 'user-3', emoji: '🔥' }]);
  assert.deepEqual(byId.get(mineRows[0].id).reactions, [{ userId: 'user-3', emoji: '❤️' }]);
  assert.equal(byId.get(mineRows[2].id).albumCaption, 'My trip');
  assert.equal(byId.get(theirRows[2].id).albumCaption, 'Their trip');

  // Around fetch returns only the target sender album rows.
  const around = await (await fetch(
    `${base}/rooms/${room.id}/messages?around=${mineRows[2].id}`,
    { headers: headers[2] },
  )).json();
  const aroundMine = around.messages.filter(
    message => message.albumId === 'album-shared' && message.userId === 'user-1',
  );
  assert.equal(aroundMine.length, 3);
  assert.ok(aroundMine.every(message => message.albumCanonicalId === mineRows[0].id));

  // Hiding my head for user three: album actual drops for that
  // viewer, caption and canonical move, other sender untouched.
  const hidden = await (await fetch(
    `${base}/rooms/${room.id}/messages/${mineRows[0].id}/delete-for-me`,
    { method: 'POST', headers: headers[2], body: '{}' },
  )).json();
  assert.deepEqual(hidden.album, {
    userId: 'user-1',
    albumId: 'album-shared',
    albumCount: 2,
    albumCanonicalId: mineRows[1].id,
    albumCaption: null,
    albumMyReaction: { userId: 'user-3', emoji: '', messageId: '' },
  });
  const viewerPage = await (await fetch(`${base}/rooms/${room.id}/messages?limit=50`, {
    headers: headers[2],
  })).json();
  const viewerById = new Map(viewerPage.messages.map(message => [message.id, message]));
  assert.equal(viewerById.has(mineRows[0].id), false);
  assert.equal(viewerById.get(mineRows[1].id).albumCount, 2);
  assert.equal(viewerById.get(mineRows[1].id).albumCaption, undefined);
  assert.equal(viewerById.get(theirRows[1].id).albumCount, 3);
  assert.equal(viewerById.get(theirRows[1].id).albumCaption, 'Their trip');

  // Undo restores the actual count and caption exactly.
  const restored = await (await fetch(
    `${base}/rooms/${room.id}/messages/${mineRows[0].id}/undo-delete-for-me`,
    { method: 'POST', headers: headers[2], body: '{}' },
  )).json();
  assert.equal(restored.message.albumCount, 3);
  assert.equal(restored.message.albumCaption, 'My trip');
  assert.equal(restored.album.albumCount, 3);

  // Deleting the head keeps album and client identity on the
  // deleted row and refreshes siblings to the actual count.
  const deleted = await (await fetch(
    `${base}/rooms/${room.id}/messages/${mineRows[0].id}`,
    { method: 'DELETE', headers: headers[0] },
  )).json();
  assert.equal(deleted.message.deleted, true);
  assert.equal(deleted.message.albumId, 'album-shared');
  assert.equal(deleted.message.albumIndex, 0);
  assert.equal(deleted.message.albumCount, 2);
  assert.equal(deleted.message.albumCanonicalId, mineRows[1].id);
  assert.equal(deleted.message.albumCaption, null);
  assert.equal(deleted.message.clientMessageId, 'shared-client');

  const afterDelete = await (await fetch(`${base}/rooms/${room.id}/messages?limit=50`, {
    headers: headers[2],
  })).json();
  const afterById = new Map(afterDelete.messages.map(message => [message.id, message]));
  assert.equal(afterById.get(mineRows[0].id).deleted, true);
  assert.equal(afterById.get(mineRows[0].id).albumId, 'album-shared');
  assert.equal(afterById.get(mineRows[1].id).albumCount, 2);
  assert.equal(afterById.get(mineRows[1].id).albumCaption, undefined);
  assert.equal(afterById.get(theirRows[1].id).albumCount, 3);
  assert.equal(afterById.get(theirRows[1].id).albumCaption, 'Their trip');
});

test('round 22 cleanup and broadcast scrub wiring stays in server source', () => {
  assert.match(serverSource, /albums: \[\.\.\.\(deletedAlbumsByRoom\.get\(room\.id\)\?\.values\(\) \|\| \[\]\)\]/);
  assert.match(serverSource, /scrubMessageAlbumHead/);
  assert.match(serverSource, /albumHiddenViewers/);
  assert.match(serverSource, /WHERE room_id = \? AND user_id = \? AND album_id = \?/);
  assert.doesNotMatch(serverSource, /album_id = NULL/);
  assert.doesNotMatch(serverSource, /client_message_id = NULL/);
});
