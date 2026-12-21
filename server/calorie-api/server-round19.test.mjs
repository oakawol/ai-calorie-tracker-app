import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  ROOM_SUMMARY_AGGREGATE_SQL, SCANNER_IMAGE_COPY, SECRET_UNREAD_SQL,
  dedupedMessageBody, deliverableIosUserIds, groupRowsByUser,
  prepareScannerImageCopies, scannerImageCopyArgs, svgUseExpansionSafe,
  unsubscribeFormAction, webpDimensions,
} from './server-round19.mjs';
import { isSafeSvg } from './room-media-formats.mjs';
import { APP_LOGO_PDF } from './app-logo.mjs';
import { makeReportPdf, unsubscribeToken, buildWeeklyReport } from './report.mjs';
import { packetSearchPrompt } from './packet-search.mjs';
import { apnsPayload, fcmPayload, sendPushMessages } from './push.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const reportSource = fs.readFileSync(path.join(here, 'report.mjs'), 'utf8');
const pushSource = fs.readFileSync(path.join(here, 'push.mjs'), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = { 'user-1': 'round19-token-one', 'user-2': 'round19-token-two' };
const AUTH_SECRET = 'round19-test-secret-with-enough-length-123';

test('svg use expansion cap allows flat use and rejects nested fanout', () => {
  const flat = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><path id="leaf" d="M0 0h10v10z"/></defs>${'<use href="#leaf"/>'.repeat(50)}</svg>`;
  assert.equal(isSafeSvg(Buffer.from(flat)), true);
  assert.equal(svgUseExpansionSafe(flat), true);
  // A missing target renders nothing and stays allowed.
  assert.equal(isSafeSvg(Buffer.from('<svg><use href="#shape"/></svg>')), true);
  // Depth 7, fanout 10: ten million expanded nodes from kilobytes.
  let nested = '<path id="g7" d="M0 0h10v10z"/>';
  for (let level = 6; level >= 0; level -= 1) {
    nested += `<g id="g${level}">${`<use href="#g${level + 1}"/>`.repeat(10)}</g>`;
  }
  const bomb = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${nested}</defs><use href="#g0"/></svg>`;
  assert.ok(Buffer.byteLength(bomb) < 4096);
  assert.equal(svgUseExpansionSafe(bomb), false);
  assert.equal(isSafeSvg(Buffer.from(bomb)), false);
  // Cycles and references that leave the document are refused.
  assert.equal(isSafeSvg(Buffer.from('<svg><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g><use href="#a"/></svg>')), false);
  assert.equal(isSafeSvg(Buffer.from('<svg><use href="other.svg#leaf"/></svg>')), false);
  assert.equal(isSafeSvg(Buffer.from('<svg><use xlink:href="#leaf"/><path id="leaf" d="M0 0h1v1z"/></svg>')), true);
});

test('weekly unsubscribe form action is relative query only', () => {
  assert.equal(unsubscribeFormAction('user 1', 'a+b'), '?u=user%201&t=a%2Bb');
  assert.match(serverSource, /const action = unsubscribeFormAction\(uid, token\);/);
  assert.doesNotMatch(serverSource, /const action = `\/reports\/unsubscribe/);
});

test('deduped hidden message returns no full content', () => {
  const hidden = dedupedMessageBody('room-1', { id: 'msg-1', text: 'secret text' }, true, null);
  assert.deepEqual(hidden, {
    message: { id: 'msg-1', roomId: 'room-1', hidden: true },
    deduped: true,
    hidden: true,
  });
  assert.equal(JSON.stringify(hidden).includes('secret text'), false);
  const visible = dedupedMessageBody('room-1', { id: 'msg-1' }, false, { id: 'msg-1', text: 'hello' });
  assert.equal(visible.message.text, 'hello');
  // Every dedupe return goes through the viewer aware helper.
  assert.ok((serverSource.match(/existingMessageBody\(/g) || []).length >= 14);
  assert.doesNotMatch(serverSource, /serializeRoomMessage\(existing, roomMembers\((?:roomId|targetRoomId)\)(?:, user\.id)?\), deduped: true/);
  // Broadcasts skip members who hid the message itself, game too.
  assert.match(serverSource, /hiddenSelfViewers\.has\(member\.user_id\)/);
  assert.ok((serverSource.match(/hiddenSelfViewers/g) || []).length >= 4);
});

function unfilterPngRows(raw, width, height) {
  const stride = width * 3;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const current = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 3 ? current[x - 3] : 0;
      const up = prev[x];
      const upLeft = x >= 3 ? prev[x - 3] : 0;
      let value = row[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      current[x] = value & 0xff;
    }
  }
  return out;
}

test('pdf embeds the current app logo derivative as an image xobject', () => {
  // The derivative came only from the existing app icon.
  const icon = fs.readFileSync(path.join(repoRoot, 'assets', 'icon.png'));
  assert.equal(sha(icon), APP_LOGO_PDF.sourceSha256);
  assert.equal(APP_LOGO_PDF.source, 'assets/icon.png');
  assert.equal(APP_LOGO_PDF.width, 256);
  assert.equal(APP_LOGO_PDF.height, 256);
  const idat = Buffer.from(APP_LOGO_PDF.idatBase64, 'base64');
  assert.equal(sha(idat), APP_LOGO_PDF.idatSha256);
  // Exact Lanczos derivative pixels, not a redrawn mark.
  const rgb = unfilterPngRows(zlib.inflateSync(idat), 256, 256);
  const pixel = (x, y) => [...rgb.subarray((y * 256 + x) * 3, (y * 256 + x) * 3 + 3)];
  assert.deepEqual(pixel(0, 0), [37, 31, 18]);
  assert.deepEqual(pixel(128, 128), [236, 68, 50]);

  const report = buildWeeklyReport(
    { profile: { name: 'Test' }, days: {} },
    { start: '2026-12-07', end: '2026-12-13' },
  );
  const pdf = makeReportPdf(report);
  const text = pdf.toString('latin1');
  assert.match(text, /\/Subtype \/Image \/Width 256 \/Height 256/);
  assert.match(text, /\/XObject << \/Logo \d+ 0 R >>/);
  // Header on six pages plus summary and next week positions.
  assert.equal((text.match(/\/Logo Do/g) || []).length, 8);
  // The exact derivative bytes ride inside the PDF.
  assert.ok(pdf.includes(idat));
  // No vector apple logo mark remains anywhere in the report.
  assert.doesNotMatch(reportSource, /\.apple\(/);
  assert.equal((reportSource.match(/p\.logo\(/g) || []).length, 3);
});

test('push fanout helpers batch tokens and deliverable ios', () => {
  const grouped = groupRowsByUser([
    { user_id: 'a', token: 't1', platform: 'ios', token_type: 'native' },
    { user_id: 'a', token: 't2', platform: 'android', token_type: 'native' },
    { user_id: 'b', token: 't3', platform: 'ios', token_type: 'expo' },
    { user_id: 'c', token: 't4', platform: 'ios', token_type: 'native' },
  ]);
  assert.equal(grouped.get('a').length, 2);
  const deliverable = deliverableIosUserIds(grouped, { iosDirect: false, expoFallback: true });
  assert.deepEqual([...deliverable], ['b']);
  const direct = deliverableIosUserIds(grouped, { iosDirect: true, expoFallback: false });
  assert.deepEqual([...direct].sort(), ['a', 'c']);
  // One batched context per fanout, pushConfigured once inside it.
  assert.ok((serverSource.match(/pushFanoutContext\(/g) || []).length >= 4);
  assert.equal((serverSource.match(/pushConfigured\(\)/g) || []).length, 2);
  assert.match(serverSource, /FROM push_tokens WHERE user_id IN/);
  assert.match(serverSource, /FROM ntfy_companions WHERE user_id IN/);
  assert.doesNotMatch(serverSource, /hasDeliverableIosPush/);
  // Badge computed and sent only for visible room alerts.
  assert.match(serverSource, /badge: visible \? badgeFor\(member\.user_id\) : undefined/);
});

test('push badge rides visible alerts only and secret copy is preserved', () => {
  const secret = {
    to: 'token', platform: 'android', tokenType: 'native', ackOnly: true,
    title: 'Room name', body: 'private text', badge: 42,
    ackRoomId: 'room-1', ackMessageId: 'msg-1', ackCreatedAt: 123,
    data: { url: '/', type: 'secret_steps', secret: true },
  };
  const fcm = fcmPayload(secret);
  assert.equal(fcm.message.notification.title, 'Check your steps.');
  assert.equal(fcm.message.notification.body, 'Check your steps.');
  assert.equal(fcm.message.android.notification.notification_count, undefined);
  assert.deepEqual(fcm.message.data, {
    channelId: 'oakawol-steps', categoryId: 'oakawol-health',
    url: '/', type: 'secret_steps', secret: 'true',
  });
  const apns = apnsPayload({ ...secret, platform: 'ios' });
  assert.equal(apns.aps.alert.title, 'Check your steps.');
  assert.equal(apns.aps.badge, undefined);
  assert.equal(apns.url, '/');
  assert.equal(apns.roomId, undefined);
  const visible = fcmPayload({ ...secret, ackOnly: false });
  assert.equal(visible.message.android.notification.notification_count, 42);
});

test('expo ack wake is a documented limitation, never sent', async () => {
  assert.match(pushSource, /Expo ack limitation, deliberate/);
  let fetches = 0;
  const result = await sendPushMessages([{
    to: 'ExponentPushToken[abc]', platform: 'ios', tokenType: 'expo',
    ackOnly: true, title: 'Check your steps.', body: 'Check your steps.',
    badge: 7, ackRoomId: 'room-1', ackMessageId: 'msg-1', ackCreatedAt: 123,
    data: { url: '/', type: 'secret_steps', secret: true },
  }], {
    config: { fcm: null, apns: null, expo: true },
    fetchImpl: async () => { fetches += 1; throw new Error('must not fetch'); },
    logger: () => {},
  });
  assert.equal(fetches, 0);
  assert.equal(result.accepted, 0);
  // A visible secret Expo alert still carries only Home and the flag.
  let sentBody = null;
  await sendPushMessages([{
    to: 'ExponentPushToken[abc]', platform: 'ios', tokenType: 'expo',
    title: 'Room name', body: 'private', badge: 500,
    ackRoomId: 'room-1', ackMessageId: 'msg-1', ackCreatedAt: 123,
    data: { url: '/', type: 'secret_steps', secret: true, roomId: 'room-1' },
  }], {
    config: { fcm: null, apns: null, expo: true },
    fetchImpl: async (url, options) => {
      sentBody = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({ data: [{ status: 'ok', id: 'ticket-1' }] }),
        text: async () => JSON.stringify({ data: [{ status: 'ok', id: 'ticket-1' }] }),
      };
    },
    logger: () => {},
  });
  assert.equal(sentBody[0].title, 'Check your steps.');
  assert.equal(sentBody[0].body, 'Check your steps.');
  assert.deepEqual(sentBody[0].data, { url: '/', type: 'secret_steps', secret: true });
  assert.equal(sentBody[0].badge, 100);
  assert.equal(JSON.stringify(sentBody).includes('room-1'), false);
  assert.equal(JSON.stringify(sentBody).includes('msg-1'), false);
});

test('secret unread count is capped by a limit subquery', () => {
  assert.match(SECRET_UNREAD_SQL, /LIMIT 1000/);
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE rooms (id TEXT PRIMARY KEY, secret INTEGER);
    CREATE TABLE room_members (room_id TEXT, user_id TEXT, last_read_seq INTEGER);
    CREATE TABLE room_messages (id TEXT, room_id TEXT, user_id TEXT, deleted INTEGER, mentions_json TEXT);
    CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT);
    INSERT INTO rooms VALUES ('secret-room', 1), ('open-room', 0);
    INSERT INTO room_members VALUES ('secret-room', 'user-1', 0), ('open-room', 'user-1', 0);
  `);
  const insert = db.prepare("INSERT INTO room_messages VALUES (?, 'secret-room', 'user-2', 0, '[]')");
  for (let index = 0; index < 1005; index += 1) insert.run(`m-${index}`);
  db.prepare("INSERT INTO room_messages VALUES ('open-1', 'open-room', 'user-2', 0, '[]')").run();
  db.prepare("INSERT INTO room_message_hidden VALUES ('secret-room', 'm-0', 'user-1')").run();
  const row = db.prepare(SECRET_UNREAD_SQL).get('user-1', 'user-1', 'user-1');
  assert.equal(row.count, 1000);
  db.close();
  assert.match(serverSource, /db\.prepare\(SECRET_UNREAD_SQL\)/);
});

test('room summary aggregate equals the old separate reads', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE room_messages (
      id TEXT, room_id TEXT, user_id TEXT, kind TEXT, deleted INTEGER,
      album_id TEXT, created_at INTEGER, mentions_json TEXT);
    CREATE TABLE room_message_hidden (room_id TEXT, message_id TEXT, user_id TEXT);
  `);
  const insert = db.prepare('INSERT INTO room_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const at = 1700000000000;
  // 60 visible images, 12 in one album, plus hidden and deleted ones.
  for (let index = 0; index < 60; index += 1) {
    insert.run(`img-${index}`, 'room-1', 'user-2', 'image', 0, index < 12 ? 'album-a' : null, at + index, '[]');
  }
  insert.run('img-hidden', 'room-1', 'user-2', 'image', 0, 'album-a', at + 100, '[]');
  insert.run('img-deleted', 'room-1', 'user-2', 'image', 1, 'album-a', at + 101, '[]');
  db.prepare("INSERT INTO room_message_hidden VALUES ('room-1', 'img-hidden', 'user-1')").run();
  // Unread: own and hidden and deleted rows come first by rowid.
  const ownSeq = Number(db.prepare('SELECT MAX(rowid) AS seq FROM room_messages').get().seq);
  insert.run('own', 'room-1', 'user-1', 'text', 0, null, at + 200, '[]');
  insert.run('hidden-unread', 'room-1', 'user-2', 'text', 0, null, at + 201, '[]');
  db.prepare("INSERT INTO room_message_hidden VALUES ('room-1', 'hidden-unread', 'user-1')").run();
  insert.run('first-unread', 'room-1', 'user-2', 'text', 0, null, at + 202, '[]');
  insert.run('later-unread', 'room-1', 'user-2', 'text', 0, null, at + 203, '[]');

  const aggregate = db.prepare(ROOM_SUMMARY_AGGREGATE_SQL)
    .get('room-1', 'user-1', 'room-1', 'user-1', 'room-1', 'user-1', ownSeq, 'user-1');
  const oldImageCount = db.prepare(`SELECT COUNT(*) AS count FROM (
      SELECT 1 FROM room_messages
      WHERE room_id = ? AND kind = 'image' AND deleted = 0
        AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
      LIMIT 50)`).get('room-1', 'user-1').count;
  const oldLarge = Boolean(db.prepare(`SELECT 1 AS found FROM room_messages
      WHERE room_id = ? AND kind = 'image' AND deleted = 0 AND album_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
      GROUP BY album_id HAVING COUNT(*) >= 10 LIMIT 1`).get('room-1', 'user-1'));
  const oldFirst = db.prepare(`SELECT rowid AS seq, id, created_at FROM room_messages
      WHERE room_id = ? AND user_id != ? AND rowid > ? AND deleted = 0
        AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
      ORDER BY rowid ASC LIMIT 1`).get('room-1', 'user-1', ownSeq, 'user-1');
  assert.equal(aggregate.image_count, oldImageCount);
  assert.equal(aggregate.image_count, 50);
  assert.equal(Boolean(aggregate.large_album), oldLarge);
  assert.equal(aggregate.large_album, 1);
  assert.equal(aggregate.first_unread_id, oldFirst.id);
  assert.equal(aggregate.first_unread_id, 'first-unread');
  assert.equal(aggregate.first_unread_at, oldFirst.created_at);
  assert.equal(aggregate.first_unread_seq, oldFirst.seq);

  // No unread: first unread fields are null, counts still exact.
  const maxSeq = Number(db.prepare('SELECT MAX(rowid) AS seq FROM room_messages').get().seq);
  const none = db.prepare(ROOM_SUMMARY_AGGREGATE_SQL)
    .get('room-1', 'user-1', 'room-1', 'user-1', 'room-1', 'user-1', maxSeq, 'user-1');
  assert.equal(none.first_unread_id, null);
  assert.equal(none.first_unread_seq, null);
  assert.equal(none.image_count, 50);
  db.close();

  // Room list batches pinned ids and recent pinned rows.
  assert.match(serverSource, /pinnedMessageIdsByRoom\(rooms\.map\(room => room\.id\), user\.id\)/);
  assert.match(serverSource, /pinnedRowsByIdForRooms\(pinnedByRoom\)/);
  assert.match(serverSource, /db\.prepare\(ROOM_SUMMARY_AGGREGATE_SQL\)/);
});

test('packet prompt and health chain name Luna Exa and Open Food Facts', () => {
  const prompt = packetSearchPrompt({ brand: 'Test', food_name: 'Test Pack' }, 'photo');
  assert.match(prompt, /Use only the provided search results/);
  assert.match(prompt, /copied exactly from a provided search result link/);
  assert.doesNotMatch(prompt, /Google Search|grounded/);
  assert.doesNotMatch(serverSource, /geminiGroundedPacketSearch|google_search: \{\}/);
  assert.match(serverSource, /scannerPacketSearchModel: packetHealth\.model/);
  assert.match(serverSource, /scannerPacketSearchChain: packetHealth\.chain/);
  assert.doesNotMatch(serverSource, /scannerPacketSearchSources: \[[^\]]*'google_search'/);
  // Home meal still never searches and printed label still wins:
  // those guards stay in the enrich path.
  assert.match(serverSource, /estimate\.food_type === 'home_meal'/);
  assert.match(serverSource, /printedLabel/);
});

test('scanner copy spec is 768 webp quality 82 and reused once', async () => {
  assert.deepEqual(SCANNER_IMAGE_COPY, { maxSide: 768, mimeType: 'image/webp', quality: 82 });
  const args = scannerImageCopyArgs('in.jpg', 'out.webp');
  assert.ok(args.includes('libwebp'));
  // Server ffmpeg 6.1 needs the value, bare autorotate eats -i.
  assert.equal(args[args.indexOf('-autorotate') + 1], '1');
  assert.equal(args[args.indexOf('-autorotate') + 2], '-i');
  assert.equal(args[args.indexOf('-quality') + 1], '82');
  assert.match(args.join(' '), /min\(768,iw\)/);
  assert.match(args.join(' '), /min\(768,ih\)/);

  let transcodes = 0;
  const fakeCopy = async image => {
    transcodes += 1;
    // Minimal valid WebP header shape is not enough for dimensions,
    // so this unit path uses a real encoded copy made below when
    // ffmpeg exists. Here a 1x1 lossless WebP proves reuse logic.
    return { mimeType: 'image/webp', buffer: Buffer.from(
      'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64',
    ), imageBase64: undefined, role: image.role };
  };
  const prepared = await prepareScannerImageCopies([
    { mimeType: 'image/jpeg', imageBase64: 'AAAA', role: 'front' },
    { mimeType: 'image/jpeg', imageBase64: 'BBBB', role: 'back_label' },
  ], fakeCopy);
  assert.equal(transcodes, 2);
  assert.deepEqual(prepared.map(image => image.role), ['front', 'back_label']);
  assert.ok(prepared.every(image => image.mimeType === 'image/webp' && image.scannerCopy));
  // Fallbacks and identity rescue reuse the same copy, no re-encode.
  const again = await prepareScannerImageCopies(prepared, fakeCopy);
  assert.equal(transcodes, 2);
  assert.equal(again[0].imageBase64, prepared[0].imageBase64);
  // A failed or wrong copy throws instead of sending the original.
  await assert.rejects(
    prepareScannerImageCopies(
      [{ mimeType: 'image/jpeg', imageBase64: 'AAAA' }],
      async () => ({ mimeType: 'image/jpeg', buffer: Buffer.alloc(100) }),
    ),
    error => error.code === 'scanner_image_copy_failed',
  );
  await assert.rejects(
    prepareScannerImageCopies(
      [{ mimeType: 'image/jpeg', imageBase64: 'AAAA' }],
      async () => { throw new Error('ffmpeg failed'); },
    ),
    /ffmpeg failed/,
  );
  // Wiring: identity and photo paths copy before model attempts.
  assert.match(serverSource, /async function photoIdentity\(rawImages\) \{\n  const images = await scannerImageCopies\(rawImages\);/);
  assert.match(serverSource, /const images = await scannerImageCopies\(rawImages\);/);
  assert.match(serverSource, /scanner_image_copy_failed/);
});

// Mirror runFfmpeg in server.mjs: server ffmpeg 6.1 wants the
// autorotate value, newer ffmpeg rejects it and the retry drops
// the value. Either way the same copy must come out.
async function runScannerCopy(input, output) {
  const args = scannerImageCopyArgs(input, output);
  try {
    await runFile('ffmpeg', args);
  } catch {
    const i = args.indexOf('-autorotate');
    await runFile('ffmpeg', [...args.slice(0, i + 1), ...args.slice(i + 2)]);
  }
}

function runFile(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30000 }, error => (error ? reject(error) : resolve()));
  });
}

test('real scanner transcode makes a 768 webp from a 1280 jpeg', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-copy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'meal-1280.jpg');
  const output = path.join(dir, 'meal-copy.webp');
  await runFile('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi',
    '-i', 'gradients=s=1280x960:c0=0x8a5a2b:c1=0xe8b04b:c2=0x4a7c59:c3=0xf3e5c3:speed=0.01',
    '-frames:v', '1', '-q:v', '3', input,
  ]);
  await runScannerCopy(input, output);
  const copy = fs.readFileSync(output);
  assert.equal(copy.toString('ascii', 0, 4), 'RIFF');
  assert.equal(copy.toString('ascii', 8, 12), 'WEBP');
  assert.deepEqual(webpDimensions(copy), { width: 768, height: 576 });
  // A smaller photo is not upscaled.
  const smallIn = path.join(dir, 'small.jpg');
  const smallOut = path.join(dir, 'small.webp');
  await runFile('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=400x300',
    '-frames:v', '1', smallIn,
  ]);
  await runScannerCopy(smallIn, smallOut);
  assert.deepEqual(webpDimensions(fs.readFileSync(smallOut)), { width: 400, height: 300 });
});

async function startServer(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round19-'));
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
const waitFor = async (check, timeoutMs = 3000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return true;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return check();
};

test('round19 scanner sends one 768 webp copy to Luna for every photo kind', async t => {
  const captured = [];
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      const content = parsed.messages?.[0]?.content || [];
      const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n');
      const images = content.filter(part => part.type === 'image_url')
        .map(part => part.image_url.url);
      captured.push({ model: parsed.model, text, images });
      let answer;
      if (text.includes('Identify the food in this photo as fast as possible')) {
        answer = {
          food_type: 'home_meal', food_name: 'Dal and roti',
          description: 'Dal with roti.', confidence: 'high',
        };
      } else if (text.includes('front of the pack') || text.includes('nutrition labels exactly')) {
        answer = {
          food_type: 'packet', food_name: 'Test Brand Test Pack', brand: 'Test Brand',
          product_variant: 'Test Pack', serving_description: '1 pack (50 g)',
          serving_grams: 50, pack_weight_grams: 50, needs_pack_weight: false,
          estimated_calories: 250, protein_g: 5, carbs_g: 30, fat_g: 12,
          fiber_g: 2, sugar_g: 3, sodium_mg: 200, saturated_fat_g: 4,
          source_badges: ['front', 'back_label'], confidence: 'high',
        };
      } else {
        answer = {
          food_type: 'home_meal', food_name: 'Dal and roti',
          serving_description: '1 bowl dal and 2 roti',
          estimated_calories: 420, protein_g: 14, carbs_g: 58, fat_g: 14,
          fiber_g: 8, sugar_g: 4, sodium_mg: 500, saturated_fat_g: 5,
          ingredients: [
            { name: 'dal', quantity: '140 g', estimated_calories: 180, protein_g: 9, carbs_g: 20, fat_g: 7 },
            { name: 'roti', quantity: '2 pieces', estimated_calories: 240, protein_g: 5, carbs_g: 38, fat_g: 7 },
          ],
          confidence: 'high',
        };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}/v1`;
  const { base, dir } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-luna-key',
    POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
  });

  // Health names the real chain with no Google keys configured.
  const health = await call(base, TOKENS['user-1'], 'GET', '/health');
  assert.deepEqual(health.body.scannerPacketSearchChain, [
    'openai/gpt-6-luna', 'exa_search', 'open_food_facts',
  ]);
  assert.deepEqual(health.body.scannerPacketSearchSources, ['exa_search', 'open_food_facts']);
  assert.equal(health.body.scannerPacketSearchModel, 'openai/gpt-6-luna');
  assert.deepEqual(health.body.scannerImageCopy, { maxSide: 768, mimeType: 'image/webp', quality: 82 });

  const photoPath = path.join(dir, 'meal-1280.jpg');
  await runFile('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi',
    '-i', 'gradients=s=1280x960:c0=0x8a5a2b:c1=0xe8b04b:c2=0x4a7c59:c3=0xf3e5c3:speed=0.01',
    '-frames:v', '1', '-q:v', '3', photoPath,
  ]);
  const imageBase64 = fs.readFileSync(photoPath).toString('base64');

  const identity = await call(base, TOKENS['user-1'], 'POST', '/scanner/identity', { imageBase64 });
  assert.equal(identity.status, 200, JSON.stringify(identity.body));
  assert.equal(identity.body.foodName, 'Dal and roti');

  const meal = await call(base, TOKENS['user-1'], 'POST', '/scanner/photo', {
    kind: 'photo', mimeType: 'image/jpeg', imageBase64,
  });
  assert.equal(meal.status, 200, JSON.stringify(meal.body));
  assert.equal(meal.body.food_type, 'home_meal');

  const packet = await call(base, TOKENS['user-1'], 'POST', '/scanner/photo', {
    kind: 'packet',
    images: [
      { imageBase64, mimeType: 'image/jpeg', role: 'front' },
      { imageBase64, mimeType: 'image/jpeg', role: 'back_label' },
    ],
  });
  assert.equal(packet.status, 200, JSON.stringify(packet.body));
  assert.equal(packet.body.pack_weight_grams, 50);

  const label = await call(base, TOKENS['user-1'], 'POST', '/scanner/photo', {
    kind: 'label', barcode: '8901234567890', mimeType: 'image/jpeg', imageBase64,
  });
  assert.equal(label.status, 200, JSON.stringify(label.body));

  // Luna first every time, and every image it saw is the 768 copy.
  assert.equal(captured.length, 4);
  for (const request of captured) {
    assert.equal(request.model, 'openai/gpt-6-luna');
    assert.ok(request.images.length >= 1);
    for (const url of request.images) {
      assert.match(url, /^data:image\/webp;base64,/);
      const buffer = Buffer.from(url.split(',')[1], 'base64');
      assert.deepEqual(webpDimensions(buffer), { width: 768, height: 576 });
    }
  }
  assert.equal(captured[2].images.length, 2);

  // A photo that cannot be transcoded stops before any model call.
  const before = captured.length;
  const fake = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7),
  ]).toString('base64');
  const failed = await call(base, TOKENS['user-1'], 'POST', '/scanner/identity', {
    imageBase64: fake,
  });
  assert.equal(failed.status, 422);
  assert.equal(failed.body.code, 'scanner_image_copy_failed');
  assert.equal(captured.length, before);
});

