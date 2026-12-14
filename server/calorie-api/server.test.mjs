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

async function startServer(t, extraEnv = {}) {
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
      RESEND_API_KEY: '',
      SMTP_HOST: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, manifest };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('health reports scanner not configured and published update', async t => {
  const { base } = await startServer(t);
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.scannerConfigured, false);
  assert.equal(health.scannerModel, 'gemini-3.5-flash-lite');
  assert.equal(health.scannerProvider, 'google-gemini');
  assert.equal(health.foodSpriteConfigured, false);
  assert.equal(health.foodSpriteModel, 'gemini-2.5-flash-image');
  assert.equal(health.updatesPublished.ios.id, UPDATE_ID);
  assert.equal(health.updatesPublished.android, null);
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
  assert.match(body.error, /GEMINI_API_KEY is missing/);
});

test('food sprite requires login, then reports missing GEMINI_API_KEY clearly', async t => {
  const { base } = await startServer(t);
  const anonymous = await fetch(`${base}/food-sprite`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Dal Tadka' }),
  });
  assert.equal(anonymous.status, 401);
  const signedIn = await fetch(`${base}/food-sprite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ name: 'Dal Tadka' }),
  });
  assert.equal(signedIn.status, 503);
  const body = await signedIn.json();
  assert.equal(body.code, 'food_sprite_not_configured');
  assert.match(body.error, /GEMINI_API_KEY is missing/);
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
  const { pdf } = weeklyReportPdf(diary, weekRange(new Date('2026-12-14T02:35:00Z')));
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
  assert.equal(streamMatches.length, 6, 'six designed pages');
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
  assert.equal(health.chatModel, '@cf/google/gemma-4-26b-a4b-it');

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
    body: JSON.stringify({ message: 'Monster peelu kya', context: 'Today calories 1200 of 1873. Protein 15 g of 110 g. Sleep 7 hours.', sessionId: 'phone-session', clientMessageId: 'monster-send-1' }),
  });
  assert.equal(monster.status, 200);
  const monsterBody = await monster.json();
  assert.match(monsterBody.reply, /Caffeine/);
  assert.equal(monsterCalls, 2);
  assert.match(seenSystem, /use friendly tum consistently/);

  const history = await (await fetch(`${base}/chat/history`, { headers })).json();
  assert.equal(history.messages.length, 4);
  assert.equal(history.messages.filter(message => message.content === 'Protein kitna bacha?').length, 1);
  assert.equal(history.messages.filter(message => message.content === 'Monster peelu kya').length, 1);
  assert.equal(history.messages[0].role, 'user');
  assert.equal(history.messages[1].role, 'assistant');

  const cleared = await fetch(`${base}/chat/history`, { method: 'DELETE', headers });
  assert.equal(cleared.status, 200);
  const afterClear = await (await fetch(`${base}/chat/history`, { headers })).json();
  assert.equal(afterClear.messages.length, 0);
});

test('AI chat tries Cohere first and falls back to Cloudflare', async t => {
  const { createServer } = await import('node:http');
  let cohereCalls = 0;
  let cloudflareCalls = 0;
  const upstream = createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const last = body.messages.at(-1).content;
      res.writeHead(req.url === '/chat' && last === 'fallback please' ? 429 : 200, { 'Content-Type': 'application/json' });
      if (req.url === '/chat') {
        cohereCalls += 1;
        assert.equal(body.model, 'command-a-plus-05-2026');
        if (last === 'fallback please') { res.end(JSON.stringify({ message: 'busy' })); return; }
        res.end(JSON.stringify({ message: { role: 'assistant', content: [
          { type: 'thinking', thinking: 'hidden' },
          { type: 'text', text: 'Tum Monster kabhi kabhi pee sakte ho. Caffeine aur sugar check karo.' },
        ] } }));
        return;
      }
      cloudflareCalls += 1;
      res.end(JSON.stringify({ success: true, result: { response: 'Fallback jawab mil gaya.' } }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamPort = upstream.address().port;
  const { base } = await startServer(t, {
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ACCOUNT_ID: 'test-account',
    CLOUDFLARE_AI_BASE_URL: `http://127.0.0.1:${upstreamPort}`,
    COHERE_API_KEY: 'test-cohere-key-1234567890',
    COHERE_API_BASE: `http://127.0.0.1:${upstreamPort}`,
  });
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.cohereConfigured, true);
  assert.equal(health.chatModel, 'command-a-plus-05-2026');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const monster = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'Monster peelu kya', context: 'Protein 15 g of 110 g.', sessionId: 's1', clientMessageId: 'cohere-monster-1' }) });
  assert.equal(monster.status, 200);
  const monsterBody = await monster.json();
  assert.equal(monsterBody.provider, 'cohere');
  assert.match(monsterBody.reply, /Caffeine/);
  assert.doesNotMatch(monsterBody.reply, /hidden/);
  const fallback = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'fallback please', context: 'ctx', sessionId: 's1', clientMessageId: 'cohere-fallback-1' }) });
  assert.equal(fallback.status, 200);
  assert.equal((await fallback.json()).provider, 'cloudflare');
  assert.equal(cohereCalls, 2);
  assert.equal(cloudflareCalls, 1);
});

