import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { apnsPayload, fcmDeliveredPayload, fcmPayload, pushConfigured, sendPushMessages } from './push.mjs';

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


test('delivered wake is data only with no visible text', () => {
  const wake = fcmDeliveredPayload({
    ...message,
    data: { ...message.data, createdAt: 123456 },
  });
  assert.equal(wake.message.notification, undefined);
  assert.equal(wake.message.data.ackType, 'chat-delivered');
  assert.equal(wake.message.data.roomId, 'room-1');
  assert.equal(wake.message.data.createdAt, '123456');
  assert.equal(wake.message.data.title, undefined);
  assert.equal(wake.message.data.body, undefined);
  assert.equal(wake.message.data.message, undefined);
  assert.equal(wake.message.android.priority, 'HIGH');
  assert.equal(wake.message.android.collapse_key, 'chat-delivered-room-1');
  assert.equal(wake.message.android.direct_boot_ok, true);
});

test('android chat sends visible alert and silent delivered wake', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (String(url).includes('oauth2')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) };
    }
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ name: 'ok' }) };
  };
  const config = {
    expo: false,
    apns: null,
    fcm: {
      clientEmail: 'firebase@example.iam.gserviceaccount.com',
      privateKey: pem,
      projectId: 'oakawol-test',
      tokenUri: 'https://oauth2.googleapis.com/token',
    },
  };
  const chat = { ...message, data: { ...message.data, createdAt: 123456 } };
  const visible = await sendPushMessages([chat], { config, fetchImpl });
  assert.deepEqual(visible, { attempted: 1, accepted: 1, ackAttempted: 1, ackAccepted: 1, failures: {} });
  assert.equal(sent.length, 2);
  assert.equal(sent.filter(item => item.message.notification).length, 1);
  assert.equal(sent.filter(item => !item.message.notification).length, 1);
  sent.length = 0;
  const muted = await sendPushMessages([{ ...chat, ackOnly: true }], { config, fetchImpl });
  assert.deepEqual(muted, { attempted: 1, accepted: 1, ackAttempted: 1, ackAccepted: 1, failures: {} });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.notification, undefined);
  assert.equal(sent[0].message.data.ackType, 'chat-delivered');
});

test('round 18 secret push drops ids from every visible payload', () => {
  const secret = {
    ...message,
    title: 'Private room',
    body: 'Friend: private text',
    categoryId: 'oakawol-health',
    channelId: 'oakawol-steps',
    ackRoomId: 'room-1',
    ackMessageId: 'message-1',
    ackCreatedAt: 123456,
    data: {
      url: '/chat', type: 'secret_steps', secret: 'true',
      roomId: 'room-1', messageId: 'message-1', musicInviteId: 'invite-1',
      thumbnailUrl: 'https://example.invalid/thumb.jpg', createdAt: 123456,
    },
  };
  const fcm = fcmPayload(secret);
  assert.equal(fcm.message.notification.title, 'Check your steps.');
  assert.equal(fcm.message.notification.body, 'Check your steps.');
  assert.deepEqual(fcm.message.data, {
    channelId: 'oakawol-steps',
    categoryId: 'oakawol-health',
    url: '/',
    type: 'secret_steps',
    secret: 'true',
  });
  assert.equal(fcm.message.android.notification.tag, undefined);
  const apns = apnsPayload({ ...secret, platform: 'ios' });
  assert.equal(apns.aps.alert.title, 'Check your steps.');
  assert.equal(apns.aps.alert.body, 'Check your steps.');
  assert.equal(apns.aps['thread-id'], 'oakawol-health');
  assert.equal(apns.url, '/');
  assert.equal(apns.secret, 'true');
  assert.equal(apns.roomId, undefined);
  assert.equal(apns.messageId, undefined);
  assert.equal(apns.musicInviteId, undefined);
  // The silent ack wake is separate and still marks delivered.
  const wake = fcmDeliveredPayload(secret);
  assert.equal(wake.message.notification, undefined);
  assert.equal(wake.message.data.roomId, 'room-1');
  assert.equal(wake.message.data.messageId, 'message-1');
  assert.equal(wake.message.data.createdAt, '123456');
});
