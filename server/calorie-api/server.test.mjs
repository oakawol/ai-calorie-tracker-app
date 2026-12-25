import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const UPDATE_ID = '11111111-2222-4333-8444-555555555555';
const TOKEN = 'test-session-token';
const TOKEN2 = 'test-session-token-two';
const TOKEN3 = 'test-session-token-three';
// A real 128 by 96 JPEG. Scanner photos are transcoded server
// side to a 768 WebP copy before any model call, so a fake JPEG
// header no longer reaches the mocked upstream.
const REAL_SCANNER_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xABYAAEBAQEBAQEAAAAAAAAAAAAABAEDBwIFAQEBAQEBAQAAAAAAAAAAAAAAAQIFBAYQAQEBAAAAAAAAAAAAAAAAAAACAREBAQAAAAAAAAAAAAAAAAAAAAH/wAARCABgAIADARIAAhIAAxIA/9oADAMBAAIRAxEAPwD8mCHzlWu4O8shilUUQQzSgolkMUqiiGSzSqKIZDFKookhmlB3khilUUQyGaVRRLIYpVFEslmlB0EFAAAAAAAAHmckO1SvOO8EMVao7wQxSgohkMVao7wQxSqKIZDNKqKIIYpVHeWQzSqKIIYpVFEMhmlUUQyWKUHUQUAAAAAAAAeZSyHapXnFEMhmlBRBDFWqKIZLFKoohkMVaoohkMUoKIIYq1R3ghilUd4IYq1RRDIYpVRRDIZpVHYxkUAAAAAAAAeYwyHbpXnRRLJYpVFEEM0qjvBDFKo7wSzSqKIZDFKCiGQzSqKJIYq1R3hkMUqimGQxVoKIZLFKo7YYyKNAAAAAAAB5hDJduledFEslmlUUSyGKVRRBDNKo7ySxSqjvBLNKoohkMUqiiWSzSqKJZDFKCiCGaVRRLJYq1R3lksCj6AAAAAAAB5fLJduleYUSyWaVRRDIYq1RRBDFKo7ySxVoO8EMUqiiGQzSqKJZLFKoolkM0oKIIYpVHeSWaVR3klhao+hAAAAAAAH/2Q==';
// The server coalesces presence updates and cleans up cloud objects in
// background tasks. Await the observable result, not an arbitrary sleep.
async function waitForState(predicate, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const result = predicate();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.fail(`Timed out waiting for ${description}`);
}

let cachedVoiceBase64 = '';
async function realVoiceBase64() {
  if (cachedVoiceBase64) return cachedVoiceBase64;
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-voice-fixture-'));
  const file = path.join(dir, 'voice.m4a');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1', '-c:a', 'aac', file], { timeout: 30000 });
  cachedVoiceBase64 = fs.readFileSync(file).toString('base64');
  fs.rmSync(dir, { recursive: true, force: true });
  return cachedVoiceBase64;
}

async function startServer(t, extraEnv = {}, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-test-'));
  const dbPath = path.join(dir, 'calorie.db');
  const updatesDir = path.join(dir, 'updates');
  const manifestDir = path.join(updatesDir, 'production', '1.0.0', 'ios');
  const assetDir = path.join(updatesDir, 'assets', UPDATE_ID);
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.mkdirSync(assetDir, { recursive: true });
  const bundle = Buffer.from('fake-bundle-bytes');
  fs.writeFileSync(path.join(assetDir, 'abc123.hbc'), bundle);
  const manifest = {
    id: UPDATE_ID,
    createdAt: '2026-12-14T00:00:00.000+00:00',
    runtimeVersion: '1.0.0',
    launchAsset: {
      hash: crypto.createHash('sha256').update(bundle).digest('base64url').replace(/=+$/, ''),
      key: 'abc123',
      contentType: 'application/javascript',
      url: `https://oakawol.online/calorie-api/updates/assets/${UPDATE_ID}/abc123.hbc`,
    },
    assets: [],
    metadata: { channel: 'production' },
    extra: { expoClient: { name: 'Oakawol Calorie Tracker' }, scopeKey: 'https://oakawol.online' },
  };
  fs.writeFileSync(path.join(manifestDir, 'manifest.json'), JSON.stringify(manifest));

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run('user-1', 'friend@example.com', Date.now());
  const tokenHash = crypto.createHash('sha256').update(TOKEN).digest('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(tokenHash, 'user-1', Date.now() + 86400000, Date.now());
  for (const [id, email, token] of [['user-2', 'two@example.com', TOKEN2], ['user-3', 'three@example.com', TOKEN3]]) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(id, email, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(crypto.createHash('sha256').update(token).digest('hex'), id, Date.now() + 86400000, Date.now());
  }
  if (options.seedDb) options.seedDb(db);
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
      UPDATES_DIR: updatesDir,
      AUTH_SECRET: 'test-auth-secret-at-least-32-characters-long',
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
      if (res.ok) return { base, manifest, dir, dbPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('health reports scanner not configured and published update', async t => {
  const { base } = await startServer(t);
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.scannerConfigured, false);
  // No keys, no named models. Health chains come from actual keys.
  assert.equal(health.scannerModel, null);
  assert.equal(health.scannerFallbackModel, null);
  assert.equal(health.scannerSecondFallbackModel, null);
  assert.equal(health.scannerThirdFallbackModel, null);
  assert.deepEqual(health.scannerChain, []);
  assert.equal(health.scannerExtractionModel, null);
  assert.deepEqual(health.scannerExtractionChain, []);
  assert.equal(health.pollinationsConfigured, false);
  assert.equal(health.pollinationsModel, null);
  assert.equal(health.vercelGatewayConfigured, false);
  assert.equal(health.vercelGatewayModel, null);
  assert.equal(health.scannerProvider, null);
  assert.equal(health.scannerFallbackProvider, null);
  assert.equal(health.scannerVisionFallbackConfigured, false);
  assert.equal(health.scannerMultiImage, true);
  assert.equal(health.foodSpriteConfigured, false);
  assert.equal(health.foodSpriteModel, null);
  assert.equal(health.foodImageModel, null);
  assert.equal(health.foodImageStyleVersion, 'flux-food-v1');
  assert.equal(health.chatConfigured, false);
  assert.equal(health.chatModel, null);
  assert.equal(health.chatFallbackModel, null);
  assert.equal(health.typedLoggingModel, null);
  assert.equal(health.typedLoggingFallbackModel, null);
  assert.equal(health.typedLoggingSecondFallbackModel, null);
  assert.deepEqual(health.typedLoggingChain, []);
  assert.equal(health.voiceLoggingConfigured, false);
  assert.equal(health.voiceLoggingLiveModel, null);
  assert.equal(health.voiceLoggingParserModel, null);
  assert.equal(health.voiceLoggingParserFallbackModel, null);
  assert.equal(health.voiceLoggingParserSecondFallbackModel, null);
  assert.equal(health.coachVoiceConfigured, false);
  assert.equal(health.coachVoiceModel, null);
  assert.equal(health.coachVoiceFallbackModel, null);
  assert.equal(health.cohereConfigured, false);
  assert.equal(health.updatesPublished.ios.id, UPDATE_ID);
  assert.equal(health.updatesPublished.android, null);
});

test('diary save over an existing diary requires the exact base version', async t => {
  const { base } = await startServer(t);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const put = body => fetch(`${base}/diary`, { method: 'PUT', headers, body: JSON.stringify(body) });
  // First save with a null base is fine: no cloud diary exists yet.
  const first = await put({ data: { logs: [{ id: 'a' }] }, baseUpdatedAt: null });
  assert.equal(first.status, 200);
  const { updatedAt } = await first.json();
  assert.equal(typeof updatedAt, 'number');
  // A null or stale base must not overwrite the existing diary.
  const nullBase = await put({ data: { logs: [] }, baseUpdatedAt: null });
  assert.equal(nullBase.status, 409);
  const staleBase = await put({ data: { logs: [] }, baseUpdatedAt: updatedAt - 1 });
  assert.equal(staleBase.status, 409);
  const after = await (await fetch(`${base}/diary`, { headers })).json();
  assert.deepEqual(after.data, { logs: [{ id: 'a' }] });
  assert.equal(after.updatedAt, updatedAt);
  // The exact base the client merged from saves fine.
  const merged = await put({ data: { logs: [{ id: 'a' }, { id: 'b' }] }, baseUpdatedAt: updatedAt });
  assert.equal(merged.status, 200);
});

test('scanner requires login, then reports missing GEMINI_API_KEY clearly', async t => {
  const { base } = await startServer(t);
  const anonymous = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(anonymous.status, 401);
  const signedIn = await fetch(`${base}/scanner/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ text: '2 roti aur dal' }),
  });
  assert.equal(signedIn.status, 503);
  const body = await signedIn.json();
  assert.equal(body.code, 'scanner_not_configured');
  assert.match(body.error, /not configured/);
});

test('voice logging transcribes recorded audio then parses home meal with Qwen3.7 and no Exa', async t => {
  const calls = [];
  const estimate = {
    food_name: 'Roti aur dal', serving_description: '2 roti, 1 katori dal',
    estimated_calories: 420, protein_g: 16, carbs_g: 65, fat_g: 11,
    fiber_g: 8, sugar_g: 2, confidence: 'medium',
    ingredients: [
      { name: 'Roti', quantity: '2 roti', source: 'Typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
      { name: 'Dal', quantity: '1 katori dal', source: 'Typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 21, fat_g: 7, fiber_g: 4, sugar_g: 1 },
    ],
  };
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      const parsed = JSON.parse(body);
      if (String(req.url).includes('gemini-transcribe-1')) {
        assert.equal(parsed.generationConfig.audioTranscriptionConfig.mode, 'VERBATIM');
        assert.deepEqual(parsed.generationConfig.audioTranscriptionConfig.languageCodes, ['hi-IN', 'en-IN']);
        assert.equal(parsed.contents[0].parts[0].inlineData.mimeType, 'audio/wav');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '2 roti aur ek katori dal' }] } }] }));
      }
      assert.match(req.url, /chat\/completions/);
      assert.equal(parsed.model, 'alibaba/qwen3.7-flash');
      assert.equal(parsed.reasoning_effort, 'none');
      assert.match(parsed.messages[0].content, /2 roti aur ek katori dal/);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(estimate) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-key',
    GEMINI_API_BASE: upstreamBase,
    AI_GATEWAY_API_KEY: 'test-vercel-key',
    AI_GATEWAY_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
    EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const audioBase64 = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(3200, 4)]).toString('base64');
  const transcriptOnly = await (await fetch(`${base}/scanner/voice`, {
    method: 'POST', headers, body: JSON.stringify({ audioBase64, mimeType: 'audio/wav', transcriptOnly: true }),
  })).json();
  assert.equal(transcriptOnly.transcript, '2 roti aur ek katori dal');
  const result = await (await fetch(`${base}/scanner/voice`, {
    method: 'POST', headers, body: JSON.stringify({ text: transcriptOnly.transcript }),
  })).json();
  assert.equal(result.estimated_calories, 420);
  assert.equal(result.ingredients.length, 2);
  assert.equal(result.transcript, '2 roti aur ek katori dal');
  assert.match(calls[0], /gemini-transcribe-1/);
  assert.match(calls[1], /chat\/completions/);
  assert.equal(calls.some(url => String(url).startsWith('/exa-search')), false);
  assert.equal(result.source_badges, undefined);
});

test('food image requires login then reports missing Cloudflare config clearly', async t => {
  const { base } = await startServer(t);
  const anonymous = await fetch(`${base}/food-sprite`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Chapati and dal', quantity: '2 chapati and 1 bowl dal' }),
  });
  assert.equal(anonymous.status, 401);
  const signedIn = await fetch(`${base}/food-sprite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ name: 'Chapati and dal', quantity: '2 chapati and 1 bowl dal' }),
  });
  assert.equal(signedIn.status, 503);
  const body = await signedIn.json();
  assert.equal(body.code, 'food_sprite_not_configured');
  assert.match(body.error, /not configured/);
});

test('food image uses FLUX klein and caches by food quantity and style', async t => {
  let calls = 0;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    Buffer.alloc(2048, 7),
  ]);
  const upstream = http.createServer((req, res) => {
    let body = Buffer.alloc(0);
    req.on('data', chunk => { body = Buffer.concat([body, chunk]); });
    req.on('end', () => {
      calls += 1;
      assert.match(req.url, /flux-2-klein-4b/);
      assert.match(String(req.headers['content-type']), /multipart\/form-data/);
      assert.match(body.toString(), /no kawaii face/);
      assert.match(body.toString(), /[24] chapati and 1 bowl dal/);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, result: { image: png.toString('base64') } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const request = quantity => fetch(`${base}/food-sprite`, {
    method: 'POST', headers, body: JSON.stringify({ name: 'Chapati and dal', quantity }),
  });
  const [first, duplicate] = await Promise.all([request('2 chapati and 1 bowl dal'), request('2 chapati and 1 bowl dal')]);
  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 201);
  const firstBody = await first.json();
  const duplicateBody = await duplicate.json();
  assert.equal(firstBody.key, duplicateBody.key);
  assert.equal(firstBody.model, '@cf/black-forest-labs/flux-2-klein-4b');
  assert.equal(calls, 1);
  const cached = await request('2 chapati and 1 bowl dal');
  assert.equal(cached.status, 200);
  assert.equal((await cached.json()).cached, true);
  assert.equal(calls, 1);
  const differentQuantity = await request('4 chapati and 1 bowl dal');
  assert.equal(differentQuantity.status, 201);
  assert.notEqual((await differentQuantity.json()).key, firstBody.key);
  assert.equal(calls, 2);
  const image = await fetch(`${base}/food-sprite/${firstBody.key}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(image.status, 200);
  assert.ok((await image.arrayBuffer()).byteLength >= 1024);
});

test('update manifest serves multipart, json, 204 and assets per protocol v1', async t => {
  const { base, manifest } = await startServer(t);
  const headers = {
    'Expo-Platform': 'ios',
    'Expo-Runtime-Version': '1.0.0',
    'Expo-Channel-Name': 'production',
    'Expo-Protocol-Version': '1',
  };
  const multipart = await fetch(`${base}/updates/manifest`, {
    headers: { ...headers, Accept: 'multipart/mixed,application/expo+json,application/json' },
  });
  assert.equal(multipart.status, 200);
  assert.match(multipart.headers.get('content-type'), /^multipart\/mixed; boundary=/);
  assert.equal(multipart.headers.get('expo-protocol-version'), '1');
  assert.equal(multipart.headers.get('expo-sfv-version'), '0');
  const multipartBody = await multipart.text();
  assert.match(multipartBody, /name="manifest"/);
  assert.match(multipartBody, /name="extensions"/);
  assert.ok(multipartBody.includes(UPDATE_ID));

  const jsonRes = await fetch(`${base}/updates/manifest`, {
    headers: { ...headers, Accept: 'application/expo+json' },
  });
  assert.equal(jsonRes.status, 200);
  assert.deepEqual(await jsonRes.json(), manifest);

  const current = await fetch(`${base}/updates/manifest`, {
    headers: { ...headers, Accept: 'multipart/mixed', 'Expo-Current-Update-ID': UPDATE_ID },
  });
  assert.equal(current.status, 204);

  const wrongRuntime = await fetch(`${base}/updates/manifest`, {
    headers: { ...headers, 'Expo-Runtime-Version': '2.0.0', Accept: 'multipart/mixed' },
  });
  assert.equal(wrongRuntime.status, 204);

  const badPlatform = await fetch(`${base}/updates/manifest`, {
    headers: { ...headers, 'Expo-Platform': 'web', Accept: 'multipart/mixed' },
  });
  assert.equal(badPlatform.status, 400);

  const asset = await fetch(`${base}/updates/assets/${UPDATE_ID}/abc123.hbc`);
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('content-type'), 'application/javascript');
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal(await asset.text(), 'fake-bundle-bytes');

  const traversal = await fetch(`${base}/updates/assets/${UPDATE_ID}/..%2Fmanifest.json`);
  assert.equal(traversal.status, 404);
});

test('weekly report PDF is a valid binary PDF and attachment declares its type', async () => {
  const { weeklyReportPdf, weeklyReportAttachment, weekRange } = await import('./report.mjs');
  const diary = {
    profile: { displayName: 'Aviral' },
    goals: { calories: 1873, protein: 110 },
    logs: [{ date: '2026-12-14', name: 'Paneer', foodId: 'indian-paneer', serving: '4 x 100g', macros: { calories: 1452, protein: 76, carbs: 104, fat: 81 } }],
    waterLogs: [],
    weights: [],
  };
  const { pdf } = weeklyReportPdf(diary, weekRange(new Date('2026-12-21T02:35:00Z')));
  assert.equal(pdf.subarray(0, 8).toString('latin1'), '%PDF-1.4');
  // Binary comment line right after the header.
  assert.ok(pdf[9] === 0x25 && pdf[10] > 0x7f, 'binary marker present');
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
  // Every xref offset must point exactly at its object header.
  const text = pdf.toString('latin1');
  const offsets = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  assert.ok(offsets.length >= 6);
  offsets.forEach((offset, i) => {
    assert.ok(text.startsWith(`${i + 1} 0 obj`, offset), `object ${i + 1} offset`);
  });
  // Declared stream lengths must match the real stream bytes on all pages.
  const streamMatches = [...text.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)];
  // Six designed page streams plus the shared app logo image stream.
  assert.equal(streamMatches.length, 7, 'six designed pages plus logo image');
  for (const streamMatch of streamMatches) {
    assert.equal(Number(streamMatch[1]), Buffer.byteLength(streamMatch[2], 'latin1'));
  }
  assert.equal((text.match(/\/Type \/Page \/Parent \d+ 0 R /g) || []).length, 6);
  // Every page Parent must be an indirect reference. A bare "/Parent 5"
  // opens on desktop but iOS PDFKit rejects the file outright.
  assert.ok(/\/Type \/Page \/Parent \d+ 0 R /.test(text), 'page parent is an indirect reference');
  assert.ok(!/\/Parent \d+ \//.test(text), 'no bare page parent number');
  // The email attachment must say it is a PDF so phone mail apps open it.
  const attachment = weeklyReportAttachment(pdf);
  assert.equal(attachment.filename, 'oakawol-weekly-report.pdf');
  assert.equal(attachment.content_type, 'application/pdf');
  assert.ok(Buffer.from(attachment.content, 'base64').equals(pdf));
});

test('weekly report uses entered dinner shake fiber exactly', async () => {
  const { buildWeeklyReport, weekRange } = await import('./report.mjs');
  const report = buildWeeklyReport({
    profile: {}, goals: {}, waterLogs: [], weights: [],
    logs: [
      { date: '2026-12-16', name: 'Lunch', meal: 'lunch', serving: '1 serving', fiber: 4, macros: { calories: 1116, protein: 35, carbs: 127, fat: 51 } },
      { date: '2026-12-16', name: 'Shake', meal: 'dinner', serving: '1 × 1 glass (1 serving)', fiber: 30, sugar: 5, sodiumMg: 250, saturatedFat: 1, macros: { calories: 447, protein: 30, carbs: 60, fat: 10 } },
    ],
  }, weekRange(new Date('2026-12-21T09:30:00Z')));
  assert.equal(report.totals.calories, 1563);
  assert.equal(report.totals.fiber, 34);
  assert.equal(report.micros.sugar_g, 5);
  assert.equal(report.micros.sodium_mg, 250);
});

test('AI chat requires login and uses Cloudflare with session affinity and history', async t => {
  const { createServer } = await import('node:http');
  let seenAffinity = '';
  let seenModelPath = '';
  let seenSystem = '';
  let upstreamCalls = 0;
  let monsterCalls = 0;
  const upstream = createServer((req, res) => {
    seenAffinity = req.headers['x-session-affinity'] || '';
    seenModelPath = req.url || '';
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      seenSystem = body.messages[0].content;
      upstreamCalls += 1;
      const last = body.messages.at(-1).content;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (last === 'Monster peelu kya') {
        monsterCalls += 1;
        if (monsterCalls === 1) {
          res.end(JSON.stringify({ success: true, result: { choices: [{ message: { content: '', reasoning_content: 'thinking only' } }] } }));
          return;
        }
        res.end(JSON.stringify({ success: true, result: { choices: [{ message: { content: [{ type: 'text', text: 'Tum kabhi kabhi pee sakte ho. Caffeine aur sugar zyada hota hai. Label par calories check karo aur raat ko avoid karo.' }] } }] } }));
        return;
      }
      res.end(JSON.stringify({ success: true, result: { response: 'Protein 82 g bacha hai bhai.' } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamPort = upstream.address().port;
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-cloudflare-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: `http://127.0.0.1:${upstreamPort}`,
  });

  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.chatConfigured, true);
  // Cloudflare only here: chat names the Cloudflare model, never
  // a Gemini model whose key does not exist.
  assert.equal(health.chatModel, '@cf/google/gemma-4-26b-a4b-it');
  assert.equal(health.chatFallbackModel, null);

  const anonymous = await fetch(`${base}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'hi', context: 'ctx', sessionId: 's1' }),
  });
  assert.equal(anonymous.status, 401);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const sent = await fetch(`${base}/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message: 'Protein kitna bacha?', context: 'Today protein 28 g of 110 g.', sessionId: 'phone-session', clientMessageId: 'protein-send-1' }),
  });
  assert.equal(sent.status, 200);
  const sentBody = await sent.json();
  assert.equal(sentBody.reply, 'Protein 82 g bacha hai bhai.');
  assert.equal(sentBody.provider, 'cloudflare');
  assert.equal(sentBody.modeUsed, 'fast');
  assert.equal(sentBody.smartAvailable, false);
  assert.ok(sentBody.conversationId);
  assert.equal(sentBody.conversation.id, sentBody.conversationId);
  assert.equal(sentBody.conversation.title, 'Protein kitna bacha?');
  assert.equal(sentBody.conversation.messageCount, 2);
  assert.match(seenModelPath, /@cf\/google\/gemma-4-26b-a4b-it$/);
  assert.ok(seenAffinity.length >= 16);
  assert.ok(!seenAffinity.includes('user-1'));
  assert.match(seenSystem, /Today protein 28 g/);

  const callsBeforeDuplicate = upstreamCalls;
  const duplicate = await fetch(`${base}/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message: 'Protein kitna bacha?', context: 'Today protein 28 g of 110 g.', sessionId: 'phone-session', clientMessageId: 'protein-send-1' }),
  });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  assert.equal(upstreamCalls, callsBeforeDuplicate);

  const monster = await fetch(`${base}/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message: 'Monster peelu kya', context: 'Today calories 1200 of 1873. Protein 15 g of 110 g. Sleep 7 hours.', sessionId: 'phone-session', clientMessageId: 'monster-send-1', conversationId: sentBody.conversationId, mode: 'fast' }),
  });
  assert.equal(monster.status, 200);
  const monsterBody = await monster.json();
  assert.match(monsterBody.reply, /Caffeine/);
  assert.equal(monsterCalls, 2);
  assert.match(seenSystem, /Always reply in English/);
  assert.match(seenSystem, /Never claim that you added water or food/);
  assert.match(seenSystem, /app itself handles supported actions locally/);

  const history = await (await fetch(`${base}/chat/history`, { headers })).json();
  assert.equal(history.conversationId, sentBody.conversationId);
  assert.equal(history.conversations.length, 1);
  assert.equal(history.conversations[0].messageCount, 4);
  assert.equal(history.messages.length, 4);
  assert.equal(history.messages.filter(message => message.content === 'Protein kitna bacha?').length, 1);
  assert.equal(history.messages.filter(message => message.content === 'Monster peelu kya').length, 1);
  assert.equal(history.messages[0].role, 'user');
  assert.equal(history.messages[1].role, 'assistant');

  const cleared = await fetch(`${base}/chat/history`, { method: 'DELETE', headers });
  assert.equal(cleared.status, 200);
  const afterClear = await (await fetch(`${base}/chat/history`, { headers })).json();
  assert.equal(afterClear.messages.length, 0);
  assert.deepEqual(afterClear.conversations, []);
  assert.equal(afterClear.conversationId, null);
});

test('AI chat tries Gemini Flash Lite first and falls back to Gemma', async t => {
  const { createServer } = await import('node:http');
  let geminiCalls = 0;
  let cloudflareCalls = 0;
  const calls = [];
  const upstream = createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      calls.push(req.url);
      if (String(req.url).includes('gemini-3.5-flash-lite')) {
        geminiCalls += 1;
        const prompt = body.contents[0].parts[0].text;
        if (prompt.includes('fallback please')) {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'quota' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Gemini jawab mil gaya.' }) }] } }] }));
        return;
      }
      cloudflareCalls += 1;
      assert.match(req.url, /gemma-4-26b-a4b-it/);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, result: { response: 'Gemma fallback jawab mil gaya.' } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-cloudflare-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: upstreamBase,
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
    COHERE_API_KEY: 'ignored-cohere-key',
  });
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.cohereConfigured, true);
  assert.equal(health.chatModel, 'gemini-3.5-flash-lite');
  assert.equal(health.chatFallbackModel, '@cf/google/gemma-4-26b-a4b-it');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const first = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'Monster peelu kya', context: 'Protein 15 g of 110 g.', sessionId: 's1', clientMessageId: 'gemini-first-1', mode: 'smart' }) });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.provider, 'gemini');
  assert.equal(firstBody.model, 'gemini-3.5-flash-lite');
  assert.equal(firstBody.modeUsed, 'smart');
  assert.equal(firstBody.smartAvailable, true);
  assert.equal(cloudflareCalls, 0);
  const fallback = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'fallback please', context: 'ctx', sessionId: 's1', clientMessageId: 'gemma-fallback-1', conversationId: firstBody.conversationId, mode: 'smart' }) });
  assert.equal(fallback.status, 200);
  const fallbackBody = await fallback.json();
  assert.equal(fallbackBody.provider, 'cloudflare');
  assert.equal(fallbackBody.model, '@cf/google/gemma-4-26b-a4b-it');
  assert.equal(fallbackBody.modeUsed, 'fast');
  assert.equal(fallbackBody.smartAvailable, true);
  assert.equal(geminiCalls, 2);
  assert.equal(cloudflareCalls, 1);
  const fast = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'fast wala jawab do', context: 'ctx', sessionId: 's1', clientMessageId: 'gemini-fast-1', mode: 'fast' }) });
  assert.equal(fast.status, 200);
  const fastBody = await fast.json();
  assert.equal(fastBody.provider, 'gemini');
  assert.equal(fastBody.modeUsed, 'fast');
  assert.equal(cloudflareCalls, 1);
  assert.match(calls[0], /gemini-3.5-flash-lite/);
  assert.match(calls[1], /gemini-3.5-flash-lite/);
  assert.match(calls[2], /gemma-4-26b-a4b-it/);
  assert.match(calls[3], /gemini-3.5-flash-lite/);
});

