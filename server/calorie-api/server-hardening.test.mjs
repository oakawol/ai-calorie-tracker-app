import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  isobmffHasSensitiveMetadata, minimalExifTiff, parseExifOrientation,
  stripImageMetadataBuffer, tiffHasSensitiveMetadata,
} from './image-metadata.mjs';
import {
  WS_COACH_MAX_MESSAGE_BYTES, WS_MAX_FRAGMENTS, WS_ROOM_MAX_MESSAGE_BYTES,
  WS_TRANSCRIBE_MAX_MESSAGE_BYTES, WsMessageReassembler,
} from './ws-fragments.mjs';
import { UploadSemaphore } from './upload-limits.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'hardening-token-one';
const TOKEN2 = 'hardening-token-two';

function jpegSegment(marker, payload) {
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

function exifApp1WithGps(orientation) {
  // TIFF with orientation, a make string and a GPS IFD pointer. The
  // secret marker stands in for coordinates and device data.
  const tiff = Buffer.alloc(8 + 2 + 3 * 12 + 4 + 64);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(3, 8);
  const entry = (index, tag, type, count, value) => {
    const at = 10 + index * 12;
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(type, at + 2);
    tiff.writeUInt32LE(count, at + 4);
    tiff.writeUInt32LE(value, at + 8);
  };
  entry(0, 0x0112, 3, 1, orientation);
  entry(1, 0x010f, 2, 12, 50);
  entry(2, 0x8825, 4, 1, 62);
  tiff.write('GPSSECRET28.6', 50, 'ascii');
  return jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]));
}

function makeJpeg(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardening-jpeg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'photo.jpg');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=64x48:d=0.1', '-frames:v', '1', file], { timeout: 30000 });
  return fs.readFileSync(file);
}

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  // CRC is not checked by the stripper. Integration fixtures use a
  // real PNG from ffmpeg with chunks spliced before IEND.
  return Buffer.concat([head, data, tail]);
}

test('jpeg strip drops exif gps app segments and comments, keeps orientation', t => {
  const jpeg = makeJpeg(t);
  const dirty = Buffer.concat([
    jpeg.subarray(0, 2),
    exifApp1WithGps(6),
    jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0GPSSECRET', 'binary')),
    jpegSegment(0xfe, Buffer.from('GPSSECRET comment', 'ascii')),
    jpeg.subarray(2),
    Buffer.from('GPSSECRET trailing', 'ascii'),
  ]);
  const result = stripImageMetadataBuffer(dirty, 'image/jpeg');
  assert.ok(result.changed);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  assert.equal(result.orientation, 6);
  // The only APP1 left is the minimal orientation block.
  const app1At = result.buffer.indexOf(Buffer.from([0xff, 0xe1]));
  assert.ok(app1At > 0);
  const payloadLength = result.buffer.readUInt16BE(app1At + 2) - 2;
  const payload = result.buffer.subarray(app1At + 4, app1At + 4 + payloadLength);
  assert.equal(payload.subarray(0, 6).toString('binary'), 'Exif\0\0');
  assert.equal(parseExifOrientation(payload.subarray(6)), 6);
  assert.ok(payloadLength < 64);
  // Compressed scan data is untouched: stripping the clean file again
  // is a no-op and the clean file still decodes.
  const again = stripImageMetadataBuffer(result.buffer, 'image/jpeg');
  assert.equal(again.changed, false);
  assert.ok(again.buffer.equals(result.buffer));
});

test('jpeg strip leaves malformed files untouched', () => {
  const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(2048), Buffer.from([0xff, 0xd9])]);
  assert.equal(stripImageMetadataBuffer(fake, 'image/jpeg'), null);
});

test('png strip drops text and exif chunks only', () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = pngChunk('IDAT', Buffer.from([1, 2, 3, 4]));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', Buffer.from('GPS\0GPSSECRET', 'binary')),
    pngChunk('eXIf', Buffer.from('GPSSECRET', 'ascii')),
    pngChunk('zTXt', Buffer.from('Comment\0\0GPSSECRET', 'binary')),
    pngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0GPSSECRET', 'binary')),
    idat,
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  const result = stripImageMetadataBuffer(png, 'image/png');
  assert.ok(result.changed);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  assert.ok(result.buffer.includes(idat));
  assert.deepEqual(result.removed, ['tEXt', 'eXIf', 'zTXt', 'iTXt']);
});

