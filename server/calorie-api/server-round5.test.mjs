import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  KeyedSemaphore, bufferMayHaveSensitiveMetadata, createRequestDeadline,
  dedupeInFlight, mentionIds, metadataStripRejected, readProviderJson,
} from './server-round5.mjs';
import { pickOpenFoodFactsCandidate } from './packet-search.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'round5-session-token';
const SECRET = 'round5-test-secret-with-enough-length-123456';
// A real 128 by 96 JPEG. Scanner photos are transcoded server
// side to a 768 WebP copy before any model call, so a fake JPEG
// header no longer reaches the mocked upstream.
const jpegBase64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xABYAAEBAQEBAQEAAAAAAAAAAAAABAEDBwIFAQEBAQEBAQAAAAAAAAAAAAAAAQIFBAYQAQEBAAAAAAAAAAAAAAAAAAACAREBAQAAAAAAAAAAAAAAAAAAAAH/wAARCABgAIADARIAAhIAAxIA/9oADAMBAAIRAxEAPwD8mCHzlWu4O8shilUUQQzSgolkMUqiiGSzSqKIZDFKookhmlB3khilUUQyGaVRRLIYpVFEslmlB0EFAAAAAAAAHmckO1SvOO8EMVao7wQxSgohkMVao7wQxSqKIZDNKqKIIYpVHeWQzSqKIIYpVFEMhmlUUQyWKUHUQUAAAAAAAAeZSyHapXnFEMhmlBRBDFWqKIZLFKoohkMVaoohkMUoKIIYq1R3ghilUd4IYq1RRDIYpVRRDIZpVHYxkUAAAAAAAAeYwyHbpXnRRLJYpVFEEM0qjvBDFKo7wSzSqKIZDFKCiGQzSqKJIYq1R3hkMUqimGQxVoKIZLFKo7YYyKNAAAAAAAB5hDJduledFEslmlUUSyGKVRRBDNKo7ySxSqjvBLNKoohkMUqiiWSzSqKJZDFKCiCGaVRRLJYq1R3lksCj6AAAAAAAB5fLJduleYUSyWaVRRDIYq1RRBDFKo7ySxVoO8EMUqiiGQzSqKJZLFKoolkM0oKIIYpVHeSWaVR3klhao+hAAAAAAAH/2Q==';


test('provider json read caps bytes and cancels the stream', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"value":"'));
      controller.enqueue(new Uint8Array(5000).fill(97));
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(
    readProviderJson(new Response(stream), 1024),
    error => error.code === 'provider_response_too_large',
  );
  assert.equal(cancelled, true);
  assert.deepEqual(await readProviderJson(new Response('{"ok":true}'), 1024), { ok: true });
});

test('keyed semaphore caps global and per user work', () => {
  const sem = new KeyedSemaphore({ globalMax: 2, perUserMax: 1 });
  const releaseA = sem.tryAcquire('a');
  assert.ok(releaseA);
  assert.equal(sem.tryAcquire('a'), null);
  const releaseB = sem.tryAcquire('b');
  assert.ok(releaseB);
  assert.equal(sem.tryAcquire('c'), null);
  releaseA();
  releaseA();
  assert.ok(sem.tryAcquire('c'));
  releaseB();
});

test('request deadline aborts attempt signals and disconnects', async () => {
  const deadline = createRequestDeadline({ timeoutMs: 20 });
  const signal = deadline.attemptSignal(10000);
  await new Promise(resolve => setTimeout(resolve, 45));
  assert.equal(deadline.expired(), true);
  assert.equal(signal.aborted, true);
  deadline.dispose();
  let disconnect;
  const second = createRequestDeadline({
    timeoutMs: 10000,
    onDisconnect: fn => { disconnect = fn; },
  });
  disconnect();
  assert.equal(second.expired(), true);
  assert.equal(second.reason, 'disconnect');
  second.dispose();
});