test('AI chat uses Gemini before Gemma without eating rate bucket', async t => {
  let cloudflareCalls = 0;
  let geminiCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      if (String(req.url).includes('gemini-3.5-flash-lite')) {
        geminiCalls += 1;
        const prompt = JSON.parse(body).contents[0].parts[0].text;
        const reply = prompt.includes('mera weight kitna hai') ? 'Tumhara weight context me 68 kg hai.' : 'Hello bhai. Aaj kya khaya?';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply }) }] } }] }));
        return;
      }
      cloudflareCalls += 1;
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'quota' }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-cloudflare-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: upstreamBase,
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const hello = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'hello', context: 'Weight 68 kg.', sessionId: 's1', clientMessageId: 'quota-hello-1', mode: 'fast' }) });
  assert.equal(hello.status, 200);
  const helloBody = await hello.json();
  assert.equal(helloBody.provider, 'gemini');
  assert.match(helloBody.reply, /Hello/);
  const weight = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'mera weight kitna hai', context: 'Weight 68 kg.', sessionId: 's1', clientMessageId: 'quota-weight-1', conversationId: helloBody.conversationId, mode: 'fast' }) });
  assert.equal(weight.status, 200);
  assert.match((await weight.json()).reply, /68 kg/);
  assert.equal(cloudflareCalls, 0);
  assert.equal(geminiCalls, 2);
});

test('food photo and label go straight to Gemini', async t => {
  let geminiCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const parsed = JSON.parse(body);
      if (parsed.tools) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }));
      }
      geminiCalls += 1;
      assert.match(req.url, /gemini-3.5-flash-lite/);
      assert.ok(parsed.contents[0].parts.some(part => part.inlineData));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ food_name: 'Gemini Apple', serving_description: '1 apple', estimated_calories: 96, protein_g: 0.5, carbs_g: 25, fat_g: 0.3, fiber_g: 4.4, sugar_g: 19, ingredients: [{ name: 'Apple', quantity: '1 apple', source: 'USDA', estimated_calories: 96, protein_g: 0.5, carbs_g: 25, fat_g: 0.3, fiber_g: 4.4, sugar_g: 19 }], confidence: 'medium' }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-key', GEMINI_API_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const imageBase64 = REAL_SCANNER_JPEG_BASE64;
  const first = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64 }) })).json();
  assert.equal(first.food_name, 'Gemini Apple');
  const second = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64, kind: 'label' }) })).json();
  assert.equal(second.food_name, 'Gemini Apple');
  assert.equal(geminiCalls, 2);
});

test('meal photo without Qwen key starts with Gemini then Command', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      if (String(req.url).includes('gemini-3.5-flash-lite')) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'quota' } }));
      }
      assert.equal(req.url, '/v2/chat');
      const parsed = JSON.parse(body);
      assert.equal(parsed.model, 'command-a-vision-07-2025');
      assert.equal(parsed.messages[0].content.filter(part => part.type === 'image_url').length, 1);
      const estimate = {
        food_name: 'Command Apple', serving_description: '1 apple', estimated_calories: 95,
        protein_g: 0.5, carbs_g: 25, fat_g: 0.3, fiber_g: 4.4, sugar_g: 19,
        ingredients: [{ name: 'Apple', quantity: '1 apple', source: 'USDA', estimated_calories: 95, protein_g: 0.5, carbs_g: 25, fat_g: 0.3, fiber_g: 4.4, sugar_g: 19 }],
        confidence: 'high',
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: { content: [{ type: 'text', text: JSON.stringify(estimate) }] } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
    COHERE_API_KEY: 'test-cohere-key',
    COHERE_API_BASE: upstreamBase,
    CLOUDFLARE_API_TOKEN: 'test-cloudflare-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const imageBase64 = REAL_SCANNER_JPEG_BASE64;
  const response = await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64 }) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).food_name, 'Command Apple');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /gemini-3.5-flash-lite/);
  assert.equal(calls[1], '/v2/chat');
  assert.equal(calls.some(url => url.includes('gemma-4') || url.includes('gemini-3.1')), false);
});

test('front pack photo keeps exact product and asks for unknown pack weight', async t => {
  const upstream = http.createServer((req, res) => {
    if (String(req.url).startsWith('/search?') || String(req.url).startsWith('/cgi/search.pl?')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ hits: [] })); }
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const parsed = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (parsed.tools?.[0]?.google_search) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ exact_match: false }) }] } }] }));
      }
      if (parsed.contents[0].parts[0].text.includes('Read only the packaged food identity')) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          packaged: true, brand: 'No!ce', food_name: 'No!ce Salted Tapioca Chips No Palm Oil', claims: ['No Palm Oil']
        }) }] } }] }));
      }
      assert.match(parsed.contents[0].parts[0].text, /exact brand and exact product/);
      const estimate = { food_name: 'No!ce Salted Tapioca Chips No Palm Oil', brand: 'No!ce', serving_description: '1 pack (~100g)', quantity: '100 g', serving_grams: 100, needs_pack_weight: true, estimated_calories: 140, protein_g: 1, carbs_g: 20, fat_g: 6.5, sodium_mg: 999, saturated_fat_g: 9, confidence: 'high' };
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(estimate) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const imageBase64 = REAL_SCANNER_JPEG_BASE64;
  const result = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64 }) })).json();
  assert.equal(result.food_name, 'No!ce Salted Tapioca Chips No Palm Oil');
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.serving_description, '1 pack');
  assert.equal(result.quantity, undefined);
  assert.equal(result.serving_grams, undefined);
  assert.equal(result.sodium_mg, undefined);
  assert.equal(result.saturated_fat_g, undefined);
  assert.equal(result.confidence, 'medium');
});


test('front only Kurkure returns unknown pack without Google grounding', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      if (String(req.url).startsWith('/search?') || String(req.url).startsWith('/cgi/search.pl')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ hits: [], products: [] })); }
      const parsed = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (parsed.tools?.[0]?.google_search) {
        assert.match(parsed.contents[0].parts[0].text, /Rs20|₹20|price_inr/);
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20,
          candidate_weights_g: [56, 56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) }] }, groundingMetadata: { webSearchQueries: ['Kurkure Jowar Puffs Chatpata Masala 20 INR pack weight'], searchEntryPoint: { renderedContent: '<a href="https://vertexaisearch.cloud.google.com/grounding-api-redirect/test">Search</a>' } } }] }));
      }
      assert.match(req.url, /gemini-3.5-flash-lite/);
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
        claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], printed_per_serve_calories: 104,
        serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium'
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key', GEMINI_API_BASE: upstreamBase,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const result = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }) })).json();
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.pack_weight_grams, undefined);
  assert.equal(result.fiber_g, undefined);
});


test('old Google Search keys never run, Exa then Open Food Facts only', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/search?') || String(req.url).startsWith('/cgi/search.pl')) {
        return res.end(JSON.stringify({ hits: [], products: [] }));
      }
      const parsed = JSON.parse(body);
      assert.equal(parsed.tools, undefined);
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
        claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], printed_per_serve_calories: 104,
        serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium'
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key', GEMINI_API_BASE: upstreamBase,
    GOOGLE_SEARCH_API_KEY: 'test-google-search-key', GOOGLE_SEARCH_CX: 'test-search-engine',
    GOOGLE_SEARCH_API_BASE: `${upstreamBase}/customsearch`, OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const result = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }) })).json();
  // No Exa key, so Open Food Facts is the only search. The old
  // Google keys in the environment start no custom search.
  assert.equal(calls.some(url => url.startsWith('/customsearch')), false);
  assert.ok(calls.some(url => url.startsWith('/search?')));
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.pack_weight_grams, undefined);
  assert.deepEqual(result.source_badges, ['front', 'unknown']);
});


test('configured Exa search runs first and exact packet result is cached', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        assert.equal(req.headers['x-api-key'], 'test-exa-key');
        const parsed = JSON.parse(body);
        assert.equal(parsed.type, 'lite');
        assert.equal(parsed.userLocation, 'IN');
        assert.ok(parsed.includeDomains.includes('blinkit.com'));
        assert.equal(parsed.numResults, 10);
        assert.match(parsed.contents.highlights.query, /sodium/);
        assert.match(parsed.query, /Kurkure/);
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      const parsed = JSON.parse(body);
      assert.equal(parsed.tools, undefined);
      const prompt = parsed.contents[0].parts.map(part => part.text || '').join('\n');
      if (prompt.includes('exa search results')) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20,
          candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) }] } }] }));
      }
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
        claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], printed_per_serve_calories: 104,
        serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium'
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key', GEMINI_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const request = () => fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }) }).then(response => response.json());
  const first = await request();
  assert.equal(calls.length, 3);
  assert.match(calls[0], /gemini-3.5-flash-lite/);
  assert.match(calls[1], /^\/exa-search/);
  assert.match(calls[2], /gemini-3.5-flash-lite/);
  assert.equal(first.pack_weight_grams, 56.2);
  assert.equal(first.estimated_calories, 292);
  assert.deepEqual(first.source_badges, ['front', 'web_search', 'unknown']);
  const second = await request();
  assert.equal(calls.length, 4);
  assert.match(calls[3], /gemini-3.5-flash-lite/);
  assert.equal(second.pack_weight_grams, 56.2);
  assert.deepEqual(second.source_badges, ['front', 'web_search', 'unknown']);
});


test('identity rescue searches Exa when full Gemini and Command estimates fail', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      if (String(req.url).startsWith('/exa-search')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      if (String(req.url).startsWith('/v2/chat')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ message: { content: [{ type: 'text', text: JSON.stringify({ food_name: 'Unknown' }) }] } }));
      }
      if (!body) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ hits: [], products: [] }));
      }
      const parsed = JSON.parse(body);
      const prompt = parsed.contents[0].parts.map(part => part.text || '').join('\n');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (prompt.includes('Read only the packaged food identity')) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          packaged: true, brand: 'Kurkure', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
          product_variant: 'Chatpata Masala', price_inr: 20, claims: ['Made with No Palm Oil'], printed_per_serve_calories: 104,
        }) }] } }] }));
      }
      if (prompt.includes('exa search results')) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) }] } }] }));
      }
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'Unknown', serving_description: '1 pack', estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'low'
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
    COHERE_API_KEY: 'test-cohere-key',
    COHERE_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
    EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pack_weight_grams, 56.2);
  assert.equal(result.estimated_calories, 292);
  assert.deepEqual(result.source_badges, ['front', 'web_search', 'unknown']);
  assert.ok(calls.some(url => String(url).startsWith('/exa-search')));
});



test('GPT-6 Luna reads photo first and extracts Exa packet nutrition first', async t => {
  const models = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      assert.equal(parsed.model, 'openai/gpt-6-luna');
      assert.ok(['low', 'medium'].includes(parsed.reasoning_effort));
      assert.ok(parsed.max_tokens >= 2000);
      const prompt = typeof parsed.messages[0].content === 'string'
        ? parsed.messages[0].content
        : parsed.messages[0].content.map(part => part.text || '').join('\n');
      if (prompt.includes('exa search results')) {
        assert.equal(Array.isArray(parsed.messages[0].content), true);
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20,
          candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) } }] }));
      }
      assert.equal(parsed.messages[0].content.filter(part => part.type === 'image_url').length, 1);
      return res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify({
        food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: '20',
        claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'], printed_per_serve_calories: '104',
        serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium'
      }) + '\n```' } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key',
    AI_GATEWAY_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key',
    POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
    EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.pollinationsConfigured, true);
  assert.equal(health.scannerModel, 'openai/gpt-6-luna');
  assert.equal(health.scannerFallbackModel, 'alibaba/qwen3.7-flash');
  // Only Luna and Qwen keys exist here, so Gemini and Command
  // are not named as fallbacks that cannot run.
  assert.equal(health.scannerSecondFallbackModel, null);
  assert.equal(health.scannerThirdFallbackModel, null);
  assert.deepEqual(health.scannerChain, ['openai/gpt-6-luna', 'alibaba/qwen3.7-flash']);
  assert.equal(health.scannerExtractionModel, 'openai/gpt-6-luna');
  assert.equal(health.scannerExtractionFallbackModel, 'alibaba/qwen3.7-flash');
  assert.equal(health.scannerProvider, 'pollinations');
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pack_weight_grams, 56.2);
  assert.equal(result.estimated_calories, 292);
  assert.deepEqual(models, ['openai/gpt-6-luna', 'openai/gpt-6-luna']);
});


test('GPT-6 Luna mixed meal searches packet component once and preserves home food', async t => {
  const models = [];
  let exaCalls = 0;
  const mixed = {
    food_type: 'mixed',
    food_name: 'Dal rice and Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
    claims: ['Made with No Palm Oil'],
    serving_description: '1 plate dal rice and 1 pack Kurkure',
    serving_grams: 406.2, quantity: '1 plate and 1 pack', needs_pack_weight: true,
    estimated_calories: 554, protein_g: 17, carbs_g: 84, fat_g: 17,
    unknown_nutrients: ['fiber', 'sugar'],
    ingredients: [
      { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
      { name: 'Rice', quantity: '1 plate', source: 'typical recipe estimate', estimated_calories: 270, protein_g: 6, carbs_g: 48, fat_g: 6, fiber_g: 2, sugar_g: 1 },
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6 },
    ],
    confidence: 'medium', source_badges: ['front', 'unknown'],
  };
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        const query = JSON.parse(body).query;
        assert.match(query, /Kurkure Jowar Puffs Chatpata Masala/);
        assert.doesNotMatch(query, /Dal rice/);
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      assert.equal(parsed.model, 'openai/gpt-6-luna');
      const prompt = typeof parsed.messages[0].content === 'string'
        ? parsed.messages[0].content
        : parsed.messages[0].content.map(part => part.text || '').join('\n');
      if (prompt.includes('exa search results')) {
        assert.match(prompt, /Search only the packaged component/);
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20,
          candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) } }] }));
      }
      assert.match(prompt, /For mixed, ingredients are mandatory/);
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(mixed) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-pollinations-key',
    POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
    EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.food_type, 'mixed');
  assert.equal(result.serving_description, '1 plate dal rice and 1 pack Kurkure');
  assert.equal(result.serving_grams, 406.2);
  assert.equal(result.pack_weight_grams, 56.2);
  assert.equal(result.needs_pack_weight, undefined);
  assert.equal(result.estimated_calories, 742);
  assert.equal(result.fiber_g, undefined);
  assert.equal(result.sodium_mg, undefined);
  assert.deepEqual(result.unknown_nutrients, ['fiber']);
  assert.deepEqual(result.source_badges, ['front', 'web_search', 'unknown']);
  assert.equal(result.ingredients.length, 3);
  assert.deepEqual(result.ingredients[0], mixed.ingredients[0]);
  assert.equal(result.ingredients[2].estimated_calories, 292);
  assert.equal(exaCalls, 1);
  assert.deepEqual(models, ['openai/gpt-6-luna', 'openai/gpt-6-luna']);
});

test('GPT-6 Luna home meal never searches and mixed search failure preserves meal', async t => {
  const models = [];
  let exaCalls = 0;
  let visionCalls = 0;
  const home = {
    food_type: 'home_meal', food_name: 'Paneer and roti', brand: 'Amul',
    serving_description: '100 g paneer and 2 roti', serving_grams: 160,
    needs_pack_weight: true, pack_weight_grams: 500,
    estimated_calories: 505, protein_g: 24.3, carbs_g: 45.2, fat_g: 24.8,
    fiber_g: 4, sugar_g: 2,
    ingredients: [
      { name: 'Paneer', quantity: '100 g', source: 'typical recipe estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8, fiber_g: 0, sugar_g: 1 },
      { name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
    ],
    confidence: 'medium', source_badges: ['front', 'unknown'],
  };
  const mixed = {
    food_type: 'mixed',
    food_name: 'Dal rice and Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
    serving_description: '1 plate dal rice and 1 pack Kurkure',
    serving_grams: 406.2, quantity: '1 plate and 1 pack', needs_pack_weight: true,
    estimated_calories: 554, protein_g: 17, carbs_g: 84, fat_g: 17,
    unknown_nutrients: ['fiber', 'sugar'],
    ingredients: [
      { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
      { name: 'Rice', quantity: '1 plate', source: 'typical recipe estimate', estimated_calories: 270, protein_g: 6, carbs_g: 48, fat_g: 6, fiber_g: 2, sugar_g: 1 },
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6 },
    ],
    confidence: 'medium', source_badges: ['front', 'unknown'],
  };
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        return res.end(JSON.stringify({ results: [] }));
      }
      if (String(req.url).startsWith('/search?') || String(req.url).startsWith('/cgi/search.pl')) {
        return res.end(JSON.stringify({ hits: [], products: [] }));
      }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      assert.equal(parsed.model, 'openai/gpt-6-luna');
      visionCalls += 1;
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(visionCalls === 1 ? home : mixed) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-pollinations-key',
    POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key',
    EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const request = () => fetch(`${base}/scanner/photo`, {
    method: 'POST', headers,
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  }).then(response => response.json());

  const homeResult = await request();
  assert.equal(homeResult.food_type, 'home_meal');
  assert.equal(homeResult.serving_description, '100 g paneer and 2 roti');
  assert.equal(homeResult.needs_pack_weight, undefined);
  assert.equal(homeResult.pack_weight_grams, undefined);
  assert.equal(homeResult.ingredients.length, 2);
  assert.equal(exaCalls, 0);

  const mixedResult = await request();
  assert.equal(mixedResult.food_type, 'mixed');
  assert.equal(mixedResult.serving_description, '1 plate dal rice and 1 pack Kurkure');
  assert.equal(mixedResult.serving_grams, 406.2);
  assert.equal(mixedResult.estimated_calories, 554);
  assert.equal(mixedResult.needs_pack_weight, true);
  assert.deepEqual(mixedResult.unknown_nutrients, ['fiber', 'sugar']);
  assert.deepEqual(mixedResult.source_badges, ['front', 'unknown']);
  assert.equal(mixedResult.ingredients.length, 3);
  assert.equal(exaCalls, 1);
  assert.deepEqual(models, ['openai/gpt-6-luna', 'openai/gpt-6-luna']);
});

test('GPT-6 Luna invalid JSON falls back to Qwen3.7 Vercel', async t => {
  const models = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (parsed.model === 'openai/gpt-6-luna') {
        assert.equal(parsed.reasoning_effort, 'medium');
        assert.ok(parsed.max_tokens >= 2000);
        return res.end(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }));
      }
      assert.equal(parsed.model, 'alibaba/qwen3.7-flash');
      assert.equal(parsed.reasoning_effort, 'none');
      assert.ok(parsed.max_completion_tokens >= 2000);
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        food_name: 'Dal and chapati', serving_description: '1 plate', quantity: '1 plate',
        estimated_calories: 520, protein_g: 18, carbs_g: 78, fat_g: 14, fiber_g: 9, sugar_g: 4,
        confidence: 'medium',
        ingredients: [
          { name: 'Dal', quantity: '1 bowl', estimated_calories: 220, protein_g: 12, carbs_g: 30, fat_g: 6, fiber_g: 7, sugar_g: 3 },
          { name: 'Chapati', quantity: '3 pieces', estimated_calories: 300, protein_g: 6, carbs_g: 48, fat_g: 8, fiber_g: 2, sugar_g: 1 },
        ],
      }) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-pollinations-key',
    POLLINATIONS_API_BASE: upstreamBase,
    AI_GATEWAY_API_KEY: 'test-vercel-key',
    AI_GATEWAY_API_BASE: upstreamBase,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).food_name, 'Dal and chapati');
  assert.deepEqual(models, ['openai/gpt-6-luna', 'alibaba/qwen3.7-flash']);
});

test('Vercel Qwen3.7 reads photo first with reasoning none', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/chat/completions')) {
        const parsed = JSON.parse(body);
        assert.equal(parsed.model, 'alibaba/qwen3.7-flash');
        assert.equal(parsed.reasoning_effort, 'none');
        assert.ok(parsed.max_completion_tokens >= 2000);
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          food_name: 'Dal and chapati', serving_description: '1 plate', quantity: '1 plate',
          estimated_calories: 520, protein_g: 18, carbs_g: 78, fat_g: 14, fiber_g: 9, sugar_g: 4,
          sodium_mg: 620, saturated_fat_g: 3, confidence: 'medium',
          ingredients: [
            { name: 'Dal', quantity: '1 bowl', estimated_calories: 220, protein_g: 12, carbs_g: 30, fat_g: 6, fiber_g: 7, sugar_g: 3, sodium_mg: 420, saturated_fat_g: 1 },
            { name: 'Chapati', quantity: '3 pieces', estimated_calories: 300, protein_g: 6, carbs_g: 48, fat_g: 8, fiber_g: 2, sugar_g: 1, sodium_mg: 200, saturated_fat_g: 2 },
          ],
        }) } }] }));
      }
      if (String(req.url).startsWith('/v2/chat')) {
        return res.end(JSON.stringify({ message: { content: [{ type: 'text', text: JSON.stringify({ food_name: 'Unknown' }) }] } }));
      }
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'Unknown', serving_description: '1 plate', estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'low'
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key', GEMINI_API_BASE: upstreamBase,
    COHERE_API_KEY: 'test-cohere-key', COHERE_API_BASE: upstreamBase,
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.vercelGatewayConfigured, true);
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.food_name, 'Dal and chapati');
  assert.equal(result.estimated_calories, 520);
  assert.ok(String(calls[0]).startsWith('/chat/completions'));
});


test('packet search once per scan: differing fallback identity stays unknown', async t => {
  const models = [];
  let exaCalls = 0;
  let offCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        const parsed = JSON.parse(body);
        if (/Matpata/.test(parsed.query)) return res.end(JSON.stringify({ results: [] }));
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      if (!body) { offCalls += 1; return res.end(JSON.stringify({ hits: [], products: [] })); }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      const prompt = typeof parsed.messages[0].content === 'string'
        ? parsed.messages[0].content
        : parsed.messages[0].content.map(part => part.text || '').join('\n');
      if (prompt.includes('exa search results')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: ['Made with No Palm Oil'], pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) } }] }));
      }
      const variant = parsed.model === 'openai/gpt-6-luna' ? 'Matpata Masala' : 'Chatpata Masala';
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        food_name: `Kurkure Jowar Puffs ${variant}`, brand: 'Kurkure', product_variant: variant, price_inr: 20,
        claims: ['Made with No Palm Oil'], printed_per_serve_calories: 104,
        serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium'
      }) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  // Luna read Matpata and its one packet search found nothing.
  // Qwen fallback still got the same copy and read Chatpata, but
  // a differing identity never searches a second time in one
  // scan. With no exact pack proven from the photo, the best
  // unknown returns after the fallbacks, still needs pack weight.
  assert.equal(result.product_variant, 'Matpata Masala');
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.pack_weight_grams, undefined);
  assert.equal(models[0], 'openai/gpt-6-luna');
  assert.ok(models.includes('alibaba/qwen3.7-flash'), models.join(','));
  assert.equal(exaCalls, 1);
  // One Open Food Facts search execution tries its two endpoints.
  // A second identity search would double this.
  assert.equal(offCalls, 2);
});

test('packet search once per scan: fallback exact pack from photo still works', async t => {
  const models = [];
  const imageCopies = [];
  let exaCalls = 0;
  let offCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        return res.end(JSON.stringify({ results: [] }));
      }
      if (!body) { offCalls += 1; return res.end(JSON.stringify({ hits: [], products: [] })); }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      const content = parsed.messages[0].content;
      imageCopies.push(content.find(part => part.type === 'image_url')?.image_url?.url);
      const estimate = parsed.model === 'openai/gpt-6-luna'
        ? {
          food_type: 'packet', food_name: 'Alpha Salted Chips', brand: 'Alpha',
          product_variant: 'Salted', price_inr: 20, serving_description: '1 pack',
          needs_pack_weight: true, estimated_calories: 125, protein_g: 2.5,
          carbs_g: 15, fat_g: 6, confidence: 'medium',
        }
        : {
          food_type: 'packet', food_name: 'Beta Masala Chips', brand: 'Beta',
          product_variant: 'Masala', price_inr: 20,
          serving_description: '1 pack (50 g)', quantity: '50 g', serving_grams: 50,
          pack_weight_grams: 50, needs_pack_weight: false,
          estimated_calories: 250, protein_g: 5, carbs_g: 30, fat_g: 12,
          fiber_g: 3, sugar_g: 2, sodium_mg: 200, saturated_fat_g: 4,
          trans_fat_g: 0, added_sugar_g: 1,
          confidence: 'high',
        };
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(estimate) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  // Luna searched Alpha once and stayed unknown. Qwen read a
  // different identity from the same scanner copy and proved the
  // exact pack weight and full nutrition from the photo itself,
  // so no second search was needed or allowed.
  assert.equal(result.food_name, 'Beta Masala Chips');
  assert.equal(result.needs_pack_weight, undefined);
  assert.equal(result.pack_weight_grams, 50);
  assert.equal(result.estimated_calories, 250);
  assert.deepEqual(result.source_badges, ['front']);
  assert.deepEqual(models, ['openai/gpt-6-luna', 'alibaba/qwen3.7-flash']);
  assert.equal(imageCopies.length, 2);
  assert.ok(imageCopies[0].startsWith('data:image/webp;base64,'));
  assert.equal(imageCopies[1], imageCopies[0]);
  assert.equal(exaCalls, 1);
  assert.equal(offCalls, 2);
});

test('packet search once per scan: fallback reuses first candidate on identity match', async t => {
  const models = [];
  let exaCalls = 0;
  let offCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        return res.end(JSON.stringify({ results: [{
          title: 'Alpha Salted Chips 50 g',
          url: 'https://blinkit.com/prn/alpha-salted-chips/prid/123',
          highlights: ['Rs 20. 50 g pack. Per 100 g: 500 kcal, protein 10 g, carbs 60 g, fat 24 g, fiber 6 g, sugar 4 g, sodium 400 mg, saturated fat 8 g, trans fat 0 g, added sugar 4 g.'],
        }] }));
      }
      if (!body) { offCalls += 1; return res.end(JSON.stringify({ hits: [], products: [] })); }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      const prompt = typeof parsed.messages[0].content === 'string'
        ? parsed.messages[0].content
        : parsed.messages[0].content.map(part => part.text || '').join('\n');
      if (prompt.includes('exa search results')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          exact_match: true, brand: 'Alpha', product_name: 'Salted Chips', variant: 'Salted',
          price_inr: 20, claims: [], pack_weight_g: 50, serving_size_g: 50,
          candidate_weights_g: [50],
          nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 24, fiber_g: 6, sugar_g: 4, sodium_mg: 400, saturated_fat_g: 8, trans_fat_g: 0, added_sugar_g: 4 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/alpha-salted-chips/prid/123',
          confidence: 'high',
        }) } }] }));
      }
      const estimate = {
        food_type: 'packet', food_name: 'Alpha Salted Chips', brand: 'Alpha',
        product_variant: 'Salted', price_inr: 20, serving_description: '1 pack',
        needs_pack_weight: true, estimated_calories: 125, protein_g: 2.5,
        carbs_g: 15, fat_g: 6, confidence: 'medium',
        // Luna also claimed a wrong 100 g weight, so the first
        // candidate could not merge into its estimate. Qwen reads
        // the same identity with no weight claim.
        ...(parsed.model === 'openai/gpt-6-luna' ? { pack_weight_grams: 100 } : {}),
      };
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(estimate) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.food_name, 'Alpha Salted Chips');
  assert.equal(result.needs_pack_weight, undefined);
  assert.equal(result.pack_weight_grams, 50);
  assert.equal(result.estimated_calories, 250);
  assert.deepEqual(result.source_badges, ['front', 'web_search']);
  assert.ok(models.includes('alibaba/qwen3.7-flash'), models.join(','));
  assert.equal(exaCalls, 1);
  assert.equal(offCalls, 0);
});

