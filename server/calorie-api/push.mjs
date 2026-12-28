import { readProviderJson } from './server-round5.mjs';
import { appendCappedText } from './server-round10.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import {
  apnsErrorCode, apnsProviderTokenRejected, cappedPushBadge,
} from './server-round17.mjs';
import {
  ApnsSessionPool, ApnsTokenCache, SECRET_PUSH_TYPE, isSecretPushData, safeDurationMs,
} from './server-round18.mjs';

const base64url = value => Buffer.from(value).toString('base64url');
const jsonBase64url = value => base64url(JSON.stringify(value));

const secretFileCache = new Map();

function readSecretFile(filePath) {
  if (!filePath) return '';
  let stat;
  try { stat = fs.statSync(filePath); } catch {
    secretFileCache.delete(filePath);
    return '';
  }
  const stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  const cached = secretFileCache.get(filePath);
  if (cached && cached.stamp === stamp) {
    secretFileCache.delete(filePath);
    secretFileCache.set(filePath, cached);
    return cached.value;
  }
  let value;
  try { value = fs.readFileSync(filePath, 'utf8').trim(); } catch {
    secretFileCache.delete(filePath);
    return '';
  }
  secretFileCache.delete(filePath);
  secretFileCache.set(filePath, { stamp, value });
  while (secretFileCache.size > 8) {
    secretFileCache.delete(secretFileCache.keys().next().value);
  }
  return value;
}

function keyFingerprint(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function parseServiceAccount(env) {
  const raw = env.FCM_SERVICE_ACCOUNT_JSON || readSecretFile(env.FCM_SERVICE_ACCOUNT_FILE);
  if (!raw) return null;
  try {
    const account = JSON.parse(raw);
    if (!account.client_email || !account.private_key) return null;
    return {
      clientEmail: account.client_email,
      privateKey: String(account.private_key).replace(/\\n/g, '\n'),
      projectId: env.FCM_PROJECT_ID || account.project_id || '',
      tokenUri: account.token_uri || 'https://oauth2.googleapis.com/token',
    };
  } catch { return null; }
}

export function pushConfigFromEnv(env = process.env) {
  const fcm = parseServiceAccount(env);
  const apnsKey = (env.APNS_KEY_P8 || readSecretFile(env.APNS_KEY_FILE)).replace(/\\n/g, '\n');
  const apns = apnsKey && env.APNS_KEY_ID && env.APNS_TEAM_ID ? {
    key: apnsKey,
    keyId: env.APNS_KEY_ID,
    teamId: env.APNS_TEAM_ID,
    bundleId: env.APNS_BUNDLE_ID || 'app.reshape.nutrition',
    host: env.APNS_ENV === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com',
  } : null;
  return {
    fcm: fcm?.projectId ? fcm : null,
    apns,
    expo: env.EXPO_PUSH_ENABLED !== '0',
  };
}

export function pushConfigured(env = process.env) {
  const config = pushConfigFromEnv(env);
  return { androidDirect: Boolean(config.fcm), iosDirect: Boolean(config.apns), expoFallback: config.expo };
}

function signJwt(header, payload, privateKey, algorithm) {
  const unsigned = `${jsonBase64url(header)}.${jsonBase64url(payload)}`;
  const signer = crypto.createSign(algorithm === 'ES256' ? 'SHA256' : 'RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = algorithm === 'ES256'
    ? signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
    : signer.sign(privateKey);
  return `${unsigned}.${signature.toString('base64url')}`;
}

let fcmAccess = { token: '', expiresAt: 0, key: '' };
let fcmAccessPromise = null;
let fcmAccessPromiseKey = '';
async function fcmAccessToken(config, fetchImpl, force = false) {
  const cacheKey = `${config.clientEmail}:${config.projectId}:${keyFingerprint(config.privateKey)}`;
  if (!force && fcmAccess.token && fcmAccess.key === cacheKey && fcmAccess.expiresAt > Date.now() + 60000) return fcmAccess.token;
  if (fcmAccessPromise && fcmAccessPromiseKey === cacheKey) return fcmAccessPromise;
  const work = fetchFcmAccessToken(config, fetchImpl, cacheKey);
  fcmAccessPromise = work;
  fcmAccessPromiseKey = cacheKey;
  try { return await work; } finally {
    if (fcmAccessPromise === work) { fcmAccessPromise = null; fcmAccessPromiseKey = ''; }
  }
}
async function fetchFcmAccessToken(config, fetchImpl, cacheKey) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    { alg: 'RS256', typ: 'JWT' },
    {
      iss: config.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: config.tokenUri,
      iat: now,
      exp: now + 3600,
    },
    config.privateKey,
    'RS256',
  );
  const response = await fetchImpl(config.tokenUri, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const body = await readProviderJson(response, 262144).catch(() => ({}));
  if (!response.ok || !body.access_token) throw new Error('FCM authentication failed');
  fcmAccess = {
    token: body.access_token,
    expiresAt: Date.now() + Math.max(60, (safeDurationMs(body.expires_in, 86400) || 3600) - 60) * 1000,
    key: cacheKey,
  };
  return fcmAccess.token;
}

function stringData(data = {}) {
  return Object.fromEntries(Object.entries(data)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, String(value)]));
}

