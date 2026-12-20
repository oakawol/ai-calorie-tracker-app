// Round 5 shared guards. Pure helpers live here so they can be unit
// tested without booting the whole API.

export const PROVIDER_JSON_MAX_BYTES = 262144;
export const PACKET_NEGATIVE_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
export const DIARY_BODY_MAX_BYTES = 8 * 1024 * 1024;

function providerTooLargeError(maxBytes) {
  const error = new Error(`provider response over ${maxBytes} bytes`);
  error.code = 'provider_response_too_large';
  return error;
}

export async function readProviderBytes(response, maxBytes) {
  const declared = Number(response?.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    try { await response.body?.cancel?.(); } catch { /* already gone */ }
    throw providerTooLargeError(maxBytes);
  }
  const reader = response?.body?.getReader?.();
  if (!reader) {
    // Test doubles may only offer text or arrayBuffer. Real fetch
    // responses always take the streaming path above.
    if (typeof response?.arrayBuffer === 'function') {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > maxBytes) throw providerTooLargeError(maxBytes);
      return buffer;
    }
    if (typeof response?.text === 'function') {
      const buffer = Buffer.from(await response.text());
      if (buffer.length > maxBytes) throw providerTooLargeError(maxBytes);
      return buffer;
    }
    if (typeof response?.json === 'function') {
      const buffer = Buffer.from(JSON.stringify(await response.json()));
      if (buffer.length > maxBytes) throw providerTooLargeError(maxBytes);
      return buffer;
    }
    return Buffer.alloc(0);
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* already gone */ }
      throw providerTooLargeError(maxBytes);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function readProviderText(response, maxBytes = PROVIDER_JSON_MAX_BYTES) {
  return (await readProviderBytes(response, maxBytes)).toString('utf8');
}

export async function readProviderJson(response, maxBytes = PROVIDER_JSON_MAX_BYTES) {
  const text = await readProviderText(response, maxBytes);
  return JSON.parse(text);
}

// Fire and forget drain for provider replies whose body is never read.
// Cancelling frees the socket without buffering an unbounded body.
export function cancelProviderBody(response) {
  try {
    const cancelled = response?.body?.cancel?.();
    if (cancelled?.catch) cancelled.catch(() => undefined);
  } catch { /* already gone */ }
}

// Global plus per user in flight cap with no queue. A full scanner
// answers at once with a typed busy error instead of piling up work
// behind a slow provider.
export class KeyedSemaphore {
  constructor({ globalMax = 12, perUserMax = 3 } = {}) {
    this.globalMax = Math.max(1, globalMax);
    this.perUserMax = Math.max(1, perUserMax);
    this.active = 0;
    this.byUser = new Map();
  }

  tryAcquire(userId) {
    const mine = this.byUser.get(userId) || 0;
    if (this.active >= this.globalMax || mine >= this.perUserMax) return null;
    this.active += 1;
    this.byUser.set(userId, mine + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      const left = (this.byUser.get(userId) || 1) - 1;
      if (left <= 0) this.byUser.delete(userId);
      else this.byUser.set(userId, left);
    };
  }

  stats() {
    return { active: this.active, users: this.byUser.size };
  }
}

// One deadline per scanner request. It fires on the time budget or on
// client disconnect whichever comes first. Provider calls combine it
// with their own shorter attempt timeout.
export function createRequestDeadline({ timeoutMs, onDisconnect } = {}) {
  const controller = new AbortController();
  const budgetMs = Math.max(1, timeoutMs || 85000);
  const expiresAt = Date.now() + budgetMs;
  let reason = '';
  const timer = setTimeout(() => {
    reason = 'deadline';
    controller.abort(new Error('scanner deadline'));
  }, budgetMs);
  timer.unref?.();
  const disconnect = () => {
    if (controller.signal.aborted) return;
    reason = 'disconnect';
    controller.abort(new Error('client disconnected'));
  };
  if (onDisconnect) onDisconnect(disconnect);
  return {
    signal: controller.signal,
    expiresAt,
    // Queue waits and child processes get what is left of this
    // request budget, never a fresh full timeout of their own.
    remainingMs: () => Math.max(0, expiresAt - Date.now()),
    get reason() { return reason; },
    expired: () => controller.signal.aborted,
    attemptSignal(attemptTimeoutMs) {
      const attempt = AbortSignal.timeout(Math.max(1, attemptTimeoutMs || 20000));
      return AbortSignal.any([controller.signal, attempt]);
    },
    dispose() { clearTimeout(timer); },
  };
}

export function dedupeInFlight(map, key, run) {
  const existing = map.get(key);
  if (existing) return { promise: existing, shared: true };
  const promise = Promise.resolve().then(run).finally(() => {
    if (map.get(key) === promise) map.delete(key);
  });
  map.set(key, promise);
  return { promise, shared: false };
}

// Mention scan in one pass. At each at sign the longest matching name
// wins so a short name inside a longer name never pings the wrong
// person. Word boundaries match the old behaviour.
export function mentionIds(text, members, senderId) {
  const lower = String(text || '').toLowerCase();
  const owners = new Map();
  for (const member of members || []) {
    for (const raw of [member.nickname, member.display_name]) {
      const name = String(raw || '').trim().toLowerCase();
      if (!name || name === 'everyone') continue;
      if (!owners.has(name)) owners.set(name, new Set());
      owners.get(name).add(member.user_id);
    }
  }
  const names = [...owners.entries()]
    .filter(([, ids]) => ids.size === 1)
    .map(([name, ids]) => ({ name, userId: [...ids][0] }));
  names.push({ name: 'everyone', userId: null });
  names.sort((a, b) => b.name.length - a.name.length);
  const ids = [];
  const add = id => { if (id && id !== senderId && !ids.includes(id)) ids.push(id); };
  let index = 0;
  while (index < lower.length) {
    const at = lower.indexOf('@', index);
    if (at < 0) break;
    const before = at > 0 ? lower[at - 1] : '';
    if (/[\p{L}\p{N}_.]/u.test(before)) { index = at + 1; continue; }
    let matched = null;
    for (const entry of names) {
      if (!lower.startsWith(entry.name, at + 1)) continue;
      const after = lower[at + 1 + entry.name.length];
      if (after && /[\p{L}\p{N}_]/u.test(after)) continue;
      matched = entry;
      break;
    }
    if (!matched) { index = at + 1; continue; }
    if (matched.userId === null) {
      for (const member of members || []) add(member.user_id);
    } else {
      add(matched.userId);
    }
    index = at + 1 + matched.name.length;
  }
  return ids;
}

// Crude marker scan used only when a real strip cannot be proven.
// Clean files pass. Files carrying known metadata markers fail closed.
const SENSITIVE_MARKERS = [
  'exif', 'http://ns.adobe.com/xap/1.0/', '<x:xmpmeta', 'gpslatitude',
  'gpslongitude', 'gpsposition', '<metadata', 'photoshop', 'iptc',
  'tiff:make', 'tiff:model', 'exif:gps',
];
export function bufferMayHaveSensitiveMetadata(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return false;
  const text = buffer.toString('latin1').toLowerCase();
  return SENSITIVE_MARKERS.some(marker => text.includes(marker));
}

export function metadataStripRejected({ sensitive, stripped }) {
  if (stripped) return false;
  return sensitive !== false;
}