test('packet search once per scan: identity rescue differing identity does not research', async t => {
  let exaCalls = 0;
  let identityCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        return res.end(JSON.stringify({ results: [] }));
      }
      if (!body) return res.end(JSON.stringify({ hits: [], products: [] }));
      const parsed = JSON.parse(body);
      const prompt = typeof parsed.messages[0].content === 'string'
        ? parsed.messages[0].content
        : parsed.messages[0].content.map(part => part.text || '').join('\n');
      if (prompt.includes('Read only the packaged food identity')) {
        identityCalls += 1;
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          packaged: true, brand: 'Beta', food_name: 'Beta Masala Chips',
          product_variant: 'Masala', price_inr: 20,
        }) } }] }));
      }
      const estimate = parsed.model === 'openai/gpt-6-luna'
        ? {
          food_type: 'packet', food_name: 'Alpha Salted Chips', brand: 'Alpha',
          product_variant: 'Salted', price_inr: 20, serving_description: '1 pack',
          needs_pack_weight: true, estimated_calories: 125, protein_g: 2.5,
          carbs_g: 15, fat_g: 6, confidence: 'medium',
        }
        : {
          food_name: 'Unknown', serving_description: '1 pack',
          estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
          confidence: 'low',
        };
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(estimate) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: REAL_SCANNER_JPEG_BASE64 }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  // Rescue read Beta after Alpha already spent the one search.
  // Next identity model may read too, but it must not research
  // Beta again; the best unknown returns instead.
  assert.equal(identityCalls, 2);
  assert.equal(result.food_name, 'Alpha Salted Chips');
  assert.equal(result.needs_pack_weight, true);
  assert.equal(exaCalls, 1);
});

test('voice branded item uses Exa and Qwen3.7 extraction with Web matched badge', async t => {
  const models = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        const parsed = JSON.parse(body);
        assert.match(parsed.query, /Kurkure Jowar Puffs Chatpata Masala/);
        return res.end(JSON.stringify({ results: [{
          title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
          url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
          highlights: ['Power of Millet. Baked Not Fried. Made with No Palm Oil. Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g, sodium 645 mg, saturated fat 6.3 g.'],
        }] }));
      }
      const parsed = JSON.parse(body);
      models.push(parsed.model);
      assert.equal(parsed.model, 'alibaba/qwen3.7-flash');
      assert.equal(parsed.reasoning_effort, 'none');
      const prompt = parsed.messages[0].content;
      if (prompt.includes('exa search results')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs', variant: 'Chatpata Masala', price_inr: 20,
          claims: [], pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
          nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3 },
          source_name: 'Blinkit', source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634', confidence: 'high'
        }) } }] }));
      }
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
        needs_pack_weight: true, serving_description: '1 pack', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
        fiber_g: 2, sugar_g: 1.9, confidence: 'medium',
        ingredients: [{ name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9 }],
      }) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/voice`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ text: 'ek Kurkure Jowar Puffs Chatpata Masala 20 rupees wala pack khaya' }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pack_weight_grams, 56.2);
  assert.equal(result.estimated_calories, 292);
  assert.equal(result.sodium_mg, 362);
  assert.deepEqual(result.source_badges, ['web_search', 'unknown']);
  assert.deepEqual(models, ['alibaba/qwen3.7-flash', 'alibaba/qwen3.7-flash']);
});

test('voice branded item with no exact Exa match stays unknown and unconfirmed', async t => {
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) return res.end(JSON.stringify({ results: [] }));
      if (!body) return res.end(JSON.stringify({ hits: [], products: [] }));
      const parsed = JSON.parse(body);
      assert.equal(parsed.model, 'alibaba/qwen3.7-flash');
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        food_name: 'Unknown Brand Mystery Bar', brand: 'Unknown Brand', product_variant: 'Mystery Bar',
        needs_pack_weight: true, serving_description: '1 pack', estimated_calories: 180, protein_g: 8, carbs_g: 22, fat_g: 7,
        fiber_g: 2, sugar_g: 9, confidence: 'high',
        ingredients: [{ name: 'Unknown Brand Mystery Bar', quantity: '1 pack', source: 'label unknown', estimated_calories: 180, protein_g: 8, carbs_g: 22, fat_g: 7, fiber_g: 2, sugar_g: 9 }],
      }) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const response = await fetch(`${base}/scanner/voice`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ text: 'ek Unknown Brand Mystery Bar pack khaya' }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.pack_weight_grams, undefined);
  assert.equal(result.confidence, 'medium');
  assert.deepEqual(result.source_badges, ['unknown']);
});

test('packet scan sends front and back label together to Gemini 3.5 Flash Lite', async t => {
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const parsed = JSON.parse(body);
      const content = parsed.contents[0].parts;
      assert.match(content[0].text, /Image 1 is the front of the pack/);
      assert.match(content[0].text, /Image 2 is the back nutrition label/);
      assert.equal(content.filter(part => part.inlineData).length, 2);
      assert.equal(content[1].text, 'Image 1 is the front of the pack.');
      assert.equal(content[3].text, 'Image 2 is the back nutrition label.');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'No!ce Salted Tapioca Chips No Palm Oil',
        brand: 'No!ce',
        quantity: '50 g',
        serving_description: '1 pack (50 g)',
        serving_grams: 50,
        pack_weight_grams: 50,
        needs_pack_weight: false,
        estimated_calories: 233,
        protein_g: 2.2,
        carbs_g: 34.7,
        fat_g: 9.5,
        fiber_g: 1.5,
        sugar_g: 0.5,
        sodium_mg: 200,
        saturated_fat_g: 2,
        trans_fat_g: 0,
        added_sugar_g: 0,
        source_badges: ['front', 'back_label'],
        confidence: 'high',
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const front = REAL_SCANNER_JPEG_BASE64;
  const back = REAL_SCANNER_JPEG_BASE64;
  const response = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      kind: 'packet',
      images: [
        { imageBase64: front, mimeType: 'image/jpeg', role: 'front' },
        { imageBase64: back, mimeType: 'image/jpeg', role: 'back_label' },
      ],
    }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.food_name, 'No!ce Salted Tapioca Chips No Palm Oil');
  assert.equal(result.pack_weight_grams, 50);
  assert.equal(result.estimated_calories, 233);
  assert.deepEqual(result.source_badges, ['front', 'back_label']);
  const invalid = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      kind: 'packet',
      images: [{ imageBase64: front, mimeType: 'image/jpeg', role: 'front' }],
    }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'scanner_packet_photos_required');
  const anonymous = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'packet', images: [] }),
  });
  assert.equal(anonymous.status, 401);
});

test('packet scan sends both photos to Gemini and unknown values stay unknown', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      calls.push(req.url);
      if (String(req.url).startsWith('/search?') || String(req.url).startsWith('/cgi/search.pl?')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ hits: [] })); }
      assert.match(req.url, /gemini-(3\.[51]|2\.5)-flash-lite/);
      const parsed = JSON.parse(body);
      if (parsed.tools?.[0]?.google_search) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ exact_match: false, confidence: 'low', ambiguity: 'multiple weights' }) }] }, groundingMetadata: { groundingChunks: [] } }] })); }
      const parts = parsed.contents[0].parts;
      assert.equal(parts.filter(part => part.inlineData).length, 2);
      assert.ok(parts.some(part => part.text === 'Image 1 is the front of the pack.'));
      assert.ok(parts.some(part => part.text === 'Image 2 is the back nutrition label.'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        food_name: 'No!ce Salted Tapioca Chips No Palm Oil',
        brand: 'No!ce',
        quantity: '100 g',
        serving_description: '1 pack (100 g)',
        serving_grams: 100,
        pack_weight_grams: 100,
        needs_pack_weight: true,
        estimated_calories: 140,
        protein_g: 1,
        carbs_g: 20,
        fat_g: 6.5,
        sodium_mg: 999,
        saturated_fat_g: 9,
        confidence: 'high',
      }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_API_BASE: upstreamBase,
    OPEN_FOOD_FACTS_SEARCH_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const result = await (await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      kind: 'packet',
      images: [
        { imageBase64: REAL_SCANNER_JPEG_BASE64, mimeType: 'image/jpeg', role: 'front' },
        { imageBase64: REAL_SCANNER_JPEG_BASE64, mimeType: 'image/jpeg', role: 'back_label' },
      ],
    }),
  })).json();
  assert.equal(calls.length, 3);
  assert.equal(calls.some(url => url.includes('gemma-4')), false);
  assert.equal(result.needs_pack_weight, true);
  assert.equal(result.serving_description, '1 pack');
  assert.equal(result.quantity, undefined);
  assert.equal(result.pack_weight_grams, undefined);
  assert.equal(result.sodium_mg, undefined);
  assert.equal(result.saturated_fat_g, undefined);
  assert.deepEqual(result.source_badges, ['front', 'back_label', 'unknown']);
});

test('voice text paneer and banana returns ingredient cards and honest unknown sugar', async t => {
  const { base } = await startServer(t, { GEMINI_API_KEY: 'test-gemini-key' });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const response = await fetch(`${base}/scanner/voice`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text: '100gm paneer and 3 banana' }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.estimated_calories, 580);
  assert.equal(result.protein_g, 22.2);
  assert.equal(result.carbs_g, 81.9);
  assert.equal(result.fat_g, 22);
  assert.equal(result.fiber_g, 9.3);
  assert.equal(result.sugar_g, undefined);
  assert.deepEqual(result.unknown_nutrients, ['sugar']);
  assert.equal(result.ingredients.length, 2);
  assert.deepEqual(result.ingredients[0], {
    name: 'Paneer',
    quantity: '100 g',
    source: 'Whole milk estimate · label unknown',
    estimated_calories: 265,
    protein_g: 18.3,
    carbs_g: 1.2,
    fat_g: 20.8,
    fiber_g: 0,
  });
  assert.deepEqual(result.ingredients[1], {
    name: 'Banana',
    quantity: '3 medium',
    source: '354 g peeled · USDA',
    estimated_calories: 315,
    protein_g: 3.9,
    carbs_g: 80.7,
    fat_g: 1.2,
    fiber_g: 9.3,
    sugar_g: 43.2,
  });
});

test('chat rooms create join message media react and member only access', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  assert.equal((await fetch(`${base}/rooms`)).status, 401);
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Gym dost', displayName: 'Aviral', avatarId: 'male-01' }) })).json();
  const room = created.room;
  assert.equal(room.name, 'Gym dost');
  assert.match(room.inviteCode, /^[A-Z0-9]{12}$/);
  const joined = await (await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost', avatarId: 'female-01' }) })).json();
  assert.equal(joined.room.memberCount, 2);
  const text = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Protein ho gaya?' }) })).json();
  assert.equal(text.message.senderName, 'Aviral');
  const reply = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'Haan bhai', replyTo: text.message.id }) })).json();
  assert.equal(reply.message.replyTo.text, 'Protein ho gaya?');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const image = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h2, body: JSON.stringify({ kind: 'image', mimeType: 'image/png', dataBase64: png.toString('base64'), text: 'Thali' }) })).json();
  assert.equal(image.message.kind, 'image');
  const media = await fetch(`${base}/rooms/${room.id}/messages/${image.message.id}/media`, { headers: h1 });
  assert.equal(media.status, 200);
  assert.equal((await media.arrayBuffer()).byteLength, png.length);
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${image.message.id}/media`, { headers: h3 })).status, 404);
  const voice = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'voice', mimeType: 'audio/m4a', dataBase64: await realVoiceBase64(), durationMs: 4200 }) })).json();
  assert.ok(voice.message.durationMs > 0 && voice.message.durationMs <= 4200);
  const stepsSnapshot = { steps: 8432, goal: 8000, distanceKm: 6.23, burnKcal: 401, date: '2026-12-16', capturedAt: Date.now(), source: 'Apple Health' };
  const steps = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'steps', steps: stepsSnapshot, text: 'fake text' }) })).json();
  assert.equal(steps.message.kind, 'steps');
  assert.deepEqual(steps.message.steps, stepsSnapshot);
  assert.equal(steps.message.text, 'My steps today: 8,432 of 8,000 steps');
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'steps', steps: { ...stepsSnapshot, steps: -1 } }) })).status, 400);
  const reacted = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/react`, { method: 'POST', headers: h2, body: JSON.stringify({ emoji: '❤️' }) })).json();
  assert.equal(reacted.message.reactions.length, 1);
  const roomsForTwo = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.ok(roomsForTwo.rooms[0].unread >= 1);
  const unreadTotal = await (await fetch(`${base}/rooms/unread-total`, { headers: h2 })).json();
  assert.equal(unreadTotal.unread, roomsForTwo.rooms.reduce((sum, item) => sum + item.unread, 0));
  assert.equal((await fetch(`${base}/rooms/unread-total`)).status, 401);
  await fetch(`${base}/rooms/${room.id}/read`, { method: 'POST', headers: h2, body: '{}' });
  const afterRead = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.equal(afterRead.rooms[0].unread, 0);
  assert.equal((await (await fetch(`${base}/rooms/unread-total`, { headers: h2 })).json()).unread, 0);
  const edited = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}`, { method: 'PUT', headers: h1, body: JSON.stringify({ text: 'Protein pura?' }) })).json();
  assert.equal(edited.message.text, 'Protein pura?');
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}`, { method: 'DELETE', headers: h2 })).status, 403);
  const deleted = await (await fetch(`${base}/rooms/${room.id}/messages/${voice.message.id}`, { method: 'DELETE', headers: h1 })).json();
  assert.equal(deleted.message.deleted, true);
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h2 })).json();
  assert.equal(history.messages.length, 5);
  assert.deepEqual(history.messages.find(message => message.kind === 'steps').steps, stepsSnapshot);
});

test('chat rooms realtime socket delivers message and typing', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Live room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Dost' }) });
  const events = [];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
  t.after(() => { try { ws.close(); } catch {} });
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => events.push(JSON.parse(event.data));
  ws.send(JSON.stringify({ type: 'auth', token: TOKEN2 }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(events.some(event => event.type === 'ready'));
  await fetch(`${base}/rooms/${created.room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Live hello' }) });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(events.some(event => event.type === 'message' && event.message.text === 'Live hello'));
});

test('chat delivered ticks follow online recipients and reconnect without marking read', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Tick room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Dost' }) });
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h3, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Teesra' }) });
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await new Promise(resolve => setTimeout(resolve, 250));
    return { ws, events };
  };
  const sender = await connect(TOKEN);
  const recipient = await connect(TOKEN2);
  const groupMessage = await (await fetch(`${base}/rooms/${created.room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Group tick check' }),
  })).json();
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(recipient.events.some(event => event.type === 'message' && event.message.id === groupMessage.message.id));
  assert.equal(sender.events.some(event => event.type === 'delivered' && event.userId === 'user-2'), false);
  recipient.ws.send(JSON.stringify({ type: 'delivered', roomId: created.room.id, at: groupMessage.message.createdAt, seq: groupMessage.message.seq }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(sender.events.some(event => event.type === 'delivered' && event.userId === 'user-2'));
  assert.equal(groupMessage.message.delivered, false);
  assert.equal(groupMessage.message.read, false);
  const beforeThird = await (await fetch(`${base}/rooms/${created.room.id}/messages`, { headers: h1 })).json();
  assert.equal(beforeThird.messages.find(item => item.id === groupMessage.message.id).delivered, false);
  await connect(TOKEN3);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(sender.events.some(event => event.type === 'delivered' && event.userId === 'user-3'));
  const afterThird = await (await fetch(`${base}/rooms/${created.room.id}/messages`, { headers: h1 })).json();
  const deliveredGroup = afterThird.messages.find(item => item.id === groupMessage.message.id);
  assert.equal(deliveredGroup.delivered, true);
  assert.equal(deliveredGroup.read, false);

  const direct = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Direct tick room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: direct.room.inviteCode, displayName: 'Dost' }) });
  const directMessage = await (await fetch(`${base}/rooms/${direct.room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Direct tick check' }),
  })).json();
  assert.equal(directMessage.message.delivered, false);
  assert.equal(directMessage.message.read, false);
  await fetch(`${base}/rooms/${direct.room.id}/read`, { method: 'POST', headers: h2, body: '{}' });
  const directHistory = await (await fetch(`${base}/rooms/${direct.room.id}/messages`, { headers: h1 })).json();
  const readDirect = directHistory.messages.find(item => item.id === directMessage.message.id);
  assert.equal(readDirect.delivered, true);
  assert.equal(readDirect.read, true);
});

test('chat rooms voice recording presence start stop and disconnect', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Voice room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Dost' }) });
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await new Promise(resolve => setTimeout(resolve, 250));
    return { ws, events };
  };
  const one = await connect(TOKEN);
  const two = await connect(TOKEN2);
  const outsider = await connect(TOKEN3);
  one.ws.send(JSON.stringify({ type: 'recording', roomId: created.room.id, recording: true }));
  two.ws.send(JSON.stringify({ type: 'recording', roomId: created.room.id, recording: true }));
  outsider.ws.send(JSON.stringify({ type: 'recording', roomId: created.room.id, recording: true }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(two.events.some(event => event.type === 'recording' && event.displayName === 'Aviral' && event.recording === true));
  assert.ok(one.events.some(event => event.type === 'recording' && event.displayName === 'Dost' && event.recording === true));
  assert.ok(!one.events.some(event => event.type === 'recording' && event.userId === 'user-3'));
  one.ws.send(JSON.stringify({ type: 'recording', roomId: created.room.id, recording: false }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.ok(two.events.some(event => event.type === 'recording' && event.displayName === 'Aviral' && event.recording === false));
  two.ws.close();
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.ok(one.events.some(event => event.type === 'recording' && event.displayName === 'Dost' && event.recording === false));
});

test('chat presence last seen updates on heartbeat and disconnect', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Presence room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Cutie' }) });
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await waitForState(() => events.some(event => event.type === 'ready'), 'socket authentication');
    ws.send(JSON.stringify({ type: 'presence_state', foreground: true, activeRoomId: null }));
    return { ws, events };
  };
  const one = await connect(TOKEN);
  const two = await connect(TOKEN2);
  const latestPresence = () => [...one.events].reverse().find(event => event.type === 'presence');
  await waitForState(() => latestPresence()?.members.find(member => member.userId === 'user-2')?.online,
    'the second member to appear online');
  // Pretend the stored value is old. A heartbeat must move it forward.
  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE room_members SET last_seen_at = 1000 WHERE user_id = ?').run('user-2');
  db.close();
  two.ws.send(JSON.stringify({ type: 'ping' }));
  await waitForState(() => two.events.some(event => event.type === 'pong'), 'heartbeat pong');
  const beforeClose = Date.now();
  two.ws.close();
  const cutie = await waitForState(() => {
    const member = latestPresence()?.members.find(item => item.userId === 'user-2');
    return member?.online === false && member.lastSeenAt >= beforeClose - 1000 ? member : null;
  }, 'the disconnected member and updated last seen');
  assert.equal(cutie.online, false);
  assert.ok(cutie.lastSeenAt >= beforeClose - 1000);
  assert.ok(cutie.lastSeenAt <= Date.now());
});

test('silent send marks live messages, reactions reject junk, background presence and delivered last seen', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Silent room', displayName: 'Aviral' }) })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }) });
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await new Promise(resolve => setTimeout(resolve, 250));
    return { ws, events };
  };
  const one = await connect(TOKEN);
  const two = await connect(TOKEN2);

  // Silent on: the live event carries the suppress flag so a phone
  // with no push token does not show a local banner. History and
  // the room list never carry it.
  await fetch(`${base}/rooms/${room.id}/silent-send`, { method: 'POST', headers: h1, body: JSON.stringify({ silent: true }) });
  const silentMessage = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: '@Dost chup chaap' }),
  })).json();
  assert.deepEqual(silentMessage.message.mentions, ['user-2']);
  await new Promise(resolve => setTimeout(resolve, 300));
  const silentEvent = two.events.find(event => event.type === 'message' && event.message.id === silentMessage.message.id);
  assert.equal(silentEvent.message.suppressNotification, true);
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h2 })).json();
  assert.equal(history.messages.find(item => item.id === silentMessage.message.id).suppressNotification, undefined);

  // An address or glued word is not a mention.
  const glued = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'mail dost@example.com and x@everyone' }),
  })).json();
  assert.deepEqual(glued.message.mentions, []);

  // Silent off: no flag on the live event.
  await fetch(`${base}/rooms/${room.id}/silent-send`, { method: 'POST', headers: h1, body: JSON.stringify({ silent: false }) });
  const loudMessage = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Ab normal' }),
  })).json();
  await new Promise(resolve => setTimeout(resolve, 300));
  const loudEvent = two.events.find(event => event.type === 'message' && event.message.id === loudMessage.message.id);
  assert.equal(loudEvent.message.suppressNotification, undefined);

  // Reactions: picker emojis and picker symbols pass, junk fails.
  for (const emoji of ['❤️', '★', '‼', '🇮🇳', '👨‍👩‍👧‍👦', '1️⃣', '🏋️']) {
    const res = await fetch(`${base}/rooms/${room.id}/messages/${loudMessage.message.id}/react`, {
      method: 'POST', headers: h2, body: JSON.stringify({ emoji }),
    });
    assert.equal(res.status, 200, emoji);
  }
  for (const emoji of ['hello', '💩💩', 'a❤️', '123', '❤️❤️', ' ']) {
    const res = await fetch(`${base}/rooms/${room.id}/messages/${loudMessage.message.id}/react`, {
      method: 'POST', headers: h2, body: JSON.stringify({ emoji }),
    });
    assert.equal(res.status, 400, emoji);
  }
  const badIcon = await fetch(`${base}/rooms/${room.id}/icon`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'emoji', value: 'hello' }),
  });
  assert.equal(badIcon.status, 400);

  // Background presence: connected is not Active now, and the room
  // hears about it without a reconnect.
  two.ws.send(JSON.stringify({ type: 'presence_state', foreground: false, activeRoomId: null }));
  await new Promise(resolve => setTimeout(resolve, 300));
  let presence = [...one.events].reverse().find(event => event.type === 'presence');
  assert.equal(presence.members.find(member => member.userId === 'user-2').online, false);
  two.ws.send(JSON.stringify({ type: 'presence_state', foreground: true, activeRoomId: room.id }));
  // A flip right after the last broadcast is coalesced for up to a
  // second. The final state still arrives.
  await new Promise(resolve => setTimeout(resolve, 1300));
  presence = [...one.events].reverse().find(event => event.type === 'presence');
  assert.equal(presence.members.find(member => member.userId === 'user-2').online, true);

  // A delivered ack alone never moves last seen.
  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE room_members SET last_seen_at = 1000 WHERE user_id = ?').run('user-2');
  db.close();
  await fetch(`${base}/rooms/${room.id}/delivered`, {
    method: 'POST', headers: h2, body: JSON.stringify({ at: loudMessage.message.createdAt }),
  });
  const members = await (await fetch(`${base}/rooms/${room.id}/members`, { headers: h1 })).json();
  assert.equal(members.members.find(member => member.userId === 'user-2').lastSeenAt, 1000);
});

test('chat rooms wallpaper icon pins and pin room ordering', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 4)]);
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Wallpaper room', displayName: 'Aviral' }) })).json();
  const room = created.room;
  assert.equal(room.wallpaper, null);
  assert.equal(room.icon, null);
  assert.equal(room.pinned, false);
  assert.deepEqual(room.pinnedMessageIds, []);
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }) });
  const text = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Pin karo isko' }) })).json();

  // Wallpaper preset by a member, with a system message for everyone.
  const preset = await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h2, body: JSON.stringify({ kind: 'preset', id: 'matcha' }) });
  assert.equal(preset.status, 200);
  const presetBody = await preset.json();
  assert.equal(presetBody.wallpaper.kind, 'preset');
  assert.equal(presetBody.wallpaper.id, 'matcha');
  assert.equal(presetBody.wallpaper.updatedBy, 'Dost');
  assert.equal(typeof presetBody.wallpaper.updatedAt, 'number');
  assert.equal(presetBody.message.kind, 'system');
  assert.equal(presetBody.message.text, 'Dost changed the chat wallpaper to matcha');
  assert.equal(presetBody.room.wallpaper.id, 'matcha');
  assert.equal((await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'preset', id: 'neon' }) })).status, 400);
  assert.equal((await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h3, body: JSON.stringify({ kind: 'preset', id: 'sunset' }) })).status, 404);
  assert.equal((await fetch(`${base}/rooms/${room.id}/wallpaper/media`, { headers: h1 })).status, 404);
  const roomsForOne = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(roomsForOne.rooms[0].wallpaper.id, 'matcha');

  // Wallpaper photo is stored, served to members only and replaced cleanly.
  const photo = await (await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'photo', mimeType: 'image/png', dataBase64: png.toString('base64') }) })).json();
  assert.equal(photo.wallpaper.kind, 'photo');
  assert.equal(photo.wallpaper.id, undefined);
  assert.equal(photo.wallpaper.updatedBy, 'Aviral');
  assert.equal(photo.message.text, 'Aviral changed the chat wallpaper');
  const wallpaperMedia = await fetch(`${base}/rooms/${room.id}/wallpaper/media`, { headers: h2 });
  assert.equal(wallpaperMedia.status, 200);
  assert.equal(wallpaperMedia.headers.get('content-type'), 'image/png');
  assert.equal((await wallpaperMedia.arrayBuffer()).byteLength, png.length);
  assert.equal((await fetch(`${base}/rooms/${room.id}/wallpaper/media`, { headers: h3 })).status, 404);
  assert.equal((await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'photo', mimeType: 'image/png', dataBase64: jpeg.toString('base64') }) })).status, 400);
  await fetch(`${base}/rooms/${room.id}/wallpaper`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'photo', mimeType: 'image/jpeg', dataBase64: jpeg.toString('base64') }) });
  const replaced = await fetch(`${base}/rooms/${room.id}/wallpaper/media`, { headers: h2 });
  assert.equal(replaced.headers.get('content-type'), 'image/jpeg');
  assert.equal((await replaced.arrayBuffer()).byteLength, jpeg.length);

  // Room icon emoji, preset and photo, members only.
  const emoji = await (await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h2, body: JSON.stringify({ kind: 'emoji', value: '🌿' }) })).json();
  assert.deepEqual(
    { kind: emoji.icon.kind, value: emoji.icon.value, updatedBy: emoji.icon.updatedBy },
    { kind: 'emoji', value: '🌿', updatedBy: 'Dost' },
  );
  assert.equal(emoji.message.kind, 'system');
  assert.equal(emoji.message.text, 'Dost changed the group icon');
  assert.equal((await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'emoji', value: '🌿 🌿' }) })).status, 400);
  assert.equal((await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'preset', value: '../secret' }) })).status, 400);
  assert.equal((await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h3, body: JSON.stringify({ kind: 'emoji', value: '🔥' }) })).status, 404);
  const iconPreset = await (await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'preset', value: 'male-01' }) })).json();
  assert.equal(iconPreset.icon.kind, 'preset');
  assert.equal(iconPreset.icon.value, 'male-01');
  const iconPhoto = await (await fetch(`${base}/rooms/${room.id}/icon`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'photo', mimeType: 'image/png', dataBase64: png.toString('base64') }) })).json();
  assert.equal(iconPhoto.icon.kind, 'photo');
  assert.equal(iconPhoto.icon.value, undefined);
  const iconMedia = await fetch(`${base}/rooms/${room.id}/icon/media`, { headers: h2 });
  assert.equal(iconMedia.status, 200);
  assert.equal(iconMedia.headers.get('content-type'), 'image/png');
  assert.equal((await iconMedia.arrayBuffer()).byteLength, png.length);
  assert.equal((await fetch(`${base}/rooms/${room.id}/icon/media`, { headers: h3 })).status, 404);
  const summary = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.equal(summary.rooms[0].icon.kind, 'photo');
  assert.equal(summary.rooms[0].wallpaper.kind, 'photo');

  // Pin and unpin a message without system pill clutter in history.
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/pin`, { method: 'POST', headers: h3, body: JSON.stringify({ pinned: true }) })).status, 404);
  const pinned = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/pin`, { method: 'POST', headers: h2, body: JSON.stringify({ pinned: true }) })).json();
  assert.equal(pinned.pinned, true);
  assert.deepEqual(pinned.pinnedMessageIds, [text.message.id]);
  assert.equal(pinned.message.id, text.message.id);
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  assert.deepEqual(history.pinnedMessageIds, [text.message.id]);
  const systemTexts = history.messages.filter(message => message.kind === 'system').map(message => message.text);
  assert.ok(systemTexts.includes('Dost changed the chat wallpaper to matcha'));
  assert.ok(systemTexts.includes('Dost changed the group icon'));
  assert.ok(!systemTexts.some(value => value.includes('message pin')));
  const unpinned = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/pin`, { method: 'POST', headers: h1, body: JSON.stringify({ pinned: false }) })).json();
  assert.deepEqual(unpinned.pinnedMessageIds, []);
  assert.equal(unpinned.message.id, text.message.id);
  await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/pin`, { method: 'POST', headers: h1, body: JSON.stringify({ pinned: true }) });
  const pinnedSummary = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.deepEqual(pinnedSummary.rooms[0].pinnedMessageIds, [text.message.id]);

  // Pin room is per user and pinned rooms sort before recent rooms.
  const second = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Newer room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/${second.room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Newest message' }) });
  const beforePin = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(beforePin.rooms[0].id, second.room.id);
  assert.equal((await fetch(`${base}/rooms/${room.id}/pin-room`, { method: 'POST', headers: h3, body: JSON.stringify({ pinned: true }) })).status, 404);
  const pinRoom = await (await fetch(`${base}/rooms/${room.id}/pin-room`, { method: 'POST', headers: h1, body: JSON.stringify({ pinned: true }) })).json();
  assert.equal(pinRoom.pinned, true);
  assert.equal(pinRoom.room.pinned, true);
  const afterPin = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(afterPin.rooms[0].id, room.id);
  assert.equal(afterPin.rooms[0].pinned, true);
  assert.equal(afterPin.rooms[1].pinned, false);
  const forTwo = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.equal(forTwo.rooms[0].pinned, false);
  await fetch(`${base}/rooms/${room.id}/pin-room`, { method: 'POST', headers: h1, body: JSON.stringify({ pinned: false }) });
  const afterUnpin = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(afterUnpin.rooms[0].id, second.room.id);
});

