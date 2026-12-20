import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { consumeFcmUploadAttempt, fcmUploadTokenValid, installFcmServiceAccount, validateFcmServiceAccount } from './fcm-upload.mjs';

function account(projectId = 'oakawol-calorie-tracker') {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    type: 'service_account',
    project_id: projectId,
    private_key_id: 'a'.repeat(40),
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    client_email: `firebase-adminsdk-test@${projectId}.iam.gserviceaccount.com`,
    token_uri: 'https://oauth2.googleapis.com/token',
  };
}

test('accepts only the Oakawol Firebase service account', () => {
  assert.equal(validateFcmServiceAccount(Buffer.from(JSON.stringify(account()))).ok, true);
  assert.equal(validateFcmServiceAccount(Buffer.from(JSON.stringify(account('other-project')))).ok, false);
  assert.equal(validateFcmServiceAccount(Buffer.from('not json')).ok, false);
  const broken = account();
  broken.private_key = 'not a key';
  assert.equal(validateFcmServiceAccount(Buffer.from(JSON.stringify(broken))).ok, false);
});

test('one time token is hashed expiring and attempt limited', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcm-upload-'));
  const tokenFile = path.join(dir, 'token.json');
  const token = 'test-token-value';
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  fs.writeFileSync(tokenFile, JSON.stringify({ hash, expiresAt: Date.now() + 60000, attemptsLeft: 2 }), { mode: 0o600 });
  assert.equal(fcmUploadTokenValid(token, tokenFile), true);
  for (let i = 0; i < 5; i += 1) assert.equal(consumeFcmUploadAttempt('wrong', tokenFile), false);
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).attemptsLeft, 2);
  assert.equal(consumeFcmUploadAttempt(token, tokenFile), true);
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).attemptsLeft, 1);
  assert.equal(consumeFcmUploadAttempt(token, tokenFile), true);
  assert.equal(fs.existsSync(tokenFile), false);
  assert.equal(fcmUploadTokenValid(token, tokenFile), false);
});

test('install writes owner only file and env lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcm-install-'));
  const targetFile = path.join(dir, 'secrets', 'firebase-service-account.json');
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'PORT=8793\n', { mode: 0o600 });
  const result = installFcmServiceAccount(Buffer.from(JSON.stringify(account())), { targetFile, envFile });
  assert.equal(result.ok, true);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(targetFile).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(targetFile)).mode & 0o777, 0o700);
  }
  const env = fs.readFileSync(envFile, 'utf8');
  assert.match(env, /FCM_SERVICE_ACCOUNT_FILE=/);
  assert.match(env, /FCM_PROJECT_ID=oakawol-calorie-tracker/);
});
