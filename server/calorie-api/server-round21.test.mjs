import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EMAIL_LOGO_URL } from './email-template.mjs';
import { isSafeSvg } from './room-media-formats.mjs';
import { isStaleTempName, sweepStaleTempFiles } from './server-round9.mjs';
import {
  ScannerPrioritySemaphore, UNSUBSCRIBE_PAGE_HEADERS, healthModelChains,
  identityRescueAllowed, keepBestUnknownEstimate, photoExactPackProof,
  scannerEstimateOutcome, visibleBadgeRecipientIds,
} from './server-round21.mjs';
import { unsubscribeToken } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const UUID = '123e4567-e89b-12d3-a456-426614174000';

test('stale sweep matches metadata strip and sprite temps, never real files', () => {
  const stale = [
    `photo.jpg.strip-4242-abcdef012345`,
    `photo.jpg.strip-4242-abcdef012345.jpg`,
    `.${UUID}.input`,
    `.${UUID}.webp`,
    `abc123.webp.${UUID}.tmp`,
  ];
  for (const name of stale) assert.equal(isStaleTempName(name), true, name);
  const real = ['photo.jpg', 'abc123.webp', 'abc123.png', 'strip-photo.jpg', `${UUID}.webp`];
  for (const name of real) assert.equal(isStaleTempName(name), false, name);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round21-sweep-'));
  try {
    const old = new Date(Date.now() - 48 * 3600000);
    for (const name of [...stale, 'keep.webp']) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, 'x');
      fs.utimesSync(file, old, old);
    }
    const fresh = path.join(dir, `.${UUID}.input`);
    fs.utimesSync(fresh, new Date(), new Date());
    assert.equal(sweepStaleTempFiles(dir, { pid: 4242 }), stale.length - 1);
    assert.equal(fs.existsSync(path.join(dir, 'keep.webp')), true);
    assert.equal(fs.existsSync(fresh), true, 'fresh temp of a live job stays');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Sprite folder is swept at boot and hourly like the other dirs.
  assert.match(serverSource, /sweepStaleTempFiles\(FOOD_SPRITE_DIR\)/);
  assert.match(serverSource, /setInterval\(\(\) => \{ try \{ sweepStaleTempFiles\(FOOD_SPRITE_DIR\)/);
});

test('unsubscribe headers block referrer sniffing framing and stray loads', () => {
  assert.equal(UNSUBSCRIBE_PAGE_HEADERS['Referrer-Policy'], 'no-referrer');
  assert.equal(UNSUBSCRIBE_PAGE_HEADERS['X-Content-Type-Options'], 'nosniff');
  assert.equal(UNSUBSCRIBE_PAGE_HEADERS['Cache-Control'], 'no-store');
  const csp = UNSUBSCRIBE_PAGE_HEADERS['Content-Security-Policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /img-src https:/);
  assert.match(csp, /style-src 'unsafe-inline'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /script-src|unsafe-eval/);
  // Same logo asset as the email, and every unsubscribe response
  // (200 form, 200 already off, 200 done, 400, 429) carries the
  // headers.
  assert.equal(EMAIL_LOGO_URL, 'https://oakawol.online/email-logo.png');
  assert.equal((serverSource.match(/UNSUBSCRIBE_PAGE_HEADERS/g) || []).length, 6);
});

test('svg SMIL targets and values are entity decoded before deciding', () => {
  const unsafe = [
    '<svg><a><animate attributeName="&#104;ref" values="#x"/></a></svg>',
    '<svg><a><animate attributeName="&#x68;ref" values="#x"/></a></svg>',
    '<svg><s:set attributeName="xlink:&#104;ref" to="https://evil.example/x"/></svg>',
    '<svg><animate attributeName="on&#99;lick" values="alert(1)"/></svg>',
    '<svg><animate attributeName="style" values="fill:red"/></svg>',
    '<svg><animateTransform attributeName="formaction" values="x"/></svg>',
    '<svg><a><animate attributeName="href" values="&#106;avascript:alert(1)"/></a></svg>',
    '<svg><a><set attributeName="fill" to="https://evil.example/x"/></a></svg>',
    '<svg><animate attributeName="fill" values="red;javascript:alert(1)"/></svg>',
  ];
  for (const svg of unsafe) assert.equal(isSafeSvg(Buffer.from(svg)), false, svg);
  const safe = [
    '<svg><rect width="5" height="5"><animate attributeName="opacity" values="0;1" dur="1s"/></rect></svg>',
    '<svg><circle r="4"><animate attributeName="fill" values="red;blue" dur="1s"/></circle></svg>',
    '<svg><use href="#leaf"><animateTransform attributeName="transform" type="rotate" values="0;90"/></use></svg>',
  ];
  for (const svg of safe) assert.equal(isSafeSvg(Buffer.from(svg)), true, svg);
});

const MODELS = {
  pollinationsModel: 'luna', aiGatewayModel: 'qwen', geminiModel: 'gemini',
  cohereVisionModel: 'command', cloudflareChatModel: 'gemma',
  foodImageModel: 'flux', geminiLiveModel: 'live',
  geminiLiveFallbackModel: 'live-fb', geminiTranscribeLiveModel: 'tr-live',
  geminiTranscribeModel: 'tr',
};

test('health chains name only providers whose key actually exists', () => {
  const none = healthModelChains({ ...MODELS });
  assert.deepEqual(none.scannerChain, []);
  assert.equal(none.scannerConfigured, false);
  assert.equal(none.scannerModel, null);
  assert.equal(none.scannerProvider, null);
  assert.equal(none.coachVoiceModel, null);
  assert.equal(none.voiceLoggingLiveModel, null);
  assert.equal(none.chatModel, null);
  assert.equal(none.foodSpriteModel, null);
  assert.deepEqual(none.typedLoggingChain, []);

  const geminiOnly = healthModelChains({ ...MODELS, geminiKey: 'k' });
  assert.deepEqual(geminiOnly.scannerChain, ['gemini']);
  assert.equal(geminiOnly.scannerProvider, 'gemini');
  assert.equal(geminiOnly.scannerFallbackModel, null);
  assert.deepEqual(geminiOnly.scannerExtractionChain, ['gemini']);
  assert.equal(geminiOnly.coachVoiceModel, 'live');
  assert.equal(geminiOnly.chatModel, 'gemini');
  assert.equal(geminiOnly.chatFallbackModel, null);
  assert.equal(geminiOnly.pollinationsModel, null);

  const all = healthModelChains({
    ...MODELS, pollinationsKey: 'k', aiGatewayKey: 'k', geminiKey: 'k',
    cohereKey: 'k', cloudflareConfigured: true,
  });
  assert.deepEqual(all.scannerChain, ['luna', 'qwen', 'gemini', 'command']);
  assert.deepEqual(all.scannerExtractionChain, ['luna', 'qwen', 'gemini']);
  assert.equal(all.scannerThirdFallbackModel, 'command');
  assert.equal(all.chatFallbackModel, 'gemma');
  assert.equal(all.foodSpriteModel, 'flux');

  const noGemini = healthModelChains({
    ...MODELS, pollinationsKey: 'k', aiGatewayKey: 'k', cohereKey: 'k',
    cloudflareConfigured: true,
  });
  assert.deepEqual(noGemini.scannerChain, ['luna', 'qwen', 'command']);
  assert.deepEqual(noGemini.scannerExtractionChain, ['luna', 'qwen']);
  assert.equal(noGemini.coachVoiceConfigured, false);
  assert.equal(noGemini.chatModel, 'gemma');

  // Runtime gating matches health: no Gemini key, no Gemini attempt.
  assert.match(serverSource, /if \(!GEMINI_API_KEY\) \{\s*throw new ScannerError\(503/);
  assert.doesNotMatch(serverSource, /^\s*\{ provider: 'gemini', model: GEMINI_MODEL, run:/m);
  assert.doesNotMatch(serverSource, /^\s*\{ provider: 'cohere', model: COHERE_VISION_MODEL, run:/m);
});

test('scanner priority lane reserves short slots globally and per user', () => {
  const sem = new ScannerPrioritySemaphore({ globalMax: 12, perUserMax: 3 });
  const releases = [];
  // Ten long scans from distinct users fill the long lane.
  for (let i = 0; i < 10; i += 1) releases.push(sem.tryAcquire(`u${i}`, 'long'));
  assert.ok(releases.every(Boolean));
  assert.equal(sem.tryAcquire('u10', 'long'), null, 'long lane capped below global');
  const short1 = sem.tryAcquire('u10', 'short');
  const short2 = sem.tryAcquire('u11', 'short');
  assert.ok(short1 && short2, 'reserved short slots stay open');
  assert.equal(sem.tryAcquire('u12', 'short'), null, 'global cap still holds');
  releases[0]();
  assert.ok(sem.tryAcquire('u12', 'long'), 'freed long slot reusable');
  assert.deepEqual(sem.stats().reservedShortSlots, 2);

  // One user: two long scans max, their identity call still fits.
  const mine = new ScannerPrioritySemaphore({ globalMax: 12, perUserMax: 3 });
  assert.ok(mine.tryAcquire('me', 'long'));
  assert.ok(mine.tryAcquire('me', 'long'));
  assert.equal(mine.tryAcquire('me', 'long'), null);
  assert.ok(mine.tryAcquire('me', 'short'));
  assert.equal(mine.tryAcquire('me', 'short'), null, 'per user cap still holds');

  // Identity route runs in the short lane on the 14 second deadline.
  assert.match(serverSource, /runScannerWork\(req, res, user, SCANNER_IDENTITY_DEADLINE_MS,[\s\S]{0,160}'short'\)/);
  assert.match(serverSource, /SCANNER_IDENTITY_DEADLINE_MS \|\| 14000/);
  assert.match(serverSource, /SCANNER_PHOTO_DEADLINE_MS \|\| 85000/);
});

test('badge reads only for visible recipients holding a token', () => {
  const members = ['a', 'b', 'c', 'd', 'a'].map(user_id => ({ user_id }));
  const tokensByUser = new Map([
    ['a', [{ token: 't' }]], ['b', [{ token: 't' }]], ['c', []],
  ]);
  assert.deepEqual(
    visibleBadgeRecipientIds(members, { visibleIds: new Set(['a', 'c', 'd']), tokensByUser }),
    ['a'],
  );
  // Wiring: room, game and music fanouts all gate the badge read,
  // and music skips foreground members entirely so an open secret
  // room never gets a banner or companion.
  assert.equal((serverSource.match(/visibleBadgeRecipientIds\(/g) || []).length, 3);
  assert.match(serverSource, /const visibleMembers = members\.filter\(member => !isRoomOpenInForeground\(member\.user_id, room\.id\)\)/);
  assert.match(serverSource, /sendNtfyCompanions\(visibleMembers\.map/);
});

test('exact pack fallback keeps unknown until an exact model answers', () => {
  const lunaUnknown = { needs_pack_weight: true, food_name: 'Pack', confidence: 'high' };
  const qwenUnknown = { needs_pack_weight: true, food_name: 'Pack', confidence: 'high' };
  const geminiExact = { needs_pack_weight: false, pack_weight_grams: 50, confidence: 'high' };
  assert.equal(scannerEstimateOutcome(lunaUnknown), 'unknown_pack');
  assert.equal(scannerEstimateOutcome(geminiExact), 'exact');
  assert.equal(scannerEstimateOutcome({ confidence: 'low' }), 'exact_low');
  assert.equal(scannerEstimateOutcome(null), 'none');

  // Luna unknown, Qwen unknown, Gemini exact: exact wins.
  let best = keepBestUnknownEstimate(null, lunaUnknown);
  best = keepBestUnknownEstimate(best, qwenUnknown);
  assert.equal(best, lunaUnknown, 'first unknown is the best unknown');
  assert.equal(keepBestUnknownEstimate(best, geminiExact), best);

  // Home and mixed meals, back labels, label kind and two not food
  // votes never enter identity rescue or pack search.
  assert.equal(identityRescueAllowed({ sawHomeOrMixed: true }), false);
  assert.equal(identityRescueAllowed({ sawBackLabel: true }), false);
  assert.equal(identityRescueAllowed({ kind: 'label' }), false);
  assert.equal(identityRescueAllowed({ notFoodVotes: 2 }), false);
  assert.equal(identityRescueAllowed({}), true);

  // Wiring: unknown continues to one fallback attempt on the
  // same 768 WebP quality 82 copy, then returns fast instead
  // of running every vision model, and home meals return
  // before any search.
  assert.match(serverSource, /unknownEstimate = keepBestUnknownEstimate\(unknownEstimate, cleaned\)/);
  assert.match(serverSource, /if \(\(capped \|\| remaining === 0\) && notFoodVotes === 0\) return \{ done: true, value: exactLowEstimate \|\| unknownEstimate \}/);
  assert.match(serverSource, /estimate\.food_type === 'home_meal'\) \{\s*console\.log\('meal decision type=home_meal search=no'\)/);
  assert.match(serverSource, /longest\s*\/\/ side at most 768, WebP, quality 82/);

  // Packet search once per photo scan: the scan context holds a
  // single slot claimed by the first identity that reaches
  // search. Fallbacks and identity rescue reuse that candidate
  // on identity match or finish exact from the photo itself.
  const exact = {
    food_type: 'packet', pack_weight_grams: 50, estimated_calories: 250,
    protein_g: 5, carbs_g: 30, fat_g: 12, fiber_g: 3, sugar_g: 2,
    sodium_mg: 200, saturated_fat_g: 4, trans_fat_g: 0, added_sugar_g: 1, confidence: 'high',
  };
  assert.equal(photoExactPackProof(exact, 'photo'), 'front');
  assert.equal(photoExactPackProof({ ...exact, sodium_mg: undefined }, 'photo'), null,
    'front proof needs every optional value');
  assert.equal(photoExactPackProof({ ...exact, confidence: 'low' }, 'photo'), null);
  assert.equal(photoExactPackProof({ ...exact, needs_pack_weight: true }, 'photo'), null);
  assert.equal(photoExactPackProof({ ...exact, pack_weight_grams: undefined }, 'photo'), null);
  assert.equal(
    photoExactPackProof({ ...exact, food_type: 'back_label', sodium_mg: undefined }, 'photo'),
    'printed', 'printed back label core wins, missing optional stays unknown',
  );
  assert.equal(photoExactPackProof({ ...exact, sodium_mg: undefined }, 'packet'), 'printed');
  assert.equal(photoExactPackProof({ ...exact, food_type: 'mixed' }, 'photo'), null);
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  assert.match(serverSource, /packet_search=once_per_scan_spent/);
  assert.match(serverSource, /packetIdentityMatches\(searchEstimate, firstCandidate\)/);
});

test('unsubscribe page over http carries the protective headers', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round21-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);`);
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
    .run('user-1', 'user-1@example.com', Date.now());
  const { createHash } = await import('node:crypto');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(createHash('sha256').update('round21-token').digest('hex'), 'user-1', Date.now() + 86400000, Date.now());
  db.close();
  const secret = 'round21-test-secret-long-enough-value';
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env, PORT: String(port), DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: secret,
      GEMINI_API_KEY: '', COHERE_API_KEY: '', AI_GATEWAY_API_KEY: '',
      POLLINATIONS_API_KEY: '', EXA_API_KEY: '', CLOUDFLARE_ACCOUNT_ID: '',
      HEALTH_ADMIN_EMAILS: 'user-1@example.com',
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
  let childLog = '';
  child.stderr.on('data', chunk => { childLog += chunk; });
  child.stdout.on('data', chunk => { childLog += chunk; });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let attempt = 0; attempt < 50 && !up; attempt += 1) {
    try { up = (await fetch(`${base}/health`)).ok; } catch { /* not up yet */ }
    if (!up) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(up, `server did not start: ${childLog.slice(-500)}`);

  const checkHeaders = res => {
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'none'/);
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  };
  const token = unsubscribeToken(secret, 'user-1', 0);
  const page = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`);
  assert.equal(page.status, 200);
  checkHeaders(page);
  assert.ok((await page.text()).includes(`src="${EMAIL_LOGO_URL}"`));
  const posted = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`, { method: 'POST' });
  assert.equal(posted.status, 200);
  checkHeaders(posted);
  await posted.text();
  const invalid = await fetch(`${base}/reports/unsubscribe?u=user-1&t=invalid`);
  assert.equal(invalid.status, 400);
  checkHeaders(invalid);
  await invalid.text();

  // Health over http with no keys names no model at all.
  const health = await (await fetch(`${base}/health`, { headers: { Authorization: 'Bearer round21-token' } })).json();
  assert.deepEqual(health.scannerChain, []);
  assert.equal(health.scannerModel, null);
  assert.equal(health.coachVoiceModel, null);
  assert.equal(health.scannerImageCopy.maxSide, 768);
  assert.equal(health.scannerImageCopy.quality, 82);
  assert.equal(health.scannerImageCopy.mimeType, 'image/webp');
});
