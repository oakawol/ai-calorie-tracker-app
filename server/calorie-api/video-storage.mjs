import crypto from 'node:crypto';
import fs from 'node:fs';
import { cancelProviderBody, readProviderText } from './server-round5.mjs';

// Private Cloudflare R2 storage for chat videos and chat images. Database
// rows and chat logic stay on the private server. This module uses
// the S3 compatible R2 API with SigV4 so the server needs no AWS SDK.
// Credentials are read from the server environment only and are never logged
// or returned by any helper here.

export const R2_FREE_BYTES = 10_000_000_000;
export const R2_STOP_BYTES = 9_500_000_000;
export const R2_ALERT_THRESHOLDS = [
  { level: 'warning', bytes: 7_000_000_000, label: '7 GB' },
  { level: 'high', bytes: 8_500_000_000, label: '8.5 GB' },
  { level: 'stop', bytes: R2_STOP_BYTES, label: '9.5 GB' },
];

const EMPTY_SHA256 = crypto.createHash('sha256').update('').digest('hex');

function cleanEnv(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validEndpoint(value, allowLocal) {
  let parsed;
  try { parsed = new URL(value); } catch { return null; }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  if (parsed.protocol === 'https:' && /(^|\.)r2\.cloudflarestorage\.com$/i.test(parsed.hostname)) {
    return parsed.toString().replace(/\/+$/, '');
  }
  if (allowLocal && parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    return parsed.toString().replace(/\/+$/, '');
  }
  return null;
}

export function r2ConfigFromEnv(env = process.env) {
  const accountId = cleanEnv(env.R2_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID || env.CF_ACCOUNT_ID);
  const bucket = cleanEnv(env.R2_BUCKET);
  const accessKeyId = cleanEnv(env.R2_ACCESS_KEY_ID);
  const secretAccessKey = cleanEnv(env.R2_SECRET_ACCESS_KEY);
  const allowLocal = env.R2_ALLOW_LOCAL_ENDPOINT === '1';
  const endpointInput = cleanEnv(env.R2_ENDPOINT)
    || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  const endpoint = endpointInput ? validEndpoint(endpointInput, allowLocal) : null;
  const missing = [];
  if (!/^[a-f0-9]{32}$/i.test(accountId)) missing.push('R2_ACCOUNT_ID');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) missing.push('R2_BUCKET');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (!endpoint) missing.push('R2_ENDPOINT');
  const ttl = Number(env.R2_SIGNED_URL_TTL_SECONDS || 600);
  return {
    configured: missing.length === 0,
    missing,
    accountId,
    bucket,
    accessKeyId,
    secretAccessKey,
    endpoint: endpoint || '',
    signedUrlTtlSeconds: Number.isFinite(ttl) ? Math.min(3600, Math.max(60, Math.floor(ttl))) : 600,
    migrationEnabled: env.R2_MIGRATION_ENABLED !== '0',
    orphanCleanupEnabled: env.R2_ORPHAN_CLEANUP_ENABLED !== '0',
  };
}

export function r2AlertLevel(usedBytes) {
  if (!Number.isSafeInteger(usedBytes) || usedBytes < 0) return { level: 'stop', bytes: R2_STOP_BYTES, label: 'Storage usage unknown' };
  const used = usedBytes;
  let alert = null;
  for (const threshold of R2_ALERT_THRESHOLDS) {
    if (used >= threshold.bytes) alert = threshold;
  }
  return alert;
}

export function r2CanStore(usedBytes, reservedBytes, nextBytes) {
  if (![usedBytes, reservedBytes, nextBytes].every(value => Number.isSafeInteger(value) && value >= 0)) return false;
  return nextBytes > 0 && usedBytes + reservedBytes + nextBytes <= R2_STOP_BYTES;
}

export function makeR2VideoKey(date = new Date(), randomHex = crypto.randomBytes(16).toString('hex')) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const random = String(randomHex).toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 32).padEnd(32, '0');
  return `videos/${year}/${month}/${random}.mp4`;
}