test('premium wallpaper allowlist preserves legacy ids, rejects unknown writes, and broadcasts to members', async t => {
  const { base, dbPath } = await startServer(t);
  const headers = token => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
  const h1 = headers(TOKEN), h2 = headers(TOKEN2), h3 = headers(TOKEN3);
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Premium fixture room', displayName: 'Aviral' }),
  })).json();
  const roomId = created.room.id;
  const joined = await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Dost' }),
  });
  assert.equal(joined.status, 200);
  const setPreset = (id, requestHeaders = h1) => fetch(`${base}/rooms/${roomId}/wallpaper`, {
    method: 'PUT', headers: requestHeaders, body: JSON.stringify({ kind: 'preset', id }),
  });
  const snapshot = () => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      return {
        wallpaper: { ...db.prepare('SELECT wallpaper_kind, wallpaper_id, wallpaper_mime, wallpaper_updated_by, wallpaper_updated_at FROM rooms WHERE id = ?').get(roomId) },
        messages: db.prepare('SELECT id, kind, text FROM room_messages WHERE room_id = ? ORDER BY rowid').all(roomId).map(row => ({ ...row })),
      };
    } finally { db.close(); }
  };
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await waitForState(() => events.some(event => event.type === 'ready'), 'wallpaper socket auth');
    return events;
  };
  const changerEvents = await connect(TOKEN);
  const memberEvents = await connect(TOKEN2);
  const outsiderEvents = await connect(TOKEN3);
  const oldIds = [
    'pets', 'anime', 'movies', 'songs', 'love', 'cosmic', 'aurora', 'sunset',
    'cyberpunk', 'candy', 'farm-night', 'parchment', 'matcha', 'midnight',
  ];
  const newIds = [
    'premium-midnight-glass', 'premium-aurora', 'premium-ocean', 'premium-sunset',
    'premium-rose-quartz', 'premium-violet-haze', 'premium-forest', 'premium-monochrome',
    'premium-starfield', 'premium-rain', 'premium-ember', 'premium-northern-lights',
  ];
  const before = snapshot();
  let latest;
  for (const id of [...oldIds, ...newIds]) {
    const response = await setPreset(id);
    assert.equal(response.status, 200, id);
    latest = await response.json();
    assert.equal(latest.wallpaper.kind, 'preset');
    assert.equal(latest.wallpaper.id, id);
    assert.equal(latest.room.wallpaper.id, id);
    assert.equal(latest.message.kind, 'system');
    assert.equal(latest.message.text, `Aviral changed the chat wallpaper to ${id.replace(/-/g, ' ')}`);
  }
  const valid = snapshot();
  assert.equal(valid.wallpaper.wallpaper_id, newIds.at(-1));
  assert.equal(valid.wallpaper.wallpaper_kind, 'preset');
  assert.equal(valid.wallpaper.wallpaper_mime, null);
  assert.equal(valid.messages.length - before.messages.length, oldIds.length + newIds.length);
  assert.ok(valid.messages.slice(before.messages.length).every(row => row.kind === 'system'));
  for (const events of [changerEvents, memberEvents]) {
    await waitForState(() => events.some(event => event.type === 'message' && event.message.id === latest.message.id), 'wallpaper system message');
    for (const id of [...oldIds, ...newIds]) {
      assert.ok(events.some(event => event.type === 'wallpaper' && event.roomId === roomId && event.wallpaper.id === id), id);
    }
  }
  assert.ok(!outsiderEvents.some(event => event.roomId === roomId && (event.type === 'wallpaper' || event.type === 'message')));
  for (const badId of ['premium-unknown', 'PREMIUM-AURORA', '', null, { id: 'premium-aurora' }]) {
    assert.equal((await setPreset(badId)).status, 400);
    assert.deepEqual(snapshot(), valid);
  }
  assert.equal((await setPreset(newIds[0], h3)).status, 404);
  assert.equal((await setPreset(newIds[0], { 'Content-Type': 'application/json' })).status, 401);
  assert.deepEqual(snapshot(), valid);
  const recipientRooms = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.equal(recipientRooms.rooms.find(room => room.id === roomId).wallpaper.id, newIds.at(-1));
  // A pre-update client can still overwrite the setting with an existing id.
  const legacy = await setPreset('aurora', h2);
  assert.equal(legacy.status, 200);
  assert.equal((await legacy.json()).wallpaper.id, 'aurora');
  assert.equal(snapshot().wallpaper.wallpaper_id, 'aurora');
});

test('chat rooms wallpaper pins and icon broadcast to all members including changer', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Broadcast room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: created.room.inviteCode, displayName: 'Dost' }) });
  const text = await (await fetch(`${base}/rooms/${created.room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Broadcast pin' }) })).json();
  const connect = async token => {
    const events = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
    t.after(() => { try { ws.close(); } catch {} });
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => events.push(JSON.parse(event.data));
    ws.send(JSON.stringify({ type: 'auth', token }));
    await new Promise(resolve => setTimeout(resolve, 300));
    return events;
  };
  const changerEvents = await connect(TOKEN);
  const memberEvents = await connect(TOKEN2);
  await fetch(`${base}/rooms/${created.room.id}/wallpaper`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'preset', id: 'farm-night' }) });
  await fetch(`${base}/rooms/${created.room.id}/messages/${text.message.id}/pin`, { method: 'POST', headers: h1, body: JSON.stringify({ pinned: true }) });
  await fetch(`${base}/rooms/${created.room.id}/icon`, { method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'emoji', value: '🌙' }) });
  await new Promise(resolve => setTimeout(resolve, 400));
  for (const events of [changerEvents, memberEvents]) {
    assert.ok(events.some(event => event.type === 'wallpaper' && event.wallpaper.id === 'farm-night'));
    assert.ok(events.some(event => event.type === 'pins' && event.pinnedMessageIds.includes(text.message.id)));
    assert.ok(events.some(event => event.type === 'room_icon' && event.icon.value === '🌙'));
    assert.ok(events.some(event => event.type === 'message' && event.message.kind === 'system' && event.message.text.startsWith('Aviral changed the chat wallpaper')));
    assert.ok(!events.some(event => event.type === 'message' && event.message.kind === 'system' && event.message.text.includes('message pin')));
    assert.ok(events.some(event => event.type === 'message' && event.message.kind === 'system' && event.message.text === 'Aviral changed the group icon'));
  }
});

test('chat room photo filter bakes and bad photo keeps original', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Filter room', displayName: 'Aviral' }) })).json();
  const gradientPng = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAACXBIWXMAAAABAAAAAQBPJcTWAAADEElEQVR4nO2di04CMRBFu7r//8UKWrCkDrPvebW9JzEYLq50hp62mMh0S9N9SvcEfJi/0pw+03f6SDfv5zIk8/dv+TP3ND0aAWx5NKAUv9xCSXa8FFTPgKwjKMmGfwoqt7QhQA9WQZnSkDwToCQ9WAXRhkBJeuxSUD0bgCybCqIZ1gVZdimIy7AuyHBIQdzaAK5xWEFcBs5zWkE4PctwSUF1hq3qOUQURN/GAPsRU1Cd4fS8HzEFcecFNGEbcQXRDEpa56WgzFJhr+oJW9Vl3v4ipjkboKR31BWE0/M6Jgrirg2emCqInhegJAcF1RlOz44Kwun5iZuCuPPCiEpyVRBOz0EUNPLpOYyCuEaOQCgFcVnvSgqpILpD6llJYRW0lPVGeAXR2dCbksIriNsh9aSk5hRUsl6aYKagtezsDOtBSaYK0phhrW9Vm1UQNxtapGkFcVlr7FLQWuatIC5rSUm7FRRdT/VjWtqqdqWgpd8bmS4VVGfRt6pdKojeF1lJQyiong3R6F5BNIu2LgyhIC6Lsi4MpSBubfBmOAVxmSfDKojeeilpaAXVmddWFQoimXUToCAmszw9Q0ELmdW6AAVtZNpK6kZBa9nVF0nJNQihIM3iST4nDSVdVlArxZMai7SSRBTUSvEkxyLaAO8CWRdPIpPaqkJBF8YicXqGggTGcqUJUJBQdlZJUJDgWPLX0SZAQQpjOaIkKEgpK99vNgAK0h3LlpKgIOWxbG1VoSDj7K0BUJDdWLitKhRkPBaqJCjIKStNgIIcx5mbAAU5jxMKcs6gIOdxzjngZgGKZ6Sg9EfeHEUsUOTiSWSvBpQ7W/rvKd7FE1PQWhNQPCMFUbKSIhQocvEkssUGlCbUP4DiGSiIkh9EP+YExTNQEKWsCyieoYIo9VYVxTNSEKVW0ujFM1UQJcJ7SN7Fk8hONyBTb1VHLJ6Lgrgm5AuNWDxXBdXkC2l9IFzk4klkIg0olHVhlOKFUBCFnp57Ll4YBVHyhZc+JLSn4klkKg0o0NNzb8WTeJGoNiAjeXq2zixeJD8356lspeZZowAAAABJRU5ErkJggg==';
  const originalBytes = Buffer.from(gradientPng, 'base64').length;
  const filtered = await (await fetch(`${base}/rooms/${created.room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'image', mimeType: 'image/png', dataBase64: gradientPng, filter: 'mono', filterIntensity: 1 }),
  })).json();
  assert.equal(filtered.message.kind, 'image');
  assert.equal(filtered.message.originalBytes, originalBytes);
  assert.notEqual(filtered.message.previewBytes, originalBytes);
  const media = await fetch(`${base}/rooms/${created.room.id}/messages/${filtered.message.id}/original`, { headers: h1 });
  assert.equal(media.status, 200);
  assert.equal((await media.arrayBuffer()).byteLength, originalBytes);
  const preview = await fetch(`${base}/rooms/${created.room.id}/messages/${filtered.message.id}/preview`, { headers: h1 });
  assert.equal(preview.status, 200);
  assert.equal((await preview.arrayBuffer()).byteLength, filtered.message.previewBytes);
  // A file with only a PNG header cannot be filtered. The message still
  // sends with the original bytes.
  const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const kept = await (await fetch(`${base}/rooms/${created.room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'image', mimeType: 'image/png', dataBase64: fakePng.toString('base64'), filter: 'vivid', filterIntensity: 0.5 }),
  })).json();
  assert.equal(kept.message.kind, 'image');
  assert.equal(kept.message.bytes, fakePng.length);
});

test('chat room face lens bakes into photo and lens stash validates', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Lens room', displayName: 'Aviral' }) })).json();
  const overlayPng = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAACXBIWXMAAAABAAAAAQBPJcTWAAADEElEQVR4nO2di04CMRBFu7r//8UKWrCkDrPvebW9JzEYLq50hp62mMh0S9N9SvcEfJi/0pw+03f6SDfv5zIk8/dv+TP3ND0aAWx5NKAUv9xCSXa8FFTPgKwjKMmGfwoqt7QhQA9WQZnSkDwToCQ9WAXRhkBJeuxSUD0bgCybCqIZ1gVZdimIy7AuyHBIQdzaAK5xWEFcBs5zWkE4PctwSUF1hq3qOUQURN/GAPsRU1Cd4fS8HzEFcecFNGEbcQXRDEpa56WgzFJhr+oJW9Vl3v4ipjkboKR31BWE0/M6Jgrirg2emCqInhegJAcF1RlOz44Kwun5iZuCuPPCiEpyVRBOz0EUNPLpOYyCuEaOQCgFcVnvSgqpILpD6llJYRW0lPVGeAXR2dCbksIriNsh9aSk5hRUsl6aYKagtezsDOtBSaYK0phhrW9Vm1UQNxtapGkFcVlr7FLQWuatIC5rSUm7FRRdT/VjWtqqdqWgpd8bmS4VVGfRt6pdKojeF1lJQyiong3R6F5BNIu2LgyhIC6Lsi4MpSBubfBmOAVxmSfDKojeeilpaAXVmddWFQoimXUToCAmszw9Q0ELmdW6AAVtZNpK6kZBa9nVF0nJNQihIM3iST4nDSVdVlArxZMai7SSRBTUSvEkxyLaAO8CWRdPIpPaqkJBF8YicXqGggTGcqUJUJBQdlZJUJDgWPLX0SZAQQpjOaIkKEgpK99vNgAK0h3LlpKgIOWxbG1VoSDj7K0BUJDdWLitKhRkPBaqJCjIKStNgIIcx5mbAAU5jxMKcs6gIOdxzjngZgGKZ6Sg9EfeHEUsUOTiSWSvBpQ7W/rvKd7FE1PQWhNQPCMFUbKSIhQocvEkssUGlCbUP4DiGSiIkh9EP+YExTNQEKWsCyieoYIo9VYVxTNSEKVW0ujFM1UQJcJ7SN7Fk8hONyBTb1VHLJ6Lgrgm5AuNWDxXBdXkC2l9IFzk4klkIg0olHVhlOKFUBCFnp57Ll4YBVHyhZc+JLSn4klkKg0o0NNzb8WTeJGoNiAjeXq2zixeJD8356lspeZZowAAAABJRU5ErkJggg==';
  const originalBytes = Buffer.from(overlayPng, 'base64').length;
  const face = { bounds: { x: 0.25, y: 0.2, width: 0.5, height: 0.5 }, landmarks: {}, rollAngle: 0 };
  const redOverlayPng = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAACXBIWXMAAAABAAAAAQBPJcTWAAAA60lEQVR4nO3RwQkAIBDAsBPc/++0OkYeNhMUuu7MmTBbB/yuAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AHtxawMWp/zdDgAAAABJRU5ErkJggg==';
  const lensed = await (await fetch(`${base}/rooms/${created.room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      kind: 'image', mimeType: 'image/png', dataBase64: overlayPng,
      lensSpec: { lensId: 'cat-ears', mirrored: true, faces: [face] },
      lensOverlayBase64: redOverlayPng,
    }),
  })).json();
  assert.equal(lensed.message.kind, 'image');
  assert.equal(lensed.message.originalBytes, originalBytes);
  assert.notEqual(lensed.message.previewBytes, originalBytes);
  // Junk lens data is ignored. The photo still sends untouched.
  const junk = await (await fetch(`${base}/rooms/${created.room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      kind: 'image', mimeType: 'image/png', dataBase64: overlayPng,
      lensSpec: { lensId: 'cat-ears', faces: [{ bounds: { x: 9, y: 9, width: 9, height: 9 } }] },
      lensOverlayBase64: 'not-a-png',
    }),
  })).json();
  assert.equal(junk.message.bytes, originalBytes);
  const stash = await fetch(`${base}/rooms/${created.room.id}/lens-stash`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      track: { lensId: 'cap', mirrored: true, samples: [{ tMs: 0, faces: [face] }, { tMs: 500, faces: [face] }] },
      overlayBase64: redOverlayPng,
    }),
  });
  assert.equal(stash.status, 201);
  assert.match((await stash.json()).stashId, /^[0-9a-f-]{36}$/i);
  const badStash = await fetch(`${base}/rooms/${created.room.id}/lens-stash`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ track: { lensId: 'nope', samples: [] }, overlayBase64: overlayPng }),
  });
  assert.equal(badStash.status, 400);
});

test('AI chat conversations create list rename delete owner isolation auto title and modes', async t => {
  const seenBodies = [];
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      seenBodies.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, result: { response: 'Samajh gaya bhai.' } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: `http://127.0.0.1:${upstream.address().port}`,
    GEMINI_API_KEY: '',
  });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  assert.equal((await fetch(`${base}/chat/conversations`)).status, 401);
  assert.equal((await fetch(`${base}/chat/conversations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);

  const createdA = await fetch(`${base}/chat/conversations`, { method: 'POST', headers: h1, body: '{}' });
  assert.equal(createdA.status, 201);
  const a = (await createdA.json()).conversation;
  assert.equal(a.title, 'New chat');
  assert.equal(a.messageCount, 0);
  assert.equal(a.lastMessage, null);
  const b = (await (await fetch(`${base}/chat/conversations`, { method: 'POST', headers: h1, body: '{}' })).json()).conversation;

  const listed = await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json();
  assert.deepEqual(listed.conversations.map(row => row.id), [b.id, a.id]);
  assert.equal(listed.smartAvailable, false);
  assert.deepEqual((await (await fetch(`${base}/chat/conversations`, { headers: h2 })).json()).conversations, []);

  const longTitle = 'x'.repeat(120);
  const renamed = await (await fetch(`${base}/chat/conversations/${a.id}`, { method: 'PUT', headers: h1, body: JSON.stringify({ title: `  ${longTitle}  ` }) })).json();
  assert.equal(renamed.conversation.title.length, 80);
  assert.equal((await fetch(`${base}/chat/conversations/${a.id}`, { method: 'PUT', headers: h1, body: JSON.stringify({ title: '   ' }) })).status, 400);
  // Owner isolation: another user cannot read, rename or delete it.
  assert.equal((await fetch(`${base}/chat/conversations/${a.id}`, { headers: h2 })).status, 404);
  assert.equal((await fetch(`${base}/chat/conversations/${a.id}`, { method: 'PUT', headers: h2, body: JSON.stringify({ title: 'Chori' }) })).status, 404);
  assert.equal((await fetch(`${base}/chat/conversations/${a.id}`, { method: 'DELETE', headers: h2 })).status, 404);

  const send = async payload => {
    const res = await fetch(`${base}/chat`, { method: 'POST', headers: h1, body: JSON.stringify({ context: 'Protein 15 g of 110 g.', sessionId: 's1', ...payload }) });
    return { status: res.status, body: await res.json() };
  };
  const longQuestion = 'Mera protein aaj kitna bacha hai aur dinner me kya khaun please batao';
  const inB = await send({ message: longQuestion, clientMessageId: 'conv-b-0001', conversationId: b.id, mode: 'fast' });
  assert.equal(inB.status, 200);
  assert.equal(inB.body.conversationId, b.id);
  assert.equal(inB.body.provider, 'cloudflare');
  assert.equal(inB.body.modeUsed, 'fast');
  assert.equal(inB.body.smartAvailable, false);
  assert.equal(inB.body.conversation.title, longQuestion.slice(0, 42).trim());
  assert.equal(inB.body.conversation.messageCount, 2);
  assert.equal(inB.body.conversation.lastMessage, 'Samajh gaya bhai.');

  // Smart asked for with no Gemini key still answers through Gemma as fast.
  const smartNoKey = await send({ message: 'A wali baat', clientMessageId: 'conv-a-0001', conversationId: a.id, mode: 'smart' });
  assert.equal(smartNoKey.status, 200);
  assert.equal(smartNoKey.body.provider, 'cloudflare');
  assert.equal(smartNoKey.body.modeUsed, 'fast');
  assert.equal(smartNoKey.body.smartAvailable, false);
  assert.equal(smartNoKey.body.conversation.title, 'x'.repeat(80), 'renamed title is not auto overwritten');

  const againA = await send({ message: 'A me dusra sawal', clientMessageId: 'conv-a-0002', conversationId: a.id, mode: 'fast' });
  assert.equal(againA.status, 200);
  const lastUpstream = seenBodies.at(-1);
  const upstreamText = lastUpstream.messages.map(row => row.content).join('\n');
  assert.match(upstreamText, /A wali baat/);
  assert.doesNotMatch(upstreamText, /Mera protein aaj/, 'history context stays inside its conversation');

  const messagesA = await (await fetch(`${base}/chat/conversations/${a.id}`, { headers: h1 })).json();
  assert.equal(messagesA.messages.length, 4);
  assert.ok(messagesA.messages.every(row => row.conversationId === a.id));

  // Invalid and missing conversation ids each start a fresh conversation.
  const invalid = await send({ message: 'Nayi shuruaat', clientMessageId: 'conv-new-01', conversationId: 'not-mine-at-all', mode: 'fast' });
  assert.equal(invalid.status, 200);
  assert.notEqual(invalid.body.conversationId, 'not-mine-at-all');
  assert.equal(invalid.body.conversation.title, 'Nayi shuruaat');
  const missing = await send({ message: 'Bina id wali baat', clientMessageId: 'conv-new-02', mode: 'fast' });
  assert.equal(missing.status, 200);
  assert.notEqual(missing.body.conversationId, invalid.body.conversationId);

  const history = await (await fetch(`${base}/chat/history`, { headers: h1 })).json();
  assert.equal(history.conversationId, missing.body.conversationId);
  assert.equal(history.messages.length, 2);
  assert.equal(history.conversations[0].id, missing.body.conversationId);
  assert.equal(history.conversations.length, 4);

  const deleted = await fetch(`${base}/chat/conversations/${b.id}`, { method: 'DELETE', headers: h1 });
  assert.equal(deleted.status, 200);
  assert.equal((await fetch(`${base}/chat/conversations/${b.id}`, { headers: h1 })).status, 404);
  const afterDelete = await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json();
  assert.ok(!afterDelete.conversations.some(row => row.id === b.id));

  await fetch(`${base}/chat/history`, { method: 'DELETE', headers: h1 });
  assert.deepEqual((await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json()).conversations, []);
});

test('AI chat old history migrates into one conversation per user', async t => {
  const { base } = await startServer(t, {}, {
    seedDb(db) {
      db.exec('CREATE TABLE chat_history (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL, client_message_id TEXT)');
      const insert = db.prepare('INSERT INTO chat_history (id, user_id, role, content, created_at, client_message_id) VALUES (?, ?, ?, ?, ?, ?)');
      insert.run('old-1', 'user-1', 'user', 'Purana protein wala sawal hai ye bahut lamba wala message hai sach me', 1000, null);
      insert.run('old-2', 'user-1', 'assistant', 'Purana jawab', 2000, null);
      insert.run('old-3', 'user-2', 'assistant', 'Sirf jawab hai', 3000, null);
    },
  });
  const h1 = { Authorization: `Bearer ${TOKEN}` };
  const h2 = { Authorization: `Bearer ${TOKEN2}` };
  const listed = await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json();
  assert.equal(listed.conversations.length, 1);
  assert.equal(listed.conversations[0].title, 'Purana protein wala sawal hai ye bahut lam');
  assert.equal(listed.conversations[0].messageCount, 2);
  assert.equal(listed.conversations[0].lastMessage, 'Purana jawab');
  assert.equal(listed.conversations[0].createdAt, 1000);
  assert.equal(listed.conversations[0].updatedAt, 2000);
  const history = await (await fetch(`${base}/chat/history`, { headers: h1 })).json();
  assert.equal(history.conversationId, listed.conversations[0].id);
  assert.equal(history.messages.length, 2);
  const listedTwo = await (await fetch(`${base}/chat/conversations`, { headers: h2 })).json();
  assert.equal(listedTwo.conversations.length, 1);
  assert.equal(listedTwo.conversations[0].title, 'Earlier chat');
  // Listing again must not migrate twice.
  const listedAgain = await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json();
  assert.equal(listedAgain.conversations.length, 1);
});

test('AI chat photo and transcribe honest errors without Gemini and bad input', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const photo = await fetch(`${base}/chat`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ message: 'Ye thali kaisi hai?', context: 'ctx', sessionId: 's1', clientMessageId: 'photo-none-1', image: { mimeType: 'image/png', dataBase64: png.toString('base64') } }),
  });
  assert.equal(photo.status, 503);
  assert.equal((await photo.json()).code, 'chat_photo_unavailable');
  const badPhoto = await fetch(`${base}/chat`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ message: 'Ye kya hai?', context: 'ctx', sessionId: 's1', clientMessageId: 'photo-bad-01', image: { mimeType: 'image/png', dataBase64: Buffer.alloc(300, 7).toString('base64') } }),
  });
  assert.equal(badPhoto.status, 400);
  assert.equal((await badPhoto.json()).code, 'chat_bad_image');
  assert.deepEqual((await (await fetch(`${base}/chat/conversations`, { headers: h1 })).json()).conversations, []);

  assert.equal((await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mimeType: 'audio/m4a', audioBase64: Buffer.alloc(400, 5).toString('base64') }),
  })).status, 401);
  const badAudio = await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ mimeType: 'audio/nope', audioBase64: Buffer.alloc(400, 5).toString('base64') }),
  });
  assert.equal(badAudio.status, 400);
  assert.equal((await badAudio.json()).code, 'chat_transcribe_bad_audio');
  const missingAudio = await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: h1, body: JSON.stringify({ mimeType: 'audio/m4a' }),
  });
  assert.equal(missingAudio.status, 400);
  const tooBig = await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ mimeType: 'audio/m4a', audioBase64: Buffer.alloc(8 * 1024 * 1024 + 300, 5).toString('base64') }),
  });
  assert.equal(tooBig.status, 413);
  assert.equal((await tooBig.json()).code, 'chat_transcribe_too_large');
  const unavailable = await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ mimeType: 'audio/m4a', audioBase64: Buffer.alloc(400, 5).toString('base64') }),
  });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, 'chat_transcribe_unavailable');
});

test('AI chat photo question uses Gemini and transcribe returns transcript', async t => {
  const prompts = [];
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      const textPart = parsed.contents[0].parts.find(part => part.text)?.text || '';
      prompts.push(textPart);
      assert.ok(parsed.contents[0].parts.some(part => part.inlineData));
      const payload = textPart.includes('Transcribe this voice message')
        ? { transcript: 'do roti aur dal khaya' }
        : { reply: 'Thali achhi lag rahi hai. Protein andaza hai, pakka number tolne se milega.' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-key',
    GEMINI_API_BASE: `http://127.0.0.1:${upstream.address().port}`,
  });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const photoRes = await fetch(`${base}/chat`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      message: 'Is thali me protein kitna hoga?', context: 'Protein 15 g of 110 g.', sessionId: 's1',
      clientMessageId: 'photo-ok-001', mode: 'smart',
      image: { mimeType: 'image/png', dataBase64: png.toString('base64') },
    }),
  });
  assert.equal(photoRes.status, 200);
  const photoBody = await photoRes.json();
  assert.equal(photoBody.provider, 'gemini');
  assert.equal(photoBody.modeUsed, 'photo');
  assert.equal(photoBody.smartAvailable, true);
  assert.match(photoBody.reply, /andaza/);
  assert.equal(photoBody.conversation.title, 'Is thali me protein kitna hoga?');
  assert.match(prompts[0], /Always answer in English/);
  assert.match(prompts[0], /Protein 15 g of 110 g/);
  const stored = await (await fetch(`${base}/chat/conversations/${photoBody.conversationId}`, { headers: h1 })).json();
  assert.equal(stored.messages[0].content, 'Is thali me protein kitna hoga?\n[Photo sent]');
  assert.ok(!JSON.stringify(stored).includes(png.toString('base64')), 'base64 is never stored in history');

  const transcribed = await fetch(`${base}/chat/transcribe`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ mimeType: 'audio/m4a', audioBase64: Buffer.alloc(400, 5).toString('base64') }),
  });
  assert.equal(transcribed.status, 200);
  assert.deepEqual(await transcribed.json(), { transcript: 'do roti aur dal khaya' });
});