test('round19 delete for me dedupe broadcast summary secret and unsubscribe', async t => {
  const { base, dbPath } = await startServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', {
    name: 'Round19 room', displayName: 'One',
  });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', {
    code: room.inviteCode, displayName: 'Two',
  });

  // Dedupe after hiding the existing message returns no content.
  const mine = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'hide my own words', clientMessageId: 'round19-mine-1',
  });
  assert.equal(mine.status, 201, JSON.stringify(mine.body));
  const hideMine = await call(
    base, TOKENS['user-1'], 'POST',
    `/rooms/${room.id}/messages/${mine.body.message.id}/delete-for-me`, {},
  );
  assert.equal(hideMine.status, 200);
  assert.equal(hideMine.body.message, undefined);
  const deduped = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'hide my own words', clientMessageId: 'round19-mine-1',
  });
  assert.equal(deduped.status, 200);
  assert.equal(deduped.body.deduped, true);
  assert.equal(deduped.body.hidden, true);
  assert.deepEqual(deduped.body.message, {
    id: mine.body.message.id, roomId: room.id, hidden: true,
  });
  assert.equal(JSON.stringify(deduped.body).includes('hide my own words'), false);

  // Dedupe reply quote stays collapsed for the viewer who hid it.
  const target = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'quote secret words',
  });
  const reply = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'replying here', replyTo: target.body.message.id,
    clientMessageId: 'round19-reply-1',
  });
  assert.equal(reply.body.message.replyTo.text, 'quote secret words');
  await call(
    base, TOKENS['user-1'], 'POST',
    `/rooms/${room.id}/messages/${target.body.message.id}/delete-for-me`, {},
  );
  const dedupedReply = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'replying here', replyTo: target.body.message.id,
    clientMessageId: 'round19-reply-1',
  });
  assert.equal(dedupedReply.body.deduped, true);
  assert.equal(dedupedReply.body.message.replyTo.deleted, true);
  assert.equal(dedupedReply.body.message.replyTo.text, '');

  // Broadcast skip: user-1 listens, user-2 reacts to the hidden
  // target and to a hidden game message. Neither update may reach
  // user-1. A fresh message proves the socket is live, and undo
  // brings the target back to user-1 only through its own event.
  const game = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/games`, {
    gameType: 'dice', clientMessageId: 'round19-game-1',
  });
  assert.equal(game.status, 201, JSON.stringify(game.body));
  await call(
    base, TOKENS['user-1'], 'POST',
    `/rooms/${room.id}/messages/${game.body.message.id}/delete-for-me`, {},
  );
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
  ws.send(JSON.stringify({ type: 'auth', token: TOKENS['user-1'] }));
  assert.ok(await waitFor(() => events.some(event => event.type === 'ready')));
  events.length = 0;

  const react = await call(
    base, TOKENS['user-2'], 'POST',
    `/rooms/${room.id}/messages/${target.body.message.id}/react`, { emoji: '❤️' },
  );
  assert.equal(react.status, 200);
  const gameReact = await call(
    base, TOKENS['user-2'], 'POST',
    `/rooms/${room.id}/messages/${game.body.message.id}/react`, { emoji: '🔥' },
  );
  assert.equal(gameReact.status, 200);
  const fresh = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'fresh visible words',
  });
  assert.ok(await waitFor(() => events.some(
    event => event.type === 'message' && event.message?.id === fresh.body.message.id,
  )));
  const leaked = events.filter(event => event.message
    && [target.body.message.id, game.body.message.id].includes(event.message.id));
  assert.deepEqual(leaked, []);

  const undo = await call(
    base, TOKENS['user-1'], 'POST',
    `/rooms/${room.id}/messages/${target.body.message.id}/undo-delete-for-me`, {},
  );
  assert.equal(undo.status, 200);
  assert.equal(undo.body.message.text, 'quote secret words');
  assert.ok(await waitFor(() => events.some(
    event => event.type === 'message_hidden' && event.hidden === false
      && event.message?.id === target.body.message.id
      && event.message?.text === 'quote secret words',
  )));

  // Room summary aggregate and batched pins through the list.
  {
    const db = new DatabaseSync(dbPath);
    const insert = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, created_at, album_id, mentions_json)
      VALUES (?, ?, 'user-2', 'Two', 'image', '', ?, ?, '[]')`);
    const at = Date.now() + 1000;
    for (let index = 0; index < 55; index += 1) {
      insert.run(`round19-img-${index}`, room.id, at + index, index < 11 ? 'album-19' : null);
    }
    const pin = db.prepare('INSERT INTO room_pins (room_id, message_id, pinned_by, created_at) VALUES (?, ?, ?, ?)');
    pin.run(room.id, target.body.message.id, 'user-2', at + 200);
    pin.run(room.id, fresh.body.message.id, 'user-2', at + 201);
    pin.run(room.id, mine.body.message.id, 'user-2', at + 202);
    db.close();
  }
  const rooms = await call(base, TOKENS['user-1'], 'GET', '/rooms');
  const summary = rooms.body.rooms.find(entry => entry.id === room.id);
  assert.equal(summary.imageCount, 50);
  assert.equal(summary.largeAlbum, true);
  // The pin user-1 hid for themselves stays out of their summary.
  assert.deepEqual(summary.pinnedMessageIds, [target.body.message.id, fresh.body.message.id]);
  assert.deepEqual(
    summary.pinnedMessages.map(message => message.id),
    [target.body.message.id, fresh.body.message.id],
  );
  assert.ok(summary.firstUnreadId);
  assert.ok(summary.unread > 0);

  // Secret room: summary keeps secret flag and hidden last message
  // out, and secret unread caps at 1000.
  const secretCreated = await call(base, TOKENS['user-1'], 'POST', '/rooms', {
    name: 'Round19 secret', displayName: 'One',
  });
  const secretRoom = secretCreated.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', {
    code: secretRoom.inviteCode, displayName: 'Two',
  });
  {
    const db = new DatabaseSync(dbPath);
    db.prepare('UPDATE rooms SET secret = 1 WHERE id = ?').run(secretRoom.id);
    const insert = db.prepare(`INSERT INTO room_messages
      (id, room_id, user_id, sender_name, kind, text, created_at, mentions_json)
      VALUES (?, ?, 'user-2', 'Two', 'text', 'secret words', ?, '[]')`);
    const at = Date.now() + 5000;
    for (let index = 0; index < 1005; index += 1) {
      insert.run(crypto.randomUUID(), secretRoom.id, at + index);
    }
    db.close();
  }
  const unread = await call(base, TOKENS['user-1'], 'GET', '/rooms/unread-total');
  assert.equal(unread.body.secretCount, 1000);
  assert.equal(unread.body.secretUnread, true);
  const roomsAfter = await call(base, TOKENS['user-1'], 'GET', '/rooms');
  const secretSummary = roomsAfter.body.rooms.find(entry => entry.id === secretRoom.id);
  assert.equal(secretSummary.secret, true);
  assert.equal(secretSummary.unreadCapped, true);

  // Weekly unsubscribe form posts back with a relative query only.
  const token = unsubscribeToken(AUTH_SECRET, 'user-1', 0);
  const page = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(`action="?u=user-1&t=${token}"`), html);
  assert.equal(html.includes('action="/reports/unsubscribe'), false);
  const posted = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, {
    method: 'POST',
  });
  assert.equal(posted.status, 200);
  assert.match(await posted.text(), /Weekly report emails off/);
});
