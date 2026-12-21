export interface ChatDeliveredAck {
  roomId: string;
  createdAt: number;
  seq?: number;
}

const ROOM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads room id and message time from every push payload shape Expo
 * hands to the background task. FCM data arrives nested under data.
 * Some routes wrap it once more or carry it as a JSON string.
 */
export function parseChatDeliveredAck(payload: unknown): ChatDeliveredAck | null {
  const queue: unknown[] = [payload];
  const seen = new Set<unknown>();
  for (let depth = 0; depth < 6 && queue.length; depth += 1) {
    const next: unknown[] = [];
    for (const item of queue) {
      if (typeof item === 'string') {
        try { next.push(JSON.parse(item) as unknown); } catch { /* not JSON */ }
        continue;
      }
      if (!item || typeof item !== 'object' || seen.has(item)) continue;
      seen.add(item);
      const record = item as Record<string, unknown>;
      const roomId = typeof record.roomId === 'string' ? record.roomId : '';
      const createdAt = Number(record.createdAt);
      if (ROOM_ID.test(roomId) && Number.isFinite(createdAt) && createdAt > 0) {
        const seq = Number(record.seq);
        return {
          roomId,
          createdAt: Math.floor(createdAt),
          seq: Number.isFinite(seq) && seq > 0 ? Math.floor(seq) : undefined,
        };
      }
      for (const key of ['data', 'dataString', 'body', 'payload', 'notification', 'request', 'content', 'trigger', 'remoteMessage']) {
        const value = record[key];
        if (typeof value === 'string') {
          try { next.push(JSON.parse(value) as unknown); } catch { /* not JSON */ }
        } else if (value && typeof value === 'object') {
          next.push(value);
        }
      }
    }
    queue.splice(0, queue.length, ...next);
  }
  return null;
}