test('in flight dedupe runs shared work once', async () => {
  const map = new Map();
  let runs = 0;
  const run = async () => { runs += 1; await new Promise(resolve => setTimeout(resolve, 10)); return 7; };
  const first = dedupeInFlight(map, 'key', run);
  const second = dedupeInFlight(map, 'key', run);
  assert.equal(second.shared, true);
  assert.deepEqual(await Promise.all([first.promise, second.promise]), [7, 7]);
  assert.equal(runs, 1);
});

test('mentions use longest name in one scan', () => {
  const members = [
    { user_id: 'sender', display_name: 'Sender', nickname: null },
    { user_id: 'ann', display_name: 'Ann', nickname: null },
    { user_id: 'anna', display_name: 'Anna', nickname: null },
  ];
  assert.deepEqual(mentionIds('@Anna hello', members, 'sender'), ['anna']);
  assert.deepEqual(mentionIds('@Ann and @Anna', members, 'sender'), ['ann', 'anna']);
  assert.deepEqual(mentionIds('mail dost@example.com @everyone', members, 'sender'), ['ann', 'anna']);
});

test('metadata decision fails closed only for sensitive unproven files', () => {
  assert.equal(metadataStripRejected({ sensitive: true, stripped: false }), true);
  assert.equal(metadataStripRejected({ sensitive: null, stripped: false }), true);
  assert.equal(metadataStripRejected({ sensitive: true, stripped: true }), false);
  assert.equal(metadataStripRejected({ sensitive: false, stripped: false }), false);
  assert.equal(bufferMayHaveSensitiveMetadata(Buffer.from('xxExifxx')), true);
  assert.equal(bufferMayHaveSensitiveMetadata(Buffer.from('plain pixels')), false);
});

test('open food facts same weight nutrition conflict is no match', () => {
  const base = {
    pack_weight_g: 50,
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20, sodium_mg: 800 },
  };
  const conflict = {
    pack_weight_g: 50,
    nutrition_per_100g: { calories_kcal: 300, protein_g: 10, carbs_g: 60, fat_g: 20, sodium_mg: 800 },
  };
  assert.equal(pickOpenFoodFactsCandidate([base, conflict]).conflict, true);
  assert.equal(pickOpenFoodFactsCandidate([base, { ...base }]).candidate, base);
});

async function startServer(t, extraEnv = {}, seedDb = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-round5-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run('user-1', 'friend@example.com', Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(crypto.createHash('sha256').update(TOKEN).digest('hex'), 'user-1', Date.now() + 86400000, Date.now());
  if (seedDb) seedDb(db);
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
      AUTH_SECRET: SECRET,
      GEMINI_API_KEY: '',
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      EXA_API_KEY: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => setTimeout(resolve, 300));
      try { child.kill('SIGKILL'); } catch {}
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dir, dbPath };
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function startUpstream(t, handler) {
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => handler(req, res, body ? JSON.parse(body) : {}));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  return `http://127.0.0.1:${upstream.address().port}`;
}

const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
const chatReply = (res, value) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(value) } }] }));
};

test('model source badges are stripped and no match stays unknown', async t => {
  let exaCalls = 0;
  let offCalls = 0;
  const estimate = {
    food_type: 'packet', food_name: 'BrandX Chips Masala', brand: 'BrandX',
    product_variant: 'Masala', price_inr: 20, serving_description: '1 pack (50 g)',
    pack_weight_grams: 50, needs_pack_weight: false,
    estimated_calories: 250, protein_g: 5, carbs_g: 30, fat_g: 10,
    fiber_g: 2, sugar_g: 1, sodium_mg: 999, saturated_fat_g: 4,
    source_badges: ['web_search'], source_name: 'Invented', source_url: 'https://example.com/x',
    confidence: 'high',
  };
  const upstreamBase = await startUpstream(t, (req, res) => {
    if (req.url.startsWith('/exa-search')) {
      exaCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ results: [] }));
    }
    if (req.url.startsWith('/search') || req.url.startsWith('/cgi/')) {
      offCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ hits: [], products: [] }));
    }
    return chatReply(res, estimate);
  });
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const scan = () => fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: jpegBase64 }),
  });
  const first = await (await scan()).json();
  assert.deepEqual(first.source_badges, ['front', 'unknown']);
  assert.equal(first.needs_pack_weight, true);
  assert.equal(first.sodium_mg, undefined);
  assert.equal(first.source_name, undefined);
  assert.equal(first.source_url, undefined);
  const second = await (await scan()).json();
  assert.deepEqual(second.source_badges, ['front', 'unknown']);
  assert.equal(exaCalls, 1);
  assert.equal(offCalls, 2);
});