// FCM data values are strings, so the secret flag can be boolean
// true or the string 'true', and the type marker is a plain
// string. Every form is secret.
function isSecretPush(message) {
  return isSecretPushData(message.data);
}

const SECRET_PUSH_TEXT = 'Check your steps.';

// The visible secret payload is Home plus the flag and nothing
// else. Room, message, music, thumbnail, time and seq
// identifiers are dropped here even if a caller still passes
// them, and the copy is forced to the steps line. A normal
// visible alert carries its exact seq in data, beside room and
// time, so the background ack task can mark that one message
// delivered and no later same millisecond message.
// Reserved payload keys never ride in caller data. An aps or
// richContent key would replace the whole APNs alert or its
// image, a channelId or categoryId key would override the
// forced secret channel, and prototype keys have no place in
// a push payload at all.
const RESERVED_PUSH_DATA_KEYS = new Set([
  'aps', 'richContent', 'channelId', 'categoryId',
  '_contentAvailable', 'mutable-content', 'content-available',
  'thread-id', '__proto__', 'constructor', 'prototype',
]);
function visiblePushData(message) {
  if (isSecretPush(message)) return { url: '/', type: SECRET_PUSH_TYPE, secret: true };
  const data = Object.fromEntries(Object.entries(message.data || {})
    .filter(([key]) => !RESERVED_PUSH_DATA_KEYS.has(key)));
  const seq = pushAckData(message).seq;
  return seq !== undefined && data.seq === undefined ? { ...data, seq } : data;
}

// Music thumbnail for the native routes, same image the Expo
// richContent carries. Only a plain https image address rides,
// and a secret alert never carries it in any field.
function visiblePushImage(message) {
  if (isSecretPush(message)) return undefined;
  const raw = message.richContent?.image || message.data?.thumbnailUrl || '';
  if (typeof raw !== 'string' || raw.length > 2048) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? raw : undefined;
  } catch { return undefined; }
}

function visiblePushTitle(message) {
  return isSecretPush(message) ? SECRET_PUSH_TEXT : message.title;
}

function visiblePushBody(message) {
  return isSecretPush(message) ? SECRET_PUSH_TEXT : message.body;
}

// Delivered ack identifiers travel outside the visible data for
// secret rooms. They ride only the separate silent wake below, so
// the double tick still lands while the tappable alert names no
// room and no message.
function pushAckData(message) {
  const rawSeq = Number(message.ackSeq ?? message.data?.seq);
  return {
    roomId: message.ackRoomId || message.data?.roomId || '',
    messageId: message.ackMessageId || message.data?.messageId,
    createdAt: message.ackCreatedAt ?? message.data?.createdAt ?? '',
    // Exact message sequence beside the time. Two messages in
    // one millisecond share a createdAt, so a time only ack
    // marked the later one delivered too. The client already
    // parses seq from the wake and sends it back exact.
    seq: Number.isFinite(rawSeq) && rawSeq > 0 ? Math.floor(rawSeq) : undefined,
  };
}

