import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EMAIL_LOGO_URL } from './email-template.mjs';
import { SVG_MAX_BYTES, isSafeSvg } from './room-media-formats.mjs';
import { createRequestDeadline } from './server-round5.mjs';
import { isStaleTempName, sweepStaleTempFiles } from './server-round9.mjs';
import { ROOM_SUMMARY_AGGREGATE_SQL } from './server-round19.mjs';
import {
  UNSUBSCRIBE_IP_RATE_LIMIT, packetSearchHealth, unreadBadgesFor,
  unsubscribePageHtml,
} from './server-round20.mjs';
import { unsubscribeToken } from './report.mjs';
import { FfmpegSemaphore } from './upload-limits.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = { 'user-1': 'round20-token-one', 'user-2': 'round20-token-two' };
const AUTH_SECRET = 'round20-test-secret-that-is-long-enough-123456';

test('svg local names decide for prefixed use script foreignObject and animate', () => {
  const safe = [
    // Legit flat prefixed use, both href spellings.
    '<svg xmlns:s="urn:x" viewBox="0 0 10 10"><defs><path id="leaf" d="M0 0h1v1z"/></defs><s:use href="#leaf"/><s:use xlink:href="#leaf"/></svg>',
    '<s:svg xmlns:s="http://www.w3.org/2000/svg" width="10" height="10"><s:rect width="5" height="5"/></s:svg>',
    '<svg><image href="data:image/png;base64,iVBORw0KGgo="/></svg>',
    '<svg><rect style="fill:url(data:image/png;base64,iVBORw0KGgo=)"/></svg>',
  ];
  for (const svg of safe) assert.equal(isSafeSvg(Buffer.from(svg)), true, svg);
  const unsafe = [
    '<svg><s:script>alert(1)</s:script></svg>',
    '<svg><s:foreignObject><div>x</div></s:foreignObject></svg>',
    '<svg><a><s:animate attributeName="href" values="javascript:alert(1)"/></a></svg>',
    '<svg><s:set s:attributeName="xlink:href" to="javascript:alert(1)"/></svg>',
    '<svg><animate attributeName="a:href" values="javascript:alert(1)"/></svg>',
    // Prefixed use still cannot leave the document or clone in a cycle.
    '<svg><s:use href="other.svg#leaf"/></svg>',
    '<svg><s:use a:href="https://example.com/x.svg#leaf"/></svg>',
    '<svg><g id="a"><s:use href="#b"/></g><g id="b"><s:use href="#a"/></g><s:use href="#a"/></svg>',
    // Prefixed nested canvas and event handler.
    '<svg width="10" height="10"><s:svg width="100000" height="100000"></s:svg></svg>',
    '<svg s:onload="alert(1)"></svg>',
    // Nested data image documents never went through this check.
    '<svg><image href="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+"/></svg>',
    '<svg><image href="data:image/svg+xml,%3Csvg%3E%3Cscript%3Ealert(1)%3C/script%3E%3C/svg%3E"/></svg>',
    '<svg><rect style="fill:url(data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)"/></svg>',
    '<svg><s:image href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="/></svg>',
  ];
  for (const svg of unsafe) assert.equal(isSafeSvg(Buffer.from(svg)), false, svg);
  // A fanout of prefixed use clones is capped like plain use.
  let nested = '<path id="g7" d="M0 0h10v10z"/>';
  for (let level = 6; level >= 0; level -= 1) {
    nested += `<g id="g${level}">${`<s:use href="#g${level + 1}"/>`.repeat(10)}</g>`;
  }
  const bomb = `<svg viewBox="0 0 100 100"><defs>${nested}</defs><s:use href="#g0"/></svg>`;
  assert.equal(isSafeSvg(Buffer.from(bomb)), false);
  assert.equal(SVG_MAX_BYTES, 256 * 1024);
  // Streaming route refuses an SVG past the head it actually read.
  assert.match(serverSource, /detectedImage\?\.mimeType === 'image\/svg\+xml' && received > SVG_MAX_BYTES/);
});

