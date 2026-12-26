// Round 18 server helpers. Pure functions and small state holders so
// the rules can be tested without booting the server. server.mjs,
// push.mjs and room-media-formats.mjs wire them in.

// Global per user media cap across every room. The old cap was 4 GiB
// per room, so 200 rooms meant up to 800 GiB for one account. The
// same 4 GiB now covers all rooms together, counting original plus
// preview bytes the same way the room quota query does. Documents
// have no preview copy, so their preview bytes never count.
export const USER_MEDIA_MAX_BYTES = 4 * 1024 * 1024 * 1024;
export const USER_MEDIA_MAX_COUNT = 10000;
export const GLOBAL_USER_MEDIA_QUOTA_SQL = `SELECT
    COUNT(*) AS user_count,
    COALESCE(SUM(COALESCE(media_original_bytes, bytes, 0)
      + CASE WHEN kind = 'document' THEN 0 ELSE COALESCE(media_preview_bytes, 0) END), 0) AS user_bytes
  FROM room_messages INDEXED BY room_messages_user_media_quota
  WHERE user_id = ? AND mime_type IS NOT NULL AND deleted = 0`;

export function globalUserMediaQuotaDenied({ storedBytes = 0, storedCount = 0, reservedBytes = 0, reservedCount = 0, addBytes = 0 } = {}) {
  const bytes = Math.max(0, Math.floor(Number(addBytes) || 0));
  const totalBytes = (Number(storedBytes) || 0) + (Number(reservedBytes) || 0) + bytes;
  const totalCount = (Number(storedCount) || 0) + (Number(reservedCount) || 0);
  if (totalCount >= USER_MEDIA_MAX_COUNT || totalBytes > USER_MEDIA_MAX_BYTES) {
    return {
      status: 507,
      code: 'user_media_quota_full',
      error: 'Your media space across all chats is full. Delete some old media first.',
    };
  }
  return null;
}

// Numeric request guards. Number('abc') is NaN and Math.min or
// Math.max with NaN stays NaN, so a bad limit reached SQL and a bad
// duration was stored as NaN. Every value here lands on a finite
// integer inside its range, whatever the client sent.
export function safeLimit(value, fallback, max) {
  const parsed = Number(value);
  const base = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  return Math.min(max, Math.max(1, base));
}

export function safeDurationMs(value, maxMs) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(maxMs, Math.floor(parsed));
}