function hasPushAck(message) {
  const ack = pushAckData(message);
  return Boolean(ack.roomId && ack.createdAt);
}

export function fcmDeliveredPayload(message) {
  const ack = pushAckData(message);
  const roomId = String(ack.roomId || '');
  const createdAt = String(ack.createdAt || '');
  return {
    message: {
      token: message.to,
      // Data only on purpose. A notification payload is displayed by
      // Android without waking a terminated app, so the delivered ack
      // task never ran and the sender stayed on one tick. This silent
      // high priority wake carries no title and no body and no text.
      data: stringData({
        ackType: 'chat-delivered',
        roomId,
        messageId: ack.messageId,
        createdAt,
        seq: ack.seq,
      }),
      android: {
        priority: 'HIGH',
        ttl: `${safeDurationMs(message.ttl, 2419200) || 86400}s`,
        // One queued wake per room is enough. The newest createdAt
        // marks every earlier message delivered without marking read.
        collapse_key: roomId ? `chat-delivered-${roomId}` : undefined,
        direct_boot_ok: true,
      },
    },
  };
}

export function fcmPayload(message) {
  const secret = isSecretPush(message);
  // Secret alerts ride the steps channel and health category
  // even if a caller still passes the chat pair.
  const channelId = secret ? 'oakawol-steps' : message.channelId || 'oakawol-chat';
  const image = visiblePushImage(message);
  return {
    message: {
      token: message.to,
      notification: {
        title: visiblePushTitle(message), body: visiblePushBody(message),
        ...(image ? { image } : {}),
      },
      data: stringData({ ...visiblePushData(message), channelId, categoryId: secret ? 'oakawol-health' : message.categoryId || 'oakawol-chat' }),
      android: {
        priority: 'HIGH',
        ttl: `${safeDurationMs(message.ttl, 2419200) || 86400}s`,
        notification: {
          channel_id: channelId,
          sound: 'default',
          visibility: 'PUBLIC',
          // Badge rides the visible alert only. A silent ack wake
          // must never move the tray badge by itself. A supplied
          // zero stays explicit so Android clears a stale count.
          notification_count: message.ackOnly || message.badge === undefined
            ? undefined
            : cappedPushBadge(message.badge),
          // One tag per message. A room tag replaced the previous tray
          // notification, so a burst could hide every earlier alert.
          // Secret alerts get no tag at all, so no message id rides
          // in the tray identity either.
          // No click_action: FCM_PLUGIN_ACTIVITY belongs to a Cordova
          // plugin this app does not ship. Expo forwards taps itself.
          tag: !secret && message.data?.messageId ? `message-${message.data.messageId}` : undefined,
          ...(image ? { image } : {}),
        },
      },
    },
  };
}

async function sendFcm(message, config, fetchImpl, payload = fcmPayload(message), retried = false) {
  const accessToken = await fcmAccessToken(config, fetchImpl, retried);
  const response = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await readProviderJson(response, 262144).catch(() => ({}));
  if (response.status === 401) {
    fcmAccess = { token: '', expiresAt: 0, key: '' };
    if (!retried) return sendFcm(message, config, fetchImpl, payload, true);
  }
  const errorCode = body?.error?.details?.find?.(item => item?.errorCode)?.errorCode || body?.error?.status || '';
  const errorMessage = String(body?.error?.message || '');
  const invalidToken = response.status !== 401 && (
    errorCode === 'UNREGISTERED'
    || errorCode === 'NOT_FOUND'
    || (errorCode === 'INVALID_ARGUMENT' && /registration token/i.test(errorMessage))
  );
  return {
    ok: response.ok,
    status: response.status,
    errorCode: response.ok ? '' : (errorCode || `HTTP_${response.status}`),
    invalidToken,
  };
}

