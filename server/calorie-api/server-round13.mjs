export class R2ByteReservations {
  constructor() {
    this.entries = new Map();
  }

  get size() {
    return this.entries.size;
  }

  reserve(key, bytes) {
    const value = Math.max(0, Math.floor(Number(bytes) || 0));
    if (!key || !value) return false;
    this.entries.set(key, Math.max(this.entries.get(key) || 0, value));
    return true;
  }

  release(key) {
    return this.entries.delete(key);
  }

  keys() {
    return [...this.entries.keys()];
  }

  total(referenced = null) {
    if (referenced) {
      for (const key of referenced) this.entries.delete(key);
    }
    let sum = 0;
    for (const value of this.entries.values()) sum += value;
    return sum;
  }
}

export const ROOM_MEDIA_QUOTA_SQL = `SELECT
    COALESCE(SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END), 0) AS user_count,
    COALESCE(SUM(CASE WHEN user_id = ?
      THEN COALESCE(media_original_bytes, bytes, 0)
        + CASE WHEN kind = 'document' THEN 0 ELSE COALESCE(media_preview_bytes, 0) END
      ELSE 0 END), 0) AS user_bytes,
    COUNT(*) AS room_count,
    COALESCE(SUM(COALESCE(media_original_bytes, bytes, 0)
      + CASE WHEN kind = 'document' THEN 0 ELSE COALESCE(media_preview_bytes, 0) END), 0) AS room_bytes
  FROM room_messages INDEXED BY room_messages_media_quota
  WHERE room_id = ? AND mime_type IS NOT NULL AND deleted = 0`;

const VIDEO_UPLOAD_HOSTS = new Map([
  ['oakawol.online', '/calorie-api'],
  ['www.oakawol.online', '/calorie-api'],
  ['calorie.oakawol.online', ''],
]);

export function videoUploadOrigin(headers = {}) {
  const forwardedProto = String(headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const host = String(headers['x-forwarded-host'] || headers.host || '').split(',')[0].trim().toLowerCase();
  if (VIDEO_UPLOAD_HOSTS.has(host)) {
    return { protocol: 'https', host, prefix: VIDEO_UPLOAD_HOSTS.get(host) };
  }
  if (/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) {
    const protocol = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : 'https';
    return { protocol, host, prefix: '' };
  }
  return { protocol: 'https', host: 'oakawol.online', prefix: '/calorie-api' };
}
