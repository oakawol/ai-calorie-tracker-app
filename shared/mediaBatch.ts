// The existing server persists and returns an opaque, sender-scoped client
// message id. A versioned explicit batch tag lets updated clients group
// mixed media without changing the API, storage schema, or upload lifecycle.
// Older clients keep seeing each item separately, without losing any media.
export interface MediaBatchMessage {
  id: string;
  userId?: string;
  kind?: string;
  deleted?: boolean;
  clientMessageId?: string;
  createdAt?: number;
}
export function createMediaBatchClientId(batch: string, index: number, count: number): string {
  if (!/^[A-Za-z0-9-]{8,55}$/.test(batch) || !Number.isInteger(count) || count < 2 || count > 30 ||
      !Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Invalid media batch');
  return `mb1_${batch}_${index}_${count}`;
}
export function mediaBatchInfo(message: MediaBatchMessage): { identity: string; index: number; count: number } | null {
  if (!message.userId || message.deleted || (message.kind !== 'image' && message.kind !== 'video')) return null;
  const match = /^mb1_([A-Za-z0-9-]{8,55})_(\d{1,2})_(\d{1,2})$/.exec(message.clientMessageId ?? '');
  if (!match) return null;
  const index=Number(match[2]), count=Number(match[3]);
  if (count < 2 || count > 30 || index >= count || String(index) !== match[2] || String(count) !== match[3]) return null;
  // Include declared count to keep malformed/conflicting tags isolated.
  return { identity: `${message.userId}|mb1|${match[1]}|${count}`, index, count };
}
export function mediaBatchIdentity(message: MediaBatchMessage): string | null {
  return mediaBatchInfo(message)?.identity ?? null;
}
export function compareMediaBatchOrder(a: MediaBatchMessage, b: MediaBatchMessage): number {
  return (mediaBatchInfo(a)?.index ?? 0) - (mediaBatchInfo(b)?.index ?? 0)
    || (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id);
}
export function sameMinuteChatRun(a: MediaBatchMessage | null, b: MediaBatchMessage | null): boolean {
  return !!a && !!b && !!a.userId && a.userId === b.userId &&
    a.kind !== 'system' && b.kind !== 'system' && !a.deleted && !b.deleted &&
    Number.isFinite(a.createdAt) && Number.isFinite(b.createdAt) &&
    Math.floor(a.createdAt! / 60000) === Math.floor(b.createdAt! / 60000);
}
