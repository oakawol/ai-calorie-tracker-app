import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fetchPublicLinkResource, isPrivateIpAddress } from './link-preview.mjs';
import { mentionIds } from './server-round5.mjs';
import { createIndoreWeatherCache } from './weather.mjs';
import { checkExpoReceipts, sendPushMessages } from './push.mjs';
import { unsubscribeToken, weekRange } from './report.mjs';
import { runWeeklyReports } from './send-weekly-reports.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');

test('link preview allows only global ipv6 space', () => {
  assert.equal(isPrivateIpAddress('2606:4700:4700::1111'), false);
  assert.equal(isPrivateIpAddress('2001:4860:4860::8888'), false);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  assert.equal(isPrivateIpAddress('fd00::1'), true);
  assert.equal(isPrivateIpAddress('2001:db8::1'), true);
  assert.equal(isPrivateIpAddress('2001::1'), true);
  assert.equal(isPrivateIpAddress('3fff::1'), true);
  assert.equal(isPrivateIpAddress('::ffff:8.8.8.8'), true);
  assert.equal(isPrivateIpAddress('64:ff9b::808:808'), true);
});

test('link preview total deadline covers slow dns', async () => {
  await assert.rejects(
    fetchPublicLinkResource('https://example.com/', {
      lookup: () => new Promise(() => {}),
      request: async () => ({ status: 200, headers: {}, body: Buffer.alloc(0) }),
      deadlineAt: Date.now() + 30,
    }),
    error => error.temporary === true,
  );
});

test('mentions reserve everyone and skip duplicate names', () => {
  const members = [
    { user_id: 'a', display_name: 'Everyone', nickname: '' },
    { user_id: 'b', display_name: 'Sam', nickname: '' },
    { user_id: 'c', display_name: 'Sam', nickname: 'Sammy' },
    { user_id: 'sender', display_name: 'Me', nickname: '' },
  ];
  assert.deepEqual(mentionIds('@everyone hello', members, 'sender'), ['a', 'b', 'c']);
  assert.deepEqual(mentionIds('@Sam hello', members, 'sender'), []);
  assert.deepEqual(mentionIds('@Sammy hello', members, 'sender'), ['c']);
});

test('weather failure uses negative cache backoff', async () => {
  let calls = 0;
  let time = 1000000;
  const cache = createIndoreWeatherCache({
    now: () => time,
    fetchImpl: async () => { calls += 1; throw new Error('offline'); },
  });
  await assert.rejects(cache.get(), /offline/);
  await assert.rejects(cache.get(), /offline/);
  assert.equal(calls, 1);
  time += 31000;
  await assert.rejects(cache.get(), /offline/);
  assert.equal(calls, 2);
  await assert.rejects(cache.get(), /offline/);
  assert.equal(calls, 2);
});

function fcmConfig(pem) {
  return {
    expo: false,
    apns: null,
    fcm: {
      clientEmail: 'firebase@example.iam.gserviceaccount.com',
      privateKey: pem,
      projectId: 'oakawol-test',
      tokenUri: 'https://oauth2.googleapis.com/token',
    },
  };
}

test('fcm shares token work and retries once after auth failure', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let oauthCalls = 0;
  let sendCalls = 0;
  const fetchImpl = async url => {
    if (String(url).includes('oauth2')) {
      oauthCalls += 1;
      await new Promise(resolve => setTimeout(resolve, 20));
      return { ok: true, status: 200, json: async () => ({ access_token: `access-${oauthCalls}`, expires_in: 3600 }) };
    }
    sendCalls += 1;
    if (sendCalls === 1) return { ok: false, status: 401, json: async () => ({ error: { status: 'UNAUTHENTICATED' } }) };
    return { ok: true, status: 200, json: async () => ({ name: 'ok' }) };
  };
  const messages = [1, 2].map(index => ({
    to: `token-${index}`, platform: 'android', tokenType: 'native',
    title: 'Room', body: 'Hello', data: {},
  }));
  const result = await sendPushMessages(messages, { config: fcmConfig(pem), fetchImpl });
  assert.equal(result.accepted, 2);
  assert.equal(oauthCalls, 2);
  assert.equal(sendCalls, 3);
});

