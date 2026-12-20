import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  R2_INSTALL_BUCKET,
  consumeR2InstallAttempt,
  installR2Credentials,
  r2InstallTokenValid,
  validateR2InstallInput,
} from './r2-install.mjs';

const ENV = { CLOUDFLARE_ACCOUNT_ID: '123456789abcdef0123456789abcdef0' };
const INPUT = {
  bucket: R2_INSTALL_BUCKET,
  accessKeyId: 'a'.repeat(32),
  secretAccessKey: 'b'.repeat(64),
};

function tokenFileWith(dir, { expiresAt = Date.now() + 60000, attemptsLeft = 2 } = {}) {
  const tokenFile = path.join(dir, 'token.json');
  const token = 'test-token-value';
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  fs.writeFileSync(tokenFile, JSON.stringify({ hash, expiresAt, attemptsLeft }), { mode: 0o600 });
  return { token, tokenFile };
}

test('one time token is hashed expiring and attempt limited', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-install-'));
  const { token, tokenFile } = tokenFileWith(dir);
  assert.equal(r2InstallTokenValid(token, tokenFile), true);
  assert.equal(r2InstallTokenValid('wrong', tokenFile), false);
  // A wrong token never burns an attempt or the file, however often
  // it is tried. Only the real token consumes attempts.
  for (let i = 0; i < 5; i += 1) assert.equal(consumeR2InstallAttempt('wrong', tokenFile), false);
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).attemptsLeft, 2);
  assert.equal(consumeR2InstallAttempt(token, tokenFile), true);
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).attemptsLeft, 1);
  assert.equal(consumeR2InstallAttempt(token, tokenFile), true);
  assert.equal(fs.existsSync(tokenFile), false);
  assert.equal(r2InstallTokenValid(token, tokenFile), false);
});

test('expired token file is cleaned up', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-install-'));
  const { token, tokenFile } = tokenFileWith(dir, { expiresAt: Date.now() - 1000 });
  assert.equal(r2InstallTokenValid(token, tokenFile), false);
  assert.equal(fs.existsSync(tokenFile), false);
});

test('only the exact private bucket and clean values are accepted', () => {
  assert.equal(validateR2InstallInput(INPUT).ok, true);
  assert.equal(validateR2InstallInput({ ...INPUT, bucket: 'other-bucket' }).ok, false);
  assert.equal(validateR2InstallInput({ ...INPUT, accessKeyId: 'short' }).ok, false);
  assert.equal(validateR2InstallInput({ ...INPUT, secretAccessKey: 'has space value here' }).ok, false);
  assert.equal(validateR2InstallInput({ ...INPUT, secretAccessKey: 'line\nbreakvalue123456' }).ok, false);
});

function fakeR2Fetch(calls, { failPut = false } = {}) {
  let stored = 0;
  return async (url, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, url: String(url), range: options.headers?.Range || '' });
    if (method === 'PUT') {
      if (failPut) return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
      stored = Number(options.headers['content-length']);
      return new Response('', { status: 200, headers: { etag: '"probe"' } });
    }
    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'content-length': String(stored), 'content-type': 'video/mp4' } });
    }
    if (method === 'GET') {
      return new Response('oaka', { status: 206, headers: { 'content-range': `bytes 0-3/${stored}` } });
    }
    if (method === 'DELETE') return new Response(null, { status: 204 });
    return new Response('', { status: 405 });
  };
}

test('valid values pass the probe and save to the env file owner only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-install-'));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'EXISTING=1\nR2_BUCKET=old\n', { mode: 0o600 });
  const calls = [];
  const result = await installR2Credentials(INPUT, { env: ENV, envFile, fetchImpl: fakeR2Fetch(calls) });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map(call => call.method), ['PUT', 'HEAD', 'GET', 'DELETE']);
  assert.equal(calls[2].range, 'bytes=0-3');
  assert.ok(calls.every(call => call.url.includes(R2_INSTALL_BUCKET)));
  const env = fs.readFileSync(envFile, 'utf8');
  assert.ok(env.includes('EXISTING=1'));
  assert.ok(env.includes(`R2_BUCKET=${R2_INSTALL_BUCKET}`));
  assert.ok(env.includes(`R2_ACCESS_KEY_ID=${INPUT.accessKeyId}`));
  assert.ok(env.includes(`R2_SECRET_ACCESS_KEY=${INPUT.secretAccessKey}`));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(envFile).mode & 0o777, 0o600);
  }
});

test('rejected values save nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-install-'));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'EXISTING=1\n', { mode: 0o600 });
  const calls = [];
  const result = await installR2Credentials(INPUT, { env: ENV, envFile, fetchImpl: fakeR2Fetch(calls, { failPut: true }) });
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'EXISTING=1\n');
});
