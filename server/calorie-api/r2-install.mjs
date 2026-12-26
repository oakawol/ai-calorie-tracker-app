import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { R2VideoStorage, makeR2VideoKey, r2ConfigFromEnv } from './video-storage.mjs';
import { acquireFileLock } from './server-round12.mjs';

// One time secure install for the private video bucket values. The token
// file holds only a hash with an expiry and an attempt count. Values are
// checked against Cloudflare before saving and are never logged or returned.

export const R2_INSTALL_BUCKET = 'oakawol-calorie-videos';
export const R2_INSTALL_MAX_BYTES = 8192;

const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex');

function readTokenState(tokenFile) {
  try { return JSON.parse(fs.readFileSync(tokenFile, 'utf8')); } catch { return null; }
}

function writeTokenState(tokenFile, state) {
  const resolved = path.resolve(tokenFile);
  const temporary = `${resolved}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
    fs.chmodSync(temporary, 0o600);
    fs.renameSync(temporary, resolved);
  } finally {
    try { fs.unlinkSync(temporary); } catch {}
  }
}

function tokenMatches(token, saved) {
  const given = Buffer.from(sha(token || ''));
  const expected = Buffer.from(String(saved?.hash || ''));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function r2InstallTokenValid(token, tokenFile, nowMs = Date.now()) {
  const saved = readTokenState(tokenFile);
  if (!saved || !token) return false;
  const expiresAt = Number(saved.expiresAt);
  const attempts = Number(saved.attemptsLeft ?? 5);
  if (!Number.isFinite(expiresAt) || expiresAt < nowMs || !Number.isSafeInteger(attempts) || attempts <= 0) {
    fs.rmSync(tokenFile, { force: true });
    return false;
  }
  return tokenMatches(token, saved);
}

// Counts one install attempt against the one time link. The token file is
// removed when the link expires or the attempts run out.
export function consumeR2InstallAttempt(token, tokenFile, nowMs = Date.now(), onAccepted = () => {}) {
  if (!token || typeof token !== 'string') return false;
  let release;
  try {
    release = acquireFileLock(`${path.resolve(tokenFile)}.lock`);
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
  if (!release) return false;
  try {
    const saved = readTokenState(tokenFile);
    const expiresAt = Number(saved?.expiresAt);
    const attempts = Number(saved?.attemptsLeft ?? 5);
    if (!saved || !Number.isFinite(expiresAt) || expiresAt < nowMs || !Number.isSafeInteger(attempts) || attempts <= 0) {
      fs.rmSync(tokenFile, { force: true });
      return false;
    }
    const matches = tokenMatches(token, saved);
    // A wrong token never burns an attempt. Only the real link holder
    // can spend attempts, so guessing cannot kill a fresh link.
    if (!matches) return false;
    const attemptsLeft = attempts - 1;
    if (attemptsLeft <= 0) fs.rmSync(tokenFile, { force: true });
    else writeTokenState(tokenFile, { ...saved, attemptsLeft });
    onAccepted(attemptsLeft === 0);
    return true;
  } finally {
    release();
  }
}

export function validateR2InstallInput({ bucket, accessKeyId, secretAccessKey } = {}) {
  const cleanBucket = String(bucket || '').trim();
  const cleanAccess = String(accessKeyId || '').trim();
  const cleanSecret = String(secretAccessKey || '').trim();
  if (cleanBucket !== R2_INSTALL_BUCKET) {
    return { ok: false, error: `Bucket must be exactly ${R2_INSTALL_BUCKET}.` };
  }
  if (!/^[A-Za-z0-9]{16,128}$/.test(cleanAccess)) {
    return { ok: false, error: 'Access Key ID does not look right. Copy it again from Cloudflare.' };
  }
  if (!/^[A-Za-z0-9+/=_-]{16,256}$/.test(cleanSecret)) {
    return { ok: false, error: 'Secret Access Key does not look right. Copy it again from Cloudflare.' };
  }
  return { ok: true, bucket: cleanBucket, accessKeyId: cleanAccess, secretAccessKey: cleanSecret };
}

function setEnvLine(text, name, value) {
  const line = `${name}=${value}`;
  return new RegExp(`^${name}=.*$`, 'm').test(text)
    ? text.replace(new RegExp(`^${name}=.*$`, 'm'), () => line)
    : `${text.replace(/\n?$/, '\n')}${line}\n`;
}

function saveEnvValues(envFile, values, beforeCommit) {
  let env = '';
  try {
    env = fs.readFileSync(envFile, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    env = '';
  }
  for (const [name, value] of Object.entries(values)) env = setEnvLine(env, name, value);
  const directory = path.dirname(path.resolve(envFile));
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.env.tmp-${crypto.randomBytes(6).toString('hex')}`);
  try {
    fs.writeFileSync(temporary, env, { mode: 0o600 });
    beforeCommit();
    fs.renameSync(temporary, envFile);
  } finally {
    // The temp holds secret values. Never leave it behind.
    try { fs.unlinkSync(temporary); } catch {}
  }
  fs.chmodSync(envFile, 0o600);
}

// Proves the values work with one tiny object. Upload then head then a
// signed Range read then delete. Nothing is saved when any step fails.
export async function installR2Credentials(input, { env = process.env, envFile, fetchImpl = fetch, beforeCommit = () => {} } = {}) {
  const checked = validateR2InstallInput(input);
  if (!checked.ok) return checked;
  const config = r2ConfigFromEnv({
    ...env,
    R2_BUCKET: checked.bucket,
    R2_ACCESS_KEY_ID: checked.accessKeyId,
    R2_SECRET_ACCESS_KEY: checked.secretAccessKey,
  });
  if (!config.configured) {
    return { ok: false, error: 'Server account value is missing. Ask for help before trying again.' };
  }
  const storage = new R2VideoStorage(config, fetchImpl, { timeoutMs: 30000, retryDelayMs: 0 });
  const probe = Buffer.from('oakawol video storage probe\n');
  const key = makeR2VideoKey();
  let uploaded = false;
  try {
    await storage.request({
      method: 'PUT',
      key,
      headers: { 'content-length': String(probe.length), 'content-type': 'video/mp4' },
      payloadHash: crypto.createHash('sha256').update(probe).digest('hex'),
      body: probe,
      timeoutMs: 30000,
    });
    uploaded = true;
    const head = await storage.head(key);
    if (!head || head.bytes !== probe.length) throw new Error('probe head mismatch');
    const signed = storage.presignGet(key, 120);
    const ranged = await fetchImpl(signed.url, { headers: { Range: 'bytes=0-3' }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    await ranged.arrayBuffer().catch(() => null);
    if (ranged.status !== 206) throw new Error('probe range failed');
  } catch {
    return { ok: false, error: 'Cloudflare rejected those values. Check the token has Object Read and Write for this bucket only and try again.' };
  } finally {
    if (uploaded) await storage.delete(key).catch(() => null);
  }
  saveEnvValues(envFile, {
    R2_BUCKET: checked.bucket,
    R2_ACCESS_KEY_ID: checked.accessKeyId,
    R2_SECRET_ACCESS_KEY: checked.secretAccessKey,
  }, beforeCommit);
  return { ok: true, bucket: checked.bucket };
}
