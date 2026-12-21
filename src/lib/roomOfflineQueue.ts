import AsyncStorage from '@react-native-async-storage/async-storage';
import { compareQueuedEntries, parseQueuedRoomEntries, sortQueuedEntries, type QueuedRoomEntry } from '../../shared/roomChatLogic';

export type { QueuedRoomEntry };

function queueKey(userId: string): string {
  return `reshape.roomQueue.${userId || 'guest'}`;
}

// Shared cancelled and parked registry. The chat screen flush
// and the headless bridge flush run in the same process but
// used to keep separate cancel stamps and failure parks: a
// cancelled or parked album the screen had given up on was
// retried at once by the headless flush, and a stale headless
// snapshot could write cancelled entries back into storage.
// One registry here is checked by both flushers before and
// after every send, and by every queue load and save.
const cancelledClientIds = new Set<string>();
const cancelledAlbumIds = new Set<string>();
const queueRetryByClientId = new Map<string, { failures: number; retryAt: number }>();

function trimRegistry(set: Set<string>, max: number): void {
  while (set.size > max) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

export function markQueueClientCancelled(clientId: string): void {
  if (!clientId) return;
  cancelledClientIds.add(clientId);
  trimRegistry(cancelledClientIds, 200);
  queueRetryByClientId.delete(clientId);
}

export function markQueueAlbumCancelled(albumId: string): void {
  if (!albumId) return;
  cancelledAlbumIds.add(albumId);
  trimRegistry(cancelledAlbumIds, 100);
}

export function isQueueEntryCancelled(entry: Pick<QueuedRoomEntry, 'clientId' | 'albumId'>): boolean {
  return cancelledClientIds.has(entry.clientId)
    || Boolean(entry.albumId && cancelledAlbumIds.has(entry.albumId));
}

export function recordQueueEntryFailure(clientId: string, failures: number, retryAt: number): void {
  queueRetryByClientId.set(clientId, { failures, retryAt });
  while (queueRetryByClientId.size > 500) {
    const oldest = queueRetryByClientId.keys().next().value;
    if (oldest === undefined) break;
    queueRetryByClientId.delete(oldest);
  }
}

export function queueEntryRetry(clientId: string): { failures: number; retryAt: number } | null {
  return queueRetryByClientId.get(clientId) ?? null;
}

export function clearQueueEntryRetry(clientId: string): void {
  queueRetryByClientId.delete(clientId);
}

export function clearAllQueueEntryRetries(): void {
  queueRetryByClientId.clear();
}

// One flusher claims an entry while it sends. The screen flush
// and the headless bridge flush used to send the same entry at
// once and lean on server dedupe, doubling a large upload. A
// claim is released in a finally on every path, and a claim
// older than the orphan window is pruned before the next pick:
// a hung upload or a killed flusher must not block that entry
// forever. Server dedupe by client id still covers the prune
// racing a send that was only slow, never dead.
export const QUEUE_CLAIM_ORPHAN_MS = 10 * 60 * 1000;
const queueClaimByClientId = new Map<string, number>();

export function pruneOrphanQueueClaims(now: number = Date.now()): number {
  let pruned = 0;
  for (const [clientId, claimedAt] of [...queueClaimByClientId.entries()]) {
    if (now - claimedAt >= QUEUE_CLAIM_ORPHAN_MS) {
      queueClaimByClientId.delete(clientId);
      pruned += 1;
    }
  }
  return pruned;
}

export function claimQueueEntry(clientId: string, now: number = Date.now()): boolean {
  if (!clientId) return false;
  pruneOrphanQueueClaims(now);
  if (queueClaimByClientId.has(clientId)) return false;
  queueClaimByClientId.set(clientId, now);
  return true;
}

export function releaseQueueEntryClaim(clientId: string): void {
  queueClaimByClientId.delete(clientId);
}

export function isQueueEntryClaimed(clientId: string, now: number = Date.now()): boolean {
  pruneOrphanQueueClaims(now);
  return queueClaimByClientId.has(clientId);
}

export async function loadRoomQueue(userId: string): Promise<QueuedRoomEntry[]> {
  try {
    return parseQueuedRoomEntries(await AsyncStorage.getItem(queueKey(userId)))
      .filter(entry => !isQueueEntryCancelled(entry));
  } catch {
    return [];
  }
}

// Coalesce to the newest snapshot per account. The old promise chain
// retained every intermediate snapshot (up to 500 entries each) for as
// long as AsyncStorage lagged behind a burst of sends.
const pendingSaves = new Map<string, string>();
let saveDrain: Promise<void> | null = null;
export function saveRoomQueue(userId: string, entries: QueuedRoomEntry[]): Promise<void> {
  // Keep the oldest 500. The queue sends oldest first, so those are the
  // entries a restart must not lose. Newer entries enter storage as the
  // queue drains and each save rewrites the snapshot.
  // A stale snapshot from either flusher can never write a
  // cancelled entry back into storage.
  const live = entries.filter(entry => !isQueueEntryCancelled(entry));
  pendingSaves.set(queueKey(userId), JSON.stringify(sortQueuedEntries(live).slice(0, 500)));
  saveDrain ??= (async () => {
    try {
      while (pendingSaves.size) {
        const [key, snapshot] = pendingSaves.entries().next().value as [string, string];
        pendingSaves.delete(key);
        try { await AsyncStorage.setItem(key, snapshot); } catch { /* best effort */ }
      }
    } finally {
      saveDrain = null;
    }
  })();
  return saveDrain;
}

// One failing entry backs off on its own. Later entries in other
// rooms can pass it. Order inside one room stays strict so an album
// and every later message in that room keep their place.
export const QUEUE_PARK_AFTER_FAILURES = 8;
export const QUEUE_PARK_MS = 30 * 60 * 1000;

export function queueRetryDelayMs(failures: number): number {
  if (failures >= QUEUE_PARK_AFTER_FAILURES) return QUEUE_PARK_MS;
  const steps = [5000, 15000, 45000, 120000, 300000];
  return steps[Math.min(Math.max(failures, 1) - 1, steps.length - 1)] as number;
}

export function nextQueuedEntry(
  entries: QueuedRoomEntry[],
  retryAtByClientId: ReadonlyMap<string, number>,
  now: number,
): QueuedRoomEntry | null {
  const seenRooms = new Set<string>();
  let best: QueuedRoomEntry | null = null;
  // Room order is queue order, never array order: a snapshot
  // from either flusher can hold a later entry first, and the
  // first array row of a room used to block its earlier rows.
  for (const entry of sortQueuedEntries(entries)) {
    if (seenRooms.has(entry.roomId)) continue;
    seenRooms.add(entry.roomId);
    if ((retryAtByClientId.get(entry.clientId) ?? 0) > now) continue;
    if (!best || compareQueuedEntries(entry, best) < 0) best = entry;
  }
  return best;
}

// Saved entries and entries sent before the load finished merge by
// client id. The live copy wins and time order returns.
export function mergeLoadedQueue(saved: QueuedRoomEntry[], live: QueuedRoomEntry[]): QueuedRoomEntry[] {
  const byClientId = new Map<string, QueuedRoomEntry>();
  for (const entry of saved) byClientId.set(entry.clientId, entry);
  for (const entry of live) byClientId.set(entry.clientId, entry);
  return sortQueuedEntries([...byClientId.values()]);
}

let clientIdCounter = 0;
export function newClientMessageId(): string {
  // Counter guarantees in-process uniqueness: a duplicate client id is
  // deduplicated by the queue and the server, dropping a real message.
  clientIdCounter = (clientIdCounter + 1) % Number.MAX_SAFE_INTEGER;
  return `local-${Date.now().toString(36)}-${clientIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function safeClientId(clientId: string): string {
  return clientId.replace(/[^\w-]/g, '_').slice(0, 80) || 'media';
}

export async function persistQueuedFile(uri: string, clientId: string, fileName?: string): Promise<string> {
  try {
    const { Directory, File, Paths } = await import('expo-file-system');
    const dir = new Directory(Paths.document, 'room-queue');
    if (!dir.exists) dir.create({ intermediates: true });
    const safeName = (fileName || uri.split('/').pop() || 'media.bin').replace(/[^\w. -]/g, '_').slice(-80);
    const target = new File(dir, `${safeClientId(clientId)}-${safeName}`);
    // Re-persisting an already queued file must not delete the source.
    if (uri === target.uri) return uri;
    if (target.exists) target.delete();
    const source = new File(uri);
    source.copy(target);
    return target.uri;
  } catch {
    return uri;
  }
}

export async function removeQueuedFile(uri?: string): Promise<void> {
  // Whole path segment only: a user file named e.g. room-queue.pdf
  // elsewhere must never be deleted as queue cleanup.
  if (!uri || !uri.includes('/room-queue/')) return;
  try {
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Leftover queue files are harmless cache sized data.
  }
}

export async function queuedFileBase64(uri: string): Promise<string> {
  const { File } = await import('expo-file-system');
  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const parts: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    chunk += chars[a >> 2];
    chunk += chars[((a & 3) << 4) | ((b ?? 0) >> 4)];
    chunk += b === undefined ? '=' : chars[((b & 15) << 2) | ((c ?? 0) >> 6)];
    chunk += c === undefined ? '=' : chars[c & 63];
    if (chunk.length >= 32768) { parts.push(chunk); chunk = ''; }
  }
  parts.push(chunk);
  return parts.join('');
}

export async function persistQueuedBase64(base64: string, clientId: string, fileName: string): Promise<string> {
  const { Directory, File, Paths } = await import('expo-file-system');
  const dir = new Directory(Paths.document, 'room-queue');
  if (!dir.exists) dir.create({ intermediates: true });
  const safeName = fileName.replace(/[^\w. -]/g, '_').slice(-80);
  const target = new File(dir, `${safeClientId(clientId)}-${safeName}`);
  if (target.exists) target.delete();
  try {
    target.create();
    target.write(base64, { encoding: 'base64' });
  } catch (error) {
    try { if (target.exists) target.delete(); } catch { /* partial file cleanup */ }
    throw error;
  }
  return target.uri;
}
