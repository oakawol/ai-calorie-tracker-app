import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EMAIL_LOGO_URL } from './email-template.mjs';
import { buildWeeklyReport, makeReportPdf } from './report.mjs';
import { UNSUBSCRIBE_PAGE_HEADERS, healthModelChains } from './server-round21.mjs';
import {
  isBackupCrashLeftover, isCredentialTempName, reportFiberGoalG,
  secureInstallCsp, signedJourneyPercent, sweepBackupCrashLeftovers,
  sweepCredentialTemps,
} from './server-round22.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const backupSource = fs.readFileSync(path.join(here, 'backup.mjs'), 'utf8');
const reportSource = fs.readFileSync(path.join(here, 'report.mjs'), 'utf8');
const themeLogoSource = fs.readFileSync(path.join(repoRoot, 'client', 'ThemeLogo.tsx'), 'utf8');

const MODELS = {
  pollinationsModel: 'luna', aiGatewayModel: 'qwen', geminiModel: 'gemini',
  cohereVisionModel: 'command', cloudflareChatModel: 'gemma',
  foodImageModel: 'flux', geminiLiveModel: 'live',
  geminiLiveFallbackModel: 'live-fb', geminiTranscribeLiveModel: 'tr-live',
  geminiTranscribeModel: 'tr',
};

test('health fallback provider reads the aligned provider array', () => {
  // No Luna: Qwen is primary, Gemini is the fallback provider.
  // The old key order logic named Qwen as its own fallback.
  const noLuna = healthModelChains({ ...MODELS, aiGatewayKey: 'k', geminiKey: 'k', cohereKey: 'k' });
  assert.deepEqual(noLuna.scannerChain, ['qwen', 'gemini', 'command']);
  assert.deepEqual(noLuna.scannerProviders, ['vercel-ai-gateway', 'gemini', 'cohere']);
  assert.equal(noLuna.scannerProvider, 'vercel-ai-gateway');
  assert.equal(noLuna.scannerFallbackProvider, 'gemini');
  assert.equal(noLuna.scannerSecondFallbackProvider, 'cohere');
  assert.equal(noLuna.scannerThirdFallbackProvider, null);
  assert.deepEqual(noLuna.typedLoggingProviders, ['vercel-ai-gateway', 'gemini']);
  assert.deepEqual(noLuna.voiceLoggingParserProviders, ['vercel-ai-gateway', 'gemini']);

  // One provider only: no fallback provider is invented.
  const geminiOnly = healthModelChains({ ...MODELS, geminiKey: 'k' });
  assert.deepEqual(geminiOnly.scannerProviders, ['gemini']);
  assert.equal(geminiOnly.scannerFallbackProvider, null);

  // A key without a model claims no slot and slices nothing off
  // the extraction chain.
  const cohereKeyNoModel = healthModelChains({
    ...MODELS, cohereVisionModel: '', pollinationsKey: 'k', geminiKey: 'k', cohereKey: 'k',
  });
  assert.deepEqual(cohereKeyNoModel.scannerChain, ['luna', 'gemini']);
  assert.deepEqual(cohereKeyNoModel.scannerExtractionChain, ['luna', 'gemini']);
  assert.equal(cohereKeyNoModel.scannerFallbackProvider, 'gemini');
});

