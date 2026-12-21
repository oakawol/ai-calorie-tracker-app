import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate,
  normalizePacketText,
  packetIdentityMatches,
  pickOpenFoodFactsCandidate,
} from './packet-search.mjs';
import { buildWeeklyReport, makeReportPdf, unsubscribeToken } from './report.mjs';
import { packetSearchHealth } from './server-round20.mjs';
import { healthModelChains } from './server-round21.mjs';
import { identityRescueKey } from './server-round23.mjs';
import {
  foodAliasSpans,
  istChatDay,
  pdfNameFit,
  provenEstimateGrams,
  unsubscribeTokenState,
  userStatedGrams,
  voicePackCountFromTranscript,
} from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
const reportSource = fs.readFileSync(path.join(here, 'report.mjs'), 'utf8');

test('zero pack values drop instead of erasing known nutrition', () => {
  const candidate = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Kurkure',
    product_name: 'Jowar Puffs',
    variant: 'Chatpata Masala',
    price_inr: 0,
    pack_weight_g: 60,
    serving_size_g: 60,
    nutrition_per_100g: {
      calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20,
      fiber_g: 5, sugar_g: 2, sodium_mg: 400, saturated_fat_g: 6,
    },
    nutrition_per_pack: {
      calories_kcal: 300, protein_g: 6, carbs_g: 36, fat_g: 12,
      fiber_g: 0, sugar_g: 0, sodium_mg: 0, saturated_fat_g: 0,
    },
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/prn/example',
    confidence: 'high',
  });
  assert.ok(candidate);
  assert.equal(candidate.price_inr, undefined);
  // Zero per pack placeholders drop, known per 100g values stay.
  assert.equal(candidate.nutrition_per_pack.fiber_g, undefined);
  assert.equal(candidate.nutrition_per_pack.sodium_mg, undefined);
  assert.equal(candidate.nutrition_per_100g.fiber_g, 5);
  assert.equal(candidate.nutrition_per_100g.sodium_mg, 400);
  // An all zero core is a placeholder, never an exact packet.
  assert.equal(cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Kurkure',
    product_name: 'Jowar Puffs',
    pack_weight_g: 60,
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/prn/example',
    confidence: 'high',
  }), null);
  // Estimate zero pack fields drop in validation too.
  assert.match(serverSource, /const zeroIsMissing = new Set\(\[\s+'price_inr', 'printed_per_serve_calories', 'label_serving_grams',\s+'serving_grams', 'pack_weight_grams',\s+\]\);/);
});

test('model claimed weight never raises its own caps without proof', () => {
  const claimed = {
    food_type: 'packet',
    pack_weight_grams: 5000,
    serving_grams: 5000,
    needs_pack_weight: true,
    confidence: 'high',
  };
  assert.equal(provenEstimateGrams(claimed, { kind: 'photo' }), 0);
  // Incomplete front pack, missing optional nutrients, no proof.
  assert.equal(provenEstimateGrams({ ...claimed, needs_pack_weight: false }, { kind: 'photo' }), 0);
  // Printed back label proof scales.
  assert.equal(provenEstimateGrams(
    { ...claimed, food_type: 'back_label', pack_weight_grams: 56 },
    { kind: 'photo' },
  ), 56);
  // Complete front pack proof scales.
  assert.equal(provenEstimateGrams({
    food_type: 'packet',
    pack_weight_grams: 56,
    needs_pack_weight: false,
    confidence: 'high',
    fiber_g: 2, sugar_g: 1, sodium_mg: 300, saturated_fat_g: 3, trans_fat_g: 0, added_sugar_g: 1,
  }, { kind: 'photo' }), 56);
  // Searched proof comes from the server, never model JSON.
  assert.equal(provenEstimateGrams(claimed, { kind: 'photo', searchedProof: true }), 5000);
  assert.equal(provenEstimateGrams({ ...claimed, searchedProof: true }, { kind: 'photo' }), 0);
  // User stated grams prove the matching quantity and pack multiple.
  assert.deepEqual(userStatedGrams('maine 100 gram khaya aur 1 kg laya'), [100, 1000]);
  assert.equal(provenEstimateGrams(
    { food_type: 'home_meal', serving_grams: 200 },
    { kind: 'voice', userText: 'maine 100 gram khaya' },
  ), 200);
  assert.equal(provenEstimateGrams(
    { food_type: 'home_meal', serving_grams: 5000 },
    { kind: 'voice', userText: 'maine 100 gram khaya' },
  ), 0);
  // Ingredient caps use proven grams and user quantity only.
  assert.match(serverSource, /gramsProvenByUser\(claimedGrams, options\.statedGrams \|\| \[\]\)/);
  assert.match(serverSource, /estimateCapsForGrams\(Math\.max\(provenGrams, 0\)\)/);
});