test('coach memory CRUD explicit remember forget preference learning full context and account deletion', async t => {
  const prompts = [];
  let weatherCalls = 0;
  const upstream = http.createServer((req, res) => {
    if (req.url === '/weather') {
      weatherCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        current: { time: '2026-12-17T10:00', temperature_2m: 31, relative_humidity_2m: 40, apparent_temperature: 33, is_day: 1, weather_code: 0, wind_speed_10m: 10, visibility: 10000 },
        hourly: {
          time: ['2026-12-17T10:00', '2026-12-17T11:00'], temperature_2m: [31, 32],
          weather_code: [0, 0], precipitation_probability: [10, 10], is_day: [1, 1], visibility: [10000, 10000],
        },
        daily: {
          weather_code: [0], temperature_2m_max: [35], temperature_2m_min: [24],
          sunrise: ['2026-12-17T07:00'], sunset: ['2026-12-17T17:45'], precipitation_probability_max: [10],
        },
      }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      const textPart = parsed.contents[0].parts.find(part => part.text)?.text || '';
      prompts.push(textPart);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'I like mushrooms. Coach reply with your real context.' }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base, dbPath } = await startServer(t, {
    GEMINI_API_KEY: 'test-key',
    GEMINI_API_BASE: upstreamBase,
    INDORE_WEATHER_URL: `${upstreamBase}/weather`,
  });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };

  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.coachMemoryConfigured, true);
  assert.equal(health.coachContextVersion, 1);
  assert.equal(health.coachContextMaxChars, 7000);
  assert.equal(health.coachMemoryMax, 100);
  assert.equal(health.chatModel, 'gemini-3.5-flash-lite');
  // Gemini only here: no Cloudflare fallback is named.
  assert.equal(health.chatFallbackModel, null);
  assert.equal(health.coachVoiceModel, 'gemini-4-live');
  assert.equal(health.coachVoiceFallbackModel, 'gemini-3.8-live');
  assert.equal(health.coachVoiceDailyLimit, false);
  assert.equal(health.coachVoiceHourlyLimit, false);

  assert.equal((await fetch(`${base}/chat/memory`)).status, 401);
  assert.equal((await fetch(`${base}/chat/memory`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"content":"I like dal"}' })).status, 401);
  assert.equal((await fetch(`${base}/chat/memory/some-id`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"content":"I like dal"}' })).status, 401);
  assert.equal((await fetch(`${base}/chat/memory/some-id`, { method: 'DELETE' })).status, 401);

  const created = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: 'I prefer home food' }) });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.memory.content, 'I prefer home food');
  assert.equal(createdBody.count, 1);
  const duplicate = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: '  i prefer home food. ' }) });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);

  for (const secret of [
    'My password is hunter2',
    'My OTP is 123456',
    'My API key is sk-1234567890abcdefghij',
    'My card number is 4111 1111 1111 1111',
    'My UPI pin is 4321',
  ]) {
    const blocked = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: secret }) });
    assert.equal(blocked.status, 400, secret);
    assert.equal((await blocked.json()).code, 'coach_memory_blocked_secret');
  }
  for (const bad of ['', 'x'.repeat(1001), 42, null]) {
    const invalid = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: bad }) });
    assert.equal(invalid.status, 400);
  }
  let listed = await (await fetch(`${base}/chat/memory`, { headers: h1 })).json();
  assert.equal(listed.count, 1);
  assert.ok(!JSON.stringify(listed).includes('hunter2'));
  assert.deepEqual((await (await fetch(`${base}/chat/memory`, { headers: h2 })).json()).memories, []);
  assert.equal((await fetch(`${base}/chat/memory/${createdBody.memory.id}`, { method: 'PUT', headers: h2, body: JSON.stringify({ content: 'Chori' }) })).status, 404);
  assert.equal((await fetch(`${base}/chat/memory/${createdBody.memory.id}`, { method: 'DELETE', headers: h2 })).status, 404);

  const updated = await fetch(`${base}/chat/memory/${createdBody.memory.id}`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ content: 'I prefer less spicy home food' }),
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).memory.content, 'I prefer less spicy home food');
  const second = await (await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: 'I walk after dinner' }) })).json();
  const conflict = await fetch(`${base}/chat/memory/${second.memory.id}`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ content: 'I prefer less spicy home food' }),
  });
  assert.equal(conflict.status, 409);
  assert.equal((await fetch(`${base}/chat/memory/${second.memory.id}`, { method: 'DELETE', headers: h1 })).status, 200);

  const sendChat = async payload => {
    const res = await fetch(`${base}/chat`, { method: 'POST', headers: h1, body: JSON.stringify({ context: 'Today protein 28 g of 110 g.', sessionId: 'memory-test', ...payload }) });
    return { status: res.status, body: await res.json() };
  };
  const promptsBeforeMemory = prompts.length;
  const remembered = await sendChat({ message: 'Remember that I am vegetarian', clientMessageId: 'memory-remember-1' });
  assert.equal(remembered.status, 200);
  assert.equal(remembered.body.provider, 'memory');
  assert.equal(remembered.body.memoryAction.status, 'saved');
  assert.match(remembered.body.reply, /Saved to your coach memory: I am vegetarian/);
  assert.equal(remembered.body.conversation.title, 'I am vegetarian');
  assert.equal(prompts.length, promptsBeforeMemory, 'pure memory command needs no AI call');
  const sensitiveExplicit = await sendChat({ message: 'Remember that I have diabetes', clientMessageId: 'memory-remember-2', conversationId: remembered.body.conversationId });
  assert.equal(sensitiveExplicit.body.memoryAction.status, 'saved', 'sensitive health is allowed only when explicit');

  const fullContext = `Today protein 28 g of 110 g. ${'x'.repeat(7000)} ENDMARKER`.slice(0, 6990) + ' ENDMARKER';
  assert.equal(fullContext.length, 7000);
  const learned = await sendChat({
    message: 'I like paneer. What dinner should I eat?',
    context: fullContext,
    clientMessageId: 'memory-learn-1',
    conversationId: remembered.body.conversationId,
  });
  assert.equal(learned.status, 200);
  assert.ok(learned.body.learnedMemories.some(memory => memory.content === 'I like paneer'));
  const fullPrompt = prompts.at(-1);
  assert.match(fullPrompt, /ENDMARKER/, 'full 7000 char app context reaches the model');
  assert.match(fullPrompt, /Coach memories saved for this account/);
  assert.match(fullPrompt, /I prefer less spicy home food/);
  assert.match(fullPrompt, /I am vegetarian/);
  assert.match(fullPrompt, /I have diabetes/);
  assert.match(fullPrompt, /I like paneer/);
  assert.match(fullPrompt, /Indore weather now: Clear, 31°C/);
  assert.match(fullPrompt, /never fake a confirmation/);
  assert.match(fullPrompt, /app itself handles supported actions locally and confirms them itself/);
  assert.ok(weatherCalls >= 1);

  const sensitiveAuto = await sendChat({
    message: 'I am allergic to peanuts. What snack is safe?',
    clientMessageId: 'memory-sensitive-1',
    conversationId: remembered.body.conversationId,
  });
  assert.equal(sensitiveAuto.status, 200);
  listed = await (await fetch(`${base}/chat/memory`, { headers: h1 })).json();
  assert.ok(!listed.memories.some(memory => /allergic|peanuts/i.test(memory.content)), 'sensitive health is not learned automatically');
  assert.ok(!listed.memories.some(memory => /mushrooms/i.test(memory.content)), 'assistant text is never learned');

  const forgotten = await sendChat({ message: 'Forget that I like paneer', clientMessageId: 'memory-forget-1', conversationId: remembered.body.conversationId });
  assert.equal(forgotten.body.memoryAction.status, 'removed');
  assert.match(forgotten.body.reply, /Removed from your coach memory: I like paneer/);
  const forgottenAgain = await sendChat({ message: 'Forget that I like paneer', clientMessageId: 'memory-forget-2', conversationId: remembered.body.conversationId });
  assert.equal(forgottenAgain.body.memoryAction.status, 'not_found');
  assert.match(forgottenAgain.body.reply, /Nothing was deleted/);
  const blockedForget = await sendChat({ message: 'Forget my password is hunter2', clientMessageId: 'memory-forget-3', conversationId: remembered.body.conversationId });
  assert.equal(blockedForget.body.memoryAction.status, 'blocked');
  const storedChat = await (await fetch(`${base}/chat/conversations/${remembered.body.conversationId}`, { headers: h1 })).json();
  assert.ok(!JSON.stringify(storedChat).includes('hunter2'), 'blocked secret is not stored in chat history or title');

  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const photo = await sendChat({
    message: 'Is this thali good for me?',
    clientMessageId: 'memory-photo-1',
    conversationId: remembered.body.conversationId,
    image: { mimeType: 'image/png', dataBase64: png.toString('base64') },
  });
  assert.equal(photo.status, 200);
  assert.equal(photo.body.modeUsed, 'photo');
  assert.match(prompts.at(-1), /I am vegetarian/);
  assert.match(prompts.at(-1), /Indore weather now: Clear, 31°C/);

  const renamedChat = await (await fetch(`${base}/chat/conversations`, { method: 'POST', headers: h1, body: '{}' })).json();
  await fetch(`${base}/chat/conversations/${renamedChat.conversation.id}`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ title: 'My renamed chat' }),
  });
  const renamedSend = await sendChat({
    message: 'Protein kitna bacha hai?',
    clientMessageId: 'memory-renamed-1',
    conversationId: renamedChat.conversation.id,
  });
  assert.equal(renamedSend.body.conversation.title, 'My renamed chat', 'renamed title is preserved');

  listed = await (await fetch(`${base}/chat/memory`, { headers: h1 })).json();
  const seedDb = new DatabaseSync(dbPath);
  const insert = seedDb.prepare('INSERT INTO coach_memories (id, user_id, content, normalized, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let index = listed.count; index < 100; index += 1) {
    insert.run(`seed-memory-${index}`, 'user-1', `Seed memory ${index}`, `seed memory ${index}`, 'manual', Date.now(), Date.now());
  }
  seedDb.close();
  const overLimit = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: 'One memory too many' }) });
  assert.equal(overLimit.status, 409);
  assert.equal((await overLimit.json()).code, 'coach_memory_limit');
  const duplicateAtLimit = await fetch(`${base}/chat/memory`, { method: 'POST', headers: h1, body: JSON.stringify({ content: 'I am vegetarian' }) });
  assert.equal(duplicateAtLimit.status, 200, 'dedupe still works at the limit');

  await fetch(`${base}/chat/memory`, { method: 'POST', headers: h2, body: JSON.stringify({ content: 'Second account memory' }) });
  assert.equal((await fetch(`${base}/account`, { method: 'DELETE', headers: h1 })).status, 200);
  assert.equal((await fetch(`${base}/chat/memory`, { headers: h1 })).status, 401);
  const checkDb = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(checkDb.prepare("SELECT COUNT(*) AS count FROM coach_memories WHERE user_id = 'user-1'").get().count, 0, 'account deletion deletes coach memories');
  checkDb.close();
  const secondAccount = await (await fetch(`${base}/chat/memory`, { headers: h2 })).json();
  assert.deepEqual(secondAccount.memories.map(memory => memory.content), ['Second account memory']);
});

test('room image upload keeps original bytes with a separate thumbnail', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'HD room', displayName: 'Aviral' }) })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }) });

  // A real noisy PNG above the old 5 MB limit proves the raised limit.
  const { deflateSync } = await import('node:zlib');
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = buffer => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const width = 1400;
  const height = 1300;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y += 1) rows.push(Buffer.concat([Buffer.from([0]), crypto.randomBytes(width * 3)]));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  assert.ok(png.length > 5 * 1024 * 1024);
  assert.ok(png.length < 25 * 1024 * 1024);
  const originalHash = crypto.createHash('sha256').update(png).digest('hex');

  const upload = await fetch(`${base}/rooms/${room.id}/messages/image?caption=${encodeURIComponent('Full HD')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', Authorization: `Bearer ${TOKEN}` },
    body: png,
  });
  assert.equal(upload.status, 201);
  const uploaded = await upload.json();
  assert.equal(uploaded.message.kind, 'image');
  assert.equal(uploaded.message.bytes, png.length);
  assert.equal(uploaded.message.mimeType, 'image/png');

  const media = await fetch(`${base}/rooms/${room.id}/messages/${uploaded.message.id}/media`, { headers: h2 });
  assert.equal(media.status, 200);
  const downloaded = Buffer.from(await media.arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(downloaded).digest('hex'), originalHash);
  assert.ok(downloaded.equals(png));
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${uploaded.message.id}/media`, { headers: h3 })).status, 404);

  const thumb = await fetch(`${base}/rooms/${room.id}/messages/${uploaded.message.id}/thumb`, { headers: h2 });
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
  const thumbBytes = Buffer.from(await thumb.arrayBuffer());
  assert.ok(thumbBytes.length < png.length);
  assert.notEqual(crypto.createHash('sha256').update(thumbBytes).digest('hex'), originalHash);

  // HEIC originals also land byte for byte even when no thumbnail can be made.
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'ascii'), crypto.randomBytes(2048)]);
  const heicUpload = await fetch(`${base}/rooms/${room.id}/messages/image`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/heic', Authorization: `Bearer ${TOKEN2}` },
    body: heic,
  });
  assert.equal(heicUpload.status, 201);
  const heicMessage = (await heicUpload.json()).message;
  const heicMedia = await fetch(`${base}/rooms/${room.id}/messages/${heicMessage.id}/media`, { headers: h1 });
  const heicDownloaded = Buffer.from(await heicMedia.arrayBuffer());
  assert.equal(
    crypto.createHash('sha256').update(heicDownloaded).digest('hex'),
    crypto.createHash('sha256').update(heic).digest('hex'),
  );

  const signatureWins = await fetch(`${base}/rooms/${room.id}/messages/image?fileName=${encodeURIComponent('photo.PNG')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', Authorization: `Bearer ${TOKEN}` },
    body: heic,
  });
  assert.equal(signatureWins.status, 201);
  const signatureMessage = (await signatureWins.json()).message;
  assert.equal(signatureMessage.mimeType, 'image/heic');
  const signatureMedia = await fetch(`${base}/rooms/${room.id}/messages/${signatureMessage.id}/media`, { headers: h1 });
  assert.equal(signatureMedia.headers.get('content-type'), 'image/heic');

  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    crypto.randomBytes(2048),
    Buffer.from([0xff, 0xd9]),
  ]);
  const jpegUpload = await fetch(`${base}/rooms/${room.id}/messages/image?fileName=${encodeURIComponent('photo.HEIC')}&albumId=album-jpegtest&albumIndex=0&albumCount=5`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpg', Authorization: `Bearer ${TOKEN}` },
    body: jpeg,
  });
  assert.equal(jpegUpload.status, 201);
  const jpegMessage = (await jpegUpload.json()).message;
  assert.equal(jpegMessage.mimeType, 'image/jpeg');
  assert.equal(jpegMessage.albumCount, 5);
  const jpegMedia = await fetch(`${base}/rooms/${room.id}/messages/${jpegMessage.id}/media`, { headers: h2 });
  assert.equal(jpegMedia.headers.get('content-type'), 'image/jpeg');
  assert.ok(Buffer.from(await jpegMedia.arrayBuffer()).equals(jpeg));

  const jpegBase64 = await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST',
    headers: h1,
    body: JSON.stringify({ kind: 'image', mimeType: 'image/heic', fileName: 'photo.HEIC', dataBase64: jpeg.toString('base64') }),
  });
  assert.equal(jpegBase64.status, 201);
  assert.equal((await jpegBase64.json()).message.mimeType, 'image/jpeg');

  const unsupported = await fetch(`${base}/rooms/${room.id}/messages/image?fileName=${encodeURIComponent('photo.JPG')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN}` },
    body: crypto.randomBytes(2048),
  });
  assert.equal(unsupported.status, 400);
});

test('room image upload rejects files above the configured limit', async t => {
  const { base } = await startServer(t, { ROOM_IMAGE_MAX_BYTES: String(1024 * 1024) });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Limit room', displayName: 'Aviral' }) })).json();
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    crypto.randomBytes(1024 * 1024),
  ]);
  const upload = await fetch(`${base}/rooms/${created.room.id}/messages/image`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', Authorization: `Bearer ${TOKEN}` },
    body: png,
  });
  assert.equal(upload.status, 413);
  const history = await (await fetch(`${base}/rooms/${created.room.id}/messages`, { headers: h1 })).json();
  assert.equal(history.messages.length, 0);
});

test('chat rooms whatsapp parity document forward mention ticks pin search and ssrf guard', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Parity room', displayName: 'Aviral', avatarId: 'male-01' }) })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost', avatarId: 'female-01' }) });

  const mention = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'text', text: '@Dost protein plan dekho', clientMessageId: 'local-mention-1' }),
  })).json();
  assert.equal(mention.message.delivered, false);
  assert.equal(mention.message.read, false);
  assert.deepEqual(mention.message.mentions, ['user-2']);
  const deduped = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'text', text: '@Dost protein plan dekho', clientMessageId: 'local-mention-1' }),
  })).json();
  assert.equal(deduped.message.id, mention.message.id);
  assert.equal(deduped.deduped, true);

  const roomsForTwo = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  const summary = roomsForTwo.rooms.find(item => item.id === room.id);
  assert.ok(summary.mentionUnread >= 1);
  const beforeDeliveryAck = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  assert.equal(beforeDeliveryAck.messages.find(item => item.id === mention.message.id).delivered, false);
  const deliveryAck = await (await fetch(`${base}/rooms/${room.id}/delivered`, {
    method: 'POST', headers: h2, body: JSON.stringify({ at: mention.message.createdAt }),
  })).json();
  assert.equal(deliveryAck.ok, true);
  const afterDeliveryAck = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  const deliveredMention = afterDeliveryAck.messages.find(item => item.id === mention.message.id);
  assert.equal(deliveredMention.delivered, true);
  assert.equal(deliveredMention.read, false);
  assert.ok(summary.members.some(member => member.userId === 'user-1' && member.lastSeenAt > 0));

  const pdf = Buffer.from('%PDF-1.4 fake diet plan bytes for member download test');
  const doc = await (await fetch(`${base}/rooms/${room.id}/messages/document?name=${encodeURIComponent('diet plan.pdf')}&caption=${encodeURIComponent('@Dost ye raha')}&clientMessageId=local-doc-1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${TOKEN}` },
    body: pdf,
  })).json();
  assert.equal(doc.message.kind, 'document');
  assert.equal(doc.message.fileName, 'diet plan.pdf');
  assert.equal(doc.message.bytes, pdf.length);
  assert.equal(doc.message.mimeType, 'application/pdf');
  assert.deepEqual(doc.message.mentions, ['user-2']);
  const download = await fetch(`${base}/rooms/${room.id}/messages/${doc.message.id}/media`, { headers: h2 });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition') || '', /attachment/);
  assert.equal(Buffer.from(await download.arrayBuffer()).equals(pdf), true);
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${doc.message.id}/media`, { headers: h3 })).status, 404);
  const dangerous = await fetch(`${base}/rooms/${room.id}/messages/document?name=run.exe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${TOKEN}` },
    body: Buffer.from('MZ fake'),
  });
  assert.equal(dangerous.status, 400);

  const voice = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'voice', mimeType: 'audio/m4a', dataBase64: await realVoiceBase64(), durationMs: 3000, waveform: [0.2, 0.8, 0.4, 1] }),
  })).json();
  assert.deepEqual(voice.message.waveform, [0.2, 0.8, 0.4, 1]);

  const second = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Forward room', displayName: 'Aviral' }) })).json();
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: second.room.inviteCode, displayName: 'Dost' }) });
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${doc.message.id}/forward`, {
    method: 'POST', headers: h1, body: JSON.stringify({ targetRoomId: room.id }),
  })).status, 400);
  const forwarded = await (await fetch(`${base}/rooms/${room.id}/messages/${doc.message.id}/forward`, {
    method: 'POST', headers: h1, body: JSON.stringify({ targetRoomId: second.room.id, clientMessageId: 'local-forward-1' }),
  })).json();
  assert.equal(forwarded.message.forwarded, true);
  assert.equal(forwarded.message.fileName, 'diet plan.pdf');
  assert.equal((await fetch(`${base}/rooms/${second.room.id}/messages/${forwarded.message.id}/media`, { headers: h2 })).status, 200);
  assert.equal((await fetch(`${base}/rooms/${second.room.id}/messages/${forwarded.message.id}/media`, { headers: h3 })).status, 404);

  const beforePin = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  const pinned = await (await fetch(`${base}/rooms/${room.id}/messages/${mention.message.id}/pin`, {
    method: 'POST', headers: h2, body: JSON.stringify({ pinned: true }),
  })).json();
  assert.deepEqual(pinned.pinnedMessageIds, [mention.message.id]);
  const afterPin = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  assert.equal(afterPin.messages.length, beforePin.messages.length);
  const pinnedSummary = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  const pinnedRoom = pinnedSummary.rooms.find(item => item.id === room.id);
  assert.equal(pinnedRoom.pinnedMessages[0].id, mention.message.id);
  const around = await (await fetch(`${base}/rooms/${room.id}/messages?around=${mention.message.id}`, { headers: h1 })).json();
  assert.ok(around.messages.some(item => item.id === mention.message.id));

  const search = await (await fetch(`${base}/rooms/${room.id}/messages?q=${encodeURIComponent('diet plan')}`, { headers: h2 })).json();
  assert.ok(search.messages.some(item => item.id === doc.message.id));

  const ssrf = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'text', text: 'dekho http://127.0.0.1:9/secret aur http://localhost/admin' }),
  })).json();
  assert.equal(ssrf.message.linkPreview, undefined);

  const linked = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'text', text: 'dekho https://example.com/page aur https://other.example/second' }),
  })).json();
  assert.equal(linked.message.linkPreview.status, 'loading');
  assert.equal(linked.message.linkPreview.host, 'example.com');
  let settled = null;
  for (let attempt = 0; attempt < 40 && !settled; attempt += 1) {
    const historyNow = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h2 })).json();
    const found = historyNow.messages.find(item => item.id === linked.message.id);
    if (found?.linkPreview && found.linkPreview.status !== 'loading') settled = found;
    else await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(settled, 'link preview should settle without a duplicate message');
  assert.ok(['ready', 'fallback'].includes(settled.linkPreview.status));
  assert.equal(settled.linkPreview.host, 'example.com');
  const editedLink = await (await fetch(`${base}/rooms/${room.id}/messages/${linked.message.id}`, {
    method: 'PUT', headers: h1,
    body: JSON.stringify({ text: 'ab ye https://example.org/new' }),
  })).json();
  assert.equal(editedLink.message.linkPreview.status, 'loading');
  assert.equal(editedLink.message.linkPreview.host, 'example.org');
  const deletedLink = await (await fetch(`${base}/rooms/${room.id}/messages/${linked.message.id}`, {
    method: 'DELETE', headers: h1,
  })).json();
  assert.equal(deletedLink.message.linkPreview, undefined);

  await fetch(`${base}/rooms/${room.id}/read`, { method: 'POST', headers: h2, body: '{}' });
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  const readMention = history.messages.find(item => item.id === mention.message.id);
  assert.equal(readMention.delivered, true);
  assert.equal(readMention.read, true);
});

test('room music party request accept decline queue sync and host controls', async t => {
  const { base } = await startServer(t, { YOUTUBE_API_KEY: '', YOUTUBE_DATA_API_KEY: '' });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Music room', displayName: 'Aviral' }) })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }) });
  await fetch(`${base}/rooms/join`, { method: 'POST', headers: h3, body: JSON.stringify({ code: room.inviteCode, displayName: 'Teesra' }) });

  const events = [];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/rooms/socket`);
  t.after(() => { try { ws.close(); } catch {} });
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => events.push(JSON.parse(event.data));
  ws.send(JSON.stringify({ type: 'auth', token: TOKEN2 }));
  await new Promise(resolve => setTimeout(resolve, 300));

  const bad = await fetch(`${base}/rooms/${room.id}/music/queue`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ input: 'https://evil.example/watch?v=dQw4w9WgXcQ' }),
  });
  assert.equal(bad.status, 400);

  const search = await (await fetch(`${base}/rooms/${room.id}/music/search?q=test`, { headers: h1 })).json();
  assert.equal(search.searchConfigured, true);
  assert.ok(Array.isArray(search.results));

  const requested = await fetch(`${base}/rooms/${room.id}/music/request`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      input: 'https://www.jiosaavn.com/song/test-track/saavn1',
      song: {
        songId: 'saavn1',
        title: 'Test Track',
        authorName: 'Oakawol',
        thumbnailUrl: 'https://c.saavncdn.com/test1.jpg',
        streamUrl: 'https://aac.saavncdn.com/test1.mp4',
        durationMs: 180000,
      },
    }),
  });
  assert.equal(requested.status, 201);
  const requestBody = await requested.json();
  assert.equal(requestBody.pushAttempted, false);
  const music = requestBody.music;
  assert.equal(music.status, 'playing');
  assert.equal(music.hostUserId, 'user-1');
  assert.equal(music.queue.length, 1);
  assert.equal(music.queue[0].videoId, 'saavn1');
  assert.equal(music.queue[0].addedByName, 'Aviral');
  assert.ok(music.queue[0].title.length > 0);
  assert.ok(music.queue[0].thumbnailUrl.includes('saavncdn.com'));
  assert.equal(music.invite.hostName, 'Aviral');
  assert.equal(music.invite.title, music.queue[0].title);
  assert.deepEqual(music.invite.waiting.map(person => person.displayName).sort(), ['Dost', 'Teesra']);
  assert.deepEqual(music.invite.accepted, []);
  assert.deepEqual(music.invite.declined, []);

  await new Promise(resolve => setTimeout(resolve, 300));
  const musicEvent = events.find(event => event.type === 'music' && event.music.invite);
  assert.ok(musicEvent, 'invite arrives over the room socket for the in room card');
  assert.equal(musicEvent.music.invite.hostName, 'Aviral');

  const accepted = await (await fetch(`${base}/rooms/${room.id}/music/respond`, {
    method: 'POST', headers: h2,
    body: JSON.stringify({ inviteId: music.invite.id, status: 'accepted' }),
  })).json();
  assert.deepEqual(accepted.music.invite.accepted.map(person => person.displayName), ['Dost']);
  const declined = await (await fetch(`${base}/rooms/${room.id}/music/respond`, {
    method: 'POST', headers: h3,
    body: JSON.stringify({ inviteId: music.invite.id, status: 'declined' }),
  })).json();
  assert.deepEqual(declined.music.invite.declined.map(person => person.displayName), ['Teesra']);
  assert.deepEqual(declined.music.invite.waiting, []);

  const guestControl = await fetch(`${base}/rooms/${room.id}/music/control`, {
    method: 'POST', headers: h2, body: JSON.stringify({ type: 'pause' }),
  });
  assert.equal(guestControl.status, 403);

  const seeked = await (await fetch(`${base}/rooms/${room.id}/music/control`, {
    method: 'POST', headers: h1, body: JSON.stringify({ type: 'seek', positionMs: 45000 }),
  })).json();
  assert.equal(seeked.music.positionMs, 45000);
  assert.ok(seeked.music.serverNow >= seeked.music.updatedAt);
  const paused = await (await fetch(`${base}/rooms/${room.id}/music/control`, {
    method: 'POST', headers: h1, body: JSON.stringify({ type: 'pause' }),
  })).json();
  assert.equal(paused.music.status, 'paused');
  assert.ok(paused.music.effectivePositionMs >= 45000);

  const lateJoin = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: h2 })).json();
  assert.equal(lateJoin.music.currentQueueId, music.currentQueueId);
  assert.equal(lateJoin.music.effectivePositionMs, paused.music.effectivePositionMs);

  const queued = await (await fetch(`${base}/rooms/${room.id}/music/queue`, {
    method: 'POST',
    headers: h2,
    body: JSON.stringify({
      input: 'https://www.jiosaavn.com/song/test-track-2/saavn2',
      song: {
        songId: 'saavn2',
        title: 'Second Track',
        authorName: 'Oakawol',
        thumbnailUrl: 'https://c.saavncdn.com/test2.jpg',
        streamUrl: 'https://aac.saavncdn.com/test2.mp4',
        durationMs: 200000,
      },
    }),
  })).json();
  assert.equal(queued.music.queue.length, 2);
  assert.equal(queued.music.queue[1].addedByName, 'Dost');

  const reacted = await (await fetch(`${base}/rooms/${room.id}/music/react`, {
    method: 'POST', headers: h2, body: JSON.stringify({ emoji: '🔥' }),
  })).json();
  assert.deepEqual(reacted.music.queue[0].reactions, [{ userId: 'user-2', emoji: '🔥' }]);

  const next = await (await fetch(`${base}/rooms/${room.id}/music/control`, {
    method: 'POST', headers: h1, body: JSON.stringify({ type: 'next' }),
  })).json();
  assert.equal(next.music.currentQueueId, queued.music.queue[1].id);
  assert.equal(next.music.invite, null);

  const removed = await (await fetch(`${base}/rooms/${room.id}/music/queue/${queued.music.queue[1].id}`, {
    method: 'DELETE', headers: h2,
  })).json();
  assert.equal(removed.music.queue.length, 1);
  assert.equal(removed.music.currentQueueId, null);
  assert.equal(removed.music.status, 'idle');

  const other = await (await fetch(`${base}/rooms`, { method: 'POST', headers: h2, body: JSON.stringify({ name: 'Private room', displayName: 'Dost' }) })).json();
  const outsider = await fetch(`${base}/rooms/${other.room.id}/music`, { headers: h1 });
  assert.equal(outsider.status, 404);
});