test('webp strip drops exif and xmp and clears vp8x flags', () => {
  const chunk = (fourCc, payload) => {
    const head = Buffer.alloc(8);
    head.write(fourCc, 0, 'ascii');
    head.writeUInt32LE(payload.length, 4);
    return Buffer.concat([head, payload, payload.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x04 | 0x08 | 0x10; // XMP, EXIF, alpha
  const body = Buffer.concat([
    chunk('VP8X', vp8x),
    chunk('VP8 ', Buffer.from([9, 9, 9, 9])),
    chunk('EXIF', Buffer.concat([minimalExifTiff(1), Buffer.from('GPSSECRET')])),
    chunk('XMP ', Buffer.from('<x:xmpmeta>GPSSECRET</x:xmpmeta>')),
  ]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'ascii');
  const result = stripImageMetadataBuffer(Buffer.concat([head, body]), 'image/webp');
  assert.ok(result.changed);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  assert.ok(!result.buffer.includes(Buffer.from('XMP ')));
  const vp8xAt = result.buffer.indexOf(Buffer.from('VP8X'));
  assert.equal(result.buffer[vp8xAt + 8] & 0x0c, 0);
  assert.equal(result.buffer[vp8xAt + 8] & 0x10, 0x10);
  assert.equal(result.buffer.readUInt32LE(4), result.buffer.length - 8);
});

test('gif strip drops comment and xmp extensions, keeps loop block', () => {
  const subBlocks = data => Buffer.concat([Buffer.from([data.length]), data, Buffer.from([0])]);
  const gif = Buffer.concat([
    Buffer.from('GIF89a', 'ascii'),
    Buffer.from([2, 0, 2, 0, 0, 0, 0]),
    Buffer.from([0x21, 0xfe]), subBlocks(Buffer.from('GPSSECRET')),
    Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0', 'ascii'), subBlocks(Buffer.from([1, 0, 0])),
    Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP', 'ascii'), subBlocks(Buffer.from('GPSSECRET')),
    Buffer.from([0x21, 0xf9, 4, 0, 0, 0, 0, 0]),
    Buffer.from([0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2]), subBlocks(Buffer.from([0x44, 0x01])),
    Buffer.from([0x3b]),
    Buffer.from('GPSSECRET trailing'),
  ]);
  const result = stripImageMetadataBuffer(gif, 'image/gif');
  assert.ok(result.changed);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  assert.ok(result.buffer.includes(Buffer.from('NETSCAPE2.0')));
  assert.equal(result.buffer[result.buffer.length - 1], 0x3b);
});

test('tiff and isobmff metadata detection', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardening-tiff-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'scan.tiff');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=32x24:d=0.1', '-frames:v', '1', file], { timeout: 30000 });
  const clean = fs.readFileSync(file);
  assert.equal(tiffHasSensitiveMetadata(clean), false);
  const dirty = appendTiffGpsTag(clean);
  assert.equal(tiffHasSensitiveMetadata(dirty), true);
  assert.equal(isobmffHasSensitiveMetadata(Buffer.concat([Buffer.alloc(32), Buffer.from('Exif\0\0GPSSECRET', 'binary')])), true);
  assert.equal(isobmffHasSensitiveMetadata(crypto.randomBytes(256)), false);
});

// Append a copy of the first IFD with an extra GPS pointer entry and
// point the header at it. Existing value offsets stay valid.
function appendTiffGpsTag(buffer) {
  const little = buffer[0] === 0x49;
  const u16 = (b, o) => (little ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (b, o) => (little ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const ifdAt = u32(buffer, 4);
  const count = u16(buffer, ifdAt);
  const entries = [];
  for (let i = 0; i < count; i += 1) entries.push(Buffer.from(buffer.subarray(ifdAt + 2 + i * 12, ifdAt + 14 + i * 12)));
  const gpsEntry = Buffer.alloc(12);
  const write16 = (b, v, o) => (little ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o));
  const write32 = (b, v, o) => (little ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o));
  const newIfdAt = buffer.length + ((buffer.length % 2) ? 1 : 0);
  const gpsIfdAt = newIfdAt + 2 + (count + 1) * 12 + 4;
  write16(gpsEntry, 34853, 0);
  write16(gpsEntry, 4, 2);
  write32(gpsEntry, 1, 4);
  write32(gpsEntry, gpsIfdAt, 8);
  entries.push(gpsEntry);
  entries.sort((a, b) => u16(a, 0) - u16(b, 0));
  const head = Buffer.alloc(2);
  write16(head, entries.length, 0);
  const tail = Buffer.alloc(4);
  const gpsIfd = Buffer.alloc(2 + 12 + 4);
  write16(gpsIfd, 1, 0);
  write16(gpsIfd, 2, 2);
  write16(gpsIfd, 2, 4);
  write32(gpsIfd, 2, 6);
  gpsIfd.write('N\0', 10, 'binary');
  const pad = Buffer.alloc(newIfdAt - buffer.length);
  const output = Buffer.concat([buffer, pad, head, ...entries, tail, gpsIfd]);
  write32(output, newIfdAt, 4);
  return output;
}

test('websocket reassembler caps total bytes and fragment count', () => {
  assert.equal(WS_COACH_MAX_MESSAGE_BYTES, 6 * 1024 * 1024);
  assert.equal(WS_TRANSCRIBE_MAX_MESSAGE_BYTES, 1024 * 1024);
  assert.equal(WS_ROOM_MAX_MESSAGE_BYTES, 64 * 1024);

  const room = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(room.push(false, 0x1, Buffer.alloc(40000)).status, 'pending');
  assert.equal(room.push(true, 0x0, Buffer.alloc(40000)).status, 'too_large');

  const ok = new WsMessageReassembler(WS_ROOM_MAX_MESSAGE_BYTES);
  assert.equal(ok.push(false, 0x1, Buffer.from('{"type":"pi')).status, 'pending');
  const done = ok.push(true, 0x0, Buffer.from('ng"}'));
  assert.equal(done.status, 'complete');
  assert.equal(done.payload.toString(), '{"type":"ping"}');

  const many = new WsMessageReassembler(WS_COACH_MAX_MESSAGE_BYTES);
  let status = 'pending';
  for (let i = 0; i <= WS_MAX_FRAGMENTS; i += 1) {
    status = many.push(false, i === 0 ? 0x1 : 0x0, Buffer.from('x')).status;
  }
  assert.equal(status, 'too_many_fragments');
});

test('upload semaphore caps per user and global and releases once', () => {
  const semaphore = new UploadSemaphore();
  const releases = [semaphore.tryAcquire('a'), semaphore.tryAcquire('a'), semaphore.tryAcquire('a')];
  assert.ok(releases.every(Boolean));
  assert.equal(semaphore.tryAcquire('a'), null);
  assert.ok(semaphore.tryAcquire('b'));
  releases[0]();
  releases[0]();
  assert.equal(semaphore.activeFor('a'), 2);
  assert.ok(semaphore.tryAcquire('a'));

  const global = new UploadSemaphore();
  const held = [];
  for (let user = 0; user < 4; user += 1) {
    for (let i = 0; i < 3; i += 1) held.push(global.tryAcquire(`user-${user}`));
  }
  assert.ok(held.every(Boolean));
  assert.equal(global.tryAcquire('user-5'), null);
  held[0]();
  assert.ok(global.tryAcquire('user-5'));
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-hardening-test-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  for (const [id, email, token] of [['user-1', 'one@example.com', TOKEN], ['user-2', 'two@example.com', TOKEN2]]) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(id, email, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(crypto.createHash('sha256').update(token).digest('hex'), id, Date.now() + 86400000, Date.now());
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
      AUTH_SECRET: 'hardening-test-secret-hardening-test-secret',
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
  let serverLog = '';
  child.stdout.on('data', chunk => { serverLog += chunk; });
  child.stderr.on('data', chunk => { serverLog += chunk; });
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
      if (res.ok) return { base, port, dir, dbPath, log: () => serverLog };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`server did not start: ${serverLog}`);
}

async function makeRoom(base) {
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Hardening room', displayName: 'One' }),
  })).json();
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Two' }),
  });
  return { room: created.room, h1, h2 };
}