test('packet extraction continues after first model rejection', async t => {
  let pollinationsCalls = 0;
  let vercelCalls = 0;
  const estimate = {
    food_type: 'packet', food_name: 'BrandX Chips Masala', brand: 'BrandX',
    product_variant: 'Masala', price_inr: 20, serving_description: '1 pack',
    needs_pack_weight: true, estimated_calories: 250, protein_g: 5,
    carbs_g: 30, fat_g: 10, confidence: 'medium',
  };
  const candidate = {
    exact_match: true, brand: 'BrandX', product_name: 'Chips', variant: 'Masala',
    price_inr: 20, pack_weight_g: 50, candidate_weights_g: [50],
    nutrition_per_100g: {
      calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20,
      fiber_g: 4, sugar_g: 2, sodium_mg: 800, saturated_fat_g: 8,
    },
    source_name: 'blinkit.com', source_url: 'https://blinkit.com/prn/brandx-chips',
    confidence: 'high',
  };
  const upstreamBase = await startUpstream(t, (req, res, body) => {
    if (req.url.startsWith('/exa-search')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        results: [{
          title: 'BrandX Chips Masala 50 g Rs 20',
          url: 'https://blinkit.com/prn/brandx-chips',
          highlights: ['BrandX Chips Masala 50 g price 20 nutrition calories 500 protein 10 carbohydrate 60 fat 20 fiber 4 sugar 2 sodium 800 saturated fat 8'],
          text: '',
        }],
      }));
    }
    if (body.model === 'alibaba/qwen3.7-flash') {
      vercelCalls += 1;
      return chatReply(res, candidate);
    }
    pollinationsCalls += 1;
    if (pollinationsCalls === 1) return chatReply(res, estimate);
    return chatReply(res, { exact_match: false, confidence: 'low' });
  });
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-key', POLLINATIONS_API_BASE: upstreamBase,
    AI_GATEWAY_API_KEY: 'test-key', AI_GATEWAY_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const result = await (await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: jpegBase64 }),
  })).json();
  assert.equal(pollinationsCalls, 2);
  assert.equal(vercelCalls, 1);
  assert.equal(result.sodium_mg, 400);
  assert.equal(result.source_badges.includes('web_search'), true);
});

test('diary accepts gzip and returns diary too large code', async t => {
  const { base } = await startServer(t);
  const payload = JSON.stringify({ data: { logs: [{ id: 'a', date: '2026-12-20' }] }, baseUpdatedAt: null });
  const gzipped = await fetch(`${base}/diary`, {
    method: 'PUT',
    headers: { ...authHeaders, 'Content-Encoding': 'gzip' },
    body: zlib.gzipSync(payload),
  });
  assert.equal(gzipped.status, 200);
  const huge = JSON.stringify({ data: { logs: [], note: 'x'.repeat(8 * 1024 * 1024) }, baseUpdatedAt: null });
  const tooLarge = await fetch(`${base}/diary`, { method: 'PUT', headers: authHeaders, body: huge });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).code, 'diary_too_large');
});