const apnsTokenCache = new ApnsTokenCache();
function apnsAuthorization(config, forceFresh = false, rejectedToken = '') {
  const cacheKey = `${config.teamId}:${config.keyId}:${keyFingerprint(config.key)}`;
  return apnsTokenCache.get({
    cacheKey,
    forceFresh,
    rejectedToken,
    mint: () => signJwt(
      { alg: 'ES256', kid: config.keyId, typ: 'JWT' },
      { iss: config.teamId, iat: Math.floor(Date.now() / 1000) },
      config.key,
      'ES256',
    ),
  });
}
function invalidateApnsAuthorization(token) {
  // Only the token Apple rejected is dropped. A newer token minted
  // by a parallel send stays cached.
  apnsTokenCache.invalidate(token);
}

export function apnsDeliveredPayload(message) {
  const ack = pushAckData(message);
  return {
    aps: {
      'content-available': 1,
    },
    ...stringData({
      type: 'chat_delivered',
      roomId: ack.roomId,
      messageId: ack.messageId,
      createdAt: ack.createdAt,
      seq: ack.seq,
    }),
  };
}

// One queued delivered wake per room is enough on iOS too.
// The newest wake marks every earlier message delivered.
// Visible alerts keep no collapse identity so a burst never
// replaces an earlier tray alert.
export function apnsCollapseId(payload) {
  if (payload?.type !== 'chat_delivered') return undefined;
  const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
  if (!/^[A-Za-z0-9_-]{1,49}$/.test(roomId)) return undefined;
  return `chat-delivered-${roomId}`;
}

export function apnsPayload(message) {
  const image = visiblePushImage(message);
  return {
    // The notification service extension reads the same
    // richContent image the Expo route carries, beside the
    // mutable content flag below. Secret alerts get neither.
    ...(image ? { richContent: { image } } : {}),
    aps: {
      alert: { title: visiblePushTitle(message), body: visiblePushBody(message) },
      sound: 'default',
      badge: message.ackOnly || message.badge === undefined ? undefined : cappedPushBadge(message.badge),
      category: isSecretPush(message) ? 'oakawol-health' : message.categoryId || 'oakawol-chat',
      'mutable-content': 1,
      'content-available': 1,
      // Secret alerts group under one generic health thread,
      // never under the room id.
      'thread-id': isSecretPush(message) ? 'oakawol-health' : message.data?.roomId || 'oakawol-chat',
    },
    ...stringData(visiblePushData(message)),
  };
}

// One HTTP/2 session per APNs host, reused across sends. Apple
// expects connection reuse and a fresh TLS plus HTTP/2 handshake per
// notification was slow and could trip provider limits. A stream
// error evicts the session so the next send opens a fresh one, but
// the session is never destroyed while other streams are active on
// it. It closes once its last stream settles. The connect function
// is injectable for tests. One pool per connect function keeps test
// sessions apart from the real one.
const apnsPools = new WeakMap();
const defaultApnsConnect = host => http2.connect(host);
function apnsPool(connectImpl) {
  const key = connectImpl || defaultApnsConnect;
  let pool = apnsPools.get(key);
  if (!pool) {
    pool = new ApnsSessionPool(key);
    apnsPools.set(key, pool);
  }
  return pool;
}