export function safeCursorInt(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

export function safeDeclaredBytes(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

export function safeDimension(value, maxSide = 20000) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(maxSide, Math.round(parsed));
}

// SVG canvas size. A tiny SVG can declare a 100000 by 100000 canvas
// and the preview rasteriser would try to allocate it. The root svg
// width and height, a style width and height, and the viewBox all
// feed the intrinsic size, so all of them are read. The cap matches
// the raster image cap: 20000 a side and 100 megapixels in total.
// Nested svg viewports get the same check. Plain shapes do not,
// because their coordinates are scaled into the root canvas.
export const SVG_MAX_SIDE = 20000;
export const SVG_MAX_PIXELS = 100000000;
const SVG_UNIT_PX = {
  px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54,
  in: 96, em: 16, rem: 16,
};

function decodeSvgNumericEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

export function parseSvgLength(value) {
  if (value === undefined || value === null) return null;
  const match = /^\s*\+?([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)\s*(px|pt|pc|mm|cm|in|em|rem|%)?\s*$/i
    .exec(decodeSvgNumericEntities(value));
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  const unit = (match[2] || 'px').toLowerCase();
  // A percent size resolves against the viewport, not the file, so
  // it carries no intrinsic pixel size of its own.
  if (unit === '%') return null;
  return amount * SVG_UNIT_PX[unit];
}

function decodeSvgCss(value) {
  return decodeSvgNumericEntities(value)
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&sol;/gi, '/')
    .replace(/&bsol;/gi, '\\')
    .replace(/&amp;/gi, '&')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');
}

function svgTagAttributes(tag) {
  const attributes = {};
  const pattern = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    // Namespace prefixes do not change what an attribute means to
    // the rasteriser, so keep only the local name.
    const localName = match[1].toLowerCase().split(':').pop();
    attributes[localName] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attributes;
}

function svgStyleLength(style, property) {
  if (!style) return undefined;
  const target = property.toLowerCase();
  let normalValue;
  let importantValue;
  for (const declaration of decodeSvgCss(style).split(';')) {
    const colonIndex = declaration.indexOf(':');
    if (colonIndex === -1) continue;
    const name = declaration.slice(0, colonIndex).trim().toLowerCase();
    if (name !== target) continue;
    const rawValue = declaration.slice(colonIndex + 1).trim();
    const importantMatch = /^(.*?)\s*!\s*important\s*$/i.exec(rawValue);
    if (importantMatch) {
      importantValue = importantMatch[1].trim();
    } else if (!rawValue.includes('!')) {
      normalValue = rawValue;
    }
  }
  return importantValue !== undefined ? importantValue : normalValue;
}

export function svgCanvasDimensions(attributes) {
  const styleWidth = svgStyleLength(attributes.style, 'width');
  const styleHeight = svgStyleLength(attributes.style, 'height');
  let width = parseSvgLength(styleWidth !== undefined ? styleWidth : attributes.width);
  let height = parseSvgLength(styleHeight !== undefined ? styleHeight : attributes.height);
  const explicitWidth = styleWidth !== undefined ? styleWidth : attributes.width;
  const explicitHeight = styleHeight !== undefined ? styleHeight : attributes.height;
  // An explicit zero, negative, or unparseable non-percent canvas is rejected.
  for (const explicit of [explicitWidth, explicitHeight]) {
    if (explicit === undefined) continue;
    const parsed = parseSvgLength(explicit);
    if (parsed !== null) {
      if (parsed <= 0) return null;
      continue;
    }
    const percentMatch = /^\s*\+?([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)\s*%\s*$/i
      .exec(decodeSvgNumericEntities(explicit));
    if (!percentMatch) return null;
    const percentAmount = Number(percentMatch[1]);
    if (!Number.isFinite(percentAmount) || percentAmount <= 0) return null;
  }
  let viewBoxWidth = null;
  let viewBoxHeight = null;
  if (attributes.viewbox) {
    const parts = decodeSvgNumericEntities(attributes.viewbox)
      .trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      viewBoxWidth = parts[2];
      viewBoxHeight = parts[3];
    }
  }
  if (width === null && height === null) {
    width = viewBoxWidth;
    height = viewBoxHeight;
  } else if (width === null && viewBoxWidth && viewBoxHeight) {
    width = height * (viewBoxWidth / viewBoxHeight);
  } else if (height === null && viewBoxWidth && viewBoxHeight) {
    height = width * (viewBoxHeight / viewBoxWidth);
  }
  // No intrinsic size at all. Rasterisers fall back to a small
  // default canvas, which is well inside the cap.
  if (width === null && height === null) return { width: 300, height: 150 };
  if (width === null) width = 300;
  if (height === null) height = 150;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width, height };
}

export function svgDimensionsSafe(text) {
  const source = String(text || '');
  // A namespace prefixed svg element is still an svg viewport.
  const tagPattern = /<(?:[A-Za-z_][\w.-]*:)?svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let found = false;
  for (const match of source.matchAll(tagPattern)) {
    found = true;
    const dimensions = svgCanvasDimensions(svgTagAttributes(match[0]));
    if (!dimensions) return false;
    if (dimensions.width > SVG_MAX_SIDE || dimensions.height > SVG_MAX_SIDE) return false;
    if (dimensions.width * dimensions.height > SVG_MAX_PIXELS) return false;
  }
  return found;
}

// Health detail is operator recon: model names, provider state,
// storage counts and queue depths. Only a direct loopback call or a
// signed in admin on the allowlist may read it. Any other signed in
// user gets the same minimal answer as the public. A proxied public
// request always carries x-forwarded-for, so it can never pass as
// direct loopback.
export function parseHealthAdminEmails(value) {
  return new Set(String(value || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(email => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)));
}

export function healthDetailAllowed({ remoteAddress = '', forwardedFor = '', email = '', adminEmails = new Set() } = {}) {
  if (email && adminEmails.has(String(email).trim().toLowerCase())) return true;
  if (forwardedFor) return false;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remoteAddress);
}

// The one storage fact the app shows a signed in user. Configured,
// used, free and the alert level, nothing about models, providers,
// queues or object counts.
export function minimalStoragePayload(status) {
  const source = status && typeof status === 'object' ? status : {};
  const number = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  };
  return {
    ok: true,
    videoStorage: {
      configured: source.configured === true,
      usedBytes: number(source.usedBytes),
      freeBytes: number(source.freeBytes),
      alertLevel: ['warning', 'high', 'stop'].includes(source.alertLevel) ? source.alertLevel : null,
    },
  };
}