test('solo room music request and reset never lock the room', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ name: 'Solo music room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  const message = await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'text', text: 'room safe hai' }),
  });
  assert.equal(message.status, 201);

  const requested = await fetch(`${base}/rooms/${room.id}/music/request`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({
      input: 'https://www.jiosaavn.com/song/solo-track/saavnsolo1',
      song: {
        songId: 'saavnsolo1',
        title: 'Solo Track',
        authorName: 'Oakawol',
        thumbnailUrl: 'https://c.saavncdn.com/solo.jpg',
        streamUrl: 'https://aac.saavncdn.com/solo.mp4',
        durationMs: 150000,
      },
    }),
  });
  assert.equal(requested.status, 201);
  const requestBody = await requested.json();
  assert.equal(requestBody.recipientCount, 0);
  assert.match(requestBody.notice, /only person in this room/);
  assert.equal(requestBody.inviteId, null);
  assert.equal(requestBody.music.invite, null);
  assert.equal(requestBody.music.recipientCount, 0);
  assert.equal(requestBody.music.currentQueueId, requestBody.music.queue[0].id);

  const opened = await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 });
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).messages.length, 1);

  const reset = await fetch(`${base}/rooms/${room.id}/music/reset`, {
    method: 'POST', headers: h1, body: '{}',
  });
  assert.equal(reset.status, 200);
  const resetBody = await reset.json();
  assert.equal(resetBody.music.status, 'idle');
  assert.equal(resetBody.music.currentQueueId, null);
  assert.equal(resetBody.music.invite, null);
  assert.equal(resetBody.music.queue.length, 1);

  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE room_music_state SET current_queue_id = 'missing', status = 'playing' WHERE room_id = ?").run(room.id);
  db.close();
  const repaired = await (await fetch(`${base}/rooms/${room.id}/music`, { headers: h1 })).json();
  assert.equal(repaired.music.currentQueueId, null);
  assert.equal(repaired.music.status, 'idle');
  const stillOpen = await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 });
  assert.equal(stillOpen.status, 200);
});

test('profile photo is private to self and shared room members', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8;
  sof.writeUInt16BE(512, 5); sof.writeUInt16BE(512, 7); sof[9] = 3;
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.alloc(14, 0),
    sof,
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]),
    Buffer.alloc(1200, 7),
    Buffer.from([0xff, 0xd9]),
  ]);
  const uploaded = await fetch(`${base}/profile-photo`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: jpeg.toString('base64') }),
  });
  assert.equal(uploaded.status, 201);
  const body = await uploaded.json();
  assert.equal(typeof body.updatedAt, 'number');
  assert.equal((await fetch(`${base}/profile-photo/user-1`, { headers: h1 })).status, 200);
  assert.equal((await fetch(`${base}/profile-photo/user-1`, { headers: h3 })).status, 404);
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ name: 'Photo room', displayName: 'Aviral', avatarId: 'female-03' }),
  })).json();
  const room = created.room || created;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2,
    body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost', avatarId: 'male-02' }),
  });
  const shared = await fetch(`${base}/profile-photo/user-1`, { headers: h2 });
  assert.equal(shared.status, 200);
  assert.equal((await shared.arrayBuffer()).byteLength, jpeg.length);
  const rooms = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  const listed = (rooms.rooms || rooms).find(item => item.id === room.id);
  assert.equal(listed.members.find(member => member.userId === 'user-1').avatarId, `photo:${body.updatedAt}`);
  assert.equal(listed.members.find(member => member.userId === 'user-2').avatarId, undefined);
  assert.equal((await fetch(`${base}/profile-photo`, { method: 'DELETE', headers: h1 })).status, 200);
  assert.equal((await fetch(`${base}/profile-photo/user-1`, { headers: h1 })).status, 404);
});

test('normal profile photos are cleaned and cropped square by the server', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-photo-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const wideJpegPath = path.join(dir, 'wide.jpg');
  const pngPath = path.join(dir, 'wide.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1600x900:rate=1', '-frames:v', '1', wideJpegPath], { timeout: 30000 });
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1200x800:rate=1', '-frames:v', '1', pngPath], { timeout: 30000 });
  const exifPayload = Buffer.from('Exif\0\0fake-location-data', 'binary');
  const exifSegment = Buffer.alloc(4 + exifPayload.length);
  exifSegment[0] = 0xff; exifSegment[1] = 0xe1;
  exifSegment.writeUInt16BE(exifPayload.length + 2, 2);
  exifPayload.copy(exifSegment, 4);
  const wideJpeg = fs.readFileSync(wideJpegPath);
  const normalPhoto = Buffer.concat([wideJpeg.subarray(0, 2), exifSegment, wideJpeg.subarray(2)]);
  const jpegSize = buffer => {
    let offset = 2;
    while (offset + 4 <= buffer.length) {
      const marker = buffer[offset + 1];
      if (marker === 0xda) break;
      const length = buffer.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
    return null;
  };
  for (const [mimeType, bytes, side] of [['image/jpeg', normalPhoto, 900], ['image/png', fs.readFileSync(pngPath), 800]]) {
    const uploaded = await fetch(`${base}/profile-photo`, {
      method: 'POST', headers: h1,
      body: JSON.stringify({ mimeType, imageBase64: bytes.toString('base64') }),
    });
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const stored = Buffer.from(await (await fetch(`${base}/profile-photo/user-1`, { headers: h1 })).arrayBuffer());
    assert.equal(stored.includes(Buffer.from('fake-location-data')), false);
    assert.deepEqual(jpegSize(stored), { width: side, height: side });
  }
});