test('streaming and base64 chat photos are stripped with updated bytes and sha', async t => {
  const { base, dbPath } = await startServer(t);
  const { room, h1, h2 } = await makeRoom(base);

  const jpeg = makeJpeg(t);
  const dirtyJpeg = Buffer.concat([
    jpeg.subarray(0, 2),
    exifApp1WithGps(6),
    jpegSegment(0xfe, Buffer.from('GPSSECRET', 'ascii')),
    jpeg.subarray(2),
  ]);
  const upload = await fetch(`${base}/rooms/${room.id}/messages/image?name=photo.jpg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN}` },
    body: dirtyJpeg,
  });
  assert.equal(upload.status, 201);
  const image = (await upload.json()).message;
  const original = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${image.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(!original.includes(Buffer.from('GPSSECRET')));
  assert.equal(image.bytes, original.length);
  assert.equal(image.originalBytes, original.length);
  assert.ok(original.length < dirtyJpeg.length);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const row = db.prepare('SELECT bytes, media_original_bytes, media_sha256 FROM room_messages WHERE id = ?').get(image.id);
  db.close();
  assert.equal(row.bytes, original.length);
  assert.equal(row.media_original_bytes, original.length);
  assert.equal(row.media_sha256, crypto.createHash('sha256').update(original).digest('hex'));

  // Base64 route with a real PNG carrying a text chunk before IEND.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardening-png-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pngFile = path.join(dir, 'photo.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=purple:s=48x32:d=0.1', '-frames:v', '1', pngFile], { timeout: 30000 });
  const png = fs.readFileSync(pngFile);
  const iendAt = png.lastIndexOf(Buffer.from('IEND')) - 4;
  const dirtyPng = Buffer.concat([
    png.subarray(0, iendAt),
    pngChunk('tEXt', Buffer.from('GPS\0GPSSECRET', 'binary')),
    png.subarray(iendAt),
  ]);
  const sent = await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST',
    headers: h1,
    body: JSON.stringify({ kind: 'image', mimeType: 'image/png', fileName: 'photo.png', dataBase64: dirtyPng.toString('base64') }),
  });
  assert.equal(sent.status, 201);
  const pngMessage = (await sent.json()).message;
  const pngOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${pngMessage.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(!pngOriginal.includes(Buffer.from('GPSSECRET')));
  assert.ok(pngOriginal.equals(png));
  assert.equal(pngMessage.bytes, png.length);
  assert.equal(pngMessage.originalBytes, png.length);
});

