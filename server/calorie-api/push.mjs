import { readProviderJson } from './server-round5.mjs';
import { appendCappedText } from './server-round10.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import {
  apnsErrorCode, apnsProviderTokenRejected, cappedPushBadge,
} from './server-round17.mjs';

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
    expiresAt: Date.now() + Math.max(60, Number(body.expires_in || 3600) - 60) * 1000,
    key: cacheKey,
  };
  return fcmAccess.token;
}

function stringData(data = {}) {
  return Object.fromEntries(Object.entries(data)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, String(value)]));
}

export function fcmDeliveredPayload(message) {
  const roomId = String(message.data?.roomId || '');
  const createdAt = String(message.data?.createdAt || '');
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
        messageId: message.data?.messageId,
        createdAt,
      }),
      android: {
        priority: 'HIGH',
        ttl: `${Number(message.ttl || 86400)}s`,
        // One queued wake per room is enough. The newest createdAt
        // marks every earlier message delivered without marking read.
        collapse_key: roomId ? `chat-delivered-${roomId}` : undefined,
        direct_boot_ok: true,
      },
    },
  };
}

export function fcmPayload(message) {
  const channelId = message.channelId || 'oakawol-chat';
  return {
    message: {
      token: message.to,
      notification: { title: message.title, body: message.body },
      data: stringData({ channelId, categoryId: message.categoryId || 'oakawol-chat', ...message.data }),
      android: {
        priority: 'HIGH',
        ttl: `${Number(message.ttl || 86400)}s`,
        notification: {
          channel_id: channelId,
          sound: 'default',
          visibility: 'PUBLIC',
          notification_count: cappedPushBadge(message.badge) || undefined,
          // One tag per message. A room tag replaced the previous tray
          // notification, so a burst could hide every earlier alert.
          // No click_action: FCM_PLUGIN_ACTIVITY belongs to a Cordova
          // plugin this app does not ship. Expo forwards taps itself.
          tag: message.data?.messageId ? `message-${message.data.messageId}` : undefined,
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

let apnsJwt = { token: '', issuedAt: 0, key: '' };
function apnsAuthorization(config, forceFresh = false) {
  const cacheKey = `${config.teamId}:${config.keyId}:${keyFingerprint(config.key)}`;
  if (!forceFresh && apnsJwt.token && apnsJwt.key === cacheKey && Date.now() - apnsJwt.issuedAt < 45 * 60 * 1000) return apnsJwt.token;
  const token = signJwt(
    { alg: 'ES256', kid: config.keyId, typ: 'JWT' },
    { iss: config.teamId, iat: Math.floor(Date.now() / 1000) },
    config.key,
    'ES256',
  );
  apnsJwt = { token, issuedAt: Date.now(), key: cacheKey };
  return token;
}
function invalidateApnsAuthorization(token) {
  // Only the token Apple rejected is dropped. A newer token minted
  // by a parallel send stays cached.
  if (apnsJwt.token === token) apnsJwt = { token: '', issuedAt: 0, key: '' };
}

export function apnsDeliveredPayload(message) {
  return {
    aps: {
      'content-available': 1,
    },
    ...stringData({
      type: 'chat_delivered',
      roomId: message.data?.roomId,
      messageId: message.data?.messageId,
      createdAt: message.data?.createdAt,
    }),
  };
}

export function apnsPayload(message) {
  return {
    aps: {
      alert: { title: message.title, body: message.body },
      sound: 'default',
      badge: cappedPushBadge(message.badge),
      category: message.categoryId || 'oakawol-chat',
      'mutable-content': 1,
      'content-available': 1,
      'thread-id': message.data?.roomId || 'oakawol-chat',
    },
    ...stringData(message.data),
  };
}

// One HTTP/2 session per APNs host, reused across sends. Apple
// expects connection reuse and a fresh TLS plus HTTP/2 handshake per
// notification was slow and could trip provider limits. A session
// that errors, closes or gets a GOAWAY is evicted so the next send
// opens a fresh one. The connect function is injectable for tests.
const apnsSessions = new Map();
function apnsSession(host, connectImpl) {
  const cached = apnsSessions.get(host);
  if (cached && !cached.destroyed && !cached.closed) return cached;
  const client = connectImpl(host);
  apnsSessions.set(host, client);
  const evict = () => {
    if (apnsSessions.get(host) === client) apnsSessions.delete(host);
  };
  client.on('error', evict);
  client.on('close', evict);
  client.on('goaway', evict);
  return client;
}
function dropApnsSession(host, client) {
  if (apnsSessions.get(host) === client) apnsSessions.delete(host);
  try { client.destroy(); } catch {}
}

function sendApnsOnce(message, config, payload, connectImpl, forceFreshToken) {
  return new Promise(resolve => {
    let settled = false;
    const finish = result => { if (!settled) { settled = true; resolve(result); } };
    let authorization;
    try { authorization = apnsAuthorization(config, forceFreshToken); } catch {
      finish({ ok: false, status: 0, errorCode: 'APNS_AUTH_FAILED', invalidToken: false });
      return;
    }
    let client;
    try { client = apnsSession(config.host, connectImpl); } catch {
      finish({ ok: false, status: 0, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
      return;
    }
    const isBackground = !payload?.aps?.alert && payload?.aps?.['content-available'] === 1;
    let request;
    try {
      request = client.request({
        ':method': 'POST',
        ':path': `/3/device/${encodeURIComponent(message.to)}`,
        authorization: `bearer ${authorization}`,
        'apns-topic': config.bundleId,
        'apns-push-type': isBackground ? 'background' : 'alert',
        'apns-priority': isBackground ? '5' : '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + Number(message.ttl || 86400)),
        'content-type': 'application/json',
      });
    } catch {
      dropApnsSession(config.host, client);
      finish({ ok: false, status: 0, errorCode: 'APNS_NETWORK_FAILED', invalidToken: false, authorization });
      return;
    }
    const timer = setTimeout(() => {
      try { request.close(); } catch {}
      dropApnsSession(config.host, client);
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
      dropApnsSession(config.host, client);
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
    request.end(JSON.stringify(payload));
  });
}

async function sendApns(message, config, payload = apnsPayload(message), connectImpl = host => http2.connect(host)) {
  const first = await sendApnsOnce(message, config, payload, connectImpl, false);
  if (!apnsProviderTokenRejected(first.status, first.reason)) {
    const { authorization, reason, ...result } = first;
    return result;
  }
  // The cached provider token was rejected. Drop exactly that token
  // and retry once with a fresh JWT on the same session.
  invalidateApnsAuthorization(first.authorization);
  const second = await sendApnsOnce(message, config, payload, connectImpl, true);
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
        body: JSON.stringify(chunk.map(({ tokenType, platform, ackOnly, ...message }) => {
          const capped = message.badge === undefined ? message : { ...message, badge: cappedPushBadge(message.badge) };
          return capped.data?.roomId && capped.data?.createdAt ? { ...capped, _contentAvailable: true } : capped;
        })),
      });
      const payload = await readProviderJson(response, 1048576).catch(() => null);
      const tickets = Array.isArray(payload?.data) ? payload.data : [];
      tickets.forEach((ticket, index) => {
        if (ticket?.status === 'ok') accepted += 1;
        if (ticket?.details?.error === 'DeviceNotRegistered') deleteToken(chunk[index].to);
      });
      if (onTickets) {
        const rows = tickets.map((ticket, index) => ticket?.status === 'ok' && ticket.id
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
      const receipts = payload?.data && typeof payload.data === 'object' ? payload.data : {};
      for (const row of chunk) {
        const receipt = receipts[row.ticketId];
        if (!receipt) continue;
        if (receipt.details?.error === 'DeviceNotRegistered') deleteToken(row.token);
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
      if (message.data?.roomId && message.data?.createdAt) {
        queueDirect(message, 'delivered', () => sendFcm(message, config.fcm, fetchImpl, fcmDeliveredPayload(message)));
      } else if (message.ackOnly) {
        noteFailure('FCM_ACK_DATA_MISSING');
      }
    } else if (message.tokenType === 'native' && message.platform === 'ios' && config.apns) {
      if (!message.ackOnly) {
        queueDirect(message, 'visible', () => sendApns(message, config.apns, apnsPayload(message), options.apnsConnect));
      } else if (message.data?.roomId && message.data?.createdAt) {
        queueDirect(message, 'delivered', () => sendApns(message, config.apns, apnsDeliveredPayload(message), options.apnsConnect));
      }
    } else if (message.tokenType !== 'native' && config.expo && !message.ackOnly) {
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
