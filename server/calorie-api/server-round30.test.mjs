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
  classifyRoomMediaFile,
  detectRoomMediaFormat,
  isSafeSvg,
  roomMediaExtensionForMime,
} from './room-media-formats.mjs';
import { repairMusicStateAfterRemoval } from './room-music.mjs';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
} from './packet-search.mjs';
import { containsInlinePhoto } from './server-guards.mjs';
import { buildWeeklyReport } from './report.mjs';
import { sendPushMessages } from './push.mjs';
import { packetSearchHealth } from './server-round20.mjs';
import { voicePacketSearchHealth } from './server-round23.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKENS = {
  'user-1': 'round30-token-one',
  'user-2': 'round30-token-two',
};

test('round30 webm and mp4 audio classify like the client', () => {
  assert.deepEqual(
    (({ kind, mimeType, extension }) => ({ kind, mimeType, extension }))(
      classifyRoomMediaFile('audio/webm', 'voice.webm'),
    ),
    { kind: 'audio', mimeType: 'audio/webm', extension: 'webm' },
  );
  assert.equal(classifyRoomMediaFile('video/webm', 'clip.webm').kind, 'video');
  assert.deepEqual(
    (({ kind, mimeType, extension }) => ({ kind, mimeType, extension }))(
      classifyRoomMediaFile('audio/mp4', 'song.mp4'),
    ),
    { kind: 'audio', mimeType: 'audio/mp4', extension: 'm4a' },
  );
  assert.equal(classifyRoomMediaFile('video/mp4', 'clip.mp4').kind, 'video');
  assert.equal(classifyRoomMediaFile('audio/webm', 'voice.weba').kind, 'audio');
  assert.equal(classifyRoomMediaFile('audio/x-m4a', 'song.m4a').kind, 'audio');
  assert.equal(roomMediaExtensionForMime('audio/webm'), 'webm');

  const webm = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('webm audio bytes'),
  ]);
  assert.equal(detectRoomMediaFormat(webm, 'audio/webm', 'voice.webm', 'audio')?.mimeType, 'audio/webm');
  assert.equal(detectRoomMediaFormat(webm, 'video/webm', 'clip.webm', 'video')?.mimeType, 'video/webm');

  const mp4 = Buffer.alloc(32);
  mp4.writeUInt32BE(24, 0);
  mp4.write('ftypisomiso2', 4, 'latin1');
  assert.equal(detectRoomMediaFormat(mp4, 'audio/mp4', 'song.mp4', 'audio')?.mimeType, 'audio/mp4');
  assert.equal(detectRoomMediaFormat(mp4, 'video/mp4', 'clip.mp4', 'video')?.mimeType, 'video/mp4');
});

test('round30 removing stopped current does not start next', () => {
  const base = { currentQueueId: 'b', positionMs: 5000, updatedAt: 1000, hostUserId: 'host' };
  const stopped = repairMusicStateAfterRemoval({ ...base, status: 'idle' }, 'b', ['a', 'b', 'c'], 9000);
  assert.equal(stopped.state.currentQueueId, 'c');
  assert.equal(stopped.state.status, 'idle');
  assert.equal(stopped.state.positionMs, 0);
  const paused = repairMusicStateAfterRemoval({ ...base, status: 'paused' }, 'b', ['a', 'b', 'c'], 9000);
  assert.equal(paused.state.currentQueueId, 'c');
  assert.equal(paused.state.status, 'paused');
  const playing = repairMusicStateAfterRemoval({ ...base, status: 'playing' }, 'b', ['a', 'b', 'c'], 9000);
  assert.equal(playing.state.currentQueueId, 'c');
  assert.equal(playing.state.status, 'playing');
  const last = repairMusicStateAfterRemoval({ ...base, status: 'idle' }, 'b', ['a', 'b'], 9000);
  assert.equal(last.state.currentQueueId, null);
  assert.equal(last.state.status, 'idle');
});

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round30-'));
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
      AUTH_SECRET: 'round30-test-secret-round30-test-secret',
      GEMINI_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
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
      if (res.ok) return { base };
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

