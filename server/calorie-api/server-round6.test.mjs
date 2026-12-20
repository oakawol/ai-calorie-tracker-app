import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { abandonChatGameForUser, createChatGame } from './chat-games.mjs';
import { roomDocumentPreviewFromBuffer, roomMediaFormatForMime } from './room-media-formats.mjs';
import {
  BoundedCache, BoundedSerialQueue, ROOM_VOICE_NOTE_MAX_DURATION_MS,
  audioDurationLimitMs, nextMusicHostId, videoUploadAdmission,
} from './server-round6.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKENS = ['round6-token-one', 'round6-token-two', 'round6-token-three'];
const headersFor = index => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${TOKENS[index]}`,
});

async function startServer(t, seed = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-round6-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    const id = `user-${index + 1}`;
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(id, `${id}@example.com`, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(crypto.createHash('sha256').update(token).digest('hex'), id, Date.now() + 86400000, Date.now());
  });
  if (seed) seed(db, dir);
  db.close();
  const port = 24000 + Math.floor(Math.random() * 16000);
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
      AUTH_SECRET: 'round6-test-secret-with-enough-length-123456',
      GEMINI_API_KEY: '',
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      EXA_API_KEY: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
      VOICE_NOISE_REDUCTION: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => setTimeout(resolve, 300));
      try { child.kill('SIGKILL'); } catch {}
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dir, dbPath };
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start ${stderr}`);
}

async function waitFor(check, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await check();
    if (last) return last;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  return last;
}

async function makeRoom(base) {
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headersFor(0),
    body: JSON.stringify({ name: 'Round six room', displayName: 'One' }),
  })).json();
  const room = created.room;
  for (const [index, name] of [[1, 'Two'], [2, 'Three']]) {
    const joined = await fetch(`${base}/rooms/join`, {
      method: 'POST', headers: headersFor(index),
      body: JSON.stringify({ code: room.inviteCode, displayName: name }),
    });
    assert.equal(joined.status, 200);
  }
  return room;
}

