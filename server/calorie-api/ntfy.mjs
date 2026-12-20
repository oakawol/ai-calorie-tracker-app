import crypto from 'node:crypto';
import { cancelProviderBody } from './server-round5.mjs';

const TOPIC_PATTERN = /^oakawol-[A-Za-z0-9_-]{43}$/;
const USERNAME_PATTERN = /^oakawol_[a-f0-9]{32}$/;
const ROOM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function validPublicBaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function validInternalBaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:'
      && ['127.0.0.1', 'localhost', '::1'].includes(url.hostname)
      && !url.username
      && !url.password
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

export function ntfyConfigFromEnv(env = process.env) {
  const publicBaseUrl = cleanBaseUrl(env.NTFY_PUBLIC_BASE_URL || 'https://calorie.oakawol.online');
  const internalBaseUrl = cleanBaseUrl(env.NTFY_INTERNAL_BASE_URL || 'http://127.0.0.1:2586');
  const adminToken = String(env.NTFY_ADMIN_TOKEN || '').trim();
  const publisherToken = String(env.NTFY_PUBLISHER_TOKEN || '').trim();
  const credentialSecret = String(env.NTFY_CREDENTIAL_SECRET || env.AUTH_SECRET || '');
  const configured = validPublicBaseUrl(publicBaseUrl)
    && validInternalBaseUrl(internalBaseUrl)
    && adminToken.startsWith('tk_')
    && publisherToken.startsWith('tk_')
    && credentialSecret.length >= 32;
  return {
    configured,
    publicBaseUrl: validPublicBaseUrl(publicBaseUrl) ? publicBaseUrl : '',
    internalBaseUrl: validInternalBaseUrl(internalBaseUrl) ? internalBaseUrl : '',
    adminToken,
    publisherToken,
    credentialSecret,
  };
}

export function ntfyConfigured(env = process.env) {
  return ntfyConfigFromEnv(env).configured;
}

export function createNtfyCredentials(randomBytes = crypto.randomBytes) {
  return {
    topic: `oakawol-${randomBytes(32).toString('base64url')}`,
    username: `oakawol_${randomBytes(16).toString('hex')}`,
    password: randomBytes(32).toString('base64url'),
  };
}

export function validNtfyCredentials(value) {
  return Boolean(value
    && TOPIC_PATTERN.test(String(value.topic || ''))
    && USERNAME_PATTERN.test(String(value.username || ''))
    && typeof value.password === 'string'
    && value.password.length >= 32
    && value.password.length <= 128);
}

function credentialKey(secret) {
  return crypto.createHash('sha256')
    .update('oakawol ntfy companion credentials v1\0')
    .update(String(secret || ''))
    .digest();
}

export function encryptNtfyCredentials(credentials, secret) {
  if (!validNtfyCredentials(credentials)) throw new Error('Invalid ntfy credentials');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', credentialKey(secret), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), 'utf8'),
    cipher.final(),
  ]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    data: encrypted.toString('base64url'),
  });
}

export function decryptNtfyCredentials(value, secret) {
  try {
    const parsed = JSON.parse(String(value || ''));
    if (parsed.v !== 1) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      credentialKey(secret),
      Buffer.from(parsed.iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64url')),
      decipher.final(),
    ]);
    const credentials = JSON.parse(decrypted.toString('utf8'));
    return validNtfyCredentials(credentials) ? credentials : null;
  } catch {
    return null;
  }
}

async function ntfyRequest(config, path, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const token = options.token;
  const response = await fetchImpl(`${config.internalBaseUrl}${path}`, {
    method: options.method || 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  cancelProviderBody(response);
  return response;
}

export async function verifyNtfyReadAccess(config, credentials, options = {}) {
  if (!config?.configured || !validNtfyCredentials(credentials)) return false;
  const fetchImpl = options.fetchImpl || fetch;
  try {
    const response = await fetchImpl(`${config.internalBaseUrl}/${credentials.topic}/json?poll=1&since=1s`, {
      method: 'GET',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`,
      },
    });
    cancelProviderBody(response);
    return response.ok;
  } catch {
    return false;
  }
}

export async function provisionNtfyUser(config, credentials, options = {}) {
  if (!config?.configured || !validNtfyCredentials(credentials)) return false;
  let userCreated = false;
  try {
    const created = await ntfyRequest(config, '/v1/users', {
      token: config.adminToken,
      fetchImpl: options.fetchImpl,
      body: { username: credentials.username, password: credentials.password },
    });
    if (!created.ok) return false;
    userCreated = true;
    const access = await ntfyRequest(config, '/v1/users/access', {
      method: 'PUT',
      token: config.adminToken,
      fetchImpl: options.fetchImpl,
      body: {
        username: credentials.username,
        topic: credentials.topic,
        permission: 'read-only',
      },
    });
    if (!access.ok) {
      await deleteNtfyUser(config, credentials.username, options).catch(() => false);
      return false;
    }
    if (!await verifyNtfyReadAccess(config, credentials, options)) {
      await deleteNtfyUser(config, credentials.username, options).catch(() => false);
      return false;
    }
    return true;
  } catch {
    if (userCreated) await deleteNtfyUser(config, credentials.username, options).catch(() => false);
    return false;
  }
}

export async function deleteNtfyUser(config, username, options = {}) {
  if (!config?.configured || !USERNAME_PATTERN.test(String(username || ''))) return false;
  try {
    const response = await ntfyRequest(config, '/v1/users', {
      method: 'DELETE',
      token: config.adminToken,
      fetchImpl: options.fetchImpl,
      body: { username },
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

export async function repairNtfyUser(config, credentials, options = {}) {
  if (!config?.configured || !validNtfyCredentials(credentials)) return false;
  if (await verifyNtfyReadAccess(config, credentials, options)) return true;
  await deleteNtfyUser(config, credentials.username, options).catch(() => false);
  return provisionNtfyUser(config, credentials, options);
}

export function ntfyChatClickUrl(roomId) {
  if (!roomId) return 'oakawol:///chat';
  if (!ROOM_ID_PATTERN.test(String(roomId))) return 'oakawol:///chat';
  return `oakawol:///chat?roomId=${encodeURIComponent(roomId)}`;
}

export async function publishNtfyMessage(config, topic, message, options = {}) {
  if (!config?.configured || !TOPIC_PATTERN.test(String(topic || ''))) return false;
  const secret = message?.secret === true;
  const title = secret ? 'Check your steps.' : String(message?.title || 'Oakawol chat').slice(0, 160);
  const body = secret ? 'Check your steps.' : String(message?.body || 'You have a new chat message.').slice(0, 1000);
  const click = secret ? 'oakawol:///' : String(message?.click || 'oakawol:///chat');
  if (!secret && !click.startsWith('oakawol:///chat')) return false;
  try {
    const response = await ntfyRequest(config, '/', {
      token: config.publisherToken,
      fetchImpl: options.fetchImpl,
      body: {
        topic,
        title,
        message: body,
        priority: !secret && message?.mentioned ? 5 : 4,
        tags: secret ? ['footprints'] : ['speech_balloon'],
        click,
        actions: [{ action: 'view', label: secret ? 'Open app' : 'Open chat', url: click, clear: true }],
      },
    });
    return response.ok;
  } catch {
    return false;
  }
}
