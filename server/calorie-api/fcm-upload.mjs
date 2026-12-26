import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { acquireFileLock } from './server-round12.mjs';

export const FCM_PROJECT_ID = 'oakawol-calorie-tracker';
export const FCM_UPLOAD_MAX_BYTES = 64 * 1024;

const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex');

export function validateFcmServiceAccount(raw) {
  if (!raw || raw.length > FCM_UPLOAD_MAX_BYTES) return { ok: false, error: 'File is empty or too large.' };
  let account;
  try { account = JSON.parse(raw.toString('utf8')); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
  if (!account || typeof account !== 'object' || Array.isArray(account)) return { ok: false, error: 'That file is not a service account JSON.' };
  if (account.type !== 'service_account') return { ok: false, error: 'That file is not a service account key.' };
  if (account.project_id !== FCM_PROJECT_ID) return { ok: false, error: 'That key belongs to a different Firebase project.' };
  if (typeof account.private_key_id !== 'string' || !/^[a-f0-9]{20,128}$/i.test(account.private_key_id)) return { ok: false, error: 'Private key id is missing or invalid.' };
  if (typeof account.client_email !== 'string' || !account.client_email.endsWith(`@${FCM_PROJECT_ID}.iam.gserviceaccount.com`)) return { ok: false, error: 'Service account email does not match this Firebase project.' };
  if (typeof account.private_key !== 'string' || !account.private_key.includes('BEGIN PRIVATE KEY')) return { ok: false, error: 'Private key is missing.' };
  try {
    const key = crypto.createPrivateKey(account.private_key.replace(/\\n/g, '\n'));
    if (key.asymmetricKeyType !== 'rsa') return { ok: false, error: 'Private key is not an RSA key.' };
  } catch { return { ok: false, error: 'Private key could not be read.' }; }
  if (account.token_uri && account.token_uri !== 'https://oauth2.googleapis.com/token') return { ok: false, error: 'Token address is not the Google token address.' };
  return { ok: true, account };
}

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

export function fcmUploadTokenValid(token, tokenFile, nowMs = Date.now()) {
  const saved = readTokenState(tokenFile);
  const expiresAt = Number(saved?.expiresAt);
  const attempts = Number(saved?.attemptsLeft ?? 5);
  if (!saved || !token || !Number.isFinite(expiresAt) || expiresAt < nowMs || !Number.isSafeInteger(attempts) || attempts <= 0) return false;
  const given = Buffer.from(sha(token));
  const expected = Buffer.from(String(saved.hash || ''));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// Counts one upload attempt against the one time link. Returns false when
// the link is expired, exhausted or the token does not match.
export function consumeFcmUploadAttempt(token, tokenFile, nowMs = Date.now(), onAccepted = () => {}) {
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
    if (!saved || !Number.isFinite(expiresAt) || expiresAt < nowMs || !Number.isSafeInteger(attempts) || attempts <= 0) return false;
    const given = Buffer.from(sha(token));
    const expected = Buffer.from(String(saved.hash || ''));
    const matches = given.length === expected.length && crypto.timingSafeEqual(given, expected);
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

export function installFcmServiceAccount(raw, { targetFile, envFile, beforeCommit = () => {} }) {
  const checked = validateFcmServiceAccount(raw);
  if (!checked.ok) return checked;
  const absoluteTarget = path.resolve(targetFile);
  fs.mkdirSync(path.dirname(absoluteTarget), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.dirname(absoluteTarget), 0o700); } catch {}
  const temporary = `${absoluteTarget}.tmp-${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(checked.account, null, 2)}\n`, { mode: 0o600 });
    // Revoke the one-time link before the first persistent credential write.
    beforeCommit();
    fs.renameSync(temporary, absoluteTarget);
  } finally {
    // The temp holds the private key. It must never survive a
    // failed write or rename. After a good rename this is a no op.
    try { fs.unlinkSync(temporary); } catch {}
  }
  fs.chmodSync(absoluteTarget, 0o600);
  let env = '';
  try {
    env = fs.readFileSync(envFile, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    env = '';
  }
  const setLine = (text, name, value) => {
    const line = `${name}=${value}`;
    return new RegExp(`^${name}=.*$`, 'm').test(text)
      ? text.replace(new RegExp(`^${name}=.*$`, 'm'), () => line)
      : `${text.replace(/\n?$/, '\n')}${line}\n`;
  };
  env = setLine(env, 'FCM_SERVICE_ACCOUNT_FILE', absoluteTarget);
  env = setLine(env, 'FCM_PROJECT_ID', FCM_PROJECT_ID);
  const envDirectory = path.dirname(path.resolve(envFile));
  fs.mkdirSync(envDirectory, { recursive: true, mode: 0o700 });
  const tempEnv = path.join(envDirectory, `.env.tmp-${crypto.randomBytes(6).toString('hex')}`);
  try {
    fs.writeFileSync(tempEnv, env, { mode: 0o600 });
    fs.chmodSync(tempEnv, 0o600);
    fs.renameSync(tempEnv, envFile);
  } finally {
    try { fs.unlinkSync(tempEnv); } catch {}
  }
  fs.chmodSync(envFile, 0o600);
  return { ok: true, targetFile: absoluteTarget };
}