test('room summary large album scan only runs under 50 images', () => {
  // Probe proof: album_id is a generated column that counts reads.
  // The image count and first unread reads never touch album_id,
  // so any probe call is the large album scan running.
  const probeDb = new DatabaseSync(':memory:');
  let probes = 0;
  probeDb.function('probe', { deterministic: true }, kind => { probes += 1; return kind ? 'album-a' : null; });
  probeDb.exec(`
    CREATE TABLE room_messages (
      id TEXT, room_id TEXT, user_id TEXT, kind TEXT, deleted INTEGER,
      album_id TEXT GENERATED ALWAYS AS (probe(kind)) VIRTUAL,
      created_at INTEGER, mentions_json TEXT);
    CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT);
  `);
  const probeInsert = probeDb.prepare(
    'INSERT INTO room_messages (id, room_id, user_id, kind, deleted, created_at, mentions_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (let index = 0; index < 60; index += 1) {
    probeInsert.run(`big-${index}`, 'big-room', 'user-2', 'image', 0, 1000 + index, '[]');
  }
  for (let index = 0; index < 12; index += 1) {
    probeInsert.run(`small-${index}`, 'small-room', 'user-2', 'image', 0, 1000 + index, '[]');
  }
  const probeQuery = roomId => probeDb.prepare(ROOM_SUMMARY_AGGREGATE_SQL)
    .get(roomId, 'user-1', roomId, 'user-1', roomId, 'user-1', 0, 'user-1');
  probes = 0;
  const big = probeQuery('big-room');
  assert.equal(big.image_count, 50);
  assert.equal(big.large_album, 1);
  assert.equal(probes, 0, 'album scan must not run at image_count 50');
  probes = 0;
  const small = probeQuery('small-room');
  assert.equal(small.image_count, 12);
  assert.equal(small.large_album, 1);
  assert.ok(probes > 0, 'album scan runs under 50');
  probeDb.close();

  // Correctness against the old final rule, image_count >= 50 or
  // one album of 10, with hidden and deleted rows in play.
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE room_messages (
      id TEXT, room_id TEXT, user_id TEXT, kind TEXT, deleted INTEGER,
      album_id TEXT, created_at INTEGER, mentions_json TEXT);
    CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT);
  `);
  const insert = db.prepare('INSERT INTO room_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const fill = (roomId, count, albumCount, options = {}) => {
    for (let index = 0; index < count; index += 1) {
      insert.run(`${roomId}-${index}`, roomId, 'user-2', 'image', 0,
        index < albumCount ? 'album-a' : null, 2000 + index, '[]');
    }
    if (options.hidden) {
      for (let index = 0; index < options.hidden; index += 1) {
        db.prepare('INSERT INTO room_message_hidden VALUES (?, ?, ?)')
          .run(roomId, `${roomId}-${index}`, 'user-1');
      }
    }
    if (options.deletedAlbum) {
      for (let index = 0; index < options.deletedAlbum; index += 1) {
        insert.run(`${roomId}-deleted-${index}`, roomId, 'user-2', 'image', 1,
          'album-a', 3000 + index, '[]');
      }
    }
  };
  fill('fifty-no-album', 50, 0);
  fill('fortynine-album', 49, 10);
  fill('fortynine-small-album', 49, 9);
  fill('hidden-to-49', 55, 0, { hidden: 6 });
  fill('deleted-album-only', 12, 0, { deletedAlbum: 12 });
  fill('empty-ish', 3, 3);
  const query = (roomId, seq = 0) => db.prepare(ROOM_SUMMARY_AGGREGATE_SQL)
    .get(roomId, 'user-1', roomId, 'user-1', roomId, 'user-1', seq, 'user-1');
  const cases = [
    ['fifty-no-album', 50, 1],
    ['fortynine-album', 49, 1],
    ['fortynine-small-album', 49, 0],
    ['hidden-to-49', 49, 0],
    ['deleted-album-only', 12, 0],
    ['empty-ish', 3, 0],
    ['no-such-room', 0, 0],
  ];
  for (const [roomId, imageCount, largeAlbum] of cases) {
    const row = query(roomId);
    assert.equal(row.image_count, imageCount, roomId);
    assert.equal(row.large_album, largeAlbum, roomId);
  }
  // No unread still reports the counts, never nulls.
  const none = query('fifty-no-album', 999999);
  assert.equal(none.image_count, 50);
  assert.equal(none.large_album, 1);
  assert.equal(none.first_unread_id, null);
  db.close();
});

test('scanner queue wait ends at the deadline and removes the waiter', async () => {
  const semaphore = new FfmpegSemaphore({ maxActive: 1, maxWaiters: 4, waitTimeoutMs: 5000 });
  const release = await semaphore.acquire();
  const controller = new AbortController();
  const waiting = semaphore.acquire({ signal: controller.signal, waitTimeoutMs: 14000 });
  assert.equal(semaphore.stats().waiting, 1);
  controller.abort();
  await assert.rejects(waiting, error => error.code === 'ffmpeg_busy' && error.status === 503);
  assert.equal(semaphore.stats().waiting, 0, 'aborted waiter leaves the queue');
  release();
  assert.equal(semaphore.stats().active, 0, 'dead waiter never takes the slot');
  const again = await semaphore.acquire();
  again();
  assert.equal(semaphore.stats().active, 0);

  // A short wait budget rejects as busy on its own, waiter removed.
  const timed = new FfmpegSemaphore({ maxActive: 1, maxWaiters: 4, waitTimeoutMs: 5000 });
  const hold = await timed.acquire();
  // No wall clock bound here: under load the timer may fire late,
  // and that is scheduling, not a deadline failure. The proof is
  // the busy rejection itself plus the waiter leaving the queue.
  await assert.rejects(
    timed.acquire({ waitTimeoutMs: 30 }),
    error => error.code === 'ffmpeg_busy',
  );
  assert.equal(timed.stats().waiting, 0);
  hold();
  assert.equal(timed.stats().active, 0);

  // An already expired deadline never starts work, slot free or not.
  const expired = new AbortController();
  expired.abort();
  await assert.rejects(
    timed.acquire({ signal: expired.signal }),
    error => error.code === 'ffmpeg_busy',
  );
  assert.equal(timed.stats().active, 0);
  assert.equal(timed.stats().waiting, 0);

  // Identity keeps 14 seconds and photo 85, and the remaining
  // budget is what the transcode wait and encode receive.
  // Remaining time is bounded by the budget and never negative.
  // No lower bound near the budget: a loaded machine may pause
  // between creating the deadline and reading it, and that pause
  // must not fail this test.
  const identity = createRequestDeadline({ timeoutMs: 14000 });
  assert.ok(identity.remainingMs() <= 14000 && identity.remainingMs() >= 0);
  identity.dispose();
  const photo = createRequestDeadline({ timeoutMs: 85000 });
  assert.ok(photo.remainingMs() <= 85000 && photo.remainingMs() >= 0);
  photo.dispose();
  // Expiry is proven by the abort event itself, however late the
  // timer fires under load, never by sleeping a fixed span and
  // assuming the deadline beat the sleep.
  const short = createRequestDeadline({ timeoutMs: 30 });
  await new Promise(resolve => {
    if (short.signal.aborted) resolve();
    else short.signal.addEventListener('abort', resolve, { once: true });
  });
  assert.equal(short.expired(), true);
  assert.equal(short.remainingMs(), 0);
  short.dispose();

  assert.match(serverSource, /SCANNER_PHOTO_DEADLINE_MS \|\| 85000/);
  assert.match(serverSource, /SCANNER_IDENTITY_DEADLINE_MS \|\| 14000/);
  assert.match(serverSource, /waitTimeoutMs: deadline\?\.remainingMs\(\)/);
  assert.match(serverSource, /signal: deadline\?\.signal/);
  assert.match(serverSource, /remainingMs: deadline \? \(\) => deadline\.remainingMs\(\) : null/);
  // Queue expiry answers scanner_busy, and both scanner routes
  // refund their buckets on scanner_busy.
  assert.match(serverSource, /error\?\.code === 'ffmpeg_busy' \|\| deadline\?\.expired\(\)/);
  assert.ok((serverSource.match(/error\?\.scannerBusy/g) || []).length >= 3);
  assert.match(serverSource, /refundRateBuckets\(identityKeys\)/);
  assert.match(serverSource, /refundScannerBucketsOnce\(\)/);
});

test('batched badge equals unreadBadgeFor rules with flat query count', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE rooms (id TEXT PRIMARY KEY, secret INTEGER);
    CREATE TABLE room_members (
      room_id TEXT, user_id TEXT, muted INTEGER,
      mention_notifications INTEGER, last_read_seq INTEGER);
    CREATE TABLE room_messages (
      id TEXT, room_id TEXT, user_id TEXT, deleted INTEGER, mentions_json TEXT);
    CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT);
  `);
  db.prepare("INSERT INTO rooms VALUES ('normal', 0), ('secret-room', 1), ('cap-room', 0)").run();
  const member = db.prepare('INSERT INTO room_members VALUES (?, ?, ?, ?, ?)');
  member.run('normal', 'alice', 0, 1, 0);
  member.run('secret-room', 'alice', 1, 1, 0);
  member.run('normal', 'bob', 1, 1, 0);
  member.run('secret-room', 'bob', 1, 1, 0);
  member.run('normal', 'carol', 1, 0, 0);
  member.run('cap-room', 'erin', 0, 1, 0);
  member.run('normal', 'frank', 0, 1, 999999);
  const message = db.prepare('INSERT INTO room_messages VALUES (?, ?, ?, ?, ?)');
  message.run('n1', 'normal', 'sender', 0, '[]');
  message.run('n2', 'normal', 'sender', 0, '["bob","carol"]');
  message.run('n3', 'normal', 'sender', 0, '["bob"]');
  message.run('n4', 'normal', 'sender', 1, '["bob"]');
  message.run('n5', 'normal', 'alice', 0, '[]');
  message.run('n6', 'normal', 'sender', 0, '[]');
  message.run('s1', 'secret-room', 'sender', 0, '[]');
  message.run('s2', 'secret-room', 'sender', 1, '[]');
  message.run('s3', 'secret-room', 'sender', 0, '[]');
  for (let index = 0; index < 130; index += 1) {
    message.run(`cap-${index}`, 'cap-room', 'sender', 0, '[]');
  }
  db.prepare("INSERT INTO room_message_hidden VALUES ('normal', 'n6', 'alice')").run();
  db.prepare("INSERT INTO room_message_hidden VALUES ('secret-room', 's3', 'bob')").run();

  // The old per user query, copied as the reference rule.
  const reference = userId => db.prepare(`SELECT COUNT(*) AS count FROM (
      SELECT 1 FROM room_messages
      JOIN room_members ON room_members.room_id = room_messages.room_id AND room_members.user_id = ?
      JOIN rooms ON rooms.id = room_messages.room_id
      WHERE room_messages.user_id != ? AND room_messages.deleted = 0 AND room_messages.rowid > room_members.last_read_seq
        AND (COALESCE(rooms.secret, 0) = 1 OR room_members.muted = 0 OR (room_members.mention_notifications != 0 AND room_messages.mentions_json LIKE ?))
        AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
      LIMIT 100)`)
    .get(userId, userId, `%"${userId}"%`, userId).count;

  const ids = ['alice', 'bob', 'carol', 'erin', 'frank'];
  const badges = unreadBadgesFor(db, ids);
  // Secret counts even when muted. Muted normal counts mentions
  // only, and only with mention notifications on. Cap is 100.
  assert.equal(badges.get('alice'), 5);
  assert.equal(badges.get('bob'), 3);
  assert.equal(badges.get('carol'), 0);
  assert.equal(badges.get('erin'), 100);
  assert.equal(badges.get('frank'), 0);
  for (const userId of ids) {
    assert.equal(badges.get(userId), Math.min(100, reference(userId)), userId);
  }

  // Query count stays flat inside a recipient group of 100.
  const counting = () => {
    let queries = 0;
    return {
      db: {
        prepare(sql) {
          queries += 1;
          return db.prepare(sql);
        },
      },
      count: () => queries,
    };
  };
  for (const [recipients, expectedQueries] of [[2, 1], [50, 1], [100, 1], [101, 2], [250, 3]]) {
    const counter = counting();
    const many = Array.from({ length: recipients }, (_, index) => `user-${index}`);
    const result = unreadBadgesFor(counter.db, many);
    assert.equal(result.size, recipients);
    assert.equal(counter.count(), expectedQueries, `${recipients} recipients`);
  }
  const empty = counting();
  assert.equal(unreadBadgesFor(empty.db, []).size, 0);
  assert.equal(empty.count(), 0);
  // Duplicates collapse to one recipient.
  assert.equal(unreadBadgesFor(db, ['alice', 'alice']).get('alice'), 5);
  db.close();

  // All three fanout sites use the batched read.
  assert.equal((serverSource.match(/unreadBadgesFor\(db,/g) || []).length, 3);
});