function seedRoomTables(db) {
  db.exec(`
    CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT UNIQUE NOT NULL, owner_id TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE room_members (room_id TEXT NOT NULL, user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar_id TEXT, joined_at INTEGER NOT NULL, last_read_at INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, user_id));
    CREATE TABLE room_messages (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, user_id TEXT NOT NULL, sender_name TEXT NOT NULL, sender_avatar TEXT, kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', reply_to TEXT, mime_type TEXT, bytes INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, edited_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0, media_status TEXT NOT NULL DEFAULT 'ready', media_name TEXT, media_original_mime TEXT, media_original_bytes INTEGER, media_voice_note INTEGER NOT NULL DEFAULT 0, link_preview_json TEXT, link_preview_url_hash TEXT, waveform_json TEXT);
    CREATE TABLE link_preview_cache (url_hash TEXT PRIMARY KEY, url TEXT NOT NULL, preview_json TEXT NOT NULL, image_file TEXT, favicon_file TEXT, fetched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  `);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipBuffer(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(text);
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    locals.push(local, nameBuffer, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + compressed.length;
  }
  const centralSize = centrals.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

test('video admission shares user global reserved and disk limits', () => {
  assert.equal(videoUploadAdmission({ activeForUser: 3, totalBytes: 10 }).status, 429);
  assert.equal(videoUploadAdmission({ activeGlobal: 20, totalBytes: 10 }).status, 503);
  assert.equal(videoUploadAdmission({
    reservedBytes: 20 * 1024 * 1024 * 1024, totalBytes: 10,
  }).status, 507);
  assert.equal(videoUploadAdmission({ totalBytes: 1000, availableBytes: 1000 }).status, 507);
  assert.equal(videoUploadAdmission({ totalBytes: 1000, availableBytes: 1024 * 1024 * 1024 }), null);
});

test('voice clean queue drops full and old work for original fallback', async () => {
  let now = 1000;
  const queue = new BoundedSerialQueue({ maxWaiting: 1, maxWaitMs: 100, now: () => now });
  let release;
  const first = queue.run(() => new Promise(resolve => { release = () => resolve('clean'); }));
  const second = queue.run(async () => 'second');
  assert.equal(await queue.run(async () => 'third'), null);
  now += 101;
  release();
  assert.equal(await first, 'clean');
  assert.equal(await second, null);
  assert.deepEqual(queue.stats(), {
    active: 0, waiting: 0, maxWaiting: 1, droppedFull: 1, droppedOld: 1,
  });
});

test('document cache and host choice and voice limit stay bounded and clear', () => {
  const cache = new BoundedCache({ maxEntries: 2, maxWeight: 10, weightOf: value => value.length });
  cache.set('a', '12345');
  cache.set('b', '12345');
  assert.equal(cache.get('a'), '12345');
  cache.set('c', '12345');
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.stats().entries, 2);
  assert.equal(nextMusicHostId(['user-2', 'user-3'], 'user-1'), 'user-2');
  assert.equal(nextMusicHostId(['user-2', 'user-3'], 'user-3'), 'user-3');
  assert.equal(nextMusicHostId([], 'user-1'), null);
  assert.equal(audioDurationLimitMs({ voiceNote: true, audioMaxMs: 1800000 }), ROOM_VOICE_NOTE_MAX_DURATION_MS);
  assert.equal(audioDurationLimitMs({ voiceNote: false, audioMaxMs: 1800000 }), 1800000);
});

test('game exit cancels invites abandons active play and clears rematch', () => {
  const invited = createChatGame({ gameType: 'dice', hostId: 'user-1', hostName: 'One', at: 1000 });
  assert.equal(abandonChatGameForUser(invited, 'user-1', 2000, ['user-2']).status, 'declined');
  const declined = abandonChatGameForUser(invited, 'user-2', 2000, ['user-2', 'user-3']);
  assert.equal(declined.status, 'invited');
  assert.deepEqual(declined.declinedBy, ['user-2']);
  const active = { ...invited, status: 'active', guestId: 'user-2', guestName: 'Two' };
  const abandoned = abandonChatGameForUser(active, 'user-2', 3000, ['user-1']);
  assert.equal(abandoned.status, 'abandoned');
  assert.equal(abandoned.winner, null);
  const finished = { ...active, status: 'finished', rematchRequestedBy: 'host' };
  assert.equal(abandonChatGameForUser(finished, 'user-2', 4000, ['user-1']).rematchRequestedBy, null);
});

test('document preview stops at time and decompressed budgets', () => {
  const buffer = zipBuffer([
    ['[Content_Types].xml', '<Types/>'],
    ['word/document.xml', `<w:document><w:p><w:t>${'Protein '.repeat(500)}</w:t></w:p></w:document>`],
  ]);
  const format = roomMediaFormatForMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const normal = roomDocumentPreviewFromBuffer(buffer, format, 'plan.docx');
  assert.match(normal.text, /Protein/);
  const noTime = roomDocumentPreviewFromBuffer(buffer, format, 'plan.docx', { timeBudgetMs: 0 });
  assert.equal(noTime.text, '');
  assert.equal(noTime.truncated, true);
  assert.match(noTime.warnings.join(' '), /safe time or size limit/);
  const noBytes = roomDocumentPreviewFromBuffer(buffer, format, 'plan.docx', { decompressedMaxBytes: 10 });
  assert.equal(noBytes.truncated, true);
  const pdf = Buffer.from(`%PDF-1.7\n1 0 obj\nstream\n${'x'.repeat(1000)}\nendstream\nendobj`);
  const pdfPreview = roomDocumentPreviewFromBuffer(
    pdf, roomMediaFormatForMime('application/pdf'), 'plan.pdf', { timeBudgetMs: 0 },
  );
  assert.equal(pdfPreview.truncated, true);
});

test('startup requeues processing video and voice with source and fails missing source', async t => {
  const roomId = crypto.randomUUID();
  const videoId = crypto.randomUUID();
  const voiceId = crypto.randomUUID();
  const missingId = crypto.randomUUID();
  const { base, dir } = await startServer(t, (db, seedDir) => {
    seedRoomTables(db);
    const at = Date.now();
    db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(roomId, 'Recovery', 'RECOVER1', 'user-1', at);
    db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)')
      .run(roomId, 'user-1', 'One', at);
    const mediaDir = path.join(seedDir, 'chat-media');
    fs.mkdirSync(mediaDir, { recursive: true });
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
      path.join(mediaDir, `${videoId}.original.mp4`),
    ], { timeout: 30000 });
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1',
      '-c:a', 'aac', path.join(mediaDir, `${voiceId}.original.m4a`),
    ], { timeout: 30000 });
    const insert = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, mime_type, bytes, duration_ms, created_at, media_status, media_original_mime, media_original_bytes, media_voice_note)
      VALUES (?, ?, 'user-1', 'One', ?, '', ?, 0, 1000, ?, 'processing', ?, ?, ?)`);
    insert.run(videoId, roomId, 'video', 'video/mp4', at, 'video/mp4', 1000, 0);
    insert.run(voiceId, roomId, 'voice', 'audio/mp4', at + 1, 'audio/mp4', 1000, 1);
    insert.run(missingId, roomId, 'voice', 'audio/mp4', at + 2, 'audio/mp4', 1000, 1);
  });
  const settled = await waitFor(async () => {
    const body = await (await fetch(`${base}/rooms/${roomId}/messages`, { headers: headersFor(0) })).json();
    const byId = new Map((body.messages || []).map(message => [message.id, message]));
    return byId.get(videoId)?.mediaStatus === 'ready'
      && byId.get(voiceId)?.mediaStatus === 'ready'
      && byId.get(missingId)?.mediaStatus === 'failed' ? byId : null;
  });
  assert.ok(settled, 'processing media should settle after startup');
  assert.ok(fs.existsSync(path.join(dir, 'chat-media', `${videoId}.preview.mp4`)));
  assert.ok(fs.existsSync(path.join(dir, 'chat-media', `${voiceId}.preview.m4a`)));
});

test('leave and delete transfer music host clean games and broadcast cleanup', async t => {
  const { base, dbPath } = await startServer(t);
  const room = await makeRoom(base);
  const events = [];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
  t.after(() => { try { ws.close(); } catch {} });
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => events.push(JSON.parse(event.data));
  ws.send(JSON.stringify({ type: 'auth', token: TOKENS[1] }));
  await new Promise(resolve => setTimeout(resolve, 250));

  const requested = await fetch(`${base}/rooms/${room.id}/music/request`, {
    method: 'POST', headers: headersFor(0),
    body: JSON.stringify({
      input: 'https://www.jiosaavn.com/song/test-track/saavn1',
      song: {
        songId: 'saavn1', title: 'Test Track', authorName: 'Oakawol',
        thumbnailUrl: 'https://c.saavncdn.com/test1.jpg',
        streamUrl: 'https://aac.saavncdn.com/test1.mp4', durationMs: 180000,
      },
    }),
  });
  assert.equal(requested.status, 201);
  const gameBody = await (await fetch(`${base}/rooms/${room.id}/games`, {
    method: 'POST', headers: headersFor(0),
    body: JSON.stringify({ gameType: 'tic-tac-toe', clientMessageId: 'round6game1' }),
  })).json();
  const gameId = gameBody.message.id;
  const accepted = await fetch(`${base}/rooms/${room.id}/messages/${gameId}/game`, {
    method: 'POST', headers: headersFor(1),
    body: JSON.stringify({ type: 'accept', expectedVersion: 1 }),
  });
  assert.equal(accepted.status, 200);

  const left = await fetch(`${base}/rooms/${room.id}/leave`, { method: 'POST', headers: headersFor(0) });
  assert.equal(left.status, 200);
  const musicAfterLeave = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: headersFor(1) })).json();
  assert.equal(musicAfterLeave.music.hostUserId, 'user-2');
  assert.equal(musicAfterLeave.music.invite, null);
  const messagesAfterLeave = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: headersFor(1) })).json();
  assert.equal(messagesAfterLeave.messages.find(message => message.id === gameId).game.status, 'abandoned');
  await waitFor(async () => events.some(event => event.type === 'music' && event.music.hostUserId === 'user-2')
    && events.some(event => event.type === 'message_update' && event.message?.id === gameId
      && event.message.game?.status === 'abandoned') ? true : null, 3000);

  const reset = await fetch(`${base}/rooms/${room.id}/music/reset`, { method: 'POST', headers: headersFor(1) });
  assert.equal(reset.status, 200);
  const noHostControl = await fetch(`${base}/rooms/${room.id}/music/control`, {
    method: 'POST', headers: headersFor(2), body: JSON.stringify({ type: 'play' }),
  });
  assert.equal(noHostControl.status, 200);
  assert.equal((await noHostControl.json()).music.hostUserId, 'user-3');

  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE room_music_state SET host_user_id = ? WHERE room_id = ?').run('user-1', room.id);
  db.close();
  const repaired = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: headersFor(1) })).json();
  assert.equal(repaired.music.hostUserId, 'user-2');
  assert.equal(repaired.music.hostName, 'Two');

  const secondGame = await (await fetch(`${base}/rooms/${room.id}/games`, {
    method: 'POST', headers: headersFor(1),
    body: JSON.stringify({ gameType: 'dice', clientMessageId: 'round6game2' }),
  })).json();
  const secondGameId = secondGame.message.id;
  await fetch(`${base}/rooms/${room.id}/messages/${secondGameId}/game`, {
    method: 'POST', headers: headersFor(2),
    body: JSON.stringify({ type: 'accept', expectedVersion: 1 }),
  });
  const textBody = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: headersFor(2),
    body: JSON.stringify({ kind: 'text', text: 'delete me', clientMessageId: 'round6text1' }),
  })).json();
  const deleted = await fetch(`${base}/account`, { method: 'DELETE', headers: headersFor(2) });
  assert.equal(deleted.status, 200);
  const musicAfterDelete = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: headersFor(1) })).json();
  assert.equal(musicAfterDelete.music.hostUserId, 'user-2');
  const messagesAfterDelete = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: headersFor(1) })).json();
  assert.equal(messagesAfterDelete.messages.find(message => message.id === secondGameId).game.status, 'abandoned');
  assert.equal(messagesAfterDelete.messages.some(message => message.id === textBody.message.id), false);
  await waitFor(async () => events.some(event => event.type === 'message_cleanup'
    && event.messageIds?.includes(textBody.message.id)) ? true : null, 3000);
});

test('direct video upload uses resumable admission counts', async t => {
  const { base } = await startServer(t);
  const room = await makeRoom(base);
  for (let index = 0; index < 3; index += 1) {
    const session = await fetch(`${base}/rooms/${room.id}/messages/video-uploads`, {
      method: 'POST', headers: headersFor(0),
      body: JSON.stringify({
        clientMessageId: `round6video${index}`,
        totalBytes: 1024 * 1024,
        durationMs: 1000,
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
      }),
    });
    assert.equal(session.status, 201);
  }
  const direct = await fetch(`${base}/rooms/${room.id}/messages/video?name=clip.mp4`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKENS[0]}`, 'Content-Type': 'video/mp4' },
    body: Buffer.alloc(2048),
  });
  assert.equal(direct.status, 429);
  assert.match((await direct.json()).error, /Three videos/);
});