test('food photo and label go straight to Gemini', async t => {
  let geminiCalls = 0;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      geminiCalls += 1;
      assert.match(req.url, /gemini-3.5-flash-lite/);
      const parsed = JSON.parse(body);
      assert.ok(parsed.contents[0].parts.some(part => part.inlineData));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ food_name: 'Gemini Apple', serving_description: '1 apple', estimated_calories: 96, protein_g: 0.5, carbs_g: 25, fat_g: 0.3, confidence: 'medium' }) }] } }] }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  const { base } = await startServer(t, {
    GEMINI_API_KEY: 'test-key', GEMINI_API_BASE: upstreamBase,
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const imageBase64 = Buffer.alloc(300, 7).toString('base64');
  const first = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64 }) })).json();
  assert.equal(first.food_name, 'Gemini Apple');
  const second = await (await fetch(`${base}/scanner/photo`, { method: 'POST', headers, body: JSON.stringify({ mimeType: 'image/png', imageBase64, kind: 'label' }) })).json();
  assert.equal(second.food_name, 'Gemini Apple');
  assert.equal(geminiCalls, 2);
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
  assert.match(room.inviteCode, /^[A-Z0-9]{6}$/);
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
  const voice = await (await fetch(`${base}/rooms/${room.id}/messages`, { method: 'POST', headers: h1, body: JSON.stringify({ kind: 'voice', mimeType: 'audio/m4a', dataBase64: Buffer.alloc(400, 5).toString('base64'), durationMs: 4200 }) })).json();
  assert.equal(voice.message.durationMs, 4200);
  const reacted = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}/react`, { method: 'POST', headers: h2, body: JSON.stringify({ emoji: '❤️' }) })).json();
  assert.equal(reacted.message.reactions.length, 1);
  const roomsForTwo = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.ok(roomsForTwo.rooms[0].unread >= 1);
  await fetch(`${base}/rooms/${room.id}/read`, { method: 'POST', headers: h2, body: '{}' });
  const afterRead = await (await fetch(`${base}/rooms`, { headers: h2 })).json();
  assert.equal(afterRead.rooms[0].unread, 0);
  const edited = await (await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}`, { method: 'PUT', headers: h1, body: JSON.stringify({ text: 'Protein pura?' }) })).json();
  assert.equal(edited.message.text, 'Protein pura?');
  assert.equal((await fetch(`${base}/rooms/${room.id}/messages/${text.message.id}`, { method: 'DELETE', headers: h2 })).status, 403);
  const deleted = await (await fetch(`${base}/rooms/${room.id}/messages/${voice.message.id}`, { method: 'DELETE', headers: h1 })).json();
  assert.equal(deleted.message.deleted, true);
  const history = await (await fetch(`${base}/rooms/${room.id}/messages`, { headers: h2 })).json();
  assert.equal(history.messages.length, 4);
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