test('packet identity checks printed claims with punctuation folded', () => {
  assert.equal(normalizePacketText("Haldiram's"), normalizePacketText('Haldirams'));
  const estimate = {
    brand: "Haldiram's",
    food_name: "Haldiram's Aloo Bhujia",
    product_variant: 'Classic',
    claims: ['No palm oil'],
    price_inr: 10,
    pack_weight_grams: 42,
  };
  const withClaim = {
    brand: 'Haldirams',
    product_name: 'Aloo Bhujia',
    variant: 'Classic',
    claims: ['No Palm-Oil!'],
    price_inr: 10,
    pack_weight_g: 42,
  };
  const withoutClaim = { ...withClaim, claims: [] };
  assert.equal(packetIdentityMatches(estimate, withClaim), true);
  assert.equal(packetIdentityMatches(estimate, withoutClaim), false);
  // Rescue dedupe key: punctuation same, claim variant different.
  assert.equal(
    identityRescueKey(estimate),
    identityRescueKey({ ...estimate, brand: 'Haldirams', claims: ['No Palm-Oil!'] }),
  );
  assert.notEqual(identityRescueKey(estimate), identityRescueKey({ ...estimate, claims: [] }));
});

test('a failed Luna extraction never writes a negative cache', () => {
  assert.match(serverSource, /return \{ candidate: null, providerError: failed \};/);
  assert.doesNotMatch(serverSource, /providerError: failed && !answered/);
  assert.match(serverSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\);/);
});

test('open food facts near weights are one pack, far weights conflict', () => {
  const base = {
    brand: 'Acme',
    product_name: 'Roasted Makhana',
    variant: 'Peri Peri',
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20 },
  };
  const near = pickOpenFoodFactsCandidate([
    { ...base, pack_weight_g: 56 },
    { ...base, pack_weight_g: 56.2 },
  ]);
  assert.equal(near.conflict, false);
  assert.equal(near.candidate.pack_weight_g, 56.2);
  const far = pickOpenFoodFactsCandidate([
    { ...base, pack_weight_g: 56 },
    { ...base, pack_weight_g: 120 },
  ]);
  assert.equal(far.conflict, true);
  assert.equal(far.candidate, null);
  // The conflict is terminal for this search: the second
  // endpoint never overrides it, and ambiguous listings
  // never write a negative cache entry.
  assert.match(serverSource, /if \(picked\.conflict\) return \{ candidate: null, providerError: true \};/);
});

test('voice pack count comes from the transcript only', () => {
  assert.equal(voicePackCountFromTranscript('ek pack khaya'), 1);
  assert.equal(voicePackCountFromTranscript('do packet khaye'), 2);
  assert.equal(voicePackCountFromTranscript('2 bottles pi'), 2);
  assert.equal(voicePackCountFromTranscript('aadha pack khaya'), 0.5);
  assert.equal(voicePackCountFromTranscript('chips khaya'), 1);
  assert.match(serverSource, /const amount = voicePackAmountFromTranscript\(transcript, enriched\.pack_weight_grams, enriched\.label_serving_grams\);/);
  assert.doesNotMatch(serverSource, /function voicePackCount\(transcript, estimate\)/);
});

test('multiword food aliases consume their words once', () => {
  const aliases = {
    chole: ['chana'],
    dal: ['dal', 'chana dal'],
    roti: ['roti', 'double roti'],
    paneer: ['paneer', 'cottage cheese'],
  };
  const spans = foodAliasSpans(['chana', 'dal', 'aur', 'double', 'roti'], aliases);
  assert.deepEqual(spans, [
    { food: 'dal', start: 0, length: 2 },
    { food: 'roti', start: 3, length: 2 },
  ]);
  assert.deepEqual(foodAliasSpans(['cottage', 'cheese'], aliases), [
    { food: 'paneer', start: 0, length: 2 },
  ]);
  assert.match(serverSource, /foodAliasSpans\(voiceWords\(text\), FOOD_ALIASES\)/);
  assert.match(serverSource, /const spans = foodAliasSpans\(list, FOOD_ALIASES\);/);
});

test('voice branded gate sees price claims weight and packet type', () => {
  assert.match(serverSource, /const branded = isBrandedPacketEstimate\(estimate\);/);
  assert.match(packetSource, /price_inr/);
  assert.match(packetSource, /food_type === 'packet'/);
});

