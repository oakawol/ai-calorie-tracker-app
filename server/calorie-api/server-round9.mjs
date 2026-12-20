import fs from 'node:fs';
import path from 'node:path';

export class PendingReferences {
  constructor() {
    this.counts = new Map();
  }

  hold(key) {
    const name = String(key || '');
    if (!name) return () => {};
    this.counts.set(name, (this.counts.get(name) || 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.counts.get(name) || 1) - 1;
      if (left > 0) this.counts.set(name, left);
      else this.counts.delete(name);
    };
  }

  count(key) {
    return this.counts.get(String(key || '')) || 0;
  }

  has(key) {
    return this.count(key) > 0;
  }
}

export function streamRequestToFile(req, filePath, maxBytes, options = {}) {
  const createWriteStream = options.createWriteStream || fs.createWriteStream;
  const unlink = options.unlink || (target => fs.promises.unlink(target));
  const hash = options.hash || null;
  return new Promise((resolve, reject) => {
    let settled = false;
    let received = 0;
    let out = null;
    let outClosed = false;
    const cleanupListeners = () => {
      req.off?.('data', onData);
      req.off?.('end', onEnd);
      req.off?.('error', onAbort);
      req.off?.('aborted', onAbort);
      req.off?.('close', onClose);
    };
    const fail = error => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      try { req.unpipe?.(out); } catch {}
      const finish = () => {
        Promise.resolve()
          .then(() => unlink(filePath))
          .catch(() => {})
          .finally(() => reject(error));
      };
      if (out && !outClosed) {
        out.once('close', finish);
        try { out.destroy(); } catch { finish(); }
      } else {
        finish();
      }
    };
    const onData = chunk => {
      received += chunk.length;
      if (hash) hash.update(chunk);
      if (received > maxBytes) {
        const error = new Error('too large');
        error.code = 'too_large';
        fail(error);
        try { req.destroy(); } catch {}
      }
    };
    const onEnd = () => {};
    const onAbort = () => {
      const error = new Error('upload aborted');
      error.code = 'upload_aborted';
      fail(error);
    };
    const onClose = () => {
      if (!req.complete) onAbort();
    };
    try {
      out = createWriteStream(filePath, { mode: 0o600 });
    } catch (error) {
      reject(error);
      return;
    }
    out.once('close', () => { outClosed = true; });
    out.on('error', fail);
    out.on('finish', () => {
      if (settled) return;
      if (req.complete === false) {
        onAbort();
        return;
      }
      settled = true;
      cleanupListeners();
      resolve(received);
    });
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onAbort);
    req.on('aborted', onAbort);
    req.on('close', onClose);
    req.pipe(out);
  });
}

export function drainRequest(req, options = {}) {
  const hash = options.hash || null;
  const maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY;
  return new Promise((resolve, reject) => {
    let settled = false;
    let received = 0;
    const cleanup = () => {
      req.off?.('data', onData);
      req.off?.('end', onEnd);
      req.off?.('error', onAbort);
      req.off?.('aborted', onAbort);
      req.off?.('close', onClose);
    };
    const fail = error => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onData = chunk => {
      received += chunk.length;
      if (hash) hash.update(chunk);
      if (received > maxBytes) {
        const error = new Error('too large');
        error.code = 'too_large';
        fail(error);
        try { req.destroy(); } catch {}
      }
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(received);
    };
    const onAbort = () => {
      const error = new Error('upload aborted');
      error.code = 'upload_aborted';
      fail(error);
    };
    const onClose = () => {
      if (req.complete) onEnd();
      else onAbort();
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onAbort);
    req.on('aborted', onAbort);
    req.on('close', onClose);
  });
}

// Scanner copies are .scanner-<uuid>.<ext> beside the chat media.
// A crash between write and unlink used to leave them forever
// because the sweep never matched the name. The same crash left
// metadata strip outputs (<file>.strip-<pid>-<hex>[.<ext>]) beside
// chat originals and sprite work in the food sprite folder: the
// compress input and output (.<uuid>.input and .<uuid>.webp) and
// the final sprite staging file (<key>.<ext>.<uuid>.tmp). Real
// sprites are <key>.<ext> with no leading dot and no uuid, so the
// sprite patterns can never match one.
const STALE_TEMP_PATTERN = /(\.upload-\d+-|\.tmp-\d+-|\.assembled-\d+-|\.orient-|\.profile-|\.sharp-source-|\.staging-|\.source-\d+-|\.lens-\d+-|\.strip-\d+-[0-9a-f]+|^lens-[0-9a-f-]{36}\.png$|^\.scanner-[0-9a-f-]{36}\.[a-z0-9]+$|^\.[0-9a-f-]{36}\.(?:input|webp)$|\.[0-9a-f-]{36}\.tmp$)/i;