function sendApnsOnce(message, config, payload, connectImpl, forceFreshToken, rejectedToken = '') {
  return new Promise(resolve => {
    let settled = false;
    const pool = apnsPool(connectImpl);
    let client = null;
    const finish = result => {
      if (settled) return;
      settled = true;
      if (client) pool.release(client);
      resolve(result);
    };
    let authorization;
    try { authorization = apnsAuthorization(config, forceFreshToken, rejectedToken); } catch {
      finish({ ok: false, status: 0, errorCode: 'APNS_AUTH_FAILED', invalidToken: false });
      return;
    }
    try { client = pool.acquire(config.host); } catch {
      finish({ ok: false, status: 0, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
      return;
    }
    const isBackground = !payload?.aps?.alert && payload?.aps?.['content-available'] === 1;
    const collapseId = apnsCollapseId(payload);
    let request;
    try {
      request = client.request({
        ':method': 'POST',
        ':path': `/3/device/${encodeURIComponent(message.to)}`,
        authorization: `bearer ${authorization}`,
        'apns-topic': config.bundleId,
        'apns-push-type': isBackground ? 'background' : 'alert',
        'apns-priority': isBackground ? '5' : '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + (safeDurationMs(message.ttl, 2419200) || 86400)),
        ...(collapseId ? { 'apns-collapse-id': collapseId } : {}),
        'content-type': 'application/json',
      });
    } catch {
      // Evict only. Other streams on this session keep running and
      // the session closes when the last one settles.
      pool.evict(config.host, client);
      finish({ ok: false, status: 0, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
      return;
    }
    const timer = setTimeout(() => {
      try { request.close(); } catch {}
      pool.evict(config.host, client);
      finish({ ok: false, status: 0, errorCode: 'APNS_TIMEOUT', invalidToken: false, authorization });
    }, 10000);
    timer.unref?.();
    let status = 0;
    let responseBody = '';
    request.setEncoding('utf8');
    request.on('response', headers => { status = Number(headers[':status'] || 0); });
    request.on('data', chunk => { responseBody = appendCappedText(responseBody, chunk); });
    request.on('error', () => {
      clearTimeout(timer);
      // One stream failed. Evict the session for the next send but
      // never destroy it under the streams still active on it.
      pool.evict(config.host, client);
      finish({ ok: false, status, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
    });
    request.on('close', () => {
      if (settled) return;
      clearTimeout(timer);
      pool.evict(config.host, client);
      finish({ ok: false, status, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
    });
    request.on('end', () => {
      clearTimeout(timer);
      let reason = '';
      try { reason = JSON.parse(responseBody || '{}').reason || ''; } catch {}
      finish({
        ok: status === 200,
        status,
        reason,
        errorCode: apnsErrorCode(status, reason),
        invalidToken: status === 410 || ['BadDeviceToken', 'DeviceTokenNotForTopic', 'Unregistered'].includes(reason),
        authorization,
      });
    });
    try {
      request.end(JSON.stringify(payload));
    } catch {
      clearTimeout(timer);
      pool.evict(config.host, client);
      finish({ ok: false, status: 0, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
    }
  });
}

async function sendApns(message, config, payload = apnsPayload(message), connectImpl = defaultApnsConnect) {
  const first = await sendApnsOnce(message, config, payload, connectImpl, false);
  if (!apnsProviderTokenRejected(first.status, first.reason)) {
    const { authorization, reason, ...result } = first;
    return result;
  }
  // The cached provider token was rejected. Drop exactly that token
  // and retry once. Parallel retries share one fresh mint: the
  // first retry mints, the rest reuse that token because it is not
  // the rejected one.
  invalidateApnsAuthorization(first.authorization);
  const second = await sendApnsOnce(message, config, payload, connectImpl, true, first.authorization);
  const { authorization, reason, ...result } = second;
  return result;
}

async function sendExpo(messages, fetchImpl, deleteToken, onTickets = null) {
  if (!messages.length) return 0;
  let accepted = 0;
  for (let start = 0; start < messages.length; start += 100) {
    const chunk = messages.slice(start, start + 100);
    try {
      const response = await fetchImpl('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Encoding': 'gzip, deflate' },
        body: JSON.stringify(chunk.map(({ tokenType, platform, ackOnly, ackRoomId, ackMessageId, ackCreatedAt, ackSeq, aps: _aps, _contentAvailable: _contentAvailable, ...message }) => {
          // Ack identifiers never leave in the Expo payload, and a
          // secret alert is reduced to Home plus the flag with the
          // steps copy, same as the direct routes. A normal alert
          // keeps its seq inside data, where the background ack
          // task reads it. A secret alert data carries no seq at
          // all: visiblePushData strips the whole ack identity.
          const visible = {
            ...message,
            title: visiblePushTitle(message),
            body: visiblePushBody(message),
            data: visiblePushData(message),
            ...(isSecretPush(message)
              // Subtitle rides the spread above like the title
              // did. A secret alert strips it with the image,
              // so no room or sender line shows beside the
              // steps copy on the Expo route either.
              ? { subtitle: undefined, richContent: undefined, channelId: 'oakawol-steps', categoryId: 'oakawol-health' }
              : {}),
          };
          const capped = visible.badge === undefined || message.ackOnly
            ? { ...visible, badge: undefined }
            : { ...visible, badge: cappedPushBadge(visible.badge) };
          const ack = pushAckData({ ...message, ackRoomId, ackMessageId, ackCreatedAt, ackSeq });
          return ack.roomId && ack.createdAt ? { ...capped, _contentAvailable: true } : capped;
        })),
      });
      const payload = await readProviderJson(response, 1048576).catch(() => null);
      if (!response.ok) continue;
      const tickets = Array.isArray(payload?.data) ? payload.data : [];
      tickets.forEach((ticket, index) => {
        if (index >= chunk.length) return;
        if (ticket?.status === 'ok') accepted += 1;
        if (ticket?.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') deleteToken(chunk[index].to);
      });
      if (onTickets) {
        const rows = tickets.map((ticket, index) => index < chunk.length && ticket?.status === 'ok' && ticket.id
          ? { ticketId: String(ticket.id), token: chunk[index].to } : null).filter(Boolean);
        if (rows.length) { try { onTickets(rows); } catch {} }
      }
    } catch { /* best effort */ }
  }
  return accepted;
}

export async function checkExpoReceipts(rows, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const deleteToken = options.deleteToken || (() => undefined);
  const done = [];
  const clean = (rows || []).filter(row => row?.ticketId && row?.token).slice(0, 1000);
  for (let start = 0; start < clean.length; start += 100) {
    const chunk = clean.slice(start, start + 100);
    try {
      const response = await fetchImpl('https://exp.host/--/api/v2/push/getReceipts', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ids: chunk.map(row => row.ticketId) }),
      });
      const payload = await readProviderJson(response, 1048576).catch(() => null);
      if (!response.ok) continue;
      const receipts = payload?.data && typeof payload.data === 'object' ? payload.data : {};
      for (const row of chunk) {
        const receipt = receipts[row.ticketId];
        // Missing or malformed entries are pending, not final. Keep them for retry.
        if (receipt?.status !== 'ok' && receipt?.status !== 'error') continue;
        if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') deleteToken(row.token, row);
        done.push(row.ticketId);
      }
    } catch {}
  }
  return done;
}

export async function sendPushMessages(messages, options = {}) {
  const config = options.config || pushConfigFromEnv(options.env);
  const fetchImpl = options.fetchImpl || fetch;
  const deleteToken = options.deleteToken || (() => undefined);
  const expoMessages = [];
  let accepted = 0;
  const directJobs = [];
  const failures = {};
  const noteFailure = code => { failures[code] = (failures[code] || 0) + 1; };
  const queueDirect = (message, kind, run) => {
    directJobs.push({ message, kind, run });
  };
  const runDirect = async ({ message, kind, run }) => {
    const result = await Promise.resolve().then(run).catch(error => ({
      ok: false,
      invalidToken: false,
      errorCode: /authentication/i.test(String(error?.message || '')) ? 'FCM_AUTH_FAILED' : 'FCM_NETWORK_FAILED',
    }));
    return { message, kind, result };
  };
  for (const message of messages) {
    if (message.tokenType === 'native' && message.platform === 'android' && config.fcm) {
      // Visible alert plus silent delivered wake. Muted rooms get the
      // silent wake only, so double grey still arrives with no banner.
      if (!message.ackOnly) queueDirect(message, 'visible', () => sendFcm(message, config.fcm, fetchImpl));
      if (hasPushAck(message)) {
        queueDirect(message, 'delivered', () => sendFcm(message, config.fcm, fetchImpl, fcmDeliveredPayload(message)));
      } else if (message.ackOnly) {
        noteFailure('FCM_ACK_DATA_MISSING');
      }
    } else if (message.tokenType === 'native' && message.platform === 'ios' && config.apns) {
      if (!message.ackOnly) {
        queueDirect(message, 'visible', () => sendApns(message, config.apns, apnsPayload(message), options.apnsConnect));
        // A normal visible alert carries its own ack data. A
        // secret visible alert carries no ids, so its delivered
        // ack rides a separate silent wake beside it.
        if (isSecretPush(message) && hasPushAck(message)) {
          queueDirect(message, 'delivered', () => sendApns(message, config.apns, apnsDeliveredPayload(message), options.apnsConnect));
        }
      } else if (hasPushAck(message)) {
        queueDirect(message, 'delivered', () => sendApns(message, config.apns, apnsDeliveredPayload(message), options.apnsConnect));
      }
    } else if (message.tokenType !== 'native' && config.expo && !message.ackOnly) {
      // Expo ack limitation, deliberate: a separate silent Expo
      // data message is not sent for muted or foreground rooms.
      // It cannot be proven from the server that Expo would keep
      // such a message banner free on both platforms and never
      // reveal a secret room through it, so ack identifiers ride
      // only the native FCM and APNs silent wakes above. Expo
      // token devices repair the delivered tick on next foreground
      // sync instead. Do not add an Expo ack wake without device
      // proof for secret and muted rooms.
      expoMessages.push(message);
    } else if (!message.ackOnly) {
      noteFailure(message.platform === 'android' ? 'FCM_NOT_CONFIGURED' : 'APNS_NOT_CONFIGURED');
    }
  }
  const directResults = [];
  let directCursor = 0;
  const directWorkers = Array.from({ length: Math.min(20, directJobs.length) }, async () => {
    while (directCursor < directJobs.length) {
      const job = directJobs[directCursor];
      directCursor += 1;
      directResults.push(await runDirect(job));
    }
  });
  await Promise.all(directWorkers);
  const acceptedMessages = new Set();
  let ackAttempted = 0;
  let ackAccepted = 0;
  const deletedTokens = new Set();
  for (const { message, kind, result } of directResults) {
    if (kind === 'delivered') ackAttempted += 1;
    if (result.ok) {
      if (kind === 'delivered') ackAccepted += 1;
      // A muted ack only message counts through its delivered wake.
      // A visible message counts through its visible alert.
      if (message.ackOnly ? kind === 'delivered' : kind === 'visible') acceptedMessages.add(message);
    } else {
      noteFailure(kind === 'delivered' ? `${message.platform === 'ios' ? 'APNS' : 'FCM'}_ACK_${result.errorCode || 'FAILED'}` : (result.errorCode || 'PUSH_FAILED'));
    }
    if (result.invalidToken && !deletedTokens.has(message.to)) {
      deletedTokens.add(message.to);
      deleteToken(message.to);
    }
  }
  accepted += acceptedMessages.size;
  accepted += await sendExpo(expoMessages, fetchImpl, deleteToken, options.onExpoTickets);
  if (messages.length && (accepted < messages.length || Object.keys(failures).length || options.logAll)) {
    // Counts and provider error codes only. Never tokens or message text.
    const summary = Object.entries(failures).map(([code, count]) => `${code}:${count}`).join(' ');
    (options.logger || console.log)(`push attempted=${messages.length} accepted=${accepted} ackAttempted=${ackAttempted} ackAccepted=${ackAccepted}${summary ? ` failures=${summary}` : ''}`);
  }
  return { attempted: messages.length, accepted, ackAttempted, ackAccepted, failures };
}
