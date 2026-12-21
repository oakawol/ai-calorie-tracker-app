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
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKEN = 'round45-token-one';

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round45-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
    .run('user-1', 'user-1@example.com', now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha(TOKEN), 'user-1', now + 86400000, now);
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
      AUTH_SECRET: 'round45-test-secret-long-enough-value',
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
      if (res.ok) return { base, dbPath };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function call(base, method, route, body) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('round45 forwarded album photo carries no album fields live or stored', async t => {
  const { base, dbPath } = await startServer(t);
  const source = await call(base, 'POST', '/rooms', { name: 'Source room', displayName: 'One' });
  assert.equal(source.status, 201);
  const target = await call(base, 'POST', '/rooms', { name: 'Target room', displayName: 'One' });
  assert.equal(target.status, 201);

  const db = new DatabaseSync(dbPath);
  db.prepare(`INSERT INTO room_messages
    (id, room_id, user_id, sender_name, kind, text, created_at, album_id, album_index, album_count)
    VALUES (?, ?, 'user-1', 'One', 'text', 'album caption', ?, 'album-45', 1, 3)`)
    .run('album-photo-45', source.body.room.id, Date.now());
  db.close();

  const forwarded = await call(
    base,
    'POST',
    `/rooms/${source.body.room.id}/messages/album-photo-45/forward`,
    { targetRoomId: target.body.room.id, clientMessageId: 'round45-forward-1' },
  );
  assert.equal(forwarded.status, 201);
  assert.equal(forwarded.body.message.forwarded, true);
  assert.equal('albumId' in forwarded.body.message, false);
  assert.equal('albumIndex' in forwarded.body.message, false);
  assert.equal('albumCount' in forwarded.body.message, false);
  assert.equal('albumCanonicalId' in forwarded.body.message, false);
  assert.equal('albumCaption' in forwarded.body.message, false);

  const check = new DatabaseSync(dbPath, { readOnly: true });
  const row = check.prepare('SELECT album_id, album_index, album_count FROM room_messages WHERE id = ?')
    .get(forwarded.body.message.id);
  check.close();
  assert.deepEqual({ ...row }, { album_id: null, album_index: null, album_count: null });
});

test('round45 packet bare amount forms scale the searched pack', async () => {
  const { voicePackAmountFromTranscript } = await import('./server-round24.mjs');
  const cases = [
    ['Kurkure aadha khaya', 0.5],
    ['Kurkure half khaya', 0.5],
    ['Kurkure 50% khaya', 0.5],
    ['Kurkure pachas percent khaya', 0.5],
    ['Kurkure 1/2 khaya', 0.5],
    ['Kurkure ⅔ khaya', 2 / 3],
    ['Kurkure two thirds khaya', 2 / 3],
    ['Kurkure dedh khaya', 1.5],
    ['Kurkure khaya aadha', 0.5],
    ['ate half Kurkure', 0.5],
    ['mera hissa aadha tha khaya Kurkure', 0.5],
    ['Kurkure a serving khaya', 0.5],
    ['Kurkure serving ka aadha khaya', 0.25],
    ['Kurkure ½ serving khaya', 0.25],
    ['Kurkure 50% serving khaya', 0.25],
    ['Kurkure 2 1/2 servings khaye', 1.25],
    ['Kurkure a pack khaya', 1],
    ['Kurkure ⅔ pack khaya', 2 / 3],
    ['Kurkure pack ka ⅔ khaya', 2 / 3],
  ];
  for (const [text, scale] of cases) {
    const amount = voicePackAmountFromTranscript(text, 56.2, 28.1);
    assert.ok(Math.abs(amount.scale - scale) < 0.001, `${text} ${JSON.stringify(amount)}`);
  }
  assert.equal(voicePackAmountFromTranscript('Kurkure 50% less fat khaya', 56.2, 28.1).scale, 1);
  assert.equal(voicePackAmountFromTranscript('Kurkure khaya', 56.2, 28.1).scale, 1);
});