// Secret room push data. The type marker is a plain string on
// purpose: FCM and APNs data values are stringified on the wire, so
// a boolean secret flag alone arrives as the text "true" and a
// strict boolean check on the phone misses it. The distinct type
// survives every provider, and the tap target stays Home.
export const SECRET_PUSH_TYPE = 'secret_steps';
// Visible data only: Home, the type marker and the flag. Room and
// message identifiers never ride the tappable alert. They travel
// outside the visible data and ride only the silent delivered wake.
export function secretPushData() {
  return { url: '/', type: SECRET_PUSH_TYPE, secret: true };
}
export function isSecretPushData(data) {
  return data?.type === SECRET_PUSH_TYPE || data?.secret === true || data?.secret === 'true';
}

// A reply quote for a viewer who deleted the target for themselves.
// The quote collapses to the same deleted shape as a message deleted
// for everyone, with no text, file name, duration or media shape.
export function scrubbedReplyQuote(reply) {
  if (!reply) return null;
  return {
    id: reply.id,
    userId: reply.userId,
    senderName: reply.senderName,
    kind: 'deleted',
    text: '',
    deleted: true,
    durationMs: 0,
    bytes: 0,
  };
}
export function scrubMessageReplyQuote(message) {
  if (!message?.replyTo || message.replyTo.deleted) return message;
  return { ...message, replyTo: scrubbedReplyQuote(message.replyTo) };
}

// APNs provider token cache with single flight minting. When Apple
// rejects a token, many parallel sends can see the same rejection.
// Only the first one mints. The rest find a cached token that is not
// the rejected one and reuse it, so Apple never sees a burst of
// fresh provider tokens for one expiry.
export const APNS_JWT_MAX_AGE_MS = 45 * 60 * 1000;
export class ApnsTokenCache {
  constructor({ maxAgeMs = APNS_JWT_MAX_AGE_MS } = {}) {
    this.maxAgeMs = maxAgeMs;
    this.entry = { token: '', issuedAt: 0, key: '' };
  }

  get({ cacheKey, forceFresh = false, rejectedToken = '', mint, nowMs = Date.now() }) {
    const cached = this.entry;
    const fresh = cached.token && cached.key === cacheKey
      && nowMs - cached.issuedAt < this.maxAgeMs;
    if (fresh && (!forceFresh || cached.token !== rejectedToken)) return cached.token;
    const token = mint();
    this.entry = { token, issuedAt: nowMs, key: cacheKey };
    return token;
  }

  invalidate(token) {
    if (this.entry.token === token) this.entry = { token: '', issuedAt: 0, key: '' };
  }
}

// One HTTP/2 session per APNs host, reused across sends, with an
// active stream count. A stream error evicts the session from the
// pool so the next send opens a fresh one, but it never destroys a
// session that still carries other active streams. The session is
// destroyed only once its last stream settles.
export class ApnsSessionPool {
  constructor(connectImpl) {
    this.connectImpl = connectImpl;
    this.sessions = new Map();
    this.entries = new WeakMap();
  }

  acquire(host) {
    const cached = this.sessions.get(host);
    if (cached && !cached.client.destroyed && !cached.client.closed) {
      cached.active += 1;
      return cached.client;
    }
    const client = this.connectImpl(host);
    const entry = { host, client, active: 1, evicted: false };
    this.sessions.set(host, entry);
    this.entries.set(client, entry);
    const evict = () => this.evict(host, client);
    client.on('error', evict);
    client.on('close', evict);
    client.on('goaway', evict);
    return client;
  }

  activeCount(client) {
    return this.entries.get(client)?.active || 0;
  }

  evict(host, client) {
    const entry = this.entries.get(client);
    if (this.sessions.get(host)?.client === client) this.sessions.delete(host);
    if (!entry) return;
    entry.evicted = true;
    if (entry.active <= 0) {
      try { client.destroy(); } catch { /* already gone */ }
    }
  }

  release(client) {
    const entry = this.entries.get(client);
    if (!entry) return;
    entry.active = Math.max(0, entry.active - 1);
    if (entry.evicted && entry.active === 0) {
      try { client.destroy(); } catch { /* already gone */ }
    }
  }
}

// Room list summary bounds. Unread counts stop scanning at the cap,
// so a room with a huge backlog cannot make every room list load
// count every unread row. The list itself is a heavy read, so its
// per user rate is one a second sustained, still far above the app.
export const ROOM_SUMMARY_UNREAD_CAP = 1000;
export const ROOM_LIST_RATE_LIMIT = 60;
export const ROOM_UNREAD_TOTAL_RATE_LIMIT = 120;