test('stale sweep removes old scanner temp files and keeps fresh ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round20-stale-'));
  const uuid = crypto.randomUUID();
  const oldInput = path.join(dir, `.scanner-${uuid}.jpg`);
  const oldOutput = path.join(dir, `.scanner-${crypto.randomUUID()}.webp`);
  const fresh = path.join(dir, `.scanner-${crypto.randomUUID()}.jpg`);
  const real = path.join(dir, 'photo.jpg');
  const notScanner = path.join(dir, '.scanner-notes.jpg');
  for (const file of [oldInput, oldOutput, fresh, real, notScanner]) {
    fs.writeFileSync(file, 'x');
  }
  const at = Date.now();
  for (const file of [oldInput, oldOutput, real, notScanner]) {
    fs.utimesSync(file, new Date(at - 25 * 3600000), new Date(at - 25 * 3600000));
  }
  assert.equal(isStaleTempName(`.scanner-${uuid}.webp`), true);
  assert.equal(sweepStaleTempFiles(dir, { now: at }), 2);
  assert.equal(fs.existsSync(oldInput), false);
  assert.equal(fs.existsSync(oldOutput), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(real), true);
  assert.equal(fs.existsSync(notScanner), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('packet health chain comes from actual keys', () => {
  const models = {
    pollinationsModel: 'openai/gpt-6-luna',
    aiGatewayModel: 'alibaba/qwen3.7-flash',
    geminiModel: 'gemini-3.5-flash-lite',
  };
  // No keys at all: Open Food Facts still searches, no model named.
  assert.deepEqual(packetSearchHealth({ ...models }), {
    configured: true,
    model: null,
    models: [],
    sources: ['open_food_facts'],
    chain: ['open_food_facts'],
  });
  // Pollinations plus Exa keeps the round 19 chain shape.
  const lunaExa = packetSearchHealth({ ...models, pollinationsKey: 'k', exaKey: 'k' });
  assert.deepEqual(lunaExa.chain, ['openai/gpt-6-luna', 'exa_search', 'open_food_facts']);
  assert.equal(lunaExa.configured, true);
  // Google without Exa is still packet search.
  const google = packetSearchHealth({
    ...models, geminiKey: 'k', googleSearchKey: 'k', googleSearchCx: 'cx',
  });
  assert.equal(google.configured, true);
  assert.deepEqual(google.sources, ['google_programmable_search', 'open_food_facts']);
  assert.deepEqual(google.models, ['gemini-3.5-flash-lite']);
  assert.equal(google.model, 'gemini-3.5-flash-lite');
  // Google key without cx, and Exa with no extraction model, do
  // not list a source that cannot run.
  assert.deepEqual(
    packetSearchHealth({ ...models, geminiKey: 'k', googleSearchKey: 'k' }).sources,
    ['open_food_facts'],
  );
  assert.deepEqual(
    packetSearchHealth({ ...models, exaKey: 'k' }).sources,
    ['open_food_facts'],
  );
  // Every key: models and sources in search order.
  const all = packetSearchHealth({
    ...models,
    pollinationsKey: 'k', aiGatewayKey: 'k', geminiKey: 'k',
    exaKey: 'k', googleSearchKey: 'k', googleSearchCx: 'cx',
  });
  assert.deepEqual(all.models, [
    'openai/gpt-6-luna', 'alibaba/qwen3.7-flash', 'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(all.chain, [
    'openai/gpt-6-luna', 'exa_search', 'google_programmable_search', 'open_food_facts',
  ]);
  assert.match(serverSource, /scannerFrontPacketSearch: packetHealth\.configured/);
  assert.match(serverSource, /scannerPacketSearchChain: packetHealth\.chain/);
});

test('unsubscribe page carries the email logo and app name', () => {
  const html = unsubscribePageHtml({
    title: 'Turn off weekly report emails?',
    message: 'Nothing has changed yet.',
    action: '?u=user-1&t=abc',
  });
  assert.ok(html.includes(`src="${EMAIL_LOGO_URL}"`));
  assert.ok(EMAIL_LOGO_URL.endsWith('/email-logo.png'));
  assert.match(html, /Oakawol Calorie Tracker/);
  assert.ok(html.includes('action="?u=user-1&t=abc"'));
  const escaped = unsubscribePageHtml({ title: '<b>x</b>', message: '<script>y</script>' });
  assert.equal(escaped.includes('<b>x</b>'), false);
  assert.equal(escaped.includes('<script>y</script>'), false);
  assert.ok(UNSUBSCRIBE_IP_RATE_LIMIT >= 2, 'a GET plus a POST must fit');
  assert.match(serverSource, /memoryRateLimit\(`unsubscribe-ip:\$\{ip\}`/);
});

async function startServer(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round20-'));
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
      AUTH_SECRET,
      GEMINI_API_KEY: '',
      COHERE_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      POLLINATIONS_API_KEY: '',
      EXA_API_KEY: '',
      GOOGLE_SEARCH_API_KEY: '',
      GOOGLE_SEARCH_CX: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      HEALTH_ADMIN_EMAILS: 'user-1@example.com',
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
      if (res.ok) return { base, dbPath, dir };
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

test('round20 health unsubscribe rate limit and streaming svg cap', async t => {
  const { base } = await startServer(t);

  // No provider keys: packet search is Open Food Facts only, the
  // boolean is still true, and no model is named.
  const health = await call(base, TOKENS['user-1'], 'GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.scannerFrontPacketSearch, true);
  assert.deepEqual(health.body.scannerPacketSearchChain, ['open_food_facts']);
  assert.deepEqual(health.body.scannerPacketSearchSources, ['open_food_facts']);
  assert.deepEqual(health.body.scannerPacketSearchModels, []);
  assert.equal(health.body.scannerPacketSearchModel, null);

  // Streaming SVG over 256 KiB with a safe head and a script past
  // the head cut is refused. A small legit prefixed use SVG passes.
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', {
    name: 'Round20 room', displayName: 'One',
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const room = created.body.room;
  const bigSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!--${'x'.repeat(300 * 1024)}--><rect width="10" height="10"/></svg><script>alert(1)</script>`;
  assert.ok(Buffer.byteLength(bigSvg) > SVG_MAX_BYTES);
  const bigUpload = await fetch(
    `${base}/rooms/${room.id}/messages/image?name=big.svg`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKENS['user-1']}`, 'Content-Type': 'image/svg+xml' },
      body: bigSvg,
    },
  );
  assert.equal(bigUpload.status, 400);
  const bigBody = await bigUpload.json();
  assert.match(bigBody.error, /256 KB/);

  const smallSvg = '<svg xmlns:s="urn:x" viewBox="0 0 10 10"><defs><path id="leaf" d="M0 0h10v10z"/></defs><s:use href="#leaf"/></svg>';
  const smallUpload = await fetch(
    `${base}/rooms/${room.id}/messages/image?name=small.svg`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKENS['user-1']}`, 'Content-Type': 'image/svg+xml' },
      body: smallSvg,
    },
  );
  assert.equal(smallUpload.status, 201, await smallUpload.clone().text().catch(() => ''));

  // Valid unsubscribe GET shows logo and app name, POST works.
  const token = unsubscribeToken(AUTH_SECRET, 'user-1', 0);
  const page = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`);
  assert.equal(page.status, 200);
  const pageHtml = await page.text();
  assert.ok(pageHtml.includes(`src="${EMAIL_LOGO_URL}"`), pageHtml);
  assert.match(pageHtml, /Oakawol Calorie Tracker/);
  assert.ok(pageHtml.includes(`action="?u=user-1&t=${token}"`), pageHtml);
  const posted = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, {
    method: 'POST',
  });
  assert.equal(posted.status, 200);
  const postedHtml = await posted.text();
  assert.match(postedHtml, /Weekly report emails off/);
  assert.ok(postedHtml.includes(`src="${EMAIL_LOGO_URL}"`));

  // Per IP cap: hammering invalid links ends in a branded 429.
  let limitedAt = 0;
  for (let attempt = 1; attempt <= UNSUBSCRIBE_IP_RATE_LIMIT + 10; attempt += 1) {
    const res = await fetch(`${base}/reports/unsubscribe?u=user-1&t=invalid`);
    const html = await res.text();
    if (res.status === 429) {
      limitedAt = attempt;
      assert.match(html, /Oakawol Calorie Tracker/);
      assert.ok(html.includes(`src="${EMAIL_LOGO_URL}"`));
      break;
    }
    assert.equal(res.status, 400);
  }
  assert.ok(limitedAt > 0, 'rate limit never fired');
  assert.ok(limitedAt <= UNSUBSCRIBE_IP_RATE_LIMIT, `limited at ${limitedAt}`);
});