export function isStaleTempName(name) {
  return STALE_TEMP_PATTERN.test(String(name || ''));
}

export function sweepStaleTempFiles(directory, options = {}) {
  const at = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? 24 * 60 * 60 * 1000;
  const restartAgeMs = options.restartAgeMs ?? 60 * 60 * 1000;
  const ownPid = options.pid ?? process.pid;
  const activePaths = options.activePaths || new Set();
  let removed = 0;
  const visit = (dir, depth = 0) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 3) visit(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !isStaleTempName(entry.name) || activePaths.has(full)) continue;
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      const pidMatch = entry.name.match(/-(\d+)-[0-9a-f]{6,}/i);
      const fromOldProcess = pidMatch && Number(pidMatch[1]) !== ownPid;
      const ageLimit = fromOldProcess ? restartAgeMs : maxAgeMs;
      if (at - stat.mtimeMs < ageLimit) continue;
      try {
        fs.unlinkSync(full);
        removed += 1;
      } catch {}
    }
  };
  visit(directory);
  return removed;
}

export function retainedUploadBytes(row) {
  const total = Math.max(0, Math.floor(Number(row?.total_bytes) || 0));
  const partBytes = Math.max(1, Math.floor(Number(row?.part_bytes) || 1));
  const partCount = Math.max(0, Math.floor(Number(row?.part_count) || 0));
  let received = row?.received;
  if (!Array.isArray(received)) {
    try { received = JSON.parse(row?.received_json || '[]'); } catch { received = []; }
  }
  const parts = [...new Set((Array.isArray(received) ? received : []).map(Number))]
    .filter(part => Number.isInteger(part) && part >= 1 && part <= partCount);
  return Math.min(total, parts.reduce(
    (sum, part) => sum + Math.min(partBytes, total - (part - 1) * partBytes),
    0,
  ));
}

export function remainingUploadBytes(row) {
  const total = Math.max(0, Math.floor(Number(row?.total_bytes) || 0));
  return Math.max(0, total - retainedUploadBytes(row));
}

export function videoCompleteRetryable(error) {
  if (!error) return false;
  if (error.retryable === true) return true;
  if (error.retryable === false) return false;
  if (['upload_incomplete', 'quota', 'session_gone', 'disk_full', 'busy'].includes(error.code)) return true;
  return true;
}

export function needsUploadSlotBeforeBuffer(headers, threshold = 65536) {
  const encoding = String(headers?.['transfer-encoding'] || '').toLowerCase();
  if (encoding.includes('chunked')) return true;
  const raw = headers?.['content-length'];
  if (raw === undefined || raw === null || raw === '') return true;
  const length = Number(raw);
  if (!Number.isFinite(length) || length < 0) return true;
  return length > threshold;
}

export class QuotaReservations {
  constructor() {
    this.entries = new Map();
    this.nextId = 1;
  }

  reserve(roomId, userId, bytes) {
    const id = this.nextId;
    this.nextId += 1;
    const entry = {
      id,
      roomId: String(roomId),
      userId: String(userId),
      bytes: Math.max(0, Math.floor(Number(bytes) || 0)),
    };
    this.entries.set(id, entry);
    let released = false;
    return {
      id,
      release: () => {
        if (released) return;
        released = true;
        this.entries.delete(id);
      },
    };
  }

  globalBytes(excludeId = null) {
    let total = 0;
    for (const entry of this.entries.values()) {
      if (entry.id !== excludeId) total += entry.bytes;
    }
    return total;
  }

  // Every reservation one user holds, across all rooms. The global
  // per user media cap counts these on top of stored media.
  totalsForUser(userId, excludeId = null) {
    let userBytes = 0;
    let userCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.id === excludeId || entry.userId !== String(userId)) continue;
      userBytes += entry.bytes;
      userCount += 1;
    }
    return { userBytes, userCount };
  }

  totals(roomId, userId, excludeId = null) {
    let userBytes = 0;
    let roomBytes = 0;
    let userCount = 0;
    let roomCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.id === excludeId || entry.roomId !== String(roomId)) continue;
      roomBytes += entry.bytes;
      roomCount += 1;
      if (entry.userId === String(userId)) {
        userBytes += entry.bytes;
        userCount += 1;
      }
    }
    return { userBytes, roomBytes, userCount, roomCount };
  }
}

