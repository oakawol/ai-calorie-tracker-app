import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  earliestRemainingMember, nicknameCollisionProblem, profileNameProblem,
  shouldDeletePushTokensOnExpiry, typingEventAllowed,
} from './server-round16.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = {
  'user-1': 'round16-token-one',
  'user-2': 'round16-token-two',
  'user-3': 'round16-token-three',
  'user-4': 'round16-token-expired',
  'user-5': 'round16-token-five-expired',
};
const TOKEN5_VALID = 'round16-token-five-valid';

test('round16 pure chat state rules', () => {
  const members = [
    { user_id: 'a', display_name: 'Asha', nickname: 'Bee', joined_at: 300 },
    { user_id: 'b', display_name: 'Bala', nickname: '', joined_at: 100 },
    { user_id: 'c', display_name: 'Chet', nickname: '', joined_at: 200 },
  ];
  // Nickname cannot take another member display name or nickname.
  assert.equal(nicknameCollisionProblem('bala', members, 'a'), 'duplicate');
  assert.equal(nicknameCollisionProblem('Bee', members, 'b'), 'duplicate');
  assert.equal(nicknameCollisionProblem('Bee', members, 'a'), null);
  assert.equal(nicknameCollisionProblem('everyone', members, 'b'), 'reserved');
  assert.equal(nicknameCollisionProblem('Dee', members, 'b'), null);
  // Profile name cannot take a shown name where display is visible.
  assert.equal(profileNameProblem('Bee', [members], 'b'), 'duplicate');
  assert.equal(profileNameProblem('Bala', [members], 'c'), 'duplicate');
  // Asha is nicknamed Bee in this room, so her display name is
  // hidden there and Bala as a profile name cannot collide visibly.
  assert.equal(profileNameProblem('Bala', [members], 'a'), null);
  assert.equal(profileNameProblem('everyone', [members], 'b'), 'reserved');
  // Earliest remaining member owns the room after the owner leaves.
  assert.equal(earliestRemainingMember(members, 'a').user_id, 'b');
  assert.equal(earliestRemainingMember(members, 'b').user_id, 'c');
  assert.equal(earliestRemainingMember([members[0]], 'a'), null);
  // Typing true right after false goes out at once. Repeat true in
  // the window is throttled. A room change is a transition.
  assert.equal(typingEventAllowed({ typing: true, roomId: 'r', lastValue: false, lastRoomId: 'r', lastAt: 1000, now: 1100 }), true);
  assert.equal(typingEventAllowed({ typing: true, roomId: 'r', lastValue: true, lastRoomId: 'r', lastAt: 1000, now: 1100 }), false);
  assert.equal(typingEventAllowed({ typing: true, roomId: 'r', lastValue: true, lastRoomId: 'r', lastAt: 1000, now: 1400 }), true);
  assert.equal(typingEventAllowed({ typing: false, roomId: 'r', lastValue: true, lastRoomId: 'r', lastAt: 1000, now: 1001 }), true);
  assert.equal(typingEventAllowed({ typing: true, roomId: 'x', lastValue: true, lastRoomId: 'r', lastAt: 1000, now: 1001 }), true);
  // Push tokens die on expiry only with no valid session anywhere.
  assert.equal(shouldDeletePushTokensOnExpiry({ expired: true, otherValidSessions: 0 }), true);
  assert.equal(shouldDeletePushTokensOnExpiry({ expired: true, otherValidSessions: 1 }), false);
  assert.equal(shouldDeletePushTokensOnExpiry({ expired: false, otherValidSessions: 0 }), false);
});