test('round30 queue add after reset or finish stays queued', async t => {
  const { base } = await startServer(t);
  const created = await call(base, TOKENS['user-1'], 'POST', '/rooms', { name: 'Round30 room', displayName: 'One' });
  assert.equal(created.status, 201);
  const room = created.body.room;
  await call(base, TOKENS['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Two' });

  const song = id => ({
    input: id,
    song: {
      songId: id, title: `Track ${id}`, authorName: 'Oakawol', thumbnailUrl: null,
      streamUrl: `https://aac.saavncdn.com/${id}.mp4`, durationMs: 180000,
    },
  });
  const add = (token, id) => call(base, token, 'POST', `/rooms/${room.id}/music/queue`, song(id));
  const control = (token, body) => call(base, token, 'POST', `/rooms/${room.id}/music/control`, body);

  // First song in an empty queue still starts, as before.
  let res = await add(TOKENS['user-1'], 'round30a');
  assert.equal(res.status, 201);
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.currentQueueId, res.body.music.queue[0].id);
  assert.equal(res.body.music.hostUserId, 'user-1');
  const firstId = res.body.music.queue[0].id;

  res = await add(TOKENS['user-2'], 'round30b');
  assert.equal(res.status, 201);
  assert.equal(res.body.music.queue.length, 2);
  assert.equal(res.body.music.currentQueueId, firstId);
  const secondId = res.body.music.queue[1].id;

  // Removing the stopped current song moves to next, still idle.
  res = await control(TOKENS['user-1'], { type: 'stop' });
  assert.equal(res.body.music.status, 'idle');
  assert.equal(res.body.music.currentQueueId, firstId);
  res = await call(base, TOKENS['user-1'], 'DELETE', `/rooms/${room.id}/music/queue/${firstId}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.music.currentQueueId, secondId);
  assert.equal(res.body.music.status, 'idle');

  // Play, then finish the last song. Queue keeps the song.
  res = await control(TOKENS['user-1'], { type: 'play' });
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.currentQueueId, secondId);
  res = await control(TOKENS['user-1'], { type: 'ended', queueId: secondId });
  assert.equal(res.body.music.currentQueueId, null);
  assert.equal(res.body.music.status, 'idle');
  assert.equal(res.body.music.queue.length, 1);

  // Queue add after finish must not restart playback.
  res = await add(TOKENS['user-2'], 'round30c');
  assert.equal(res.status, 201);
  assert.equal(res.body.music.queue.length, 2);
  assert.equal(res.body.music.currentQueueId, null);
  assert.equal(res.body.music.status, 'idle');
  assert.equal(res.body.music.hostUserId, 'user-1');

  // Queue add after reset must not restart playback or claim host.
  res = await call(base, TOKENS['user-1'], 'POST', `/rooms/${room.id}/music/reset`, {});
  assert.equal(res.status, 200);
  assert.equal(res.body.music.currentQueueId, null);
  assert.equal(res.body.music.hostUserId, null);
  res = await add(TOKENS['user-2'], 'round30d');
  assert.equal(res.status, 201);
  assert.equal(res.body.music.queue.length, 3);
  assert.equal(res.body.music.currentQueueId, null);
  assert.equal(res.body.music.status, 'idle');
  assert.equal(res.body.music.hostUserId, null);
  const addedId = res.body.music.queue[2].id;

  // Play now still starts the chosen song and takes host.
  res = await call(base, TOKENS['user-2'], 'POST', `/rooms/${room.id}/music/request`, { queueId: addedId });
  assert.equal(res.status, 201);
  assert.equal(res.body.music.currentQueueId, addedId);
  assert.equal(res.body.music.status, 'playing');
  assert.equal(res.body.music.hostUserId, 'user-2');
});

// Round30 server packet findings.
const r30ServerSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const r30Raw = {
  exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala', price_inr: 20, claims: ['No palm oil'],
  pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, fiber_g: 3.6,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};
const r30Estimate = {
  food_type: 'packet', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
  claims: ['No palm oil'], needs_pack_weight: true, estimated_calories: 104,
  protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium',
};
const r30Title = 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20';
const r30Nutrition = 'Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g fiber 3.6 g';
const r30Evidence = (snippet, candidate = r30Raw, itemTitle = r30Title) =>
  packetCandidateWithSourceEvidence(
    candidate, [{ title: itemTitle, snippet, link: r30Raw.source_url }], r30Estimate,
  );

test('round30 server nutrition basis proof and grams of protein', () => {
  assert.equal(r30Evidence(`No palm oil. Nutrition per serving: ${r30Nutrition}`), null);
  assert.equal(r30Evidence(`No palm oil. Nutrition per pack: ${r30Nutrition}`), null);
  assert.ok(r30Evidence(`No palm oil. Nutrition per 100 g: ${r30Nutrition}`));
  assert.ok(r30Evidence(`No palm oil. ${r30Nutrition} per 100 g.`));
  const perPack = {
    ...r30Raw, serving_size_g: 56.2, nutrition_per_100g: {},
    nutrition_per_pack: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4 },
  };
  assert.equal(r30Evidence(`No palm oil. Nutrition per 100 g: ${r30Nutrition}`, perPack), null);
  assert.ok(r30Evidence(`No palm oil. Nutrition per pack: ${r30Nutrition}`, perPack));
  // Round31: per serving proof needs the serving grams tied
  // in a source, not only the candidate serving field.
  assert.equal(r30Evidence(`No palm oil. Nutrition per serving: ${r30Nutrition}`, perPack), null);
  assert.ok(r30Evidence(
    `No palm oil. Serving size 56.2 g. Nutrition per serving: ${r30Nutrition}`, perPack,
  ));
  assert.ok(r30Evidence(
    'No palm oil. Per serving: Energy 104 kcal protein 1.3 g carbs 11.8 g fat 5.7 g. '
    + `Per 100 g: ${r30Nutrition}.`,
  ));
  assert.ok(r30Evidence(`No palm oil. ${r30Nutrition}`));
  assert.ok(r30Evidence(
    'No palm oil. Per 100 g: Energy 519 kcal, 6.7 grams of protein, '
    + '59.2 grams of carbs, 28.4 grams of fat, 3.6 grams of fiber',
  ));
});

test('round30 server multipack piece weight price and ranges approx reject', () => {
  for (const [itemTitle, snippet] of [
    ['Kurkure Jowar Puffs Chatpata Masala Pack of 6',
      `No palm oil. 56.2 g each. Rs 20 each. ${r30Nutrition}`],
    ['Kurkure Jowar Puffs Chatpata Masala 6 packs of 56.2 g',
      `No palm oil. Rs 20. ${r30Nutrition}`],
    ['Kurkure Jowar Puffs Chatpata Masala 56.2 g',
      `No palm oil. Combo pack. Rs 20 per piece. ${r30Nutrition}`],
  ]) assert.equal(r30Evidence(snippet, r30Raw, itemTitle), null, itemTitle);
  assert.ok(r30Evidence(
    `No palm oil. Also available in a pack of 6. Single pack 56.2 g, Rs 20. ${r30Nutrition}`,
    r30Raw, 'Kurkure Jowar Puffs Chatpata Masala',
  ));
  for (const snippet of [
    'No palm oil. Energy 519-530 kcal protein 6.7 g carbs 59.2 g fat 28.4 g',
    'No palm oil. Energy 500-519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g',
    'No palm oil. Energy approx 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g',
    'No palm oil. Energy ~519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g',
  ]) assert.equal(r30Evidence(snippet), null, snippet);
  assert.equal(r30Evidence(`No palm oil. ${r30Nutrition}`, r30Raw,
    'Kurkure Jowar Puffs Chatpata Masala approx 56.2 g Rs 20'), null);
  assert.equal(r30Evidence(`No palm oil. ${r30Nutrition}`, r30Raw,
    'Kurkure Jowar Puffs Chatpata Masala 50-56.2 g Rs 20'), null);
  assert.equal(r30Evidence(`No palm oil. Rs 20-25. ${r30Nutrition}`, r30Raw,
    'Kurkure Jowar Puffs Chatpata Masala 56.2 g'), null);
  assert.equal(r30Evidence(`No palm oil. Approx Rs 20. ${r30Nutrition}`, r30Raw,
    'Kurkure Jowar Puffs Chatpata Masala 56.2 g'), null);
});

test('round30 server combined claims commas symmetric', () => {
  for (const [left, right] of [
    ['No palm oil, no preservatives', 'No preservatives + No palm oil'],
    ['No palm oil, preservatives', 'No preservative + No palm oil'],
    ['No palm oil and no preservatives', 'No palm oil + No preservative'],
    ['No artificial flavours, colours or preservatives',
      'No artificial colour + No artificial flavour + No preservatives'],
    ['Sugar free, gluten free', 'Gluten free + Sugar free'],
    ['High protein, low fat', 'Low fat + High protein'],
  ]) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
    assert.equal(canonicalPacketClaim(canonicalPacketClaim(left)), canonicalPacketClaim(left));
  }
  const candidate = claims => cleanPacketSearchCandidate(
    { ...r30Raw, claims }, [{ title: 'blinkit.com' }],
  );
  assert.equal(packetIdentityMatches(
    { ...r30Estimate, claims: ['No palm oil, no preservatives'] },
    candidate(['No palm oil', 'No preservatives']),
  ), true);
  assert.equal(packetIdentityMatches(
    { ...r30Estimate, claims: ['No palm oil', 'No preservatives'] },
    candidate(['No palm oil, no preservatives']),
  ), true);
  assert.equal(packetIdentityMatches(
    { ...r30Estimate, claims: ['No palm oil, no preservatives'] },
    candidate(['No palm oil']),
  ), false);
});

test('round30 server OFF quantity forms gm grams', () => {
  const off = (quantity, patch = {}) => openFoodFactsCandidate({
    brands: 'Acme', product_name: 'Chips', quantity,
    nutriments: {
      'energy-kcal_100g': 500, proteins_100g: 5, carbohydrates_100g: 50, fat_100g: 25,
    },
    url: 'https://world.openfoodfacts.org/product/123', code: '123', ...patch,
  });
  for (const quantity of ['50 gm', '50 gms', '50 grams', '50 gram', '50gm', '50 g']) {
    assert.equal(off(quantity).pack_weight_g, 50, quantity);
  }
  assert.equal(off('', { product_quantity: 50, product_quantity_unit: 'gm' }).pack_weight_g, 50);
  assert.equal(off('500 millilitres').pack_weight_g, 500);
  assert.equal(off('50 gm', { serving_size: '25 grams' }).serving_size_g, 25);
  assert.equal(off('50-60 g'), null);
  assert.equal(off('approx 50 g'), null);
  assert.equal(off('50 gm x 6'), null);
});

test('round30 server mixed half pack grams', () => {
  const candidate = cleanPacketSearchCandidate(r30Raw, [{ title: 'blinkit.com' }]);
  const mixed = quantity => mergeMixedPacketComponentEstimate({
    food_type: 'mixed', food_name: 'Kurkure Jowar Puffs Chatpata Masala and dal',
    brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
    claims: ['No palm oil'], needs_pack_weight: true, estimated_calories: 300,
    protein_g: 10, carbs_g: 40, fat_g: 10, confidence: 'medium',
    ingredients: [
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity,
        estimated_calories: 146, protein_g: 2, carbs_g: 17, fat_g: 8 },
      { name: 'Dal', quantity: '1 bowl', estimated_calories: 154,
        protein_g: 8, carbs_g: 23, fat_g: 2, fiber_g: 4, sugar_g: 2 },
    ],
  }, candidate, 'voice');
  for (const quantity of [
    'half pack (56.2 g)', '1/2 pack (56.2 g)', 'half of a 56.2 g pack',
    'half a 56.2 gm pack', 'half-pack', 'half pack (28.1 g)',
    'half pack, 28.1 grams', '28.1 gm',
  ]) {
    const merged = mixed(quantity);
    assert.ok(merged, quantity);
    assert.equal(merged.ingredients[0].estimated_calories, 146, quantity);
  }
  assert.equal(mixed('2 packs (56.2 g)').ingredients[0].estimated_calories, 583);
  assert.equal(mixed('56.2 g pack, half eaten').ingredients[0].estimated_calories, 146);
});

test('round30 server weekly composite alias coverage', () => {
  const range = { start: '2026-12-07', end: '2026-12-13' };
  const report = log => buildWeeklyReport({
    profile: {}, goals: {},
    logs: [{ date: '2026-12-08', macros: { calories: 300, protein: 5, carbs: 50, fat: 5 }, ...log }],
  }, range);
  const calcium = weekly => weekly.microRows.find(row => row.key === 'calcium_mg');
  const both = report({ name: 'Banana and milk', serving: '2 bananas and 1 glass milk' });
  assert.equal(both.totals.fiber, 5.2);
  assert.equal(both.totals.fiberCoveragePct, 100);
  assert.equal(calcium(both).value, 305.2);
  const partial = report({ name: 'Oats with banana', serving: '1 bowl oats with banana' });
  assert.equal(partial.totals.fiberPartial, true);
  assert.ok(partial.totals.fiberCoveragePct < 100);
  for (const log of [
    { name: 'Banana bread', serving: '100 g banana bread' },
    { name: 'Almond milk', serving: '240 ml almond milk' },
    { name: 'Chia pudding', serving: '100 g chia pudding' },
  ]) {
    const weekly = report(log);
    assert.equal(weekly.totals.fiber, null, log.name);
    assert.equal(weekly.totals.fiberCoveragePct, 0, log.name);
  }
  const ingredients = report({
    name: 'Banana and milk', serving: '1 plate',
    ingredients: [
      { name: 'Banana', quantity: '2 bananas' },
      { name: 'Milk', quantity: '1 glass milk' },
    ],
  });
  assert.equal(ingredients.totals.fiber, 5.2);
  assert.equal(calcium(ingredients).value, 305.2);
  assert.equal(report({ name: 'Chia seeds', serving: '2 tbsp chia seeds' })
    .totals.fiberCoveragePct, 100);
});

test('round30 server SVG relative feImage CSS escaped url import cursor', () => {
  const wrap = inner => `<svg width="10" height="10">${inner}<rect width="10" height="10"/></svg>`;
  for (const bad of [
    wrap('<filter><feImage href="x.png"/></filter>'),
    wrap('<image href="x.png"/>'),
    wrap('<image href="/x.png"/>'),
    wrap('<use href="other.svg#leaf"/>'),
    wrap('<style>.a{fill:\\75rl(x.png)}</style>'),
    wrap('<style>.a{fill:u\\72l(x.png)}</style>'),
    wrap('<style>.a{fill:url(x.png)}</style>'),
    wrap('<style>@\\69mport "x.css";</style>'),
    wrap('<style>@import "x.css";</style>'),
    wrap('<rect style="cursor:url(x.cur),auto" width="10" height="10"/>'),
    wrap('<style>.a{cur\\73or:\\75rl(x.cur),auto}</style>'),
  ]) assert.equal(isSafeSvg(Buffer.from(bad)), false, bad);
  for (const safe of [
    wrap(''),
    wrap('<use href="#leaf"/>'),
    wrap('<rect fill="url(#gradient)" width="10" height="10"/>'),
    wrap('<rect style="cursor:pointer" width="10" height="10"/>'),
    '<svg width="10" height="10"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>',
  ]) assert.equal(isSafeSvg(Buffer.from(safe)), true, safe);
});

test('round30 server Expo secret subtitle strip', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ data: [{ status: 'ok', id: 'ticket-30' }] }) };
  };
  const secret = {
    to: 'ExponentPushToken[abc]', tokenType: 'expo', title: 'Private room',
    subtitle: 'Friend in private room', body: 'private text',
    richContent: { image: 'https://example.com/x.png' },
    channelId: 'oakawol-chat', categoryId: 'oakawol-chat',
    data: { url: '/chat', type: 'secret_steps', secret: true, roomId: 'room-1' },
  };
  await sendPushMessages([secret], { config: { expo: true, fcm: null, apns: null }, fetchImpl });
  assert.equal(sent[0][0].title, 'Check your steps.');
  assert.equal(sent[0][0].subtitle, undefined);
  assert.equal(sent[0][0].richContent, undefined);
  assert.equal(sent[0][0].channelId, 'oakawol-steps');
  assert.doesNotMatch(JSON.stringify(sent[0][0]), /Private|Friend|room-1|example\.com/);
  await sendPushMessages([{
    ...secret, title: 'Room', data: { url: '/chat', roomId: 'room-1' },
  }], { config: { expo: true, fcm: null, apns: null }, fetchImpl });
  assert.equal(sent[1][0].subtitle, 'Friend in private room');
});

test('round30 server diary inline photo spaces', () => {
  for (const photo of [
    'data:image/png;base64,AAAA', ' data:image/png;base64,AAAA',
    'data: image/png;base64,AAAA', 'data:image/png; base64,AAAA',
    'data:image/png ;base64 ,AAAA', 'data:image/png;base64 ,AAAA',
    '\tdata:image/png;\nbase64,AAAA',
  ]) assert.equal(containsInlinePhoto({ logs: [{ photo }] }), true, JSON.stringify(photo));
  assert.equal(containsInlinePhoto({ logs: [{ photo: 'photo-123' }] }), false);
});

test('round30 server Google route removed Exa then OFF only', () => {
  assert.doesNotMatch(r30ServerSource,
    /googleProgrammablePacketSearch|GOOGLE_SEARCH_API_KEY|GOOGLE_SEARCH_CX|google_programmable|customsearch/);
  const exaAt = r30ServerSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = r30ServerSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  assert.deepEqual(packetSearchHealth({
    pollinationsKey: 'k', exaKey: 'k', googleSearchKey: 'k', googleSearchCx: 'cx',
    pollinationsModel: 'openai/gpt-6-luna',
  }).sources, ['exa_search', 'open_food_facts']);
  const voice = voicePacketSearchHealth(
    ['exa_search', 'google_programmable_search', 'open_food_facts'],
  );
  assert.deepEqual(voice.voiceLoggingSearchSources, ['exa_search', 'open_food_facts']);
  assert.equal(voice.googleProgrammableSearchConfigured, false);
});

test('round30 server Luna first search once unknown unknown logo same', () => {
  assert.match(r30ServerSource, /packetSearchOnce: null/);
  assert.match(r30ServerSource, /context\.packetSearchOnce = \{ promise \}/);
  const extraction = r30ServerSource.slice(r30ServerSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  assert.match(fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8'),
    /Omit unknown nutrients/);
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(sha(icon),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
});