test('meal and progress photos are cleaned by the server', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meal-photo-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const segment = (marker, payload) => {
    const bytes = Buffer.alloc(4 + payload.length);
    bytes[0] = 0xff; bytes[1] = marker;
    bytes.writeUInt16BE(payload.length + 2, 2);
    payload.copy(bytes, 4);
    return bytes;
  };
  const markers = buffer => {
    const found = [];
    let offset = 2;
    while (offset + 4 <= buffer.length) {
      const marker = buffer[offset + 1];
      if (marker === 0xda || marker === 0xd9) break;
      found.push(marker);
      offset += 2 + buffer.readUInt16BE(offset + 2);
    }
    return found;
  };
  // Meal photos and progress photos upload through this same route.
  for (const size of ['1600x900', '1200x1600']) {
    const file = path.join(dir, `${size}.jpg`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=1`, '-frames:v', '1', file], { timeout: 30000 });
    const clean = fs.readFileSync(file);
    const normalPhoto = Buffer.concat([
      clean.subarray(0, 2),
      segment(0xe1, Buffer.from('Exif\0\0fake-location-data', 'binary')),
      segment(0xfe, Buffer.from('converter comment')),
      clean.subarray(2),
    ]);
    const uploaded = await fetch(`${base}/photos`, {
      method: 'POST', headers: h1,
      body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: normalPhoto.toString('base64') }),
    });
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const body = await uploaded.json();
    assert.ok(body.photo.width <= 1280 && body.photo.height <= 1280);
    const stored = Buffer.from(await (await fetch(`${base}/photos/${body.photo.id}`, { headers: h1 })).arrayBuffer());
    assert.equal(stored.includes(Buffer.from('fake-location-data')), false);
    assert.equal(stored.includes(Buffer.from('converter comment')), false);
    assert.equal(markers(stored).some(marker => marker === 0xe1 || marker === 0xec || marker === 0xfe), false);
  }
});

test('chat push token mute and test endpoints work without exposing tokens', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ name: 'Push room', displayName: 'Aviral' }),
  })).json();
  const room = created.room || created;
  const bad = await fetch(`${base}/rooms/push-token`, {
    method: 'POST', headers: h1, body: JSON.stringify({ token: 'not-a-token', platform: 'ios' }),
  });
  assert.equal(bad.status, 400);
  const saved = await fetch(`${base}/rooms/push-token`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ token: 'ExponentPushToken[testtoken123]', platform: 'ios' }),
  });
  assert.equal(saved.status, 200);
  const nativeSaved = await fetch(`${base}/rooms/push-token`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ token: 'native_android_token_1234567890abcdef', platform: 'android', tokenType: 'native' }),
  });
  assert.equal(nativeSaved.status, 200);
  const nativeRemoved = await fetch(`${base}/rooms/push-token`, {
    method: 'DELETE', headers: h1,
    body: JSON.stringify({ token: 'native_android_token_1234567890abcdef', tokenType: 'native' }),
  });
  assert.equal(nativeRemoved.status, 200);
  const muted = await (await fetch(`${base}/rooms/${room.id}/mute-room`, {
    method: 'POST', headers: h1, body: JSON.stringify({ muted: true }),
  })).json();
  assert.equal(muted.muted, true);
  assert.equal(muted.room.muted, true);
  assert.equal(muted.room.mentionNotifications, true);
  const mentionOff = await (await fetch(`${base}/rooms/${room.id}/mute-room`, {
    method: 'POST', headers: h1, body: JSON.stringify({ muted: true, mentionNotifications: false }),
  })).json();
  assert.equal(mentionOff.mentionNotifications, false);
  assert.equal(mentionOff.room.mentionNotifications, false);
  const unmuted = await (await fetch(`${base}/rooms/${room.id}/mute-room`, {
    method: 'POST', headers: h1, body: JSON.stringify({ muted: false }),
  })).json();
  assert.equal(unmuted.room.muted, false);
  const silent = await (await fetch(`${base}/rooms/${room.id}/silent-send`, {
    method: 'POST', headers: h1, body: JSON.stringify({ silent: true }),
  })).json();
  assert.equal(silent.silent, true);
  assert.equal(silent.room.silentSend, true);
  const unsilent = await (await fetch(`${base}/rooms/${room.id}/silent-send`, {
    method: 'POST', headers: h1, body: JSON.stringify({ silent: false }),
  })).json();
  assert.equal(unsilent.silent, false);
  assert.equal(unsilent.room.silentSend, false);
  const removed = await fetch(`${base}/rooms/push-token`, {
    method: 'DELETE', headers: h1,
    body: JSON.stringify({ token: 'ExponentPushToken[testtoken123]' }),
  });
  assert.equal(removed.status, 200);
  const testPush = await (await fetch(`${base}/rooms/push-test`, {
    method: 'POST', headers: h1, body: '{}',
  })).json();
  assert.equal(testPush.attempted, 0);
  assert.equal(testPush.accepted, 0);
  assert.equal(JSON.stringify(testPush).includes('ExponentPushToken'), false);
});

test('chat profile nicknames library pagination and icon removal', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Profile room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }),
  });
  const first = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'First https://example.com/one' }),
  })).json();
  await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'Second https://example.com/two' }),
  });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const image = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1,
    body: JSON.stringify({ kind: 'image', mimeType: 'image/png', dataBase64: png.toString('base64'), text: 'Photo' }),
  })).json();
  const pdf = Buffer.from('%PDF-1.4 profile library');
  const doc = await (await fetch(`${base}/rooms/${room.id}/messages/document?name=${encodeURIComponent('plan.pdf')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${TOKEN}` },
    body: pdf,
  })).json();
  assert.equal(doc.message.kind, 'document');

  const nickname = await (await fetch(`${base}/rooms/${room.id}/nicknames/user-2`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ nickname: '  Bestie  ' }),
  })).json();
  assert.equal(nickname.members.find(member => member.userId === 'user-2').nickname, 'Bestie');
  assert.equal((await fetch(`${base}/rooms/${room.id}/nicknames/user-2`, {
    method: 'PUT', headers: h3, body: JSON.stringify({ nickname: 'Outsider' }),
  })).status, 404);
  assert.equal((await fetch(`${base}/rooms/${room.id}/nicknames/user-2`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ nickname: 'x'.repeat(41) }),
  })).status, 400);
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  assert.equal(history.messages.find(message => message.id === first.message.id).senderName, 'Bestie');
  const rooms = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(rooms.rooms[0].members.find(member => member.userId === 'user-2').nickname, 'Bestie');

  const documents = await (await fetch(`${base}/rooms/${room.id}/library?kind=documents`, { headers: h2 })).json();
  assert.deepEqual(documents.items.map(item => item.id), [doc.message.id]);
  const media = await (await fetch(`${base}/rooms/${room.id}/library?kind=media`, { headers: h2 })).json();
  assert.deepEqual(media.items.map(item => item.id), [image.message.id]);
  const linksPage = await (await fetch(`${base}/rooms/${room.id}/library?kind=links&limit=1`, { headers: h2 })).json();
  assert.equal(linksPage.items.length, 1);
  assert.equal(linksPage.hasMore, true);
  assert.ok(linksPage.nextCursor);
  const linksNext = await (await fetch(`${base}/rooms/${room.id}/library?kind=links&limit=1&cursor=${encodeURIComponent(linksPage.nextCursor)}`, { headers: h2 })).json();
  assert.equal(linksNext.items.length, 1);
  assert.notEqual(linksNext.items[0].id, linksPage.items[0].id);
  assert.equal((await fetch(`${base}/rooms/${room.id}/library?kind=media`, { headers: h3 })).status, 404);
  await fetch(`${base}/rooms/${room.id}/messages/${image.message.id}`, { method: 'DELETE', headers: h1 });
  const mediaAfterDelete = await (await fetch(`${base}/rooms/${room.id}/library?kind=media`, { headers: h2 })).json();
  assert.equal(mediaAfterDelete.items.length, 0);

  const icon = await (await fetch(`${base}/rooms/${room.id}/icon`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ kind: 'emoji', value: '🍎' }),
  })).json();
  assert.equal(icon.icon.kind, 'emoji');
  const removed = await (await fetch(`${base}/rooms/${room.id}/icon`, {
    method: 'PUT', headers: h2, body: JSON.stringify({ kind: 'none' }),
  })).json();
  assert.equal(removed.icon, null);
  assert.equal(removed.room.icon, null);
  assert.match(removed.message.text, /Bestie changed the group icon/);

  const cleared = await (await fetch(`${base}/rooms/${room.id}/nicknames/user-2`, {
    method: 'PUT', headers: h1, body: JSON.stringify({ nickname: '' }),
  })).json();
  assert.equal(cleared.members.find(member => member.userId === 'user-2').nickname, undefined);
});

test('delete for me hides only for current user and undo restores', async t => {
  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Hidden room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }),
  });
  const sent = await (await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'Hide only for Aviral' }),
  })).json();
  const hidden = await (await fetch(`${base}/rooms/${room.id}/messages/${sent.message.id}/delete-for-me`, {
    method: 'POST', headers: h1, body: '{}',
  })).json();
  assert.equal(hidden.hidden, true);
  const mine = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  const theirs = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h2 })).json();
  assert.equal(mine.messages.some(message => message.id === sent.message.id), false);
  assert.equal(theirs.messages.some(message => message.id === sent.message.id), true);
  assert.equal(mine.messages.some(message => /deleted for/i.test(message.text)), false);
  const rooms = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.notEqual(rooms.rooms[0].lastMessage?.id, sent.message.id);
  const restored = await (await fetch(`${base}/rooms/${room.id}/messages/${sent.message.id}/undo-delete-for-me`, {
    method: 'POST', headers: h1, body: '{}',
  })).json();
  assert.equal(restored.hidden, false);
  assert.equal(restored.message.id, sent.message.id);
  const afterUndo = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h1 })).json();
  assert.equal(afterUndo.messages.some(message => message.id === sent.message.id), true);
});

test('ntfy companion setup is private and chat alerts respect mute and mention', async t => {
  const calls = [];
  const fakeNtfy = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      calls.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        body: raw ? JSON.parse(raw) : null,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise(resolve => fakeNtfy.listen(0, '127.0.0.1', resolve));
  t.after(() => fakeNtfy.close());
  const fakePort = fakeNtfy.address().port;
  const adminToken = `tk_${'a'.repeat(29)}`;
  const publisherToken = `tk_${'b'.repeat(29)}`;
  const { base, dbPath } = await startServer(t, {
    NTFY_PUBLIC_BASE_URL: 'https://calorie.oakawol.online',
    NTFY_INTERNAL_BASE_URL: `http://127.0.0.1:${fakePort}`,
    NTFY_ADMIN_TOKEN: adminToken,
    NTFY_PUBLISHER_TOKEN: publisherToken,
  });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.pushConfigured.ntfyCompanion, true);
  assert.equal((await fetch(`${base}/rooms/ntfy/setup`, { method: 'POST', body: '{}' })).status, 401);

  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Companion room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }),
  });

  const setupResponse = await fetch(`${base}/rooms/ntfy/setup`, { method: 'POST', headers: h2, body: '{}' });
  assert.equal(setupResponse.status, 200);
  assert.match(setupResponse.headers.get('cache-control'), /no-store/);
  const setup = await setupResponse.json();
  assert.equal(setup.serverUrl, 'https://calorie.oakawol.online');
  assert.match(setup.topic, /^oakawol-[A-Za-z0-9_-]{43}$/);
  assert.match(setup.username, /^oakawol_[a-f0-9]{32}$/);
  assert.ok(setup.password.length >= 43);
  assert.equal(calls[0].authorization, `Bearer ${adminToken}`);
  assert.equal(calls[1].body.permission, 'read-only');
  assert.equal(calls[1].body.topic, setup.topic);

  const status = await (await fetch(`${base}/rooms/ntfy/status`, { headers: h2 })).json();
  assert.equal(status.connected, true);
  assert.equal(JSON.stringify(status).includes(setup.topic), false);
  assert.equal(JSON.stringify(status).includes(setup.password), false);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const stored = db.prepare('SELECT credentials_encrypted FROM ntfy_companions WHERE user_id = ?').get('user-2');
  db.close();
  assert.equal(stored.credentials_encrypted.includes(setup.topic), false);
  assert.equal(stored.credentials_encrypted.includes(setup.username), false);
  assert.equal(stored.credentials_encrypted.includes(setup.password), false);

  const testAlert = await fetch(`${base}/rooms/ntfy/test`, {
    method: 'POST', headers: h2, body: JSON.stringify({ roomId: room.id }),
  });
  assert.equal(testAlert.status, 200);
  let publishes = calls.filter(call => call.url === '/' && call.authorization === `Bearer ${publisherToken}`);
  assert.equal(publishes.length, 1);
  assert.equal(publishes[0].body.topic, setup.topic);
  assert.equal(publishes[0].body.click, `oakawol:///chat?roomId=${room.id}`);

  await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Closed app hello' }),
  });
  await new Promise(resolve => setTimeout(resolve, 250));
  publishes = calls.filter(call => call.url === '/' && call.authorization === `Bearer ${publisherToken}`);
  assert.equal(publishes.length, 2);
  assert.equal(publishes[1].body.title, '💬 Companion room');
  assert.equal(publishes[1].body.message, 'Aviral: Closed app hello');
  assert.equal(publishes[1].body.priority, 4);

  await fetch(`${base}/rooms/${room.id}/mute-room`, {
    method: 'POST', headers: h2, body: JSON.stringify({ muted: true }),
  });
  await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'Muted hello' }),
  });
  await new Promise(resolve => setTimeout(resolve, 250));
  publishes = calls.filter(call => call.url === '/' && call.authorization === `Bearer ${publisherToken}`);
  assert.equal(publishes.length, 2);

  await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: '@Dost mention hello' }),
  });
  await new Promise(resolve => setTimeout(resolve, 250));
  publishes = calls.filter(call => call.url === '/' && call.authorization === `Bearer ${publisherToken}`);
  assert.equal(publishes.length, 3);
  assert.equal(publishes[2].body.priority, 5);
  assert.match(publishes[2].body.title, /mentioned/);

  await fetch(`${base}/rooms/${room.id}/mute-room`, {
    method: 'POST', headers: h2, body: JSON.stringify({ muted: true, mentionNotifications: false }),
  });
  await fetch(`${base}/rooms/${room.id}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: '@Dost quiet mention hello' }),
  });
  await new Promise(resolve => setTimeout(resolve, 250));
  publishes = calls.filter(call => call.url === '/' && call.authorization === `Bearer ${publisherToken}`);
  assert.equal(publishes.length, 3);

  const disconnected = await fetch(`${base}/rooms/ntfy`, { method: 'DELETE', headers: h2 });
  assert.equal(disconnected.status, 200);
  assert.ok(calls.some(call => call.method === 'DELETE' && call.url === '/v1/users' && call.body.username === setup.username));
  const afterDisconnect = await (await fetch(`${base}/rooms/ntfy/status`, { headers: h2 })).json();
  assert.equal(afterDisconnect.connected, false);
});

test('weekly report recalculates Jhatva ingredients and coverage', async () => {
  const { buildWeeklyReport, weekRange } = await import('./report.mjs');
  const report = buildWeeklyReport({
    profile: {}, goals: {}, waterLogs: [], weights: [],
    logs: [{ date: '2026-12-16', name: 'JHATVA SHAKE', meal: 'dinner', serving: '1 × 2 banana, 60 gm oats, 300 ml full cream amul milk, 4 kaju, 4 badam, 2 tablespoon chia seeds (1 serving)', macros: { calories: 640, protein: 22, carbs: 80, fat: 26 } }],
  }, weekRange(new Date('2026-12-21T09:30:00Z')));
  assert.equal(report.totals.fiber, 20.3);
  assert.equal(Math.round(report.micros.calcium_mg * 10) / 10, 576.8);
  assert.equal(Math.round(report.micros.potassium_mg * 10) / 10, 1555.7);
  assert.equal(report.microRows.find(row => row.key === 'sugar_g').coveragePct, 100);
  assert.ok(report.microCoveragePct > 0);
});

test('all major media formats preserve originals and make safe previews', async t => {
  const { execFileSync } = await import('node:child_process');
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'all-formats-fixtures-'));
  t.after(() => fs.rmSync(fixtureDir, { recursive: true, force: true }));
  const make = (name, args) => {
    const file = path.join(fixtureDir, name);
    execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, file], { timeout: 60000 });
    return fs.readFileSync(file);
  };
  let tiff;
  let mkv;
  let flac;
  try {
    tiff = make('scan.tiff', ['-f', 'lavfi', '-i', 'color=c=orange:s=96x72:d=0.1', '-frames:v', '1']);
    mkv = make('clip.mkv', [
      '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=24:duration=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    ]);
    flac = make('song.flac', ['-f', 'lavfi', '-i', 'sine=frequency=660:duration=1', '-c:a', 'flac']);
  } catch {
    t.skip('ffmpeg fixtures are not available');
    return;
  }

  const { base } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Formats room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }),
  });

  const waitReady = async messageId => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const history = await (await fetch(`${base}/rooms/${room.id}/messages?limit=50`, { headers: h1 })).json();
      const message = history.messages.find(item => item.id === messageId);
      if (message?.mediaStatus === 'ready') return message;
      if (message?.mediaStatus === 'failed') assert.fail('media processing failed');
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.fail('media processing timed out');
  };

  const imageUpload = await fetch(`${base}/rooms/${room.id}/messages/image?name=scan.tiff`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/tiff', Authorization: `Bearer ${TOKEN}` },
    body: tiff,
  });
  assert.equal(imageUpload.status, 201);
  const image = (await imageUpload.json()).message;
  assert.equal(image.originalMimeType, 'image/tiff');
  assert.equal(image.originalBytes, tiff.length);
  assert.equal(image.formatLabel, 'TIFF');
  assert.ok(image.previewBytes > 0);
  const imageOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${image.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(imageOriginal.equals(tiff));
  const imagePreview = await fetch(`${base}/rooms/${room.id}/messages/${image.id}/preview`, { headers: h2 });
  assert.equal(imagePreview.status, 200);
  assert.match(imagePreview.headers.get('content-type') || '', /^image\/(jpeg|png)$/);
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${image.id}/thumb`, { headers: h2 })).status, 200);

  const unsafeSvg = await fetch(`${base}/rooms/${room.id}/messages/image?name=bad.svg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/svg+xml', Authorization: `Bearer ${TOKEN}` },
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  assert.equal(unsafeSvg.status, 400);

  const videoUpload = await fetch(`${base}/rooms/${room.id}/messages/video?name=clip.mkv`, {
    method: 'POST',
    headers: { 'Content-Type': 'video/x-matroska', Authorization: `Bearer ${TOKEN}` },
    body: mkv,
  });
  assert.equal(videoUpload.status, 201);
  const videoStart = (await videoUpload.json()).message;
  assert.equal(videoStart.originalMimeType, 'video/x-matroska');
  assert.equal(videoStart.originalBytes, mkv.length);
  const video = await waitReady(videoStart.id);
  assert.equal(video.mimeType, 'video/mp4');
  assert.equal(video.previewMimeType, 'video/mp4');
  assert.match(video.formatLabel, /MKV/);
  const videoOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${video.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(videoOriginal.length > 0);
  assert.equal(videoOriginal.equals(mkv), false);
  const videoPreview = await fetch(`${base}/rooms/${room.id}/messages/${video.id}/preview`, {
    headers: { ...h2, Range: 'bytes=0-99' },
  });
  assert.equal(videoPreview.status, 206);
  assert.equal(videoPreview.headers.get('content-type'), 'video/mp4');
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${video.id}/thumb`, { headers: h2 })).status, 200);

  const audioUpload = await fetch(`${base}/rooms/${room.id}/messages/audio?name=song.flac`, {
    method: 'POST',
    headers: { 'Content-Type': 'audio/flac', Authorization: `Bearer ${TOKEN}` },
    body: flac,
  });
  assert.equal(audioUpload.status, 201);
  const audioStart = (await audioUpload.json()).message;
  assert.equal(audioStart.kind, 'voice');
  assert.equal(audioStart.originalMimeType, 'audio/flac');
  assert.equal(audioStart.originalBytes, flac.length);
  const audio = await waitReady(audioStart.id);
  assert.equal(audio.previewMimeType, 'audio/mp4');
  assert.equal(audio.waveform.length, 48);
  assert.ok(audio.durationMs >= 900);
  const audioOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${room.id}/messages/${audio.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(audioOriginal.length > 0);
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${audio.id}/preview`, { headers: h2 })).status, 200);

  const text = Buffer.from('Protein plan\nDrink water\n');
  const documentUpload = await fetch(`${base}/rooms/${room.id}/messages/document?name=plan.txt`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Authorization: `Bearer ${TOKEN}` },
    body: text,
  });
  assert.equal(documentUpload.status, 201);
  const document = (await documentUpload.json()).message;
  assert.equal(document.formatLabel, 'TXT');
  const preview = await (await fetch(
    `${base}/rooms/${room.id}/messages/${document.id}/preview`, { headers: h2 },
  )).json();
  assert.match(preview.preview.text, /Protein plan/);
  assert.equal(preview.preview.safePreview, true);

  const fakeDocument = await fetch(`${base}/rooms/${room.id}/messages/document?name=plan.pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${TOKEN}` },
    body: Buffer.from('MZ executable bytes'),
  });
  assert.equal(fakeDocument.status, 400);

  const second = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Formats forward', displayName: 'Aviral' }),
  })).json();
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: h2, body: JSON.stringify({ code: second.room.inviteCode, displayName: 'Dost' }),
  });
  const forwarded = await (await fetch(`${base}/rooms/${room.id}/messages/${image.id}/forward`, {
    method: 'POST', headers: h1, body: JSON.stringify({ targetRoomId: second.room.id }),
  })).json();
  assert.equal(forwarded.message.originalMimeType, 'image/tiff');
  const forwardedOriginal = Buffer.from(await (await fetch(
    `${base}/rooms/${second.room.id}/messages/${forwarded.message.id}/original`, { headers: h2 },
  )).arrayBuffer());
  assert.ok(forwardedOriginal.equals(tiff));
});

test('cloud video signed range forward and delete reference checks', async t => {
  const objects = new Map();
  const r2 = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = decodeURIComponent(url.pathname.replace(/^\/oakawol-videos\//, ''));
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', chunk => chunks.push(chunk));
      req.on('end', () => {
        objects.set(key, { bytes: Buffer.concat(chunks), sha256: req.headers['x-amz-meta-sha256'] || '' });
        res.writeHead(200, { ETag: '"fake-etag"' });
        res.end();
      });
      return;
    }
    const object = objects.get(key);
    if (!object) {
      res.writeHead(404, { 'Content-Type': 'application/xml' });
      res.end('<Error><Code>NoSuchKey</Code></Error>');
      return;
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Length': object.bytes.length,
        'Content-Type': 'video/mp4',
        'x-amz-meta-sha256': object.sha256,
        ETag: '"fake-etag"',
      });
      res.end();
      return;
    }
    if (req.method === 'DELETE') {
      objects.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET') {
      const range = String(req.headers.range || '').match(/^bytes=(\d+)-(\d+)$/);
      if (range) {
        const start = Number(range[1]);
        const end = Math.min(object.bytes.length - 1, Number(range[2]));
        res.writeHead(206, {
          'Content-Type': 'video/mp4',
          'Content-Length': end - start + 1,
          'Content-Range': `bytes ${start}-${end}/${object.bytes.length}`,
          'Accept-Ranges': 'bytes',
        });
        res.end(object.bytes.subarray(start, end + 1));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': object.bytes.length });
      res.end(object.bytes);
      return;
    }
    res.writeHead(405);
    res.end();
  });
  await new Promise(resolve => r2.listen(0, '127.0.0.1', resolve));
  t.after(() => r2.close());
  const endpoint = `http://127.0.0.1:${r2.address().port}`;
  const { base, dbPath } = await startServer(t, {
    R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0',
    R2_BUCKET: 'oakawol-videos',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_ENDPOINT: endpoint,
    R2_ALLOW_LOCAL_ENDPOINT: '1',
    R2_MIGRATION_ENABLED: '0',
    R2_ORPHAN_CLEANUP_ENABLED: '0',
  });
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.allFormatsConfigured, true);
  assert.ok(health.allFormatLabels.includes('MKV'));
  assert.equal(health.videoStorage.configured, true);
  assert.equal(health.videoCompression.preset, 'veryfast');
  assert.equal(health.videoCompression.crf, 23);
  assert.equal(JSON.stringify(health).includes('test-secret-key'), false);

  const roomId = '11111111-1111-4111-8111-111111111111';
  const targetRoomId = '22222222-2222-4222-8222-222222222222';
  const messageId = '33333333-3333-4333-8333-333333333333';
  const key = 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4';
  const bytes = Buffer.from('0123456789abcdef');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  objects.set(key, { bytes, sha256 });
  const db = new DatabaseSync(dbPath);
  const now = Date.now();
  db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(roomId, 'Video room', 'VIDEOONE', 'user-1', now);
  db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(targetRoomId, 'Target room', 'VIDEOTWO', 'user-1', now);
  db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)')
    .run(roomId, 'user-1', 'Aviral', now);
  db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)')
    .run(targetRoomId, 'user-1', 'Aviral', now);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, mime_type, bytes, duration_ms, created_at, media_status, media_storage, media_r2_key, media_sha256)
    VALUES (?, ?, ?, ?, 'video', '', 'video/mp4', ?, 1000, ?, 'ready', 'r2', ?, ?)`)
    .run(messageId, roomId, 'user-1', 'Aviral', bytes.length, now, key, sha256);
  db.close();

  const memberHeaders = { Authorization: `Bearer ${TOKEN}` };
  const signedResponse = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/video-url`, { headers: memberHeaders });
  assert.equal(signedResponse.status, 200);
  const signed = await signedResponse.json();
  assert.equal(signed.storage, 'cloud');
  assert.match(signed.url, /X-Amz-Signature=[a-f0-9]{64}/);
  assert.equal(signed.url.includes('test-secret-key'), false);
  const rangeResponse = await fetch(signed.url, { headers: { Range: 'bytes=2-5' } });
  assert.equal(rangeResponse.status, 206);
  assert.equal(rangeResponse.headers.get('content-range'), 'bytes 2-5/16');
  assert.equal(await rangeResponse.text(), '2345');

  const outsider = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/video-url`, {
    headers: { Authorization: `Bearer ${TOKEN2}` },
  });
  assert.equal(outsider.status, 404);

  const media = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/media`, {
    headers: memberHeaders,
    redirect: 'manual',
  });
  assert.equal(media.status, 307);
  assert.match(media.headers.get('location'), /X-Amz-Signature=[a-f0-9]{64}/);

  const forwardedResponse = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/forward`, {
    method: 'POST',
    headers: { ...memberHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetRoomId, clientMessageId: 'forward-cloud-video-one' }),
  });
  assert.equal(forwardedResponse.status, 201);
  const forwarded = (await forwardedResponse.json()).message;
  assert.equal(forwarded.mediaStorage, 'cloud');

  const deletedOriginal = await fetch(`${base}/rooms/${roomId}/messages/${messageId}`, {
    method: 'DELETE',
    headers: memberHeaders,
  });
  assert.equal(deletedOriginal.status, 200);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(objects.has(key), true);

  const deletedForward = await fetch(`${base}/rooms/${targetRoomId}/messages/${forwarded.id}`, {
    method: 'DELETE',
    headers: memberHeaders,
  });
  assert.equal(deletedForward.status, 200);
  await waitForState(() => !objects.has(key), 'the unreferenced cloud video to be deleted');
  assert.equal(objects.has(key), false);
});

test('cloud image signed variants forward and delete reference checks', async t => {
  const objects = new Map();
  const r2 = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = decodeURIComponent(url.pathname.replace(/^\/oakawol-videos\//, ''));
    const object = objects.get(key);
    if (!object) { res.writeHead(404); return res.end(); }
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Length': object.bytes.length, 'Content-Type': object.mimeType, 'x-amz-meta-sha256': object.sha256 });
      return res.end();
    }
    if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(200, { 'Content-Type': object.mimeType, 'Content-Length': object.bytes.length });
    return res.end(object.bytes);
  });
  await new Promise(resolve => r2.listen(0, '127.0.0.1', resolve));
  t.after(() => r2.close());
  const endpoint = `http://127.0.0.1:${r2.address().port}`;
  const { base, dbPath } = await startServer(t, {
    R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0', R2_BUCKET: 'oakawol-videos',
    R2_ACCESS_KEY_ID: 'test-access-key', R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_ENDPOINT: endpoint, R2_ALLOW_LOCAL_ENDPOINT: '1',
    R2_MIGRATION_ENABLED: '0', R2_ORPHAN_CLEANUP_ENABLED: '0',
  });
  const roomId = '44444444-4444-4444-8444-444444444444';
  const targetRoomId = '55555555-5555-4555-8555-555555555555';
  const messageId = '66666666-6666-4666-8666-666666666666';
  const variants = {
    original: { key: `images/original/2026/12/${'a'.repeat(32)}.png`, bytes: Buffer.from('original-image'), mimeType: 'image/png' },
    preview: { key: `images/preview/2026/12/${'b'.repeat(32)}.png`, bytes: Buffer.from('preview-image'), mimeType: 'image/png' },
    thumb: { key: `images/thumb/2026/12/${'c'.repeat(32)}.jpg`, bytes: Buffer.from('thumb-image'), mimeType: 'image/jpeg' },
  };
  const stored = {};
  for (const [variant, item] of Object.entries(variants)) {
    const sha256 = crypto.createHash('sha256').update(item.bytes).digest('hex');
    objects.set(item.key, { ...item, sha256 });
    stored[variant] = { key: item.key, bytes: item.bytes.length, sha256, mimeType: item.mimeType };
  }
  const db = new DatabaseSync(dbPath);
  const now = Date.now();
  db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)').run(roomId, 'Image room', 'IMAGEONE', 'user-1', now);
  db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)').run(targetRoomId, 'Target room', 'IMAGETWO', 'user-1', now);
  db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)').run(roomId, 'user-1', 'Aviral', now);
  db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)').run(targetRoomId, 'user-1', 'Aviral', now);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, mime_type, bytes, created_at, media_status, media_storage, media_sha256, media_original_mime, media_original_bytes, media_preview_mime, media_preview_bytes, media_r2_image_json, media_metadata_version)
    VALUES (?, ?, ?, ?, 'image', '', 'image/png', ?, ?, 'ready', 'r2', ?, 'image/png', ?, 'image/png', ?, ?, 1)`)
    .run(messageId, roomId, 'user-1', 'Aviral', variants.original.bytes.length, now, stored.original.sha256, variants.original.bytes.length, variants.preview.bytes.length, JSON.stringify(stored));
  db.close();
  const headers = { Authorization: `Bearer ${TOKEN}` };
  for (const [action, variant] of [['original', 'original'], ['preview', 'preview'], ['thumb', 'thumb'], ['media', 'original']]) {
    const response = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/${action}`, { headers, redirect: 'manual' });
    assert.equal(response.status, 307);
    assert.match(response.headers.get('location'), /X-Amz-Signature=[a-f0-9]{64}/);
    assert.ok(decodeURIComponent(response.headers.get('location')).includes(variants[variant].key));
  }
  const outsider = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/original`, { headers: { Authorization: `Bearer ${TOKEN2}` }, redirect: 'manual' });
  assert.equal(outsider.status, 404);
  let health = await (await fetch(`${base}/health`, { headers })).json();
  for (let attempt = 0; attempt < 48 && health.imageStorage.cloudImages !== 1; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 250));
    health = await (await fetch(`${base}/health`, { headers })).json();
  }
  assert.equal(health.imageStorage.cloudImages, 1);
  assert.equal(health.imageStorage.cloudObjects, 3);
  assert.equal(health.imageStorage.usedBytes, Object.values(variants).reduce((sum, item) => sum + item.bytes.length, 0));
  const forwardedResponse = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/forward`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetRoomId, clientMessageId: 'forward-cloud-image-one' }),
  });
  assert.equal(forwardedResponse.status, 201);
  const forwarded = (await forwardedResponse.json()).message;
  assert.equal(forwarded.mediaStorage, 'cloud');
  assert.equal((await fetch(`${base}/rooms/${roomId}/messages/${messageId}`, { method: 'DELETE', headers })).status, 200);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(objects.size, 3);
  assert.equal((await fetch(`${base}/rooms/${targetRoomId}/messages/${forwarded.id}`, { method: 'DELETE', headers })).status, 200);
  await waitForState(() => objects.size === 0, 'all unreferenced cloud image variants to be deleted');
  assert.equal(objects.size, 0);
});


test('old cloud photo regenerates sharp thumb and preview from R2 original', async t => {
  const { execFileSync } = await import('node:child_process');
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'old-cloud-fixture-'));
  t.after(() => fs.rmSync(fixtureDir, { recursive: true, force: true }));
  const makeJpeg = (name, size) => {
    const file = path.join(fixtureDir, name);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=1`, '-frames:v', '1', '-q:v', '3', file], { timeout: 60000 });
    return fs.readFileSync(file);
  };
  let original; let blurry;
  try { original = makeJpeg('original.jpg', '2400x1600'); blurry = makeJpeg('blurry.jpg', '320x213'); }
  catch { t.skip('ffmpeg fixtures are not available'); return; }
  const dimensions = buffer => {
    const file = path.join(fixtureDir, `probe-${crypto.randomBytes(4).toString('hex')}.jpg`);
    fs.writeFileSync(file, buffer);
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { timeout: 30000 }).toString().trim();
    const [width, height] = out.split(',').map(Number);
    return { width, height };
  };
  const objects = new Map();
  const r2 = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = decodeURIComponent(url.pathname.replace(/^\/oakawol-videos\//, ''));
    if (req.method === 'PUT') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      objects.set(key, { bytes, mimeType: req.headers['content-type'] || 'image/jpeg', sha256: req.headers['x-amz-meta-sha256'] || crypto.createHash('sha256').update(bytes).digest('hex') });
      res.writeHead(200, { ETag: '"fake-etag"' });
      return res.end();
    }
    const object = objects.get(key);
    if (!object) { res.writeHead(404); return res.end(); }
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Length': object.bytes.length, 'Content-Type': object.mimeType, 'x-amz-meta-sha256': object.sha256 });
      return res.end();
    }
    if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(200, { 'Content-Type': object.mimeType, 'Content-Length': object.bytes.length });
    return res.end(object.bytes);
  });
  await new Promise(resolve => r2.listen(0, '127.0.0.1', resolve));
  t.after(() => r2.close());
  const endpoint = `http://127.0.0.1:${r2.address().port}`;
  const { base, dbPath } = await startServer(t, {
    R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0', R2_BUCKET: 'oakawol-videos',
    R2_ACCESS_KEY_ID: 'test-access-key', R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_ENDPOINT: endpoint, R2_ALLOW_LOCAL_ENDPOINT: '1',
    R2_MIGRATION_ENABLED: '0', R2_ORPHAN_CLEANUP_ENABLED: '0',
  });
  const roomId = '77777777-7777-4777-8777-777777777777';
  const messageId = '88888888-8888-4888-8888-888888888888';
  const variants = {
    original: { key: `images/original/2026/12/${'d'.repeat(32)}.jpg`, bytes: original, mimeType: 'image/jpeg', version: 1 },
    preview: { key: `images/preview/2026/12/${'e'.repeat(32)}.jpg`, bytes: blurry, mimeType: 'image/jpeg', version: 2 },
    thumb: { key: `images/thumb/2026/12/${'f'.repeat(32)}.jpg`, bytes: blurry, mimeType: 'image/jpeg', version: 2 },
  };
  const stored = {};
  for (const [variant, item] of Object.entries(variants)) {
    const sha256 = crypto.createHash('sha256').update(item.bytes).digest('hex');
    objects.set(item.key, { ...item, sha256 });
    stored[variant] = { key: item.key, bytes: item.bytes.length, sha256, mimeType: item.mimeType, version: item.version };
  }
  const db = new DatabaseSync(dbPath);
  const now = Date.now();
  db.prepare('INSERT INTO rooms (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)').run(roomId, 'Old cloud room', 'OLDCLOUD', 'user-1', now);
  db.prepare('INSERT INTO room_members (room_id, user_id, display_name, joined_at) VALUES (?, ?, ?, ?)').run(roomId, 'user-1', 'Aviral', now);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, mime_type, bytes, created_at, media_status, media_storage, media_sha256, media_original_mime, media_original_bytes, media_preview_mime, media_preview_bytes, media_r2_image_json)
    VALUES (?, ?, ?, ?, 'image', '', 'image/jpeg', ?, ?, 'ready', 'r2', ?, 'image/jpeg', ?, 'image/jpeg', ?, ?)`)
    .run(messageId, roomId, 'user-1', 'Aviral', original.length, now, stored.original.sha256, original.length, blurry.length, JSON.stringify(stored));
  db.close();
  const headers = { Authorization: `Bearer ${TOKEN}` };

  const thumbResponse = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/thumb`, { headers, redirect: 'manual' });
  assert.equal(thumbResponse.status, 307);
  const thumb = Buffer.from(await (await fetch(thumbResponse.headers.get('location'))).arrayBuffer());
  assert.ok(Math.max(...Object.values(dimensions(thumb))) === 720);

  const previewResponse = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/preview`, { headers, redirect: 'manual' });
  assert.equal(previewResponse.status, 307);
  const preview = Buffer.from(await (await fetch(previewResponse.headers.get('location'))).arrayBuffer());
  assert.ok(Math.max(...Object.values(dimensions(preview))) > 1600);

  const checkDb = new DatabaseSync(dbPath);
  const row = checkDb.prepare('SELECT media_r2_image_json FROM room_messages WHERE id = ?').get(messageId);
  checkDb.close();
  const upgraded = JSON.parse(row.media_r2_image_json);
  assert.equal(upgraded.thumb.version, 4);
  assert.equal(upgraded.preview.version, 4);
  assert.notEqual(upgraded.thumb.key, variants.thumb.key);
  assert.notEqual(upgraded.preview.key, variants.preview.key);
  assert.equal(objects.has(variants.thumb.key), false);
  assert.equal(objects.has(variants.preview.key), false);
  assert.ok(objects.has(upgraded.thumb.key));
  assert.ok(objects.has(upgraded.preview.key));

  const signedThumb = await fetch(`${base}/rooms/${roomId}/messages/${messageId}/thumb`, { headers, redirect: 'manual' });
  assert.equal(signedThumb.status, 307);
  assert.ok(decodeURIComponent(signedThumb.headers.get('location')).includes(upgraded.thumb.key));
});

test('resumable video upload accepts parts and complete is idempotent', async t => {
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-video-upload-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'large.mp4');
  try {
    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8',
      '-c:a', 'aac', '-shortest', file,
    ], { timeout: 60000 });
  } catch {
    t.skip('ffmpeg fixture is not available');
    return;
  }
  const bytes = fs.readFileSync(file);
  assert.ok(bytes.length > 8 * 1024 * 1024);
  const { base } = await startServer(t);
  const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'http' };
  const roomResponse = await fetch(`${base}/rooms`, {
    method: 'POST', headers, body: JSON.stringify({ name: 'Upload room', displayName: 'Aviral' }),
  });
  assert.equal(roomResponse.status, 201);
  const room = (await roomResponse.json()).room;
  const sessionResponse = await fetch(`${base}/rooms/${room.id}/messages/video-uploads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      clientMessageId: 'large-video-upload-one',
      totalBytes: bytes.length,
      durationMs: 8000,
      mimeType: 'video/mp4',
      fileName: 'large.mp4',
      caption: 'Large video',
      quality: 'best',
    }),
  });
  assert.equal(sessionResponse.status, 201);
  const session = await sessionResponse.json();
  assert.equal(session.partBytes, 8 * 1024 * 1024);
  assert.equal(session.partCount, Math.ceil(bytes.length / session.partBytes));
  assert.equal(session.partUrls.length, session.partCount);
  assert.equal(session.quality, 'best');
  const wrongToken = await fetch(session.partUrls[0].replace(/token=[^&]+/, 'token=wrong-token-value-that-is-long-enough'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes.subarray(0, session.partBytes),
  });
  assert.equal(wrongToken.status, 404);
  for (let index = 0; index < session.partUrls.length; index += 1) {
    const start = index * session.partBytes;
    const part = bytes.subarray(start, Math.min(bytes.length, start + session.partBytes));
    const response = await fetch(session.partUrls[index], {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: part,
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.receivedParts.includes(index + 1));
  }
  const status = await (await fetch(`${base}/rooms/${room.id}/video-uploads/${session.uploadId}`, { headers })).json();
  assert.equal(status.receivedParts.length, session.partCount);
  const completeResponse = await fetch(`${base}/rooms/${room.id}/video-uploads/${session.uploadId}/complete`, {
    method: 'POST', headers, body: '{}',
  });
  assert.equal(completeResponse.status, 200);
  const complete = await completeResponse.json();
  assert.equal(complete.state, 'complete');
  assert.equal(complete.message.kind, 'video');
  assert.equal(complete.message.text, 'Large video');
  const duplicateResponse = await fetch(`${base}/rooms/${room.id}/video-uploads/${session.uploadId}/complete`, {
    method: 'POST', headers, body: '{}',
  });
  assert.equal(duplicateResponse.status, 200);
  assert.equal((await duplicateResponse.json()).message.id, complete.message.id);
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.videoCompression.sourceMaxBytes, 500 * 1024 * 1024);
  assert.equal(health.videoCompression.maxStoredBytes, 100 * 1024 * 1024);
  assert.equal(health.videoCompression.resumableUpload, true);
  assert.equal(health.videoCompression.quality, 'best');
});