test('tiff and avif metadata go through ffmpeg, unprovable heic is left alone', async t => {
  const { base, log } = await startServer(t);
  const { room, h2 } = await makeRoom(base);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardening-ffmpeg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const tiffFile = path.join(dir, 'scan.tiff');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=96x72:d=0.1', '-frames:v', '1', tiffFile], { timeout: 30000 });
  const dirtyTiff = appendTiffGpsTag(fs.readFileSync(tiffFile));
  const tiffUpload = await fetch(`${base}/rooms/${room.id}/messages/image?name=scan.tiff`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/tiff', Authorization: `Bearer ${TOKEN}` },
    body: dirtyTiff,
  });
  assert.equal(tiffUpload.status, 201);
  const tiffMessage = (await tiffUpload.json()).message;
  const tiffOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${tiffMessage.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.equal(tiffHasSensitiveMetadata(tiffOriginal), false);
  assert.equal(tiffMessage.bytes, tiffOriginal.length);
  assert.equal(tiffMessage.originalBytes, tiffOriginal.length);
  const probeFile = path.join(dir, 'out.tiff');
  fs.writeFileSync(probeFile, tiffOriginal);
  const dims = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', probeFile], { timeout: 30000 }).toString().trim();
  assert.equal(dims, '96,72');

  const avifFile = path.join(dir, 'photo.avif');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x48:d=0.1', '-frames:v', '1', avifFile], { timeout: 30000 });
  const dirtyAvif = Buffer.concat([fs.readFileSync(avifFile), Buffer.from('Exif\0\0GPSSECRET', 'binary')]);
  const avifUpload = await fetch(`${base}/rooms/${room.id}/messages/image?name=photo.avif`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/avif', Authorization: `Bearer ${TOKEN}` },
    body: dirtyAvif,
  });
  assert.equal(avifUpload.status, 201);
  const avifMessage = (await avifUpload.json()).message;
  const avifOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${avifMessage.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(!avifOriginal.includes(Buffer.from('GPSSECRET')));
  assert.equal(avifMessage.bytes, avifOriginal.length);

  // A HEIC the local ffmpeg cannot remux keeps its original bytes and
  // the skip is reported in the server log.
  const heic = Buffer.concat([
    Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'ascii'),
    Buffer.from('Exif\0\0GPSSECRET', 'binary'), crypto.randomBytes(2048),
  ]);
  const heicUpload = await fetch(`${base}/rooms/${room.id}/messages/image?name=photo.heic`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/heic', Authorization: `Bearer ${TOKEN}` },
    body: heic,
  });
  assert.equal(heicUpload.status, 201);
  const heicMessage = (await heicUpload.json()).message;
  const heicOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${heicMessage.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(heicOriginal.equals(heic));
  assert.match(log(), /chat image metadata strip skipped mime=image\/heic/);
});