test('round16 source wiring stays in place', () => {
  assert.match(serverSource, /broadcastPresenceAllRooms\(user\.id\)/);
  assert.match(serverSource, /if \(changed\) broadcastPresenceAllRooms\(user\.id\);/);
  assert.match(serverSource, /nicknameCollisionProblem\(nickname, roomMembers\(roomId\), messageId\)/);
  assert.match(serverSource, /profileNameProblem\(displayName, roomMemberLists, user\.id\)/);
  assert.match(serverSource, /earliestRemainingMember\(ordered, userId\)/);
  assert.match(serverSource, /type: 'room_owner'/);
  assert.match(serverSource, /sender_member\.nickname LIKE/);
  assert.match(serverSource, /searchTotal/);
  assert.match(serverSource, /nextCursor: hasMore/);
  assert.match(serverSource, /else bumpMusicVersion\(musicRoomId\);/);
  assert.match(serverSource, /typingEventAllowed\(\{/);
  assert.match(serverSource, /DELETE FROM push_tokens WHERE user_id = \?/);
  // Unread total uses the muted mention rule like the push badge.
  const unreadTotal = serverSource.slice(serverSource.indexOf("url.pathname === '/rooms/unread-total'"));
  assert.match(unreadTotal.slice(0, 1400), /room_members\.muted = 0 OR \(room_members\.mention_notifications != 0/);
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round16-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  for (const [userId, token] of Object.entries(TOKENS)) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(userId, `${userId}@example.com`, now);
    const expired = userId === 'user-4' || userId === 'user-5';
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), userId, expired ? now - 1000 : now + 86400000, now);
  }
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha(TOKEN5_VALID), 'user-5', now + 86400000, now);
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
      AUTH_SECRET: 'round16-test-secret-with-enough-length',
      GEMINI_API_KEY: '', COHERE_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '', POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '', EXA_API_KEY: '', RESEND_API_KEY: '', SMTP_HOST: '',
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

test('round16 owner transfer, nickname and profile guards, search, muted total, music version, expiry tokens', async t => {
  const { base, dbPath } = await startServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round16 room', displayName: 'One' });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Two' });
  await call(base, TOKENS['user-3'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Three' });

  // Nickname equal to another member display name is rejected.
  let res = await call(base, TOKENS['user-1'], 'PUT', `/rooms/${room.id}/nicknames/user-2`, { nickname: 'Three' });
  assert.equal(res.status, 409);
  res = await call(base, TOKENS['user-1'], 'PUT', `/rooms/${room.id}/nicknames/user-2`, { nickname: 'Bee' });
  assert.equal(res.status, 200);
  // Nickname equal to that nickname is rejected for someone else.
  res = await call(base, TOKENS['user-1'], 'PUT', `/rooms/${room.id}/nicknames/user-3`, { nickname: 'bee' });
  assert.equal(res.status, 409);

  // Profile name guard: taken shown name and reserved name reject.
  res = await call(base, TOKENS['user-3'], 'PUT', '/rooms/profile', { displayName: 'Bee' });
  assert.equal(res.status, 409);
  res = await call(base, TOKENS['user-3'], 'PUT', '/rooms/profile', { displayName: 'everyone' });
  assert.equal(res.status, 400);
  res = await call(base, TOKENS['user-3'], 'PUT', '/rooms/profile', { displayName: 'Three' });
  assert.equal(res.status, 200);

  // Muted unread total counts mentions only. Read the room first so
  // only the messages below count, then mute and add 3 with 1 mention.
  await call(base, TOKENS['user-3'], 'POST', `/rooms/${room.id}/read`, {});
  res = await call(base, TOKENS['user-3'], 'POST', `/rooms/${room.id}/mute-room`, { muted: true, mentionNotifications: true });
  assert.equal(res.status, 200);
  const db = new DatabaseSync(dbPath);
  const insert = db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, mentions_json, created_at)
    VALUES (?, ?, ?, ?, 'text', ?, ?, ?)`);
  const baseAt = Date.now() + 1000;
  for (let index = 0; index < 5; index += 1) {
    insert.run(crypto.randomUUID(), room.id, 'user-2', 'Two', `apple ${index}`,
      index === 0 ? JSON.stringify(['user-3']) : JSON.stringify([]), baseAt + index);
  }
  insert.run(crypto.randomUUID(), room.id, 'user-3', 'Three', 'banana', JSON.stringify([]), baseAt + 10);
  db.close();

  res = await call(base, TOKENS['user-3'], 'GET', '/rooms/unread-total');
  assert.equal(res.body.unread, 1);
  const rooms = await call(base, TOKENS['user-3'], 'GET', '/rooms');
  assert.equal(rooms.body.rooms[0].unread, 5);
  assert.equal(rooms.body.rooms[0].mentionUnread, 1);
  assert.equal(rooms.body.rooms[0].muted, true);

  // Search by nickname finds that sender messages, with total and
  // cursor pagination across every match exactly once.
  const seen = new Set();
  let cursor = null;
  for (let page = 0; page < 4; page += 1) {
    const route = `/rooms/${room.id}/messages?q=bee&limit=2${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`;
    res = await call(base, TOKENS['user-1'], 'GET', route);
    assert.equal(res.status, 200);
    assert.equal(res.body.searchTotal, 5);
    for (const message of res.body.messages) {
      assert.equal(seen.has(message.id), false);
      seen.add(message.id);
    }
    cursor = res.body.nextCursor;
    if (!res.body.hasMore) break;
    assert.ok(cursor);
  }
  assert.equal(seen.size, 5);
  res = await call(base, TOKENS['user-1'], 'GET', `/rooms/${room.id}/messages?q=apple&limit=50`);
  assert.equal(res.body.searchTotal, 5);
  assert.equal(res.body.hasMore, false);
  assert.equal(res.body.nextCursor, null);

  // Music version bumps on non current queue removal and on invite.
  const song = id => ({
    input: id,
    song: {
      songId: id, title: `Track ${id}`, authorName: 'Oakawol', thumbnailUrl: null,
      streamUrl: `https://aac.saavncdn.com/${id}.mp4`, durationMs: 180000,
    },
  });
  res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/music/queue`, song('round16a'));
  assert.equal(res.status, 201);
  const versionA = res.body.music.version;
  res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/music/queue`, song('round16b'));
  assert.equal(res.status, 201);
  const queueB = res.body.music.queue.find(item => item.songId === 'round16b');
  const versionB = res.body.music.version;
  assert.ok(versionB > versionA);
  res = await call(base, TOKENS['user-2'], 'DELETE', `/rooms/${room.id}/music/queue/${queueB.id}`);
  assert.equal(res.status, 200);
  assert.ok(res.body.music.version > versionB);
  assert.equal(res.body.music.queue.length, 1);
  const versionC = res.body.music.version;
  const currentId = res.body.music.currentQueueId;
  res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/music/request`, { queueId: currentId });
  assert.equal(res.status, 201);
  assert.ok(res.body.music.version > versionC);
  assert.ok(res.body.music.invite);
  const versionD = res.body.music.version;
  res = await call(base, TOKENS['user-2'], 'DELETE', `/rooms/${room.id}/music/queue/${currentId}`);
  assert.equal(res.status, 200);
  assert.ok(res.body.music.version > versionD);
  assert.equal(res.body.music.invite, null);

  // Owner leave transfers to the earliest remaining member.
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/leave`, {});
  assert.equal(res.status, 200);
  assert.equal(res.body.ownerId, 'user-2');
  const roomsAfter = await call(base, TOKENS['user-2'], 'GET', '/rooms');
  assert.equal(roomsAfter.body.rooms[0].ownerId, 'user-2');

  // Expired session deletes push tokens only when no valid session
  // remains for that user.
  const db2 = new DatabaseSync(dbPath);
  db2.prepare('INSERT INTO push_tokens (token, user_id, platform, updated_at) VALUES (?, ?, ?, ?)')
    .run('ExponentPushToken[round16user4]', 'user-4', 'ios', Date.now());
  db2.prepare('INSERT INTO push_tokens (token, user_id, platform, updated_at) VALUES (?, ?, ?, ?)')
    .run('ExponentPushToken[round16user5]', 'user-5', 'ios', Date.now());
  db2.close();
  res = await call(base, TOKENS['user-4'], 'GET', '/rooms');
  assert.equal(res.status, 401);
  res = await call(base, TOKENS['user-5'], 'GET', '/rooms');
  assert.equal(res.status, 401);
  const db3 = new DatabaseSync(dbPath);
  const remaining = db3.prepare('SELECT user_id FROM push_tokens ORDER BY user_id').all().map(row => row.user_id);
  db3.close();
  assert.deepEqual(remaining, ['user-5']);
});