test('chat photo three copies thumb preview original and lazy preview backfill', async t => {
  const { execFileSync } = await import('node:child_process');
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'three-copy-fixture-'));
  t.after(() => fs.rmSync(fixtureDir, { recursive: true, force: true }));
  const sourcePath = path.join(fixtureDir, 'big.jpg');
  try {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=2400x1600:rate=1', '-frames:v', '1', '-q:v', '3', sourcePath], { timeout: 60000 });
  } catch {
    t.skip('ffmpeg fixtures are not available');
    return;
  }
  const original = fs.readFileSync(sourcePath);
  const dimensions = buffer => {
    const file = path.join(fixtureDir, `probe-${crypto.randomBytes(4).toString('hex')}.jpg`);
    fs.writeFileSync(file, buffer);
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { timeout: 30000 }).toString().trim();
    const [width, height] = out.split(',').map(Number);
    return { width, height };
  };

  const { base, dir, dbPath } = await startServer(t);
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { Authorization: `Bearer ${TOKEN2}` };
  const h3 = { Authorization: `Bearer ${TOKEN3}` };
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: h1, body: JSON.stringify({ name: 'Three copy room', displayName: 'Aviral' }),
  })).json();
  const room = created.room;
  await fetch(`${base}/rooms/join`, {
    method: 'POST', headers: { ...h2, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: room.inviteCode, displayName: 'Dost' }),
  });

  const upload = await fetch(`${base}/rooms/${room.id}/messages/image?name=big.jpg&width=2400&height=1600`, {
    method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${TOKEN}` }, body: original,
  });
  assert.equal(upload.status, 201);
  const image = (await upload.json()).message;
  // Ingest strips metadata segments such as the encoder comment, so
  // the stored original is the uploaded photo minus those segments.
  // Pixel data is never recompressed.
  assert.ok(image.originalBytes <= original.length);
  assert.ok(image.previewBytes > 0 && image.previewBytes < original.length);

  const thumb = Buffer.from(await (await fetch(`${base}/rooms/${room.id}/messages/${image.id}/thumb`, { headers: h2 })).arrayBuffer());
  const thumbSize = dimensions(thumb);
  assert.ok(Math.max(thumbSize.width, thumbSize.height) <= 720 && Math.max(thumbSize.width, thumbSize.height) > 480, `thumb ${thumbSize.width}x${thumbSize.height}`);

  const previewResponse = await fetch(`${base}/rooms/${room.id}/messages/${image.id}/preview`, { headers: h2 });
  assert.equal(previewResponse.status, 200);
  const preview = Buffer.from(await previewResponse.arrayBuffer());
  assert.equal(preview.length, image.previewBytes);
  const previewSize = dimensions(preview);
  assert.ok(Math.max(previewSize.width, previewSize.height) <= 2048 && Math.max(previewSize.width, previewSize.height) > 1600, `preview ${previewSize.width}x${previewSize.height}`);
  assert.ok(Math.max(previewSize.width, previewSize.height) > 320);

  const servedOriginal = Buffer.from(await (await fetch(`${base}/rooms/${room.id}/messages/${image.id}/original`, { headers: h2 })).arrayBuffer());
  assert.equal(servedOriginal.length, image.originalBytes);
  assert.deepEqual(dimensions(servedOriginal), { width: 2400, height: 1600 });

  // A non member gets nothing, same as the original.
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${image.id}/preview`, { headers: h3 })).status, 404);
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${image.id}/thumb`, { headers: h3 })).status, 404);

  // Simulate an older photo with no preview copy or fields. First preview
  // request backfills it and the original stays untouched.
  fs.rmSync(path.join(dir, 'chat-media', `${image.id}.preview-v4.jpg`), { force: true });
  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE room_messages SET media_preview_mime = NULL, media_preview_bytes = NULL WHERE id = ?').run(image.id);
  db.close();
  const backfilledResponse = await fetch(`${base}/rooms/${room.id}/messages/${image.id}/preview`, { headers: h2 });
  assert.equal(backfilledResponse.status, 200);
  const backfilled = Buffer.from(await backfilledResponse.arrayBuffer());
  assert.ok(backfilled.length > 0 && backfilled.length < original.length);
  assert.ok(Math.max(...Object.values(dimensions(backfilled))) <= 2048);
  const afterOriginal = Buffer.from(await (await fetch(`${base}/rooms/${room.id}/messages/${image.id}/original`, { headers: h2 })).arrayBuffer());
  assert.ok(afterOriginal.equals(servedOriginal));
});

test('round4 health payload is cached and rate limited per IP', async t => {
  const { base, dir } = await startServer(t);
  const first = await (await fetch(`${base}/health`)).json();
  assert.equal(first.ok, true);
  // Change the published manifest. Inside the 10 second cache the
  // health payload must not move.
  const manifestPath = path.join(dir, 'updates', 'production', '1.0.0', 'ios', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.id = '99999999-8888-4777-8666-555555555555';
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const second = await (await fetch(`${base}/health`)).json();
  assert.deepEqual(second.updatesPublished, first.updatesPublished);
  let limited = null;
  for (let i = 0; i < 200 && !limited; i += 1) {
    const res = await fetch(`${base}/health`);
    if (res.status === 429) limited = res;
    else await res.json();
  }
  assert.ok(limited, 'health should rate limit after 120 requests a minute');
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal((await limited.json()).code, 'health_rate_limited');
});

test('round4 diary PUT validates schema and keeps the old diary', async t => {
  const { base } = await startServer(t);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const good = { logs: [{ date: '2026-12-20', foods: [{ name: 'Dal' }] }], goals: { calories: 2000 } };
  const put = body => fetch(`${base}/diary`, { method: 'PUT', headers, body: JSON.stringify(body) });
  const saved = await put({ data: good });
  assert.equal(saved.status, 200);
  const { updatedAt } = await saved.json();
  for (const bad of [
    { logs: {} },
    { logs: [{ date: '2026-02-30' }] },
    { logs: [{ date: 20261220 }] },
    { weights: ['nope'] },
    { completedDays: ['20-12-2026'] },
  ]) {
    const res = await put({ data: bad, baseUpdatedAt: updatedAt });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'diary_invalid');
  }
  const inline = await put({
    data: { logs: [{ date: '2026-12-20', foods: [{ name: 'Dal', photo: 'data:image/jpeg;base64,AAAA' }] }] },
    baseUpdatedAt: updatedAt,
  });
  assert.equal(inline.status, 400);
  assert.equal((await inline.json()).code, 'photo_upload_required');
  const current = await (await fetch(`${base}/diary`, { headers })).json();
  assert.deepEqual(current.data, good);
});

test('round4 unread seq migration predicates sender and read seq', async t => {
  const roomId = '12345678-1234-4234-8234-123456789abc';
  const at = Date.now() - 60000;
  const { base } = await startServer(t, {}, {
    seedDb(db) {
      // Old schema: no seq columns on room_members.
      db.exec(`
        CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT UNIQUE NOT NULL, owner_id TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE room_members (room_id TEXT NOT NULL, user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar_id TEXT, joined_at INTEGER NOT NULL, last_read_at INTEGER NOT NULL DEFAULT 0, last_delivered_at INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, user_id));
        CREATE TABLE room_messages (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, user_id TEXT NOT NULL, sender_name TEXT NOT NULL, sender_avatar TEXT, kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', reply_to TEXT, mime_type TEXT, bytes INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, edited_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0);
      `);
      db.prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, ?)').run(roomId, 'Seq room', 'SEQRM1', 'user-1', at);
      db.prepare('INSERT INTO room_members VALUES (?, ?, ?, NULL, ?, ?, ?, ?)').run(roomId, 'user-1', 'One', at, at, at, at);
      db.prepare('INSERT INTO room_members VALUES (?, ?, ?, NULL, ?, ?, ?, ?)').run(roomId, 'user-2', 'Two', at, at, at, at);
      const insert = db.prepare('INSERT INTO room_messages (id, room_id, user_id, sender_name, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      insert.run('msg-1', roomId, 'user-2', 'Two', 'text', 'first', at);
      insert.run('msg-2', roomId, 'user-2', 'Two', 'text', 'second', at + 1000);
    },
  });
  const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const h2 = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN2}` };
  // Migration backfilled last_read_seq from last_read_at: msg-1 read,
  // msg-2 unread.
  const rooms = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  const room = rooms.rooms.find(item => item.id === roomId);
  assert.equal(room.unread, 1);
  assert.equal(room.firstUnreadId, 'msg-2');
  assert.equal(room.lastReadSeq, 1);
  assert.equal(room.firstUnreadSeq, 2);
  assert.equal(room.lastMessage.seq, 2);
  assert.equal((await (await fetch(`${base}/rooms/unread-total`, { headers: h1 })).json()).unread, 1);
  // Sender seq advances to the sent message. The other member sees
  // both unread messages, and reading the older seq leaves the newer.
  const sent = await (await fetch(`${base}/rooms/${roomId}/messages`, {
    method: 'POST', headers: h1, body: JSON.stringify({ kind: 'text', text: 'reply' }),
  })).json();
  assert.equal(sent.message.seq, 3);
  const senderRooms = await (await fetch(`${base}/rooms`, { headers: h1 })).json();
  assert.equal(senderRooms.rooms.find(item => item.id === roomId).unread, 0);
  const readOld = await (await fetch(`${base}/rooms/${roomId}/read`, {
    method: 'POST', headers: h2, body: JSON.stringify({ seq: 2 }),
  })).json();
  assert.equal(readOld.seq, 2);
  assert.equal(readOld.unread, 1);
  assert.equal(readOld.firstUnreadSeq, 3);
  const receipt = readOld.receipts.find(item => item.userId === 'user-2');
  assert.equal(receipt.readSeq, 2);
  assert.ok(receipt.readAt > 0);
  // Legacy timestamp read still works and catches the room up.
  const readLegacy = await (await fetch(`${base}/rooms/${roomId}/read`, {
    method: 'POST', headers: h2, body: JSON.stringify({ at: Date.now() + 1000 }),
  })).json();
  assert.equal(readLegacy.unread, 0);
  assert.equal(readLegacy.seq, 3);
});

test('round4 scanner sniff optional strings and not food voting', async t => {
  const food = {
    food_type: 'home_meal', food_name: 'Dal', serving_description: '1 katori',
    estimated_calories: 180, protein_g: 10, carbs_g: 20, fat_g: 2,
    fiber_g: '3', sugar_g: '5', saturated_fat_g: '9', sodium_mg: '200',
    ingredients: [{ name: 'Dal', quantity: '1 katori', source: 'typical', estimated_calories: 180, protein_g: 10, carbs_g: 20, fat_g: 2, fiber_g: 3, sugar_g: 5 }],
    confidence: 'high',
  };
  const notFood = {
    food_type: 'not_food', food_name: 'Not food', serving_description: 'none',
    estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'high',
  };
  let mode = 'optional';
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const parsed = JSON.parse(body || '{}');
      if (String(req.url).includes('gemini-')) {
        calls.push('gemini');
        const estimate = mode === 'majority-not-food' ? food : food;
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(estimate) }] } }] }));
      }
      if (req.url === '/v2/chat') {
        calls.push('cohere');
        const estimate = mode === 'majority-not-food' ? notFood : food;
        return res.end(JSON.stringify({ message: { content: [{ type: 'text', text: JSON.stringify(estimate) }] } }));
      }
      // Pollinations and Vercel both use chat completions.
      const model = String(parsed.model || '');
      calls.push(model);
      let estimate = food;
      if (mode === 'vote-food' && model.includes('luna')) estimate = notFood;
      if (mode === 'majority-not-food') estimate = notFood;
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(estimate) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-gemini-key', GEMINI_API_BASE: upstreamBase,
    COHERE_API_KEY: 'test-cohere-key', COHERE_API_BASE: upstreamBase,
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    AI_GATEWAY_API_KEY: 'test-vercel-key', AI_GATEWAY_API_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const jpeg = REAL_SCANNER_JPEG_BASE64;
  const scan = imageBase64 => fetch(`${base}/scanner/photo`, {
    method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64 }),
  });
  // Fake bytes declared as JPEG never reach a model.
  const fake = await scan(Buffer.alloc(300, 7).toString('base64'));
  assert.equal(fake.status, 400);
  assert.equal((await fake.json()).code, 'scanner_bad_media');
  assert.equal(calls.length, 0);
  // Numeric strings count. Saturated fat over total fat is dropped.
  const optional = await (await scan(jpeg)).json();
  assert.equal(optional.fiber_g, 3);
  assert.equal(optional.sugar_g, 5);
  assert.equal(optional.sodium_mg, 200);
  assert.equal(optional.saturated_fat_g, undefined);
  // Luna and Gemini race. A first exact food result wins and
  // aborts the other racer, so one not_food vote never vetoes
  // food and no fallback model needs to run.
  mode = 'vote-food';
  calls.length = 0;
  const voted = await scan(jpeg);
  assert.equal(voted.status, 200);
  assert.equal((await voted.json()).food_name, 'Dal');
  assert.ok(calls.length >= 2);
  // A not_food majority rejects the photo.
  mode = 'majority-not-food';
  const rejected = await scan(jpeg);
  assert.equal(rejected.status, 422);
  assert.equal((await rejected.json()).code, 'photo_not_food');
});

test('round4 printed complete label skips packet search', async t => {
  let exaCalls = 0;
  const printed = {
    food_type: 'back_label', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure', product_variant: 'Chatpata Masala',
    serving_description: '1 pack', pack_weight_grams: 56.2,
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, saturated_fat_g: 3.5, sodium_mg: 362,
    trans_fat_g: 0.2, added_sugar_g: 1.1,
    source_badges: ['front', 'back_label'], confidence: 'high',
  };
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (String(req.url).startsWith('/exa-search')) {
        exaCalls += 1;
        return res.end(JSON.stringify({ results: [] }));
      }
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(printed) } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    POLLINATIONS_API_KEY: 'test-pollinations-key', POLLINATIONS_API_BASE: upstreamBase,
    EXA_API_KEY: 'test-exa-key', EXA_SEARCH_API_BASE: `${upstreamBase}/exa-search`,
  });
  const jpeg = REAL_SCANNER_JPEG_BASE64;
  const res = await fetch(`${base}/scanner/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: jpeg }),
  });
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.estimated_calories, 292);
  assert.equal(result.sodium_mg, 362);
  assert.equal(exaCalls, 0);
});

test('round4 video admission cap rejects the twenty first upload', async t => {
  const roomId = '22345678-1234-4234-8234-123456789abc';
  const { base } = await startServer(t, {}, {
    seedDb(db) {
      db.exec(`
        CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT UNIQUE NOT NULL, owner_id TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE room_members (room_id TEXT NOT NULL, user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar_id TEXT, joined_at INTEGER NOT NULL, last_read_at INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, user_id));
        CREATE TABLE room_video_uploads (
          id TEXT PRIMARY KEY, room_id TEXT NOT NULL, user_id TEXT NOT NULL,
          client_message_id TEXT NOT NULL, token_hash TEXT NOT NULL,
          caption TEXT NOT NULL DEFAULT '', reply_to TEXT, mime_type TEXT NOT NULL,
          file_name TEXT, duration_ms INTEGER NOT NULL DEFAULT 0,
          total_bytes INTEGER NOT NULL, part_bytes INTEGER NOT NULL, part_count INTEGER NOT NULL,
          received_json TEXT NOT NULL DEFAULT '[]', part_hashes_json TEXT NOT NULL DEFAULT '{}',
          state TEXT NOT NULL DEFAULT 'uploading', message_id TEXT, filter_id TEXT,
          filter_intensity REAL, lens_stash_id TEXT, quality TEXT NOT NULL DEFAULT 'best',
          created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
          UNIQUE(room_id, user_id, client_message_id));
      `);
      const nowMs = Date.now();
      db.prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, ?)').run(roomId, 'Video room', 'VIDRM1', 'user-1', nowMs);
      db.prepare('INSERT INTO room_members VALUES (?, ?, ?, NULL, ?, ?, ?)').run(roomId, 'user-1', 'One', nowMs, nowMs, nowMs);
      const insert = db.prepare(`INSERT INTO room_video_uploads
        (id, room_id, user_id, client_message_id, token_hash, mime_type, total_bytes, part_bytes, part_count, state, created_at, updated_at, expires_at)
        VALUES (?, ?, ?, ?, 'hash', 'video/mp4', 100000, 100000, 1, 'uploading', ?, ?, ?)`);
      for (let i = 0; i < 20; i += 1) {
        insert.run(
          `32345678-1234-4234-8234-${String(i).padStart(12, '0')}`,
          roomId, i % 2 ? 'user-2' : 'user-3', `seed-video-${i}`,
          nowMs, nowMs, nowMs + 3600000,
        );
      }
    },
  });
  const res = await fetch(`${base}/rooms/${roomId}/messages/video-uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({
      clientMessageId: 'round4-video-one', totalBytes: 100000, durationMs: 5000,
      mimeType: 'video/mp4', fileName: 'clip.mp4',
    }),
  });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '30');
  assert.equal((await res.json()).code, 'video_admission_busy');
});

// Hold part of the request body until the rate counter demonstrates that the
// authenticated handler has started, then revoke the session before completion.
function holdJsonRequest(base, pathname, token, body, method = 'POST') {
  const raw = JSON.stringify(body);
  let request;
  const response = new Promise((resolve, reject) => {
    request = http.request(base + pathname, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
      res.on('error', reject);
    });
    request.on('error', reject);
    request.write(raw.slice(0, 1));
  });
  return { finish: () => request.end(raw.slice(1)), destroy: () => request.destroy(), response };
}

test('whole-app audit: delayed authenticated creates cannot write after logout', async t => {
  const { base, dbPath } = await startServer(t);
  const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const otherHeaders = { Authorization: `Bearer ${TOKEN2}`, 'Content-Type': 'application/json' };
  const peerRoom = (await (await fetch(base + '/rooms', { method: 'POST', headers: otherHeaders, body: JSON.stringify({ name: 'Peer' }) })).json()).room;
  const pending = [
    [holdJsonRequest(base, '/rooms', TOKEN, { name: 'Ghost' }), 'room-create:user-1'],
    [holdJsonRequest(base, '/rooms/join', TOKEN, { code: peerRoom.inviteCode }), 'room-join:user-1'],
    [holdJsonRequest(base, '/chat/memories', TOKEN, { content: 'I prefer tea' }), 'coach-memory-write:user-1'],
    [holdJsonRequest(base, '/chat/conversations', TOKEN, { title: 'Late chat' }), 'chat-conversation-create:user-1'],
  ];
  const db = new DatabaseSync(dbPath);
  try {
    await waitForState(() => pending.every(([, key]) => db.prepare('SELECT count FROM rate WHERE key = ?').get(key)?.count), 'all authenticated handlers waiting for bodies');
    assert.equal((await fetch(base + '/auth/logout', { method: 'POST', headers })).status, 200);
    for (const [request] of pending) request.finish();
    const results = await Promise.all(pending.map(([request]) => request.response));
    assert.deepEqual(results.map(result => result.status), [401, 401, 401, 401]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner_id = ?').get('user-1').n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_members WHERE user_id = ?').get('user-1').n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM coach_memories WHERE user_id = ?').get('user-1').n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_conversations WHERE user_id = ?').get('user-1').n, 0);
  } finally {
    db.close();
    for (const [request] of pending) request.destroy();
  }
});

test('whole-app audit: delayed room requests cannot recreate deleted account memberships', async t => {
  const { base, dbPath } = await startServer(t);
  const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const peerHeaders = { Authorization: `Bearer ${TOKEN2}`, 'Content-Type': 'application/json' };
  const peerRoom = (await (await fetch(base + '/rooms', { method: 'POST', headers: peerHeaders, body: JSON.stringify({ name: 'Peer' }) })).json()).room;
  const pending = [
    [holdJsonRequest(base, '/rooms', TOKEN, { name: 'Deleted owner' }), 'room-create:user-1'],
    [holdJsonRequest(base, '/rooms/join', TOKEN, { code: peerRoom.inviteCode }), 'room-join:user-1'],
  ];
  const db = new DatabaseSync(dbPath);
  try {
    await waitForState(() => pending.every(([, key]) => db.prepare('SELECT count FROM rate WHERE key = ?').get(key)?.count), 'delayed room handlers');
    assert.equal((await fetch(base + '/account', { method: 'DELETE', headers })).status, 200);
    for (const [request] of pending) request.finish();
    assert.deepEqual((await Promise.all(pending.map(([request]) => request.response))).map(result => result.status), [401, 401]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner_id = ?').get('user-1').n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_members WHERE user_id = ?').get('user-1').n, 0);
  } finally {
    db.close();
    for (const [request] of pending) request.destroy();
  }
});

test('whole-app audit: delayed room setting and video session cannot proceed after leaving', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const h2 = { Authorization: `Bearer ${TOKEN2}`, 'Content-Type': 'application/json' };
  const room = (await (await fetch(base + '/rooms', { method: 'POST', headers: h2, body: JSON.stringify({ name: 'Peer' }) })).json()).room;
  assert.equal((await fetch(base + '/rooms/join', { method: 'POST', headers: h1, body: JSON.stringify({ code: room.inviteCode }) })).status, 200);
  const pending = [
    [holdJsonRequest(base, `/rooms/${room.id}/pin-room`, TOKEN, { pinned: true }), 'room-pin-room:user-1'],
    [holdJsonRequest(base, `/rooms/${room.id}/mute-room`, TOKEN, { muted: true }), 'room-mute:user-1'],
    [holdJsonRequest(base, `/rooms/${room.id}/silent-send`, TOKEN, { silent: true }), 'room-silent-send:user-1'],
    [holdJsonRequest(base, `/rooms/${room.id}/messages/video-uploads`, TOKEN, { clientMessageId: 'stale-video-creation', totalBytes: 100000, durationMs: 5000, mimeType: 'video/mp4', fileName: 'clip.mp4' }), 'room-video-session:user-1'],
  ];
  const db = new DatabaseSync(dbPath);
  try {
    await waitForState(() => pending.every(([, key]) => db.prepare('SELECT count FROM rate WHERE key = ?').get(key)?.count), 'all departed room handlers');
    assert.equal((await fetch(base + `/rooms/${room.id}/leave`, { method: 'POST', headers: h1 })).status, 200);
    for (const [request] of pending) request.finish();
    assert.deepEqual((await Promise.all(pending.map(([request]) => request.response))).map(result => result.status), [404, 404, 404, 404]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_video_uploads WHERE user_id = ?').get('user-1').n, 0);
  } finally {
    db.close();
    for (const [request] of pending) request.destroy();
  }
});

test('whole-app audit: delayed message actions respect a newer delete-for-me', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const h2 = { Authorization: `Bearer ${TOKEN2}`, 'Content-Type': 'application/json' };
  const room = (await (await fetch(base + '/rooms', { method: 'POST', headers: h2, body: JSON.stringify({ name: 'Peer' }) })).json()).room;
  const target = (await (await fetch(base + '/rooms', { method: 'POST', headers: h1, body: JSON.stringify({ name: 'Target' }) })).json()).room;
  assert.equal((await fetch(base + '/rooms/join', { method: 'POST', headers: h1, body: JSON.stringify({ code: room.inviteCode }) })).status, 200);
  const msg = (await (await fetch(base + `/rooms/${room.id}/messages`, { method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'old private text' }) })).json()).message;
  const source = `/rooms/${room.id}/messages/${msg.id}`;
  const pending = [
    [holdJsonRequest(base, source + '/pin', TOKEN, { pinned: true }), 'room-pin-message:user-1'],
    [holdJsonRequest(base, source + '/react', TOKEN, { emoji: '👍' }), 'room-react:user-1'],
    [holdJsonRequest(base, source + '/forward', TOKEN, { targetRoomId: target.id, clientMessageId: 'stale-forward' }), 'room-forward:user-1'],
  ];
  const db = new DatabaseSync(dbPath);
  try {
    await waitForState(() => pending.every(([, key]) => db.prepare('SELECT count FROM rate WHERE key = ?').get(key)?.count), 'all message actions waiting for bodies');
    assert.equal((await fetch(base + source + '/delete-for-me', { method: 'POST', headers: h1 })).status, 200);
    for (const [request] of pending) request.finish();
    assert.deepEqual((await Promise.all(pending.map(([request]) => request.response))).map(result => result.status), [404, 404, 404]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_pins WHERE message_id = ?').get(msg.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_reactions WHERE message_id = ?').get(msg.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_messages WHERE room_id = ?').get(target.id).n, 0);
  } finally {
    db.close();
    for (const [request] of pending) request.destroy();
  }
});

function holdPartRequest(url, bytes) {
  let request;
  const response = new Promise((resolve, reject) => {
    request = http.request(url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length } }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
      res.on('error', reject);
    });
    request.on('error', reject);
    request.write(bytes.subarray(0, 1));
  });
  return { finish: () => request.end(bytes.subarray(1)), destroy: () => request.destroy(), response };
}
test('whole-app audit: stale signed video part cannot mutate resumed upload', async t => {
  const { base, dbPath } = await startServer(t);
  const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'http' };
  const room = (await (await fetch(base + '/rooms', { method: 'POST', headers, body: JSON.stringify({ name: 'Video race' }) })).json()).room;
  const create = async () => {
    const result = await fetch(base + `/rooms/${room.id}/messages/video-uploads`, { method: 'POST', headers, body: JSON.stringify({ clientMessageId: 'video-generation-race', totalBytes: 1024, durationMs: 5000, mimeType: 'video/mp4', fileName: 'clip.mp4' }) });
    assert.equal(result.status, 201);
    return result.json();
  };
  const db = new DatabaseSync(dbPath);
  const pending = [];
  try {
    const first = await create();
    const oldBytes = Buffer.alloc(1024, 1);
    const goodBytes = Buffer.alloc(1024, 2);
    const old = holdPartRequest(first.partUrls[0], oldBytes); pending.push(old);
    await waitForState(() => db.prepare('SELECT count FROM rate WHERE key = ?').get('room-video-part:user-1')?.count === 1, 'first part handler');
    const resumed = await create();
    assert.equal(resumed.uploadId, first.uploadId);
    old.finish();
    assert.equal((await old.response).status, 503);
    const statusUrl = base + `/rooms/${room.id}/video-uploads/${first.uploadId}`;
    const status = async () => (await fetch(statusUrl, { headers })).json();
    assert.deepEqual((await status()).receivedParts, []);
    assert.equal((await fetch(resumed.partUrls[0], { method: 'PUT', body: goodBytes })).status, 200);
    const retained = await status();
    assert.deepEqual(retained.receivedParts, [1]);
    const staleDuplicate = holdPartRequest(resumed.partUrls[0], oldBytes); pending.push(staleDuplicate);
    await waitForState(() => db.prepare('SELECT count FROM rate WHERE key = ?').get('room-video-part:user-1')?.count === 3, 'duplicate part handler');
    await create();
    staleDuplicate.finish();
    assert.equal((await staleDuplicate.response).status, 503);
    const current = await status();
    assert.deepEqual(current.receivedParts, [1]);
    assert.deepEqual(current.partHashes, retained.partHashes);
  } finally { db.close(); for (const request of pending) request.destroy(); }
});
test('whole-app audit: malformed read body cannot mark unread messages read', async t => {
  const { base, dbPath } = await startServer(t);
  const h1 = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const h2 = { Authorization: `Bearer ${TOKEN2}`, 'Content-Type': 'application/json' };
  const room = (await (await fetch(base + '/rooms', { method: 'POST', headers: h2, body: JSON.stringify({ name: 'Read race' }) })).json()).room;
  assert.equal((await fetch(base + '/rooms/join', { method: 'POST', headers: h1, body: JSON.stringify({ code: room.inviteCode }) })).status, 200);
  assert.equal((await fetch(base + `/rooms/${room.id}/messages`, { method: 'POST', headers: h2, body: JSON.stringify({ kind: 'text', text: 'unread' }) })).status, 201);
  const db = new DatabaseSync(dbPath);
  try {
    const cursor = () => db.prepare('SELECT last_read_seq FROM room_members WHERE room_id = ? AND user_id = ?').get(room.id, 'user-1').last_read_seq;
    const before = cursor();
    const url = base + `/rooms/${room.id}/read`;
    assert.equal((await fetch(url, { method: 'POST', headers: h1, body: '{' })).status, 400);
    assert.equal(cursor(), before);
    assert.equal((await fetch(url, { method: 'POST', headers: h1, body: '{}' })).status, 200);
    assert.ok(cursor() > before);
  } finally { db.close(); }
});