function wsFrame(fin, opcode, payload) {
  const mask = crypto.randomBytes(4);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i += 1) masked[i] ^= mask[i % 4];
  let header;
  if (payload.length < 126) {
    header = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, mask, masked]);
}

function parseWsFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let at = offset + 2;
    if (length === 126) {
      if (buffer.length < at + 2) break;
      length = buffer.readUInt16BE(at);
      at += 2;
    } else if (length === 127) {
      if (buffer.length < at + 8) break;
      length = Number(buffer.readBigUInt64BE(at));
      at += 8;
    }
    if (buffer.length < at + length) break;
    frames.push({ opcode, payload: buffer.subarray(at, at + length) });
    offset = at + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

async function connectWs(port, pathname) {
  const socket = net.connect(port, '127.0.0.1');
  const key = crypto.randomBytes(16).toString('base64');
  let received = Buffer.alloc(0);
  let upgraded = false;
  const waiters = [];
  const notify = () => { for (const resolve of waiters.splice(0)) resolve(); };
  socket.on('data', chunk => {
    received = Buffer.concat([received, chunk]);
    if (!upgraded) {
      const end = received.indexOf('\r\n\r\n');
      if (end >= 0) {
        upgraded = true;
        received = received.subarray(end + 4);
      }
    }
    notify();
  });
  socket.on('error', notify);
  socket.on('close', notify);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  socket.write([
    `GET ${pathname} HTTP/1.1`,
    `Host: 127.0.0.1:${port}`,
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Key: ${key}`,
    'Sec-WebSocket-Version: 13',
    '',
    '',
  ].join('\r\n'));
  const waitFor = async (predicate, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const { frames } = parseWsFrames(received);
      if (predicate(frames)) return frames;
      if (Date.now() > deadline) throw new Error(`websocket wait timed out, frames=${JSON.stringify(frames.map(f => f.opcode))}`);
      await Promise.race([
        new Promise(resolve => waiters.push(resolve)),
        new Promise(resolve => setTimeout(resolve, 100)),
      ]);
    }
  };
  await waitFor(() => upgraded);
  return { socket, waitFor, frames: () => parseWsFrames(received).frames };
}

test('room websocket reassembles fragments and closes 1009 over the total cap', async t => {
  const { port } = await startServer(t);
  const client = await connectWs(port, '/rooms/socket');
  t.after(() => client.socket.destroy());
  const auth = Buffer.from(JSON.stringify({ type: 'auth', token: TOKEN }));
  client.socket.write(wsFrame(false, 0x1, auth.subarray(0, 10)));
  client.socket.write(wsFrame(true, 0x9, Buffer.from('hi')));
  client.socket.write(wsFrame(true, 0x0, auth.subarray(10)));
  const ready = await client.waitFor(frames => frames.some(frame => frame.opcode === 0x1
    && frame.payload.toString().includes('"ready"')));
  assert.ok(ready.some(frame => frame.opcode === 0xa));

  const ping = Buffer.from(JSON.stringify({ type: 'ping' }));
  client.socket.write(wsFrame(false, 0x1, ping.subarray(0, 5)));
  client.socket.write(wsFrame(true, 0x0, ping.subarray(5)));
  await client.waitFor(frames => frames.some(frame => frame.opcode === 0x1
    && frame.payload.toString().includes('"pong"')));

  client.socket.write(wsFrame(false, 0x1, Buffer.alloc(40000, 0x61)));
  client.socket.write(wsFrame(true, 0x0, Buffer.alloc(40000, 0x62)));
  const frames = await client.waitFor(list => list.some(frame => frame.opcode === 0x8));
  const close = frames.find(frame => frame.opcode === 0x8);
  assert.equal(close.payload.readUInt16BE(0), 1009);
});

test('coach and transcribe websockets close 1009 over their fragment caps', async t => {
  const { port } = await startServer(t);
  const transcribe = await connectWs(port, '/scanner/voice/live/socket');
  t.after(() => transcribe.socket.destroy());
  transcribe.socket.write(wsFrame(false, 0x1, Buffer.alloc(600000, 0x61)));
  transcribe.socket.write(wsFrame(true, 0x0, Buffer.alloc(600000, 0x62)));
  const transcribeFrames = await transcribe.waitFor(list => list.some(frame => frame.opcode === 0x8));
  assert.equal(transcribeFrames.find(frame => frame.opcode === 0x8).payload.readUInt16BE(0), 1009);

  const coach = await connectWs(port, '/chat/voice/socket');
  t.after(() => coach.socket.destroy());
  coach.socket.write(wsFrame(false, 0x1, Buffer.alloc(3 * 1024 * 1024, 0x61)));
  coach.socket.write(wsFrame(false, 0x0, Buffer.alloc(3 * 1024 * 1024, 0x62)));
  coach.socket.write(wsFrame(true, 0x0, Buffer.alloc(1024, 0x63)));
  const coachFrames = await coach.waitFor(list => list.some(frame => frame.opcode === 0x8), 10000);
  assert.equal(coachFrames.find(frame => frame.opcode === 0x8).payload.readUInt16BE(0), 1009);

  const many = await connectWs(port, '/rooms/socket');
  t.after(() => many.socket.destroy());
  for (let i = 0; i <= WS_MAX_FRAGMENTS; i += 1) {
    many.socket.write(wsFrame(false, i === 0 ? 0x1 : 0x0, Buffer.from('x')));
  }
  const manyFrames = await many.waitFor(list => list.some(frame => frame.opcode === 0x8));
  assert.equal(manyFrames.find(frame => frame.opcode === 0x8).payload.readUInt16BE(0), 1009);
});

test('concurrent streaming uploads are capped per user with 429 and release on abort', async t => {
  const { base, port } = await startServer(t);
  const { room } = await makeRoom(base);
  const held = [];
  t.after(() => { for (const req of held) req.destroy(); });
  for (let i = 0; i < 3; i += 1) {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: `/rooms/${room.id}/messages/image?name=held-${i}.png`,
      method: 'POST',
      headers: {
        'Content-Type': 'image/png',
        Authorization: `Bearer ${TOKEN}`,
        'Content-Length': String(1024 * 1024),
      },
    });
    req.on('error', () => {});
    req.write(Buffer.alloc(1024, 1));
    held.push(req);
  }
  await new Promise(resolve => setTimeout(resolve, 400));

  const jpeg = makeJpeg(t);
  const blocked = await fetch(`${base}/rooms/${room.id}/messages/image?name=blocked.jpg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN}` },
    body: jpeg,
  });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'upload_busy');
  assert.equal(blocked.headers.get('retry-after'), '2');

  // Another user still has slots.
  const other = await fetch(`${base}/rooms/${room.id}/messages/image?name=other.jpg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN2}` },
    body: jpeg,
  });
  assert.equal(other.status, 201);

  // Aborting a held upload releases its slot.
  held[0].destroy();
  await new Promise(resolve => setTimeout(resolve, 500));
  const retry = await fetch(`${base}/rooms/${room.id}/messages/image?name=retry.jpg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN}` },
    body: jpeg,
  });
  assert.equal(retry.status, 201);
});
