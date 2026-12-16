import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { apnsPayload, fcmPayload, pushConfigured, sendPushMessages } from './push.mjs';

const message = {
  to: 'native-token-value',
  platform: 'android',
  tokenType: 'native',
  title: 'Room',
  body: 'Friend: Hello',
  ttl: 3600,
  badge: 3,
  channelId: 'oakawol-chat',
  categoryId: 'oakawol-chat',
  data: { url: '/chat', roomId: 'room-1', messageId: 'message-1' },
};

test('direct push payloads keep exact room data', () => {
  const fcm = fcmPayload(message);
  assert.equal(fcm.message.android.priority, 'HIGH');
  assert.equal(fcm.message.android.notification.channel_id, 'oakawol-chat');
  assert.equal(fcm.message.android.notification.click_action, undefined);
  assert.equal(fcm.message.android.notification.tag, 'message-message-1');
  assert.equal(fcm.message.android.notification.notification_count, 3);
  assert.equal(fcm.message.data.roomId, 'room-1');
  assert.equal(fcm.message.data.channelId, 'oakawol-chat');
  const apns = apnsPayload({ ...message, platform: 'ios' });
  assert.equal(apns.aps.badge, 3);
  assert.equal(apns.aps.category, 'oakawol-chat');
  assert.equal(apns.roomId, 'room-1');
});

test('push configured reports booleans only', () => {
  assert.deepEqual(pushConfigured({}), { androidDirect: false, iosDirect: false, expoFallback: true });
});

test('direct FCM sender authenticates and deletes invalid token', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const calls = [];
  const deleted = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (String(url).includes('oauth2')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) };
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }),
    };
  };
  const result = await sendPushMessages([message], {
    config: {
      expo: false,
      apns: null,
      fcm: {
        clientEmail: 'firebase@example.iam.gserviceaccount.com',
        privateKey: pem,
        projectId: 'oakawol-test',
        tokenUri: 'https://oauth2.googleapis.com/token',
      },
    },
    fetchImpl,
    deleteToken: token => deleted.push(token),
  });
  assert.equal(result.attempted, 1);
  assert.equal(result.accepted, 0);
  assert.deepEqual(result.failures, { UNREGISTERED: 1 });
  assert.deepEqual(deleted, ['native-token-value']);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /projects\/oakawol-test\/messages:send/);
});
