export const ROOM_PIN_MAX = 200;
export const COACH_VOICE_PREAUTH_GLOBAL_MAX = 24;
export const COACH_VOICE_PREAUTH_IP_MAX = 4;

export class PreAuthGate {
  constructor(globalMax, ipMax) {
    this.globalMax = Math.max(1, Math.floor(Number(globalMax) || 1));
    this.ipMax = Math.max(1, Math.floor(Number(ipMax) || 1));
    this.total = 0;
    this.byIp = new Map();
  }

  tryAcquire(ip) {
    const key = String(ip || '');
    const mine = this.byIp.get(key) || 0;
    if (this.total >= this.globalMax || mine >= this.ipMax) return null;
    this.total += 1;
    this.byIp.set(key, mine + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.total = Math.max(0, this.total - 1);
      const left = (this.byIp.get(key) || 1) - 1;
      if (left <= 0) this.byIp.delete(key);
      else this.byIp.set(key, left);
    };
  }
}

export function validPacketSearchItems(items) {
  const valid = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item.link !== 'string') continue;
    let parsed;
    try { parsed = new URL(item.link); } catch { continue; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
    if (!parsed.hostname) continue;
    valid.push(item);
  }
  return valid;
}

export function diaryPayloadText(jsonText, updatedAt) {
  const data = typeof jsonText === 'string' && jsonText ? jsonText : 'null';
  const stamp = Number.isFinite(Number(updatedAt)) && updatedAt !== null && updatedAt !== undefined
    ? String(Math.floor(Number(updatedAt)))
    : 'null';
  return `{"data":${data},"updatedAt":${stamp}}`;
}

export function pinInsertAllowed(existingCount, alreadyPinned) {
  if (alreadyPinned) return true;
  return Math.max(0, Math.floor(Number(existingCount) || 0)) < ROOM_PIN_MAX;
}

export function groupMusicReactions(rows) {
  const grouped = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.queue_id) continue;
    let list = grouped.get(row.queue_id);
    if (!list) {
      list = [];
      grouped.set(row.queue_id, list);
    }
    list.push({ userId: row.user_id, emoji: row.emoji });
  }
  return grouped;
}

export function r2ReferenceNeedles(keys) {
  const needles = [];
  for (const key of Array.isArray(keys) ? keys : []) {
    const needle = String(key || '').split('/').filter(Boolean).at(-1) || '';
    if (needle && !needles.includes(needle)) needles.push(needle);
  }
  return needles;
}