test('existing streaming upload retries drain the body first', () => {
  const drains = serverSource.match(/drainExistingUpload\(req, res, user\.id, ROOM_[A-Z_]+\) === 'busy'/g) || [];
  assert.equal(drains.length, 4);
  assert.match(serverSource, /async function drainExistingUpload\(req, res, userId, maxBytes\) \{/);
  assert.match(serverSource, /await drainRequest\(req, \{ maxBytes \}\);/);
});

test('logout expiry and sweep delete push tokens with no session', () => {
  assert.match(serverSource, /function deletePushTokensIfNoSession\(userId\) \{/);
  assert.match(serverSource, /DELETE FROM expo_push_receipts WHERE token IN \(SELECT token FROM push_tokens WHERE user_id = \?\)/);
  const logout = serverSource.slice(serverSource.indexOf("url.pathname === '/auth/logout'"));
  assert.match(logout.slice(0, 700), /deletePushTokensIfNoSession\(user\.id\);/);
  assert.match(serverSource, /DELETE FROM push_tokens WHERE NOT EXISTS \(\s+SELECT 1 FROM sessions WHERE sessions\.user_id = push_tokens\.user_id AND sessions\.expires_at >= \?/);
});

test('weekly unsubscribe is idempotent and future weights stay out', () => {
  assert.equal(unsubscribeTokenState({ tokenVersion: 3, currentVersion: 3, weeklyEnabled: true }), 'current');
  assert.equal(unsubscribeTokenState({ tokenVersion: 3, currentVersion: 4, weeklyEnabled: false }), 'already_off');
  assert.equal(unsubscribeTokenState({ tokenVersion: 3, currentVersion: 5, weeklyEnabled: true }), null);
  assert.equal(unsubscribeTokenState({ tokenVersion: 3, currentVersion: 3, weeklyEnabled: false }), 'already_off');
  assert.match(serverSource, /const tokenState = match \? unsubscribeTokenState\(\{/);
  assert.match(serverSource, /if \(tokenState !== 'already_off'\) \{/);

  const report = buildWeeklyReport({
    profile: { displayName: 'Aviral', weight: 70, targetWeight: 75 },
    goals: { calories: 2000, protein: 100 },
    logs: [],
    weights: [
      { date: '2026-12-10', weight: 70 },
      { date: '2026-12-19', weight: 69.5 },
      { date: '2027-01-05', weight: 60 },
    ],
  }, { start: '2026-12-14', end: '2026-12-20' });
  assert.equal(report.latestWeight, 69.5);
  assert.ok(report.allWeights.every(row => row.date <= '2026-12-20'));
  // Gain goal above every weigh in stays inside the chart scale.
  assert.match(reportSource, /Math\.max\(\.\.\.values, report\.goalWeight \|\| -Infinity\) \+ 0\.6/);
  const pdf = makeReportPdf(report).toString('latin1');
  assert.ok(pdf.includes('goal 75'));
  assert.ok(pdf.includes('/Logo Do'));
});

test('pdf name fits the header and falls back when unprintable', () => {
  const long = pdfNameFit('A'.repeat(80));
  assert.ok(long.size >= 11);
  assert.ok(long.text.endsWith('...'));
  assert.ok(long.text.length * long.size * 0.56 <= 174);
  assert.deepEqual(pdfNameFit('अविरल'), { text: 'Friend', size: 17 });
  assert.equal(pdfNameFit('Aviral').text, 'Aviral');
  const report = buildWeeklyReport({
    profile: { displayName: 'अविरल', weight: 70 },
    goals: { calories: 2000, protein: 100 },
    logs: [],
    weights: [],
  }, { start: '2026-12-14', end: '2026-12-20' });
  assert.ok(makeReportPdf(report).toString('latin1').includes('(Friend)'));
});

test('health chains list the real attempts in order', () => {
  const models = {
    pollinationsModel: 'luna',
    aiGatewayModel: 'qwen',
    geminiModel: 'gemini-main',
    geminiFallbackModel: 'gemini-fallback',
    extractionGeminiModels: ['gemini-main', 'gemini-fallback', 'gemini-2.5-flash-lite'],
    cohereVisionModel: 'command-vision',
    cloudflareChatModel: 'gemma',
    foodImageModel: 'flux',
    geminiLiveModel: 'live',
    geminiLiveFallbackModel: 'live-fallback',
    geminiTranscribeLiveModel: 'transcribe-live',
    geminiTranscribeModel: 'transcribe',
  };
  const all = healthModelChains({
    ...models,
    pollinationsKey: 'k',
    aiGatewayKey: 'k',
    geminiKey: 'k',
    cohereKey: 'k',
    cloudflareConfigured: true,
  });
  assert.deepEqual(all.scannerExtractionChain, ['luna', 'qwen', 'gemini-main', 'gemini-fallback', 'gemini-2.5-flash-lite']);
  assert.deepEqual(all.typedLoggingChain, ['luna', 'qwen', 'gemini-main', 'gemini-fallback', 'luna']);
  assert.deepEqual(all.voiceLoggingParserChain, all.typedLoggingChain);
  assert.deepEqual(all.chatChain, ['gemini-main', 'gemma', 'gemma']);
  const packet = packetSearchHealth({
    pollinationsKey: 'k',
    aiGatewayKey: 'k',
    geminiKey: 'k',
    exaKey: 'k',
    pollinationsModel: 'luna',
    aiGatewayModel: 'qwen',
    geminiModel: 'gemini-main',
    extractionGeminiModels: models.extractionGeminiModels,
  });
  assert.deepEqual(packet.models, all.scannerExtractionChain);
  assert.equal((serverSource.match(/extractionGeminiModels: \[GEMINI_MODEL, GEMINI_FALLBACK_MODEL, 'gemini-2\.5-flash-lite'\]/g) || []).length, 2);
  assert.match(serverSource, /geminiFallbackModel: GEMINI_FALLBACK_MODEL,/);
});

test('a chat deleted while queued runs no memory action and saves no reply', () => {
  assert.match(serverSource, /const conversationDeleted = \(\) => Boolean\(existingConversation/);
  assert.match(serverSource, /if \(conversationDeleted\(\)\) return \{ status: 404, body: deletedChatBody \};/);
  const checks = serverSource.match(/if \(conversationDeleted\(\)\) throw new ScannerError\(404/g) || [];
  assert.equal(checks.length, 3);
  const postReply = serverSource.indexOf('model = provider ===');
  const checkAfter = serverSource.indexOf('conversationDeleted()', postReply);
  const performAfter = serverSource.indexOf('performCoachMemoryCommand(user.id, memoryCommand)', postReply);
  assert.ok(checkAfter > postReply && checkAfter < performAfter);
});

test('scanner gate, chat day and wording stay honest', () => {
  assert.equal(istChatDay(new Date('2026-12-20T18:29:59Z')), '2026-12-20');
  assert.equal(istChatDay(new Date('2026-12-20T18:30:00Z')), '2026-12-21');
  assert.match(serverSource, /return istChatDay\(new Date\(\)\);/);
  assert.match(serverSource, /mode === 'voice'\s*\n?\s*\? Boolean\(GEMINI_API_KEY \|\| AI_GATEWAY_API_KEY \|\| POLLINATIONS_API_KEY\)/);
  assert.match(serverSource, /scannerGate\(req, res, user, ip, true, url\.pathname === '\/scanner\/voice' \? 'voice' : 'photo'\)/);
  assert.match(serverSource, /if \(hasAudio && !GEMINI_API_KEY\) \{/);
  assert.doesNotMatch(serverSource, /error: '[^']*Oracle/);
  assert.doesNotMatch(serverSource, /error: "[^"]*Oracle/);
});

test('logo stays the same and shared search retry stays deduped', () => {
  const emailTemplate = fs.readFileSync(path.join(here, 'email-template.mjs'), 'utf8');
  assert.match(emailTemplate, /export const EMAIL_LOGO_URL = 'https:\/\/oakawol\.online\/email-logo\.png';/);
  assert.match(reportSource, /\/Logo Do/);
  assert.match(serverSource, /let sharedRetryUsed = false;/);
  assert.match(serverSource, /const deduped = dedupeInFlight\(packetSearchInFlight, cacheKey, runSearch\);/);
  assert.match(serverSource, /if \(!deduped\.shared \|\| sharedRetryUsed \|\| scannerDeadline\(\)\?\.expired\(\)\) throw error;/);
});

const TOKENS = ['round24-fixes-token-one', 'round24-fixes-token-two'];
const AUTH_SECRET = 'round24-fixes-test-secret-long-enough-value';

async function startServer(t, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round24-fixes-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  TOKENS.forEach((token, index) => {
    const id = `user-${index + 1}`;
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .run(id, `round24-fixes-${index + 1}@example.com`, Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(crypto.createHash('sha256').update(token).digest('hex'), id, Date.now() + 86400000, Date.now());
  });
  // Second session for user 2, so logout there keeps push tokens.
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(crypto.createHash('sha256').update('round24-fixes-token-two-b').digest('hex'), 'user-2', Date.now() + 86400000, Date.now());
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
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      EXA_API_KEY: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
      ...env,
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
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { base, dbPath, port };
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

test('round24 logout unsubscribe drain over http', async t => {
  const { base, dbPath, port } = await startServer(t);
  const headers = TOKENS.map(token => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }));

  // Weekly unsubscribe: same link twice is already off, not invalid.
  const token = unsubscribeToken(AUTH_SECRET, 'user-1', 0);
  const first = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, { method: 'POST' });
  assert.equal(first.status, 200);
  const second = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, { method: 'POST' });
  assert.equal(second.status, 200);
  assert.match(await second.text(), /Weekly report emails off/);
  const pageAfter = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`);
  assert.equal(pageAfter.status, 200);
  // Turning back on in Profile makes the old link stale.
  const pref = await fetch(`${base}/reports/weekly/preference`, {
    method: 'PUT',
    headers: headers[0],
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(pref.status, 200);
  const stale = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, { method: 'POST' });
  assert.equal(stale.status, 400);

  // Existing image upload retry drains a slow body, then answers.
  const created = await (await fetch(`${base}/rooms`, {
    method: 'POST', headers: headers[0],
    body: JSON.stringify({ name: 'Round24', displayName: 'One' }),
  })).json();
  const room = created.room;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>';
  const uploadUrl = `${base}/rooms/${room.id}/messages/image?name=pic.svg&clientMessageId=round24-fixes-client-1`;
  const firstUpload = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'image/svg+xml', Authorization: `Bearer ${TOKENS[0]}` },
    body: svg,
  });
  assert.ok([200, 201].includes(firstUpload.status), `upload status ${firstUpload.status}`);
  await firstUpload.json();
  const drained = await new Promise((resolve, reject) => {
    let respondedEarly = false;
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: `/rooms/${room.id}/messages/image?name=pic.svg&clientMessageId=round24-fixes-client-1`,
      method: 'POST',
      headers: {
        'Content-Type': 'image/svg+xml',
        Authorization: `Bearer ${TOKENS[0]}`,
        'Content-Length': String(Buffer.byteLength(svg) * 2),
      },
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, data, respondedEarly }));
    });
    req.on('error', reject);
    req.write(svg);
    setTimeout(() => {
      respondedEarly = Boolean(req.res);
      req.end(svg);
    }, 400);
  });
  assert.equal(drained.respondedEarly, false);
  assert.equal(drained.status, 200);
  assert.ok(JSON.parse(drained.data).message?.id);

  // Logout with no other session deletes push tokens and receipts.
  // Logout with another session left keeps them.
  const db = new DatabaseSync(dbPath);
  const insertToken = db.prepare(
    'INSERT INTO push_tokens (user_id, token, platform, updated_at) VALUES (?, ?, ?, ?)',
  );
  insertToken.run('user-1', 'ExponentPushToken[round24-one]', 'ios', Date.now());
  insertToken.run('user-2', 'ExponentPushToken[round24-two]', 'ios', Date.now());
  db.prepare('INSERT INTO expo_push_receipts (ticket_id, token, created_at) VALUES (?, ?, ?)')
    .run('ticket-round24', 'ExponentPushToken[round24-one]', Date.now());
  db.close();
  const logoutOne = await fetch(`${base}/auth/logout`, { method: 'POST', headers: headers[0] });
  assert.equal(logoutOne.status, 200);
  const logoutTwo = await fetch(`${base}/auth/logout`, { method: 'POST', headers: headers[1] });
  assert.equal(logoutTwo.status, 200);
  const check = new DatabaseSync(dbPath, { readOnly: true });
  const remaining = check.prepare('SELECT user_id FROM push_tokens ORDER BY user_id').all();
  assert.deepEqual(remaining.map(row => row.user_id), ['user-2']);
  assert.equal(check.prepare('SELECT COUNT(*) AS count FROM expo_push_receipts').get().count, 0);
  check.close();
});

test('round24 cohere only setup never passes the voice gate', async t => {
  const { base } = await startServer(t, { COHERE_API_KEY: 'round24-cohere-key' });
  const voice = await fetch(`${base}/scanner/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKENS[0]}` },
    body: JSON.stringify({ transcript: 'do roti khayi' }),
  });
  assert.equal(voice.status, 503);
  assert.equal((await voice.json()).code, 'scanner_not_configured');
});