test('link recovery batches past one hundred and lazy fetch requeues stale loading', async t => {
  const roomId = crypto.randomUUID();
  const total = 205;
  const { base, dbPath } = await startServer(t, db => {
    seedRoomTables(db);
    const at = Date.now() - 10 * 60 * 1000;
    db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(roomId, 'Links', 'LINKROUND6', 'user-1', at);
    db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)')
      .run(roomId, 'user-1', 'One', at);
    const insertMessage = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, created_at, media_status, link_preview_json, link_preview_url_hash)
      VALUES (?, ?, 'user-1', 'One', 'text', ?, ?, 'ready', ?, ?)`);
    const insertCache = db.prepare(`INSERT INTO link_preview_cache
      (url_hash, url, preview_json, image_file, favicon_file, fetched_at, expires_at)
      VALUES (?, ?, ?, NULL, NULL, ?, ?)`);
    for (let index = 0; index < total; index += 1) {
      const url = `https://example.com/round6/${index}`;
      const hash = crypto.createHash('sha256').update(url).digest('hex');
      const loading = JSON.stringify({ status: 'loading', url, host: 'example.com' });
      const ready = JSON.stringify({ status: 'ready', url, host: 'example.com', title: `Link ${index}` });
      insertMessage.run(crypto.randomUUID(), roomId, url, at + index, loading, hash);
      insertCache.run(hash, url, ready, at, at + 86400000);
    }
  });
  const settled = await waitFor(async () => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const count = db.prepare("SELECT COUNT(*) AS count FROM room_messages WHERE link_preview_json LIKE '%\"status\":\"loading\"%'").get().count;
    db.close();
    return count === 0 ? true : null;
  }, 30000);
  assert.equal(settled, true);
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.linkPreview.maxQueued, 200);

  const lazyUrl = 'https://example.com/round6/lazy';
  const lazyHash = crypto.createHash('sha256').update(lazyUrl).digest('hex');
  const lazyId = crypto.randomUUID();
  const db = new DatabaseSync(dbPath);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, created_at, media_status, link_preview_json, link_preview_url_hash)
    VALUES (?, ?, 'user-1', 'One', 'text', ?, ?, 'ready', ?, ?)`)
    .run(lazyId, roomId, lazyUrl, Date.now() - 10 * 60 * 1000,
      JSON.stringify({ status: 'loading', url: lazyUrl, host: 'example.com' }), lazyHash);
  db.prepare(`INSERT INTO link_preview_cache
    (url_hash, url, preview_json, image_file, favicon_file, fetched_at, expires_at)
    VALUES (?, ?, ?, NULL, NULL, ?, ?)`)
    .run(lazyHash, lazyUrl,
      JSON.stringify({ status: 'ready', url: lazyUrl, host: 'example.com', title: 'Lazy link' }),
      Date.now(), Date.now() + 86400000);
  db.close();
  await fetch(`${base}/rooms/${roomId}/messages?limit=5`, { headers: headersFor(0) });
  const lazySettled = await waitFor(async () => {
    const body = await (await fetch(`${base}/rooms/${roomId}/messages?limit=5`, { headers: headersFor(0) })).json();
    return body.messages?.find(message => message.id === lazyId)?.linkPreview?.status === 'ready' ? true : null;
  }, 10000);
  assert.equal(lazySettled, true);
});

test('voice note probe enforces five minute limit and document preview caches', async t => {
  const { base } = await startServer(t);
  const room = await makeRoom(base);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round6-voice-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const voicePath = path.join(dir, 'long.wav');
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=361:sample_rate=8000',
    '-ac', '1', '-c:a', 'pcm_s16le', voicePath,
  ], { timeout: 60000 });
  const voice = await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: headersFor(0),
    body: JSON.stringify({
      kind: 'voice',
      dataBase64: fs.readFileSync(voicePath).toString('base64'),
      mimeType: 'audio/wav',
      fileName: 'long.wav',
      durationMs: 1000,
      clientMessageId: 'round6voice1',
    }),
  });
  assert.equal(voice.status, 400);
  assert.match((await voice.json()).error, /over 5 minutes/);

  const document = await fetch(`${base}/rooms/${room.id}/messages/document?name=plan.txt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKENS[0]}`, 'Content-Type': 'text/plain' },
    body: 'Protein plan\nDrink water\n',
  });
  assert.equal(document.status, 201);
  const message = (await document.json()).message;
  const first = await (await fetch(`${base}/rooms/${room.id}/messages/${message.id}/preview`, {
    headers: headersFor(0),
  })).json();
  assert.match(first.preview.text, /Protein plan/);
  const second = await (await fetch(`${base}/rooms/${room.id}/messages/${message.id}/preview`, {
    headers: headersFor(0),
  })).json();
  assert.deepEqual(second.preview, first.preview);
  let health = await (await fetch(`${base}/health`)).json();
  for (let attempt = 0; attempt < 48 && health.documentPreviewCache.entries < 1; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 250));
    health = await (await fetch(`${base}/health`)).json();
  }
  assert.ok(health.documentPreviewCache.entries >= 1);
  assert.equal(health.voiceCleanQueue.maxWaiting, 12);
});