test('otp guess cooldown survives reissue attempt', async t => {
  const email = 'friend@example.com';
  const codeHash = crypto.createHmac('sha256', SECRET).update(`${email}:123456`).digest('hex');
  const { base } = await startServer(t, {}, db => {
    db.exec('CREATE TABLE otp (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)');
    db.prepare('INSERT INTO otp (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)')
      .run(email, codeHash, Date.now() + 600000, Date.now());
  });
  let last;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    last = await fetch(`${base}/auth/otp/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code: '000000' }),
    });
  }
  assert.equal(last.status, 429);
  assert.equal((await last.json()).code, 'otp_cooldown');
  const reissue = await fetch(`${base}/auth/otp/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(reissue.status, 429);
  assert.equal((await reissue.json()).code, 'otp_cooldown');
});

test('scanner validation refund and deadline stops fallback calls', async t => {
  let calls = 0;
  let hang = false;
  const estimate = {
    food_type: 'home_meal', food_name: 'Dal', serving_description: '1 bowl',
    estimated_calories: 200, protein_g: 10, carbs_g: 30, fat_g: 4,
    fiber_g: 5, sugar_g: 2, confidence: 'medium',
    ingredients: [{
      name: 'Dal', quantity: '1 bowl', source: 'AI estimate',
      estimated_calories: 200, protein_g: 10, carbs_g: 30, fat_g: 4, fiber_g: 5, sugar_g: 2,
    }],
  };
  const upstreamBase = await startUpstream(t, (req, res) => {
    calls += 1;
    if (hang) {
      // Hold the provider response until the request deadline aborts it.
      // The fixture's server must have time to run real ffmpeg under CPU load.
      setTimeout(() => { try { chatReply(res, estimate); } catch {} }, 12000).unref?.();
      return;
    }
    return chatReply(res, estimate);
  });
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-key', POLLINATIONS_API_BASE: upstreamBase,
    SCANNER_USER_HOURLY_LIMIT: '2', SCANNER_PHOTO_DEADLINE_MS: '8000',
  });
  const bad = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: Buffer.alloc(400, 1).toString('base64') }),
  });
  assert.equal(bad.status, 400);
  const good = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: jpegBase64 }),
  });
  assert.equal(good.status, 200, `First scan: ${await good.text()}`);
  hang = true;
  const started = Date.now();
  const timed = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: jpegBase64 }),
  });
  assert.equal(timed.status, 504);
  assert.equal((await timed.json()).code, 'scanner_timeout');
  assert.ok(Date.now() - started < 11500, 'scan must terminate before the provider responds');
  assert.equal(calls, 2);
});

test('identity route has a daily budget bucket', async t => {
  const upstreamBase = await startUpstream(t, (req, res) => chatReply(res, {
    food_type: 'home_meal', food_name: 'Dal', description: 'That looks like dal.',
    confidence: 'medium',
  }));
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-key', POLLINATIONS_API_BASE: upstreamBase,
    SCANNER_USER_DAILY_LIMIT: '1',
  });
  const call = () => fetch(`${base}/scanner/identity`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ imageBase64: jpegBase64 }),
  });
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 429);
});

test('heic with metadata that cannot be stripped is rejected', async t => {
  const { base } = await startServer(t);
  const roomRes = await fetch(`${base}/rooms`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({ name: 'Test room', displayName: 'Friend' }),
  });
  assert.equal(roomRes.status, 201);
  const room = (await roomRes.json()).room;
  const heic = Buffer.concat([
    Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(8),
    Buffer.from('Exif'), Buffer.alloc(600, 3),
  ]);
  const sent = await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: authHeaders,
    body: JSON.stringify({
      kind: 'image', mimeType: 'image/heic', fileName: 'photo.heic',
      dataBase64: heic.toString('base64'),
    }),
  });
  assert.equal(sent.status, 422);
  assert.equal((await sent.json()).code, 'image_metadata_unstripped');
});

test('round five wiring stays in server source', () => {
  const source = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
  assert.match(source, /bumpMusicVersion\(musicRoomId\)/);
  assert.match(source, /broadcastRoomMessage\(roomId, message, user\.id\)/);
  assert.match(source, /TRANSCRIBE_PREAUTH_IP_MAX/);
  assert.match(source, /TRANSCRIBE_AUTH_GLOBAL_MAX/);
  assert.match(source, /sessionStillExists\(user\)/);
  assert.match(source, /diary_too_large/);
  assert.match(source, /scanner-identity-user-day/);
});
