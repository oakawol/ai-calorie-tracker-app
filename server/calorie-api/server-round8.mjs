import crypto from 'node:crypto';
import path from 'node:path';

export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 12;

export function makeInviteCode() {
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    code += INVITE_CODE_ALPHABET[crypto.randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

export class KeyedLock {
  constructor() {
    this.tails = new Map();
  }

  async run(key, task) {
    const name = String(key);
    const previous = this.tails.get(name) || Promise.resolve();
    let release;
    const current = new Promise(resolve => { release = resolve; });
    const tail = previous.catch(() => {}).then(() => current);
    this.tails.set(name, tail);
    await previous.catch(() => {});
    try {
      return await task();
    } finally {
      release();
      if (this.tails.get(name) === tail) this.tails.delete(name);
    }
  }

  async runMany(keys, task) {
    const names = [...new Set((keys || []).filter(Boolean).map(String))].sort();
    const step = index => (index >= names.length ? task() : this.run(names[index], () => step(index + 1)));
    return step(0);
  }
}

export class StatementCache {
  constructor(db, maxEntries = 256) {
    this.db = db;
    this.maxEntries = Math.max(16, Math.floor(maxEntries) || 256);
    this.entries = new Map();
  }

  prepare(sql) {
    const text = String(sql);
    if (/^\s*pragma\b/i.test(text)) return this.db.prepare(text);
    const cached = this.entries.get(text);
    if (cached) {
      this.entries.delete(text);
      this.entries.set(text, cached);
      return cached;
    }
    const statement = this.db.prepare(text);
    this.entries.set(text, statement);
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
    return statement;
  }

  exec(sql) {
    return this.db.exec(sql);
  }

  close() {
    this.entries.clear();
    return this.db.close();
  }
}

export class MemoryRateLimiter {
  constructor(maxEntries = 5000, now = Date.now) {
    this.maxEntries = Math.max(100, Math.floor(maxEntries) || 5000);
    this.now = now;
    this.buckets = new Map();
  }

  #allowAt(key, limit, windowMs, at) {
    const existing = this.buckets.get(key);
    if (existing && at - existing.start <= windowMs) {
      this.buckets.delete(key);
      this.buckets.set(key, existing);
      if (existing.count >= limit) return false;
      existing.count += 1;
      return true;
    }
    if (existing) this.buckets.delete(key);
    while (this.buckets.size >= this.maxEntries) {
      let removed = false;
      let scanned = 0;
      for (const [name, entry] of this.buckets) {
        scanned += 1;
        if (at - entry.start > entry.windowMs || entry.count <= 1) {
          this.buckets.delete(name);
          removed = true;
          break;
        }
        if (scanned >= 256) break;
      }
      if (!removed) this.buckets.delete(this.buckets.keys().next().value);
    }
    this.buckets.set(key, { count: 1, start: at, windowMs });
    return true;
  }

  allow(key, limit, windowMs) {
    return this.#allowAt(key, limit, windowMs, this.now());
  }

  allowAll(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const at = this.now();
    const planned = new Map();
    for (const [key, limit, windowMs] of list) {
      const existing = this.buckets.get(key);
      const baseCount = existing && at - existing.start <= windowMs ? existing.count : 0;
      const nextCount = (planned.has(key) ? planned.get(key) : baseCount) + 1;
      if (nextCount > limit) return false;
      planned.set(key, nextCount);
    }
    for (const [key, limit, windowMs] of list) {
      this.#allowAt(key, limit, windowMs, at);
    }
    return true;
  }
}

export function nicknameProblem(nickname, members, targetUserId) {
  const clean = String(nickname || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'everyone') return 'reserved';
  const duplicate = (members || []).some(member => member.user_id !== targetUserId
    && String(member.nickname || '').replace(/\s+/g, ' ').trim().toLowerCase() === clean);
  return duplicate ? 'duplicate' : null;
}

export function backupPathExcluded(filePath) {
  const name = path.basename(String(filePath || ''));
  if (name === 'video-uploads') return true;
  if (name.endsWith('.part')) return true;
  if (/^lens-[0-9a-f-]{36}\.png$/i.test(name)) return true;
  if (name.includes('.tmp-') || name.includes('.upload-') || name.includes('.assembled-')) return true;
  if (name.startsWith('.sharp-source-') || name.startsWith('.staging-')) return true;
  if (/^\.[0-9a-f-]{36}\.(input|webp)$/i.test(name)) return true;
  return false;
}

export function foodSpriteEvictions(rows, maxCount, maxBytes, keepKey = null) {
  const sorted = [...(rows || [])].sort((a, b) => (a.created_at - b.created_at) || String(a.key).localeCompare(String(b.key)));
  let count = sorted.length;
  let bytes = sorted.reduce((sum, row) => sum + Math.max(0, Number(row.bytes) || 0), 0);
  const evict = [];
  for (const row of sorted) {
    if (count <= maxCount && bytes <= maxBytes) break;
    if (row.key === keepKey && sorted.length > 1) continue;
    evict.push(row);
    count -= 1;
    bytes -= Math.max(0, Number(row.bytes) || 0);
  }
  if ((count > maxCount || bytes > maxBytes) && keepKey) {
    const kept = sorted.find(row => row.key === keepKey);
    if (kept && !evict.includes(kept)) evict.push(kept);
  }
  return evict;
}