test('backup crash staging and partial archive sweep only leftovers', () => {
  assert.equal(isBackupCrashLeftover('.staging-AbC123'), true);
  assert.equal(isBackupCrashLeftover('calorie-api-20261221T010203Z.tar.gz.tmp-4242'), true);
  assert.equal(isBackupCrashLeftover('calorie-api-20261221T010203Z-2.tar.gz.tmp-4242'), true);
  for (const keep of [
    'calorie-api-20261221T010203Z.tar.gz',
    'calorie-api-20261221T010203Z.tar.gz.sha256',
    '.backup.lock', 'staging-notes.txt', '.staging', 'other.tar.gz.tmp-1',
  ]) assert.equal(isBackupCrashLeftover(keep), false, keep);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round22-backup-'));
  try {
    fs.mkdirSync(path.join(dir, '.staging-dead'));
    fs.writeFileSync(path.join(dir, '.staging-dead', 'calorie.db'), 'secret');
    fs.writeFileSync(path.join(dir, 'calorie-api-20261221T010203Z.tar.gz.tmp-99'), 'partial');
    fs.writeFileSync(path.join(dir, 'calorie-api-20261220T010203Z.tar.gz'), 'real');
    fs.writeFileSync(path.join(dir, '.backup.lock'), '');
    assert.equal(sweepBackupCrashLeftovers(dir), 2);
    assert.deepEqual(fs.readdirSync(dir).sort(), [
      '.backup.lock', 'calorie-api-20261220T010203Z.tar.gz',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Sweep runs after the lock is held, before the new archive.
  const lockAt = backupSource.indexOf('acquireFileLock');
  const sweepAt = backupSource.indexOf('sweepBackupCrashLeftovers(BACKUP_DIR)');
  assert.ok(lockAt > -1 && sweepAt > lockAt);
  assert.ok(sweepAt < backupSource.indexOf('name = backupArchiveName'));
});

test('backup run sweeps crash leftovers and still completes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round22-backup-run-'));
  try {
    const dbPath = path.join(dir, 'calorie.db');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE t (id INTEGER)');
    db.close();
    const backupDir = path.join(dir, 'backups');
    fs.mkdirSync(path.join(backupDir, '.staging-crashed'), { recursive: true });
    fs.writeFileSync(path.join(backupDir, '.staging-crashed', 'calorie.db'), 'old');
    fs.writeFileSync(path.join(backupDir, 'calorie-api-20261220T010203Z.tar.gz.tmp-7'), 'partial');
    const result = spawnSync(process.execPath, [path.join(here, 'backup.mjs')], {
      cwd: dir,
      env: {
        ...process.env, DB_PATH: dbPath,
        PHOTO_DIR: path.join(dir, 'photos'),
        CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
        BACKUP_DIR: backupDir,
      },
      encoding: 'utf8', timeout: 60000,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const names = fs.readdirSync(backupDir);
    assert.equal(names.some(name => name.startsWith('.staging-')), false, names.join(','));
    assert.equal(names.some(name => name.includes('.tmp-')), false, names.join(','));
    assert.equal(names.some(name => /^calorie-api-.*\.tar\.gz$/.test(name)), true, names.join(','));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('credential temps unlink in finally and sweep at boot shapes only', () => {
  const options = { envBase: '.env', targetBase: 'firebase-service-account.json' };
  for (const name of [
    '.env.tmp-abcdef012345',
    '.env.tmp-4242-abcdef01',
    'firebase-service-account.json.tmp-abcdef012345',
  ]) assert.equal(isCredentialTempName(name, options), true, name);
  for (const keep of [
    '.env', 'firebase-service-account.json', '.env.bak',
    'notes.tmp-abcdef', '.env.tmp-nothex!', 'firebase-service-account.json.tmp-',
  ]) assert.equal(isCredentialTempName(keep, options), false, keep);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round22-cred-'));
  try {
    for (const name of ['.env.tmp-abcdef01', '.env', 'keep.txt']) {
      fs.writeFileSync(path.join(dir, name), 'x');
    }
    assert.equal(sweepCredentialTemps(dir, options), 1);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['.env', 'keep.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Every credential temp write is finally unlinked, and the
  // boot sweep covers env and service account folders.
  for (const file of ['fcm-upload.mjs', 'r2-install.mjs']) {
    const source = fs.readFileSync(path.join(here, file), 'utf8');
    assert.match(source, /\} finally \{\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)?\s*try \{ fs\.unlinkSync\(temporary\); \} catch \{\}/, file);
  }
  assert.match(serverSource, /try \{ fs\.unlinkSync\(tempEnv\); \} catch \{\}/);
  assert.match(serverSource, /sweepCredentialTemps\(path\.dirname\(path\.resolve\(ENV_FILE\)\)/);
  assert.match(serverSource, /sweepCredentialTemps\(path\.dirname\(path\.resolve\(FCM_SERVICE_ACCOUNT_TARGET\)\)/);
});

test('unsubscribe CSP allows the exact logo and nothing wider', () => {
  const csp = UNSUBSCRIBE_PAGE_HEADERS['Content-Security-Policy'];
  assert.ok(csp.includes(`img-src ${EMAIL_LOGO_URL};`), csp);
  assert.doesNotMatch(csp, /img-src https:;/);
  assert.doesNotMatch(csp, /img-src https:\/\/oakawol\.online;/);
});

test('secure install CSP is strict with nonce script only', () => {
  const csp = secureInstallCsp('abc123+/=');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-abc123\+\/='/);
  assert.doesNotMatch(csp, /script-src 'unsafe-inline'/);
  assert.match(csp, /style-src 'unsafe-inline'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(secureInstallCsp(''), /script-src/);
  // Every htmlPage response carries it and the inline upload
  // script carries the same nonce placeholder.
  assert.match(serverSource, /res\.writeHead\(status, secureInstallHeaders\(nonce\)\)/);
  assert.match(serverSource, /<script nonce="__CSP_NONCE__">/);
  assert.equal((serverSource.match(/<script(?![^>]*nonce=)/g) || []).length, 0);
});

test('ThemeLogo failure resets when the source changes, logo same', () => {
  assert.match(themeLogoSource, /const \[failedSource, setFailedSource\] = useState<number \| null>\(null\)/);
  assert.match(themeLogoSource, /const failed = failedSource === source/);
  assert.match(themeLogoSource, /onError=\{\(\) => setFailedSource\(source\)\}/);
  assert.doesNotMatch(themeLogoSource, /setFailed\(true\)/);
  // Same primary logo asset as before.
  assert.match(themeLogoSource, /require\('\.\.\/assets\/app-icons\/thumbs\/default\.webp'\)/);
});

test('typed and voice unknown pack tries next model, best unknown last', () => {
  const voice = serverSource.slice(
    serverSource.indexOf('async function voiceTextEstimate'),
    serverSource.indexOf('async function cloudflareVisionEstimate'),
  );
  assert.match(voice, /scannerEstimateOutcome\(enriched\) === 'unknown_pack'/);
  assert.match(voice, /bestUnknown = keepBestUnknownEstimate\(bestUnknown, enriched\)/);
  assert.match(voice, /exact_pack_fallback/);
  assert.match(voice, /if \(bestUnknown\) return \{ \.\.\.bestUnknown, transcript \}/);
  // Exact returns inside the loop, before any later model runs.
  assert.ok(voice.indexOf('return { ...enriched, transcript }')
    < voice.indexOf('if (bestUnknown) return { ...bestUnknown, transcript };\n  throw lastError'));
});

test('identity rescue tries next identity, search stays once', () => {
  const rescue = serverSource.slice(
    serverSource.indexOf('async function packetIdentityRescue'),
    serverSource.indexOf('async function photoEstimate'),
  );
  // No break on the first identity. Unresolved continues.
  assert.doesNotMatch(rescue, /\bbreak;/);
  assert.match(rescue, /packet_identity_unresolved[\s\S]{0,120}continue;/);
  assert.match(rescue, /seenIdentities\.has\(identityKey\)/);
  assert.match(rescue, /packet_identity_duplicate/);
  // Enrich still goes through the once per scan slot.
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  assert.match(serverSource, /packet_search=once_per_scan_spent/);
});

test('weekly PDF fiber goal, signed journey, Unknown not dash', () => {
  // Profile custom goal beats a stale saved default.
  assert.equal(reportFiberGoalG({ fiberGoalG: 18, age: 30, sex: 'male' }, { fiber: 30 }), 18);
  assert.equal(reportFiberGoalG({ age: 30, sex: 'male' }, { fiber: 22 }), 22);
  assert.equal(reportFiberGoalG({ age: 60, sex: 'female' }, {}), 21);
  assert.equal(reportFiberGoalG({ age: 40, sex: 'transgender', calculationBasis: 'average' }, {}), 28);
  assert.equal(reportFiberGoalG({}, {}), 30);

  assert.equal(signedJourneyPercent(80, 75, 70), 50);
  assert.equal(signedJourneyPercent(80, 85, 70), -50, 'moving away is negative');
  assert.equal(signedJourneyPercent(50, 45, 60), -50, 'gain goal regression is negative');
  assert.equal(signedJourneyPercent(80, 65, 70), 150, 'overshoot reads over 100');
  assert.equal(signedJourneyPercent(80, 80, 80), 100, 'maintain at goal is known');
  assert.equal(signedJourneyPercent(80, 75, 80), 0, 'maintain away from goal is known');
  assert.equal(signedJourneyPercent(0, 75, 70), null);
  assert.equal(signedJourneyPercent(80, null, 70), null);

  const range = { start: '2026-12-07', end: '2026-12-13' };
  const report = buildWeeklyReport({
    profile: {
      displayName: 'Test', age: 60, sex: 'female', fiberGoalG: 18,
      weight: 85, startWeight: 80, targetWeight: 70,
    },
    goals: { calories: 1800, protein: 100, carbs: 200, fat: 60, fiber: 30 },
    logs: [],
  }, range);
  assert.equal(report.goals.fiber, 18, 'profile fiber goal wins in the report');
  const fiberRow = report.microRows.find(row => row.key === 'fiber_g');
  assert.equal(fiberRow.weeklyTarget, 126);
  const pdfText = makeReportPdf(report).toString('latin1');
  assert.match(pdfText, /-50% of the way/);
  assert.match(pdfText, /126 g/);
  assert.doesNotMatch(reportSource, /goals\.fiber \|\| 30/);

  const empty = buildWeeklyReport({ profile: {}, goals: {}, logs: [] }, range);
  const emptyText = makeReportPdf(empty).toString('latin1');
  assert.match(emptyText, /Unknown/);
  assert.doesNotMatch(emptyText, /\(First recorded: -\)|\(Latest: -\)|\(Goal: -\)/);
  assert.doesNotMatch(emptyText, /Weekly Report  \|  [^)]* - /);
  assert.doesNotMatch(reportSource, /: '-'\]/);
});

test('secure install and unsubscribe headers over http, boot sweep', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round22-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);`);
  db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
    .run('user-1', 'user-1@example.com', Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(crypto.createHash('sha256').update('round22-token').digest('hex'), 'user-1', Date.now() + 86400000, Date.now());
  db.close();
  // Crash left credential temps beside env and service account.
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'AUTH_SECRET=round22\n');
  fs.writeFileSync(path.join(dir, '.env.tmp-abcdef01'), 'secret');
  fs.writeFileSync(path.join(dir, '.env.tmp-4242-abcdef01'), 'secret');
  const secretsDir = path.join(dir, 'secrets');
  fs.mkdirSync(secretsDir);
  fs.writeFileSync(path.join(secretsDir, 'firebase-service-account.json.tmp-abcdef01'), 'secret');
  fs.writeFileSync(path.join(secretsDir, 'firebase-service-account.json'), 'keep');
  // Valid one time Gemini install token.
  const installToken = 'round22-install-token';
  const tokenFile = path.join(dir, 'gemini-token.json');
  fs.writeFileSync(tokenFile, JSON.stringify({
    hash: crypto.createHash('sha256').update(installToken).digest('hex'),
    expiresAt: Date.now() + 3600000,
  }));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env, PORT: String(port), DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      ENV_FILE: envFile,
      FCM_SERVICE_ACCOUNT_FILE: path.join(secretsDir, 'firebase-service-account.json'),
      GEMINI_INSTALL_TOKEN_FILE: tokenFile,
      AUTH_SECRET: 'round22-test-secret-long-enough-value',
      GEMINI_API_KEY: 'test-gemini', COHERE_API_KEY: '', AI_GATEWAY_API_KEY: 'test-gateway',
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

  // Boot sweep removed credential temps, kept real files.
  assert.equal(fs.existsSync(path.join(dir, '.env.tmp-abcdef01')), false);
  assert.equal(fs.existsSync(path.join(dir, '.env.tmp-4242-abcdef01')), false);
  assert.equal(fs.existsSync(path.join(secretsDir, 'firebase-service-account.json.tmp-abcdef01')), false);
  assert.equal(fs.existsSync(envFile), true);
  assert.equal(fs.existsSync(path.join(secretsDir, 'firebase-service-account.json')), true);

  // Health fallback provider over http with no Luna key.
  const health = await (await fetch(`${base}/health`, {
    headers: { Authorization: 'Bearer round22-token' },
  })).json();
  assert.deepEqual(health.scannerProviders, ['vercel-ai-gateway', 'gemini']);
  assert.equal(health.scannerProvider, 'vercel-ai-gateway');
  assert.equal(health.scannerFallbackProvider, 'gemini');

  // Secure install page carries the strict policy.
  const install = await fetch(`${base}/secure/gemini-key?token=${installToken}`);
  assert.equal(install.status, 200);
  const installCsp = install.headers.get('content-security-policy') || '';
  assert.match(installCsp, /default-src 'none'/);
  assert.match(installCsp, /form-action 'self'/);
  assert.match(installCsp, /frame-ancestors 'none'/);
  assert.equal(install.headers.get('referrer-policy'), 'no-referrer');
  await install.text();
  const expired = await fetch(`${base}/secure/gemini-key?token=wrong`);
  assert.equal(expired.status, 410);
  assert.match(expired.headers.get('content-security-policy') || '', /default-src 'none'/);
  await expired.text();

  // Unsubscribe page allows only the exact logo.
  const { unsubscribeToken } = await import('./report.mjs');
  const token = unsubscribeToken('round22-test-secret-long-enough-value', 'user-1', 0);
  const page = await fetch(`${base}/reports/unsubscribe?u=user-1&t=${token}`);
  assert.equal(page.status, 200);
  assert.ok((page.headers.get('content-security-policy') || '')
    .includes(`img-src ${EMAIL_LOGO_URL};`));
  await page.text();
});