export function validR2VideoKey(key) {
  return typeof key === 'string' && /^videos\/\d{4}\/\d{2}\/[a-f0-9]{32}\.mp4$/.test(key);
}

const R2_IMAGE_EXTENSIONS = new Set(['jpg', 'png', 'webp', 'heic', 'heif', 'avif', 'gif', 'tif', 'bmp', 'svg']);
export function makeR2ImageKey(variant = 'original', extension = 'jpg', date = new Date(), randomHex = crypto.randomBytes(16).toString('hex')) {
  const safeVariant = ['original', 'preview', 'thumb'].includes(variant) ? variant : 'original';
  const safeExtension = R2_IMAGE_EXTENSIONS.has(String(extension).toLowerCase()) ? String(extension).toLowerCase() : 'jpg';
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const random = String(randomHex).toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 32).padEnd(32, '0');
  return `images/${safeVariant}/${year}/${month}/${random}.${safeExtension}`;
}

export function validR2ImageKey(key) {
  return typeof key === 'string' && /^images\/(original|preview|thumb)\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(jpg|png|webp|heic|heif|avif|gif|tif|bmp|svg)$/.test(key);
}

export function validR2ObjectKey(key) {
  return validR2VideoKey(key) || validR2ImageKey(key);
}

function encodeS3Component(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeS3Path(value) {
  return String(value).split('/').map(encodeS3Component).join('/');
}

function canonicalQuery(query = {}) {
  return Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => [encodeS3Component(name), encodeS3Component(value)])
    .sort(([aName, aValue], [bName, bValue]) => aName === bName
      ? (aValue < bValue ? -1 : aValue > bValue ? 1 : 0)
      : (aName < bName ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
}

function amzDate(date) {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function signingKey(secretAccessKey, dateStamp) {
  const dateKey = crypto.createHmac('sha256', `AWS4${secretAccessKey}`).update(dateStamp).digest();
  const regionKey = crypto.createHmac('sha256', dateKey).update('auto').digest();
  const serviceKey = crypto.createHmac('sha256', regionKey).update('s3').digest();
  return crypto.createHmac('sha256', serviceKey).update('aws4_request').digest();
}

function objectUrl(config, key = '') {
  const base = `${config.endpoint}/${encodeS3Component(config.bucket)}`;
  return key ? `${base}/${encodeS3Path(key)}` : base;
}

export function signR2Request(config, {
  method = 'GET',
  key = '',
  query = {},
  headers = {},
  payloadHash = EMPTY_SHA256,
  date = new Date(),
} = {}) {
  if (!config?.configured) throw new Error('R2 storage is not configured.');
  const url = new URL(objectUrl(config, key));
  const stamp = amzDate(date);
  const dateStamp = stamp.slice(0, 8);
  const normalizedHeaders = new Map();
  normalizedHeaders.set('host', url.host);
  normalizedHeaders.set('x-amz-content-sha256', payloadHash);
  normalizedHeaders.set('x-amz-date', stamp);
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (lower === 'host' || lower === 'authorization') continue;
    normalizedHeaders.set(lower, String(value).trim().replace(/\s+/g, ' '));
  }
  const signedHeaderNames = [...normalizedHeaders.keys()].filter(name => name !== 'content-length').sort();
  const canonicalHeaders = signedHeaderNames
    .map(name => `${name}:${normalizedHeaders.get(name)}\n`)
    .join('');
  const queryString = canonicalQuery(query);
  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    queryString,
    canonicalHeaders,
    signedHeaderNames.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    stamp,
    scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest('hex');
  const requestHeaders = {};
  for (const [name, value] of normalizedHeaders) {
    if (name !== 'host') requestHeaders[name] = value;
  }
  requestHeaders.authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaderNames.join(';')}, Signature=${signature}`;
  return {
    url: queryString ? `${url.toString()}?${queryString}` : url.toString(),
    headers: requestHeaders,
    canonicalRequest,
    signedHeaders: signedHeaderNames,
  };
}

export function presignR2Get(config, key, expiresSeconds = config?.signedUrlTtlSeconds || 600, date = new Date()) {
  if (!config?.configured) throw new Error('R2 storage is not configured.');
  if (!validR2ObjectKey(key)) throw new Error('R2 object key is not valid.');
  const expires = Math.min(604800, Math.max(1, Math.floor(Number(expiresSeconds) || 600)));
  const url = new URL(objectUrl(config, key));
  const stamp = amzDate(date);
  const dateStamp = stamp.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const query = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
    'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
  };
  const queryString = canonicalQuery(query);
  const canonicalRequest = [
    'GET',
    url.pathname,
    queryString,
    `host:${url.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    stamp,
    scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest('hex');
  return {
    url: `${url.toString()}?${queryString}&X-Amz-Signature=${signature}`,
    expiresAt: date.getTime() + expires * 1000,
  };
}

function xmlValue(block, tag) {
  const match = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  if (!match) return '';
  return match[1]
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseR2ListXml(xml) {
  const text = String(xml || '');
  const objects = [];
  for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const block = match[1];
    const key = xmlValue(block, 'Key');
    if (!key) continue;
    objects.push({
      key,
      bytes: Math.max(0, Number(xmlValue(block, 'Size')) || 0),
      lastModified: Date.parse(xmlValue(block, 'LastModified')) || 0,
      etag: xmlValue(block, 'ETag').replace(/^"|"$/g, ''),
    });
  }
  return {
    objects,
    truncated: xmlValue(text, 'IsTruncated') === 'true',
    nextContinuationToken: xmlValue(text, 'NextContinuationToken') || null,
  };
}

export class R2StorageError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'R2StorageError';
    this.status = status;
    this.code = code;
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class R2VideoStorage {
  constructor(config, fetchImpl = fetch, options = {}) {
    this.config = config;
    this.fetch = fetchImpl;
    this.timeoutMs = options.timeoutMs || 120000;
    this.retryDelayMs = options.retryDelayMs ?? 750;
  }

  get configured() {
    return Boolean(this.config?.configured);
  }

  async request({ method, key = '', query = {}, headers = {}, payloadHash = EMPTY_SHA256, body = null, timeoutMs }) {
    if (!this.configured) throw new R2StorageError('R2 storage is not configured.');
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const signed = signR2Request(this.config, { method, key, query, headers, payloadHash });
      try {
        const response = await this.fetch(signed.url, {
          method,
          headers: signed.headers,
          body: typeof body === 'function' ? body() : body,
          duplex: body ? 'half' : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs || this.timeoutMs),
        });
        if (response.ok || response.status === 404) return response;
        const text = await readProviderText(response, 262144).catch(() => '');
        const code = xmlValue(text, 'Code');
        lastError = new R2StorageError(`R2 ${method} failed with HTTP ${response.status}.`, response.status, code);
        if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 1) throw lastError;
      } catch (error) {
        if (error instanceof R2StorageError && ![429, 500, 502, 503, 504].includes(error.status)) throw error;
        lastError = error instanceof R2StorageError
          ? error
          : new R2StorageError(`R2 ${method} could not finish.`);
        if (attempt === 1) throw lastError;
      }
      if (this.retryDelayMs) await sleep(this.retryDelayMs * (attempt + 1));
    }
    throw lastError || new R2StorageError(`R2 ${method} could not finish.`);
  }

  async putFile(key, filePath, { bytes, mimeType = 'video/mp4', sha256 = '' } = {}) {
    if (!validR2ObjectKey(key)) throw new R2StorageError('R2 object key is not valid.');
    const size = Number(bytes) || fs.statSync(filePath).size;
    const headers = {
      'content-length': String(size),
      'content-type': mimeType,
    };
    if (/^[a-f0-9]{64}$/.test(sha256)) headers['x-amz-meta-sha256'] = sha256;
    const response = await this.request({
      method: 'PUT',
      key,
      headers,
      payloadHash: 'UNSIGNED-PAYLOAD',
      body: () => fs.createReadStream(filePath),
      timeoutMs: Math.max(this.timeoutMs, 180000),
    });
    cancelProviderBody(response);
    return { key, bytes: size, etag: response.headers.get('etag')?.replace(/^"|"$/g, '') || '' };
  }

  async getFile(key, filePath, { bytes = 0, sha256 = '' } = {}) {
    if (!validR2ObjectKey(key)) throw new R2StorageError('R2 object key is not valid.');
    const response = await this.request({ method: 'GET', key, timeoutMs: Math.max(this.timeoutMs, 180000) });
    if (response.status === 404 || !response.body) throw new R2StorageError('R2 object was not found.', 404);
    const expectedBytes = Math.max(0, Math.floor(Number(bytes) || 0));
    const declaredBytes = Number(response.headers.get('content-length'));
    if (expectedBytes && Number.isFinite(declaredBytes) && declaredBytes > expectedBytes) {
      await cancelProviderBody(response);
      throw new R2StorageError('R2 object verification failed.');
    }
    const hash = crypto.createHash('sha256');
    let received = 0;
    const output = fs.createWriteStream(filePath, { mode: 0o600 });
    let streamError = null;
    output.on('error', err => { streamError = err; });
    try {
      for await (const chunk of response.body) {
        if (streamError) throw streamError;
        const buffer = Buffer.from(chunk);
        received += buffer.length;
        if (expectedBytes && received > expectedBytes) {
          throw new R2StorageError('R2 object verification failed.');
        }
        hash.update(buffer);
        if (!output.write(buffer)) {
          if (streamError) throw streamError;
          await new Promise((resolve, reject) => {
            if (streamError) { reject(streamError); return; }
            const cleanup = () => {
              output.off('drain', onDrain);
              output.off('error', onError);
              output.off('close', onClose);
            };
            const onDrain = () => { cleanup(); resolve(); };
            const onError = err => { cleanup(); reject(err); };
            const onClose = () => {
              cleanup();
              reject(streamError || new Error('Output stream closed before draining.'));
            };
            output.once('drain', onDrain);
            output.once('error', onError);
            output.once('close', onClose);
          });
        }
      }
      if (streamError) throw streamError;
      await new Promise((resolve, reject) => {
        if (streamError) { reject(streamError); return; }
        output.end(error => {
          const failure = error || streamError;
          if (failure) reject(failure);
          else resolve();
        });
      });
    } catch (error) {
      output.destroy();
      try { fs.unlinkSync(filePath); } catch {}
      throw error;
    }
    const digest = hash.digest('hex');
    if ((bytes && received !== bytes) || (/^[a-f0-9]{64}$/.test(sha256) && digest !== sha256)) {
      try { fs.unlinkSync(filePath); } catch {}
      throw new R2StorageError('R2 object verification failed.');
    }
    return { key, bytes: received, sha256: digest };
  }

  async head(key) {
    if (!validR2ObjectKey(key)) throw new R2StorageError('R2 object key is not valid.');
    const response = await this.request({ method: 'HEAD', key, timeoutMs: 30000 });
    if (response.status === 404) return null;
    return {
      key,
      bytes: Math.max(0, Number(response.headers.get('content-length')) || 0),
      mimeType: response.headers.get('content-type') || '',
      sha256: response.headers.get('x-amz-meta-sha256') || '',
      etag: response.headers.get('etag')?.replace(/^"|"$/g, '') || '',
    };
  }

  async delete(key) {
    if (!validR2ObjectKey(key)) throw new R2StorageError('R2 object key is not valid.');
    const response = await this.request({ method: 'DELETE', key, timeoutMs: 30000 });
    cancelProviderBody(response);
    return true;
  }

  async list(prefix = 'videos/', continuationToken = null) {
    const query = {
      'list-type': '2',
      'max-keys': '1000',
      prefix,
    };
    if (continuationToken) query['continuation-token'] = continuationToken;
    const response = await this.request({ method: 'GET', query, timeoutMs: 30000 });
    if (!response.ok) throw new R2StorageError(`R2 list failed with HTTP ${response.status}.`, response.status);
    return parseR2ListXml(await readProviderText(response, 4 * 1024 * 1024));
  }

  presignGet(key, expiresSeconds) {
    return presignR2Get(this.config, key, expiresSeconds);
  }
}

export const R2ObjectStorage = R2VideoStorage;