export class TrySemaphore {
  constructor({ maxPerUser = 1, maxGlobal = 2 } = {}) {
    this.maxPerUser = Math.max(1, maxPerUser);
    this.maxGlobal = Math.max(1, maxGlobal);
    this.activeGlobal = 0;
    this.activeByUser = new Map();
  }

  tryAcquire(userId) {
    const key = String(userId);
    if (this.activeGlobal >= this.maxGlobal) return null;
    if ((this.activeByUser.get(key) || 0) >= this.maxPerUser) return null;
    this.activeGlobal += 1;
    this.activeByUser.set(key, (this.activeByUser.get(key) || 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeGlobal = Math.max(0, this.activeGlobal - 1);
      const left = (this.activeByUser.get(key) || 1) - 1;
      if (left > 0) this.activeByUser.set(key, left);
      else this.activeByUser.delete(key);
    };
  }
}

export class EventBuckets {
  constructor(limits, now = Date.now) {
    this.limits = limits;
    this.now = now;
    this.buckets = new Map();
  }

  allow(type) {
    const limit = this.limits[type] || this.limits.default;
    if (!limit) return true;
    const at = this.now();
    const windowMs = limit.windowMs || 10000;
    const max = limit.max || 30;
    let bucket = this.buckets.get(type);
    if (!bucket || at - bucket.start >= windowMs) {
      bucket = { start: at, count: 0 };
      this.buckets.set(type, bucket);
    }
    if (bucket.count >= max) return false;
    bucket.count += 1;
    return true;
  }
}

export class Coalescer {
  constructor(delayMs = 300, now = Date.now) {
    this.delayMs = delayMs;
    this.now = now;
    this.pending = new Map();
    this.lastRunAt = new Map();
  }

  schedule(key, task) {
    const name = String(key);
    const existing = this.pending.get(name);
    if (existing) {
      existing.task = task;
      return false;
    }
    const at = this.now();
    if (this.lastRunAt.size > 1000) {
      for (const [key, runAt] of this.lastRunAt) {
        if (at - runAt >= this.delayMs && !this.pending.has(key)) this.lastRunAt.delete(key);
      }
    }
    const last = this.lastRunAt.get(name) || 0;
    if (at - last >= this.delayMs) {
      this.lastRunAt.set(name, at);
      try { task(); } catch {}
      return true;
    }
    const entry = { task, timer: null };
    entry.timer = setTimeout(() => {
      this.pending.delete(name);
      this.lastRunAt.set(name, this.now());
      try { entry.task(); } catch {}
    }, this.delayMs - (at - last));
    entry.timer.unref?.();
    this.pending.set(name, entry);
    return false;
  }

  cancel(key) {
    const entry = this.pending.get(String(key));
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(String(key));
    return true;
  }

  get size() {
    return this.pending.size;
  }
}

export function linkCacheEvictions(rows, maxCount, maxBytes, keepHash = null) {
  const sorted = [...(rows || [])].sort((a, b) => (
    (Number(a.fetched_at) || 0) - (Number(b.fetched_at) || 0)
    || String(a.url_hash).localeCompare(String(b.url_hash))
  ));
  let count = sorted.length;
  let bytes = sorted.reduce((sum, row) => sum + Math.max(0, Number(row.bytes) || 0), 0);
  const evict = [];
  for (const row of sorted) {
    if (count <= maxCount && bytes <= maxBytes) break;
    if (row.url_hash === keepHash && sorted.length > 1) continue;
    evict.push(row);
    count -= 1;
    bytes -= Math.max(0, Number(row.bytes) || 0);
  }
  if ((count > maxCount || bytes > maxBytes) && keepHash) {
    const kept = sorted.find(row => row.url_hash === keepHash);
    if (kept && !evict.includes(kept)) evict.push(kept);
  }
  return evict;
}

export function assetVariantFileName(prefix, roomId, stat, extension) {
  const identity = [
    Math.floor(Number(stat?.ino) || 0),
    Math.floor(Number(stat?.size) || 0),
    Math.floor(Number(stat?.mtimeMs) || 0),
  ].join('-');
  return `${prefix}-${roomId}.oriented-${identity}.${extension}`;
}

export function quotaPreviewBytes(row) {
  if (row?.kind === 'document') return 0;
  return Math.max(0, Number(row?.media_preview_bytes) || 0);
}

export function transcriptionRefundable(upstreamReady) {
  return upstreamReady !== true;
}

export function memoizeOnce(cache, key, make) {
  const name = String(key);
  if (!cache.has(name)) cache.set(name, make());
  return cache.get(name);
}