test('push fanout stays bounded', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let active = 0;
  let peak = 0;
  const fetchImpl = async url => {
    if (String(url).includes('oauth2')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) };
    }
    active += 1;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 10));
    active -= 1;
    return { ok: true, status: 200, json: async () => ({ name: 'ok' }) };
  };
  const messages = Array.from({ length: 45 }, (_, index) => ({
    to: `token-${index}`, platform: 'android', tokenType: 'native',
    title: 'Room', body: 'Hello', data: {},
  }));
  const result = await sendPushMessages(messages, { config: fcmConfig(pem), fetchImpl });
  assert.equal(result.accepted, 45);
  assert.ok(peak <= 20);
});

test('expo receipts delete dead tokens', async () => {
  const deleted = [];
  const done = await checkExpoReceipts(
    [{ ticketId: 't1', token: 'dead' }, { ticketId: 't2', token: 'live' }],
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            t1: { status: 'error', details: { error: 'DeviceNotRegistered' } },
            t2: { status: 'ok' },
          },
        }),
      }),
      deleteToken: token => deleted.push(token),
    },
  );
  assert.deepEqual(done, ['t1', 't2']);
  assert.deepEqual(deleted, ['dead']);
});

test('weekly range is last complete monday to sunday in kolkata', () => {
  assert.deepEqual(weekRange(new Date('2026-12-21T00:15:00+05:30')),
    { start: '2026-12-14', end: '2026-12-20', key: '2026-12-14' });
  assert.deepEqual(weekRange(new Date('2026-12-20T23:59:00+05:30')),
    { start: '2026-12-07', end: '2026-12-13', key: '2026-12-07' });
  assert.match(unsubscribeToken('s'.repeat(40), 'user-1', 3, 1893456000000), /^v2\.1893456000000\.3\.[a-f0-9]{64}$/);
});

test('weekly sender rechecks and sends idempotency key', async () => {
  const seen = [];
  const count = await runWeeklyReports({
    users: [
      { id: 'gone', email: 'gone@example.com', json: '{"logs":[]}', last_sent_week: null },
      { id: 'good', email: 'good@example.com', json: '{"logs":[]}', last_sent_week: null },
    ],
    range: { key: '2026-12-14', start: '2026-12-14', end: '2026-12-20' },
    secret: 's'.repeat(40),
    from: 'Oakawol <reports@example.com>',
    apiKey: 'test',
    recheck: user => user.id === 'good' ? user : null,
    fetchImpl: async (url, options) => {
      seen.push(options.headers['Idempotency-Key']);
      return { ok: true, status: 200, json: async () => ({ id: 'msg' }) };
    },
    markSent: () => {},
    log: { log() {}, error() {} },
  });
  assert.equal(count, 1);
  assert.deepEqual(seen, ['weekly-report-good-2026-12-14']);
});

test('round seven server wiring stays present', () => {
  assert.match(serverSource, /forget all my coach memories permanently/);
  assert.match(serverSource, /needs_confirmation/);
  assert.match(serverSource, /coachSavingDisabledUsers\.add\(user\.id\)/);
  assert.match(serverSource, /chat_queue_full/);
  assert.match(serverSource, /coach-voice-auth-ip/);
  assert.match(serverSource, /shouldLocalBargeIn/);
  assert.match(serverSource, /seenClientIds/);
  assert.match(serverSource, /memoryMaxChars: 2000/);
  assert.match(serverSource, /Voice action rule for this call only/);
  assert.match(serverSource, /roomMediaQuotaDenied/);
  assert.match(serverSource, /deleteEmptyRoom\(roomId\)/);
  assert.match(serverSource, /invite_enabled/);
  assert.match(serverSource, /Turn off weekly report emails\?/);
  assert.match(serverSource, /Send the code request as JSON/);
  assert.match(serverSource, /diary_byte_budget/);
  assert.match(serverSource, /WS_WRITABLE_MAX_BYTES/);
  assert.match(serverSource, /runDailyExpirySweep/);
  assert.match(serverSource, /ntfy_cleanup_retries/);
  assert.match(serverSource, /expo_push_receipts/);
  assert.doesNotMatch(serverSource, /A live authenticated socket is the recipient device/);
});