test('round45 packet mixed bare quantities and off waiver size proof', async () => {
  const {
    cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
    mergePacketSearchEstimate, packetIdentityMatches,
  } = await import('./packet-search.mjs');
  const rawCandidate = (overrides = {}) => ({
    exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
    variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
      fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
      saturated_fat_g: 6.2, trans_fat_g: 0.4, added_sugar_g: 1.8,
    },
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
      saturated_fat_g: 3.5, trans_fat_g: 0.2, added_sugar_g: 1,
    },
    source_name: 'Blinkit',
    source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
    ...overrides,
  });
  const candidate = cleanPacketSearchCandidate(rawCandidate());
  assert.ok(candidate);
  const mixed = quantity => ({
    food_type: 'mixed', food_name: 'Kurkure Masala Munch and dal',
    brand: 'Kurkure', product_variant: 'Masala Munch', price_inr: 20,
    claims: [], serving_description: 'Kurkure and dal',
    estimated_calories: 400, protein_g: 10, carbs_g: 50, fat_g: 20,
    ingredients: [
      {
        name: 'Kurkure Masala Munch', quantity, source: 'label unknown',
        estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      },
      {
        name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
        estimated_calories: 108, protein_g: 6.2, carbs_g: 16.7, fat_g: 4,
        fiber_g: 3, sugar_g: 1.1,
      },
    ],
    confidence: 'medium',
  });
  const quantities = [
    ['aadha', 146], ['half', 146], ['50%', 146], ['pachas percent', 146],
    ['1/2', 146], ['⅔', 195], ['two thirds', 195], ['dedh', 438],
    ['chauthai', 73], ['aadha khaya', 146], ['half eaten', 146],
    ['a serving', 146], ['a pack', 292], ['serving ka aadha', 73],
    ['⅔ pack', 195], ['2⅔ packs', 779], ['½ serving', 73],
    ['50% serving', 73], ['2 1/2 servings', 365],
  ];
  for (const [quantity, calories] of quantities) {
    const merged = mergeMixedPacketComponentEstimate(mixed(quantity), candidate, 'voice');
    assert.equal(merged?.ingredients?.[0]?.estimated_calories, calories, quantity);
  }
  const estimate = (overrides = {}) => ({
    food_type: 'packet', food_name: 'Kurkure Masala Munch', brand: 'Kurkure',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    serving_description: '1 pack', estimated_calories: 292,
    protein_g: 3.8, carbs_g: 33.3, fat_g: 16, confidence: 'high',
    ...overrides,
  });
  const off = cleanPacketSearchCandidate(rawCandidate({
    price_inr: undefined,
    source_name: 'Open Food Facts',
    source_url: 'https://world.openfoodfacts.org/product/1',
  }));
  assert.ok(off);
  assert.equal(off.source_kind, 'open_food_facts');
  assert.equal(off.price_inr, undefined);
  assert.equal(packetIdentityMatches(estimate(), off), false);
  assert.equal(mergePacketSearchEstimate(estimate(), off, 'photo'), null);
  assert.equal(packetIdentityMatches(estimate({ pack_weight_grams: 56.2 }), off), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 146, label_serving_grams: 28.1 }), off,
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 104, label_serving_grams: 20 }), off,
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 146 }), off,
  ), false);
  assert.equal(packetIdentityMatches(estimate(), candidate), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 300, label_serving_grams: 28.1 }), candidate,
  ), false);
});

test('round45 packet printed basis proof fills only on the proven scale', async () => {
  const { cleanPacketSearchCandidate, mergePacketSearchEstimate } = await import('./packet-search.mjs');
  const candidate = cleanPacketSearchCandidate({
    exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
    variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
      fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
      saturated_fat_g: 6.2, trans_fat_g: 0.4, added_sugar_g: 1.8,
    },
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
      saturated_fat_g: 3.5, trans_fat_g: 0.2, added_sugar_g: 1,
    },
    source_name: 'Blinkit',
    source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  });
  assert.ok(candidate);
  const perHundred = mergePacketSearchEstimate({
    food_type: 'back_label', food_name: 'Kurkure Masala Munch', brand: 'Kurkure',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    serving_description: '100 g', serving_grams: 100, label_serving_grams: 20,
    estimated_calories: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    source_badges: ['back_label'], confidence: 'high',
  }, candidate, 'label');
  assert.equal(perHundred.estimated_calories, 519);
  assert.equal(perHundred.fiber_g, 3.6);
  assert.equal(perHundred.serving_grams, 100);
  const noServing = { ...candidate };
  delete noServing.serving_size_g;
  const derived = mergePacketSearchEstimate({
    food_type: 'back_label', food_name: 'Kurkure Masala Munch', brand: 'Kurkure',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    serving_description: '1 pack', estimated_calories: 146,
    protein_g: 1.9, carbs_g: 16.7, fat_g: 8,
    source_badges: ['back_label'], confidence: 'high',
  }, noServing, 'photo');
  assert.equal(derived.estimated_calories, 146);
  assert.equal(derived.fiber_g, 1);
  assert.equal(derived.serving_grams, 28.1);
});
