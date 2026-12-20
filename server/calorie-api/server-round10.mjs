export const CHAT_CONVERSATION_LIST_MAX = 200;
export const ROOM_ALBUM_MAX = 30;
export const APNS_RESPONSE_MAX_BYTES = 65536;
export const BACKUP_KEEP_NEWEST = 3;

export class ChunkBuffer {
  constructor() {
    this.chunks = [];
    this.headOffset = 0;
    this.length = 0;
  }

  push(chunk) {
    if (!chunk?.length) return;
    this.chunks.push(chunk);
    this.length += chunk.length;
  }

  head(maxBytes = 14) {
    const wanted = Math.min(maxBytes, this.length);
    if (!wanted) return Buffer.alloc(0);
    const first = this.chunks[0];
    const available = first.length - this.headOffset;
    if (available >= wanted) return first.subarray(this.headOffset, this.headOffset + wanted);
    const parts = [];
    let remaining = wanted;
    let offset = this.headOffset;
    for (const chunk of this.chunks) {
      if (!remaining) break;
      const take = Math.min(remaining, chunk.length - offset);
      parts.push(chunk.subarray(offset, offset + take));
      remaining -= take;
      offset = 0;
    }
    return Buffer.concat(parts, wanted);
  }

  consume(count) {
    const wanted = Math.min(Math.max(0, Math.floor(count) || 0), this.length);
    if (!wanted) return Buffer.alloc(0);
    const first = this.chunks[0];
    let result;
    if (first.length - this.headOffset >= wanted) {
      result = Buffer.from(first.subarray(this.headOffset, this.headOffset + wanted));
      this.headOffset += wanted;
      if (this.headOffset >= first.length) {
        this.chunks.shift();
        this.headOffset = 0;
      }
    } else {
      const parts = [];
      let remaining = wanted;
      while (remaining > 0) {
        const chunk = this.chunks[0];
        const available = chunk.length - this.headOffset;
        const take = Math.min(remaining, available);
        parts.push(chunk.subarray(this.headOffset, this.headOffset + take));
        remaining -= take;
        if (take === available) {
          this.chunks.shift();
          this.headOffset = 0;
        } else {
          this.headOffset += take;
        }
      }
      result = Buffer.concat(parts, wanted);
    }
    this.length -= wanted;
    if (!this.length) {
      this.chunks = [];
      this.headOffset = 0;
    }
    return result;
  }

  drop(count) {
    this.consume(count);
  }
}

export function clampBackupRetentionDays(value) {
  const days = Math.floor(Number(value));
  if (!Number.isFinite(days)) return 14;
  return Math.min(365, Math.max(1, days));
}

export function backupRetentionDeletes(entries, cutoffMs, keepNewest = BACKUP_KEEP_NEWEST) {
  const archives = (entries || [])
    .filter(entry => /^calorie-api-\d{8}T\d{6}Z(-\d+)?\.tar\.gz$/.test(entry?.name || ''))
    .sort((a, b) => (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0)
      || String(b.name).localeCompare(String(a.name)));
  const keep = new Set(archives.slice(0, Math.max(0, keepNewest)).map(entry => entry.name));
  const deletes = [];
  for (const entry of entries || []) {
    const name = String(entry?.name || '');
    const archiveName = name.endsWith('.sha256') ? name.slice(0, -7) : name;
    if (!/^calorie-api-\d{8}T\d{6}Z(-\d+)?\.tar\.gz$/.test(archiveName)) continue;
    if (keep.has(archiveName)) continue;
    if ((Number(entry.mtimeMs) || 0) < cutoffMs) deletes.push(name);
  }
  return deletes;
}

export function appendCappedText(current, chunk, maxBytes = APNS_RESPONSE_MAX_BYTES) {
  const text = String(current || '');
  if (text.length >= maxBytes) return text;
  return (text + String(chunk || '')).slice(0, maxBytes);
}

export function diaryEtag(updatedAt, jsonLength) {
  if (!updatedAt) return '"diary-empty"';
  return `"diary-${Math.floor(Number(updatedAt) || 0)}-${Math.max(0, Math.floor(Number(jsonLength) || 0))}"`;
}
