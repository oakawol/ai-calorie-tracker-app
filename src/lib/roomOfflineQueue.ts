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
// Terminal stamps for entries that already landed or were
// dropped as poison. A stale snapshot from the other flusher
// still holding one must never write it back into storage:
// the sent copy would upload again and the poison copy would
// block its room head forever. Dropped is separate from done
// so the screen can clean its queued bubble and file for a
// poison entry the headless flush gave up on, while a sent
// entry keeps its bubble until the confirmation replaces it.
const doneClientIds = new Set<string>();
const droppedClientIds = new Set<string>();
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

export function markQueueEntryDone(clientId: string): void {
  if (!clientId) return;
  doneClientIds.add(clientId);
  trimRegistry(doneClientIds, 1000);
  queueRetryByClientId.delete(clientId);
}

export function markQueueEntryDropped(clientId: string): void {
  if (!clientId) return;
  droppedClientIds.add(clientId);
  trimRegistry(droppedClientIds, 1000);
  queueRetryByClientId.delete(clientId);
}

export function isQueueEntryDropped(entry: Pick<QueuedRoomEntry, 'clientId'>): boolean {
  return droppedClientIds.has(entry.clientId);
}

// Cancelled, landed and dropped entries are all terminal for
// storage: no load, merge or save may bring one back.
export function isQueueEntryTerminal(entry: Pick<QueuedRoomEntry, 'clientId' | 'albumId'>): boolean {
  return isQueueEntryCancelled(entry)
    || doneClientIds.has(entry.clientId)
    || droppedClientIds.has(entry.clientId);
}

// The screen and headless sender can settle hundreds of entries before
// the screen becomes active again. Drop those by client ID with one set,
// not an O(queue length × terminal count) nested scan. Done bubbles remain
// until confirmed; only cancelled/dropped bubbles disappear immediately.
export function partitionTerminalRoomQueue(entries: readonly QueuedRoomEntry[]): {
  terminal: QueuedRoomEntry[];
  remaining: QueuedRoomEntry[];
  goneClientIds: Set<string>;
  hasDropped: boolean;
  hasDone: boolean;
} | null {
  const terminal: QueuedRoomEntry[] = [];
  let terminalIds: Set<string> | null = null;
  const goneClientIds = new Set<string>();
  let hasDropped = false;
  let hasDone = false;
  for (const entry of entries) {
    const cancelled = isQueueEntryCancelled(entry);
    const dropped = isQueueEntryDropped(entry);
    if (!cancelled && !dropped && !doneClientIds.has(entry.clientId)) continue;
    const id = entry.clientId;
    terminal.push(entry);
    (terminalIds ??= new Set()).add(id);
    if (cancelled || dropped) goneClientIds.add(id);
    if (dropped) hasDropped = true;
    if (!cancelled && !dropped) hasDone = true;
  }
  if (!terminalIds) return null;
  const removedIds = terminalIds;
  return {
    terminal,
    remaining: entries.filter(entry => !removedIds.has(entry.clientId)),
    goneClientIds,
    hasDropped,
    hasDone,
  };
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

export const QUEUE_CLAIM_RACE_PARK_MS = 2000;

// Losing the claim race is not a send failure. The failure
// count stays and a later park expiry already recorded
// stays too. Only a short park is added so the losing
// flusher moves on and wakes once at that park expiry.
export function recordQueueClaimRacePark(
  clientId: string,
  now: number = Date.now(),
): number {
  const current = queueRetryByClientId.get(clientId);
  const retryAt = Math.max(current?.retryAt ?? 0, now + QUEUE_CLAIM_RACE_PARK_MS);
  recordQueueEntryFailure(clientId, current?.failures ?? 0, retryAt);
  return retryAt;
}

export function clearQueueEntryRetry(clientId: string): void {
  queueRetryByClientId.delete(clientId);
}

export function clearAllQueueEntryRetries(): void {
  queueRetryByClientId.clear();
}

// A manual retry tap names one album. Only that album
// entries lose their park. Every other parked entry
// keeps its failure count and retry time untouched.
export function clearQueueEntryRetriesForAlbum(
  entries: readonly Pick<QueuedRoomEntry, 'clientId' | 'albumId'>[],
  albumId: string,
): string[] {
  if (!albumId) return [];
  const cleared: string[] = [];
  for (const entry of entries) {
    if (entry.albumId !== albumId) continue;
    if (queueRetryByClientId.delete(entry.clientId)) cleared.push(entry.clientId);
  }
  return cleared;
}

// One flusher claims an entry while it sends. The screen flush
// and the headless bridge flush used to send the same entry at
// once and lean on server dedupe, doubling a large upload. A
// claim is released in a finally on every path, and a claim
// older than the orphan window is pruned before the next pick:
// a hung upload or a killed flusher must not block that entry
// forever. Server dedupe by client id still covers the prune
// racing a send that was only slow, never dead. Every claim
// carries an owner token and only that token releases it: a
// slow flusher whose claim was pruned and reclaimed by the
// other flusher used to release the new owner claim from its
// finally, letting a third send start over the live upload.
export const QUEUE_CLAIM_ORPHAN_MS = 10 * 60 * 1000;
const queueClaimByClientId = new Map<string, { claimedAt: number; token: string }>();
let queueClaimCounter = 0;

export function pruneOrphanQueueClaims(now: number = Date.now()): number {
  let pruned = 0;
  for (const [clientId, claim] of [...queueClaimByClientId.entries()]) {
    if (now - claim.claimedAt >= QUEUE_CLAIM_ORPHAN_MS) {
      queueClaimByClientId.delete(clientId);
      pruned += 1;
    }
  }
  return pruned;
}

export function claimQueueEntryWithToken(
  clientId: string,
  ownerId = '',
  now: number = Date.now(),
): string | null {
  if (!clientId) return null;
  pruneOrphanQueueClaims(now);
  if (queueClaimByClientId.has(clientId)) return null;
  queueClaimCounter = (queueClaimCounter + 1) % Number.MAX_SAFE_INTEGER;
  const token = `${ownerId || 'queue'}:${queueClaimCounter.toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  queueClaimByClientId.set(clientId, { claimedAt: now, token });
  return token;
}

export function claimQueueEntry(clientId: string, now: number = Date.now()): boolean {
  return claimQueueEntryWithToken(clientId, '', now) !== null;
}

export function releaseQueueEntryClaim(clientId: string, token?: string): boolean {
  const claim = queueClaimByClientId.get(clientId);
  if (!claim) return false;
  if (token !== undefined && claim.token !== token) return false;
  queueClaimByClientId.delete(clientId);
  return true;
}

export function isQueueEntryClaimed(clientId: string, now: number = Date.now()): boolean {
  pruneOrphanQueueClaims(now);
  return queueClaimByClientId.has(clientId);
}

// Tap order reservations. Sending reserves its queue place at
// the tap, before the async durable file copy: an album of 30
// originals copies for a while, and a text tapped after it
// used to finish copying first, enter the queue first and send
// ahead of the album. The reservation stamps one sequence on
// the whole album block and blocks later taps in that room
// until the reserved entries land in the queue. Other rooms
// never wait. Shared here so the headless flush honours the
// same reservation the screen took.
let lastQueueSeq = 0;
const queueOrderReservations = new Map<string, { roomId: string; seq: number }>();
let queueReservationCounter = 0;

export function reserveQueueOrder(roomId: string): { seq: number; release: () => void } {
  lastQueueSeq = Math.max(Date.now(), lastQueueSeq + 1);
  const seq = lastQueueSeq;
  queueReservationCounter = (queueReservationCounter + 1) % Number.MAX_SAFE_INTEGER;
  const key = `${seq}:${queueReservationCounter}`;
  queueOrderReservations.set(key, { roomId, seq });
  let released = false;
  return {
    seq,
    release: () => {
      if (released) return;
      released = true;
      queueOrderReservations.delete(key);
    },
  };
}

// Rooms with a send still copying its files.
// A toggle must wait for those sends too.
// They hold a queue place before they hold a queue row.
export function pendingQueueOrderReservationRoomIds(): string[] {
  return [...queueOrderReservations.values()].map(reservation => reservation.roomId);
}

export function isQueueEntryOrderBlocked(
  entry: Pick<QueuedRoomEntry, 'roomId' | 'createdAt' | 'queueSeq'>,
): boolean {
  for (const reservation of queueOrderReservations.values()) {
    if (reservation.roomId !== entry.roomId) continue;
    const entrySeq = typeof entry.queueSeq === 'number' ? entry.queueSeq : entry.createdAt;
    if (reservation.seq < entrySeq) return true;
  }
  return false;
}

// Cancelling an entry whose upload is already in flight must
// not delete its file under the uploader: the send then failed
// on a missing file and the failure path parked or errored a
// message the user had cancelled. The cancel defers the file
// cleanup here and whichever flusher settles the cancelled
// entry, success or failure, removes the files then.
const deferredQueueFileCleanup = new Map<string, string[]>();

export function deferQueueFileCleanup(
  entry: Pick<QueuedRoomEntry, 'clientId' | 'fileUri' | 'lensOverlayUri'>,
): void {
  const uris = [entry.fileUri, entry.lensOverlayUri].filter(Boolean) as string[];
  if (!uris.length) return;
  deferredQueueFileCleanup.set(entry.clientId, uris);
  while (deferredQueueFileCleanup.size > 500) {
    const oldest = deferredQueueFileCleanup.keys().next().value;
    if (oldest === undefined) break;
    deferredQueueFileCleanup.delete(oldest);
  }
}

export function takeDeferredQueueFileCleanup(clientId: string): string[] {
  const uris = deferredQueueFileCleanup.get(clientId) ?? [];
  deferredQueueFileCleanup.delete(clientId);
  return uris;
}

// Serialized merge save. Both flushers hold snapshots that go
// stale while a send runs: the screen adds an entry while the
// headless flush removes a sent one, or the headless flush
// records poison attempts while the screen saves its older
// copy. Replacing storage with either snapshot lost the other
// side change. Every queue storage operation now runs one at
// a time on one chain, and a save merges its snapshot into
// the stored queue by client id instead of replacing it.
// Removals travel through the terminal stamps above and
// removeRoomQueueEntries, never through a missing row in a
// snapshot, so a stale snapshot can neither lose a newer
// entry nor bring a finished one back. Attempts only move
// forward, so a stale copy cannot reset a poison count.
export function mergeQueuedSnapshots(
  stored: readonly QueuedRoomEntry[],
  incoming: readonly QueuedRoomEntry[],
): QueuedRoomEntry[] {
  const byClientId = new Map<string, QueuedRoomEntry>();
  for (const entry of stored) {
    if (!isQueueEntryTerminal(entry)) byClientId.set(entry.clientId, entry);
  }
  for (const entry of incoming) {
    if (isQueueEntryTerminal(entry)) {
      byClientId.delete(entry.clientId);
      continue;
    }
    const previous = byClientId.get(entry.clientId);
    byClientId.set(entry.clientId, previous
      ? { ...entry, attempts: Math.max(previous.attempts, entry.attempts) }
      : entry);
  }
  // Keep every entry. The old oldest 500 cap silently dropped
  // the newest queued messages from storage, so a restart lost
  // messages the person had already seen queued. Entries are
  // small metadata with media in files, so preserving them all
  // is safe and no queued message is lost without a word.
  return sortQueuedEntries([...byClientId.values()]);
}

let queueOperationChain: Promise<unknown> = Promise.resolve();
function enqueueQueueOperation<T>(operation: () => Promise<T>): Promise<T> {
  const run = queueOperationChain.then(operation, operation);
  queueOperationChain = run.then(() => undefined, () => undefined);
  return run;
}

async function readStoredQueue(key: string): Promise<QueuedRoomEntry[]> {
  return parseQueuedRoomEntries(await AsyncStorage.getItem(key))
    .filter(entry => !isQueueEntryTerminal(entry));
}

// A failed read does not prove storage is empty. Retry once for
// transient bridge errors, then let mutations fail closed.
async function readQueueForMutation(key: string): Promise<QueuedRoomEntry[]> {
  try { return await readStoredQueue(key); }
  catch { return readStoredQueue(key); }
}

export function loadRoomQueue(userId: string): Promise<QueuedRoomEntry[]> {
  const key = queueKey(userId);
  const generation = queueClearGenerations.get(key) ?? 0;
  const current = () => (queueClearGenerations.get(key) ?? 0) === generation;
  // Loads join the same chain, so a load never reads storage
  // from before a save that was already asked for. Capture clear
  // intent at invocation, not when the chain finally reaches it.
  return enqueueQueueOperation(async () => {
    if (!current()) return [];
    const failed = failedQueueSaves.get(key);
    if (!failed) {
      const stored = await readStoredQueue(key).catch(() => []);
      return current() ? stored : [];
    }
    let stored: QueuedRoomEntry[];
    try { stored = await readQueueForMutation(key); }
    catch { return current() ? mergePendingQueue([], failed) : []; }
    if (!current()) return [];
    const merged = mergePendingQueue(stored, failed);
    try {
      await AsyncStorage.setItem(key, JSON.stringify(merged));
      if (failedQueueSaves.get(key) === failed) failedQueueSaves.delete(key);
    } catch { /* keep the unsaved entries for a later retry */ }
    return (queueClearGenerations.get(key) ?? 0) === generation ? merged : [];
  });
}

// Pending merge batches coalesce per account: a burst of saves
// keeps one entry map, not every intermediate snapshot.
interface PendingQueueSave {
  entries: Map<string, QueuedRoomEntry>;
  // Terminal rows named by a snapshot. The stored copy can
  // have lost the album fields that made it terminal when it
  // was parsed back, so the merge deletes it by client id.
  removals: Set<string>;
  waiters: (() => void)[];
  scheduled: boolean;
}
const pendingQueueSaves = new Map<string, PendingQueueSave>();
const activeQueueSaves = new Set<string>();
// Retain a failed write/read batch in memory, scoped to its account.
// The next save or load retries merging with the real stored rows.
const failedQueueSaves = new Map<string, PendingQueueSave>();
const queueClearGenerations = new Map<string, number>();

// Flushers pin this generation at entry. An ordinary account switch
// keeps the old account queue; deletion irrevocably invalidates its
// in-flight work and must not be followed by another metadata write.
export function roomQueueAccountGeneration(userId: string): number {
  return queueClearGenerations.get(queueKey(userId)) ?? 0;
}

// A strict commit normally already merged all prior snapshots. Keep
// the ordinary snapshot save if another save is pending/in flight or a
// read-back acknowledgment left an older failed batch to retry.
export function hasUnsettledRoomQueueSave(userId: string): boolean {
  const key = queueKey(userId);
  return pendingQueueSaves.has(key) || activeQueueSaves.has(key) || failedQueueSaves.has(key);
}

function mergePendingQueue(stored: readonly QueuedRoomEntry[], batch: PendingQueueSave) {
  return mergeQueuedSnapshots(stored, [...batch.entries.values()])
    .filter(entry => !batch.removals.has(entry.clientId) && !isQueueEntryTerminal(entry));
}

export function saveRoomQueue(userId: string, entries: QueuedRoomEntry[]): Promise<void> {
  const key = queueKey(userId);
  let pending = pendingQueueSaves.get(key);
  if (!pending) {
    pending = { entries: new Map(), removals: new Set(), waiters: [], scheduled: false };
    pendingQueueSaves.set(key, pending);
  }
  for (const entry of entries) {
    if (isQueueEntryTerminal(entry)) {
      pending.entries.delete(entry.clientId);
      pending.removals.add(entry.clientId);
      continue;
    }
    const previous = pending.entries.get(entry.clientId);
    pending.entries.set(entry.clientId, previous
      ? { ...entry, attempts: Math.max(previous.attempts, entry.attempts) }
      : entry);
  }
  const done = new Promise<void>(resolve => { pending!.waiters.push(resolve); });
  if (!pending.scheduled) {
    pending.scheduled = true;
    const batch = pending;
    const generation = queueClearGenerations.get(key) ?? 0;
    void enqueueQueueOperation(async () => {
      // Take the batch first: saves arriving while this merge
      // runs form the next batch on the chain behind it.
      activeQueueSaves.add(key);
      if (pendingQueueSaves.get(key) === batch) pendingQueueSaves.delete(key);
      try {
        if ((queueClearGenerations.get(key) ?? 0) === generation) {
          const failed = failedQueueSaves.get(key);
          if (failed) {
            const combined = mergePendingQueue(mergePendingQueue([], failed), batch);
            batch.entries = new Map(combined.map(entry => [entry.clientId, entry]));
            for (const id of failed.removals) batch.removals.add(id);
          }
          try {
            const stored = await readQueueForMutation(key);
            if ((queueClearGenerations.get(key) ?? 0) === generation) {
              const merged = mergePendingQueue(stored, batch);
              await AsyncStorage.setItem(key, JSON.stringify(merged));
              failedQueueSaves.delete(key);
            }
          } catch {
            if ((queueClearGenerations.get(key) ?? 0) === generation) {
              failedQueueSaves.set(key, { ...batch, waiters: [], scheduled: false });
            }
          }
        }
      } finally {
        activeQueueSaves.delete(key);
        batch.waiters.forEach(resolve => resolve());
      }
    });
  }
  return done;
}

// Media enqueue needs a stronger guarantee than the ordinary optimistic
// snapshot save. Do not publish a new row or release its source file
// until its metadata is durable. Unsuccessful strict entries never enter
// failedQueueSaves: an automatic retry must not silently send a draft
// the caller still regards as unsent.
export type RoomQueueCommitResult = 'committed' | 'failed' | 'uncertain' | 'invalidated';

export function commitRoomQueueEntries(
  userId: string,
  entries: readonly QueuedRoomEntry[],
  isCurrent: () => boolean = () => true,
): Promise<RoomQueueCommitResult> {
  const key = queueKey(userId);
  const generation = queueClearGenerations.get(key) ?? 0;
  const valid = () => (queueClearGenerations.get(key) ?? 0) === generation
    && !entries.some(entry => isQueueEntryTerminal(entry));
  const current = () => isCurrent() && valid();
  // The caller owns these stable client ids and file URIs until the
  // outcome is resolved. Repeating an uncertain commit with the same
  // ids is safe; generating replacement ids could send a duplicate.
  const sameEntry = (row: QueuedRoomEntry, entry: QueuedRoomEntry) =>
    row.clientId === entry.clientId && row.roomId === entry.roomId
    && row.kind === entry.kind && row.fileUri === entry.fileUri
    && row.lensOverlayUri === entry.lensOverlayUri;
  const countMatches = (rows: readonly QueuedRoomEntry[]) => {
    // Both merged and parsed storage rows are unique by client id.
    // Single-message sends need no allocation; an album should not
    // scan the whole offline queue for each photo or video.
    if (entries.length === 1) return rows.some(row => sameEntry(row, entries[0]!)) ? 1 : 0;
    const byId = new Map<string, QueuedRoomEntry>();
    for (const row of rows) byId.set(row.clientId, row);
    let count = 0;
    for (const entry of entries) {
      const row = byId.get(entry.clientId);
      if (row && sameEntry(row, entry)) count += 1;
    }
    return count;
  };
  return enqueueQueueOperation(async () => {
    if (!entries.length || !current()) return 'invalidated';
    let stored: QueuedRoomEntry[];
    try { stored = await readQueueForMutation(key); }
    catch { return current() ? 'uncertain' : 'invalidated'; }
    if (!current()) return 'invalidated';
    const failed = failedQueueSaves.get(key);
    const base = failed ? mergePendingQueue(stored, failed) : stored;
    const merged = mergeQueuedSnapshots(base, entries);
    if (countMatches(merged) !== entries.length) return 'invalidated';
    try {
      await AsyncStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // Native storage may commit before reporting a bridge error.
      // A readable matching row is confirmation, an empty result is
      // failure, and an unreadable/partial result is uncertain.
      if (!valid()) return 'invalidated';
      try {
        const readBack = await readQueueForMutation(key);
        if (!valid()) return 'invalidated';
        const count = countMatches(readBack);
        if (count === entries.length) return 'committed';
        return count === 0 ? 'failed' : 'uncertain';
      } catch {
        return valid() ? 'uncertain' : 'invalidated';
      }
    }
    if (failedQueueSaves.get(key) === failed) failedQueueSaves.delete(key);
    // An account clear or cancellation requested during the write
    // is already queued behind this operation and takes precedence.
    // A mere account/room switch after a successful write is NOT
    // failure: the old owner's durable row still owns the copied file.
    return valid() ? 'committed' : 'invalidated';
  });
}

// Explicit serialized removal for a landed, cancelled or
// dropped entry. The terminal stamp lands at once, so a save
// already queued or a stale snapshot arriving later filters
// the entry out of its merge.
export function removeRoomQueueEntries(
  userId: string,
  clientIds: readonly string[],
  stamp: 'done' | 'dropped' | 'cancelled' = 'done',
): Promise<void> {
  const key = queueKey(userId);
  const removed = new Set(clientIds);
  const generation = queueClearGenerations.get(key) ?? 0;
  for (const clientId of removed) {
    if (stamp === 'dropped') markQueueEntryDropped(clientId);
    else if (stamp === 'cancelled') markQueueClientCancelled(clientId);
    else markQueueEntryDone(clientId);
    pendingQueueSaves.get(key)?.entries.delete(clientId);
    failedQueueSaves.get(key)?.entries.delete(clientId);
    failedQueueSaves.get(key)?.removals.add(clientId);
  }
  return enqueueQueueOperation(async () => {
    if ((queueClearGenerations.get(key) ?? 0) !== generation) return;
    try {
      const stored = await readQueueForMutation(key);
      if ((queueClearGenerations.get(key) ?? 0) !== generation) return;
      await AsyncStorage.setItem(key, JSON.stringify(
        stored.filter(entry => !removed.has(entry.clientId)),
      ));
    } catch {
      // A terminal stamp hides the row only for this process.
      // Preserve unsuccessful durable removals for the next
      // load/save, before a recovered storage bridge can leave
      // cancelled messages eligible after a restart.
      if ((queueClearGenerations.get(key) ?? 0) !== generation) return;
      const failed = failedQueueSaves.get(key) ?? { entries: new Map(), removals: new Set(), waiters: [], scheduled: false };
      for (const clientId of removed) {
        failed.entries.delete(clientId);
        failed.removals.add(clientId);
      }
      failedQueueSaves.set(key, failed);
    }
  });
}

// Landed album photos a cancel could not unsend yet. The
// delete used to be fire and forget with the landed record
// dropped first, so one offline delete left the partial album
// behind forever. Pending unsends persist per account and
// retry on foreground, socket and flush until the server
// confirms each one gone.
export interface PendingMessageUnsend {
  roomId: string;
  messageId: string;
}

// A forbidden or missing answer is permanent for this unsend.
// The message is gone or this account may never delete it and
// retrying forever only wakes the flush for nothing. Offline
// failure and auth and timeout and rate limit and server
// failure answers stay pending for a later retry.
export function isPermanentPendingUnsendFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 403 || status === 404;
}

function pendingUnsendKey(userId: string): string {
  return `reshape.pendingUnsends.${userId || 'guest'}`;
}

async function readPendingUnsends(userId: string): Promise<PendingMessageUnsend[]> {
  const raw = await AsyncStorage.getItem(pendingUnsendKey(userId));
  const parsed = JSON.parse(raw ?? '[]') as unknown;
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const items: PendingMessageUnsend[] = [];
  for (const item of parsed) {
    const row = item as Partial<PendingMessageUnsend> | null;
    if (!row || typeof row.roomId !== 'string' || typeof row.messageId !== 'string') continue;
    const key = unsendIdentity(row as PendingMessageUnsend);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ roomId: row.roomId, messageId: row.messageId });
  }
  // Keep every pending unsend. The old newest 200 cap silently
  // dropped the oldest, leaving a cancelled message behind.
  return items;
}

const unsendIdentity = (item: PendingMessageUnsend) => `${item.roomId}|${item.messageId}`;
// A failed storage mutation is not an acknowledgement. Keep the
// latest per-item intent until storage can safely merge it with
// the previous durable rows. A null value is a settled removal.
const pendingUnsendChanges = new Map<string, Map<string, PendingMessageUnsend | null>>();

function applyPendingUnsendChanges(
  stored: readonly PendingMessageUnsend[],
  changes?: ReadonlyMap<string, PendingMessageUnsend | null>,
): PendingMessageUnsend[] {
  const merged = new Map(stored.map(item => [unsendIdentity(item), item]));
  if (changes) for (const [key, item] of changes) {
    if (item) merged.set(key, item);
    else merged.delete(key);
  }
  return [...merged.values()];
}

async function flushPendingUnsendChanges(userId: string, generation: number): Promise<PendingMessageUnsend[]> {
  const key = pendingUnsendKey(userId);
  const current = () => (queueClearGenerations.get(queueKey(userId)) ?? 0) === generation;
  if (!current()) return [];
  const changes = pendingUnsendChanges.get(key);
  let stored: PendingMessageUnsend[];
  try {
    try { stored = await readPendingUnsends(userId); }
    catch { stored = await readPendingUnsends(userId); }
  } catch {
    // The known additions can still retry; unknown durable rows
    // remain untouched rather than being replaced with an empty list.
    return current() ? applyPendingUnsendChanges([], changes) : [];
  }
  if (!current()) return [];
  const merged = applyPendingUnsendChanges(stored, changes);
  if (changes) {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(merged));
      if (pendingUnsendChanges.get(key) === changes) pendingUnsendChanges.delete(key);
    } catch { /* keep unsettled changes for the next load or mutation */ }
  }
  return current() ? merged : [];
}

export function loadPendingMessageUnsends(userId: string): Promise<PendingMessageUnsend[]> {
  const generation = queueClearGenerations.get(queueKey(userId)) ?? 0;
  return enqueueQueueOperation(() => flushPendingUnsendChanges(userId, generation));
}

function mutatePendingUnsends(
  userId: string,
  items: readonly PendingMessageUnsend[],
  remove: boolean,
): Promise<void> {
  if (!items.length) return Promise.resolve();
  const generation = queueClearGenerations.get(queueKey(userId)) ?? 0;
  return enqueueQueueOperation(async () => {
    if ((queueClearGenerations.get(queueKey(userId)) ?? 0) !== generation) return;
    const key = pendingUnsendKey(userId);
    const changes = pendingUnsendChanges.get(key) ?? new Map<string, PendingMessageUnsend | null>();
    for (const item of items) changes.set(unsendIdentity(item), remove ? null : item);
    pendingUnsendChanges.set(key, changes);
    await flushPendingUnsendChanges(userId, generation);
  });
}

export function recordPendingMessageUnsends(
  userId: string,
  items: readonly PendingMessageUnsend[],
): Promise<void> {
  return mutatePendingUnsends(userId, items, false);
}

export function clearPendingMessageUnsends(
  userId: string,
  items: readonly PendingMessageUnsend[],
): Promise<void> {
  return mutatePendingUnsends(userId, items, true);
}

// A strict media draft can own a raw recording and a durable file
// before its queue metadata commits. It intentionally is not part of
// failedQueueSaves. Explicit account deletion must still find it,
// without deleting another account's pending draft on a normal switch.
type StrictDraftCleanup = { cleanup: () => void | Promise<void> };
const strictDraftCleanups = new Map<string, Map<string, StrictDraftCleanup>>();

export function registerStrictRoomQueueDraftCleanup(
  userId: string,
  clientId: string,
  cleanup: () => void | Promise<void>,
): () => void {
  if (!userId || !clientId) return () => undefined;
  let ownerDrafts = strictDraftCleanups.get(userId);
  if (!ownerDrafts) {
    ownerDrafts = new Map();
    strictDraftCleanups.set(userId, ownerDrafts);
  }
  const registration = { cleanup };
  ownerDrafts.set(clientId, registration);
  return () => {
    const current = strictDraftCleanups.get(userId);
    if (current?.get(clientId) !== registration) return;
    current.delete(clientId);
    if (current.size === 0) strictDraftCleanups.delete(userId);
  };
}

function clearStrictRoomQueueDrafts(userId: string): Promise<void> {
  const ownerDrafts = strictDraftCleanups.get(userId);
  if (!ownerDrafts) return Promise.resolve();
  // Detach before calling user code, and stamp *all* ids before
  // any callback or await. A delayed copy/commit sees cancellation
  // even if another draft's cleanup throws or is slow.
  strictDraftCleanups.delete(userId);
  for (const clientId of ownerDrafts.keys()) markQueueClientCancelled(clientId);
  const jobs = [...ownerDrafts.values()].map(({ cleanup }) => {
    try { return Promise.resolve(cleanup()).catch(() => undefined); }
    catch { return Promise.resolve(); }
  });
  return Promise.all(jobs).then(() => undefined);
}

/**
 * Account deletion clear for queued messages and pending unsends.
 * Queued secret messages live here with their media files and
 * they used to survive account deletion on the phone. Every
 * entry is stamped cancelled first so a flush or a stale save
 * already in flight cannot write one back. Files go with the
 * rows. Other accounts keep their own queue untouched.
 */
export function clearRoomQueueForAccount(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const key = queueKey(userId);
  queueClearGenerations.set(key, (queueClearGenerations.get(key) ?? 0) + 1);
  const strictCleanup = clearStrictRoomQueueDrafts(userId);
  pendingUnsendChanges.delete(pendingUnsendKey(userId));
  const failed = failedQueueSaves.get(key);
  if (failed) {
    for (const clientId of failed.entries.keys()) markQueueClientCancelled(clientId);
    failedQueueSaves.delete(key);
  }
  const pending = pendingQueueSaves.get(key);
  if (pending) {
    for (const clientId of pending.entries.keys()) markQueueClientCancelled(clientId);
    pending.entries.clear();
    pendingQueueSaves.delete(key);
    pending.waiters.forEach(resolve => resolve());
  }
  return enqueueQueueOperation(async () => {
    let entries: QueuedRoomEntry[] = [];
    try {
      entries = parseQueuedRoomEntries(await AsyncStorage.getItem(key));
    } catch { /* rows still clear below */ }
    for (const entry of entries) {
      markQueueClientCancelled(entry.clientId);
      if (entry.albumId) markQueueAlbumCancelled(entry.albumId);
      clearQueueEntryRetry(entry.clientId);
    }
    await AsyncStorage.multiRemove([key, pendingUnsendKey(userId)]).catch(() => undefined);
    await Promise.all([
      strictCleanup,
      ...entries.flatMap(entry => [
        removeQueuedFile(entry.fileUri),
        removeQueuedFile(entry.lensOverlayUri),
      ]),
    ]);
  });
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

// Headless retry wake up beat, matching the screen queue
// interval. A parked entry wakes at its park expiry, a
// failed pending unsend or a claimed head on this beat.
export const HEADLESS_QUEUE_RETRY_MS = 20000;

export function headlessQueueRetryDelayMs(retryAt: number, now: number): number {
  if (!Number.isFinite(retryAt) || retryAt <= now) return HEADLESS_QUEUE_RETRY_MS;
  return Math.max(1000, retryAt - now);
}

export function planQueuedSend(
  entries: readonly QueuedRoomEntry[],
  retryAtByClientId: ReadonlyMap<string, number> | null,
  now: number,
): { entry: QueuedRoomEntry | null; retryAt: number } {
  // Both flushers can supply unsorted snapshots. Only each room's
  // earliest nonterminal entry can be sent; sorting the whole queue
  // on every selection needlessly reorders all later album tiles.
  const heads = new Map<string, number>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (isQueueEntryTerminal(entry)) continue;
    const previous = heads.get(entry.roomId);
    if (previous === undefined || compareQueuedEntries(entry, entries[previous]!) < 0) heads.set(entry.roomId, index);
  }
  let best: QueuedRoomEntry | null = null;
  let bestIndex = -1;
  let retryAt = Infinity;
  pruneOrphanQueueClaims(now);
  for (const index of heads.values()) {
    const entry = entries[index]!;
    // The screen shares this registry in-process. It needs each room
    // head's retry mark only, not a freshly allocated map of every row.
    const parked = (retryAtByClientId
      ? retryAtByClientId.get(entry.clientId)
      : queueRetryByClientId.get(entry.clientId)?.retryAt) ?? 0;
    if (parked > now) {
      retryAt = Math.min(retryAt, parked);
      continue;
    }
    if (queueClaimByClientId.has(entry.clientId) || isQueueEntryOrderBlocked(entry)) {
      // Unlike a parked head, this may become eligible at any moment.
      // Don't wait out a different room's entire failure backoff.
      retryAt = Math.min(retryAt, now + HEADLESS_QUEUE_RETRY_MS);
      continue;
    }
    const order = best ? compareQueuedEntries(entry, best) : -1;
    if (order < 0 || (order === 0 && index < bestIndex)) { best = entry; bestIndex = index; }
  }
  return { entry: best, retryAt: Number.isFinite(retryAt) ? retryAt : 0 };
}

export function nextQueuedEntry(
  entries: QueuedRoomEntry[],
  retryAtByClientId: ReadonlyMap<string, number> | null,
  now: number,
): QueuedRoomEntry | null {
  return planQueuedSend(entries, retryAtByClientId, now).entry;
}

// Saved entries and entries sent before the load finished merge by
// client id. The live copy wins, attempts only move forward,
// terminal entries never return, and time order returns.
export function mergeLoadedQueue(saved: QueuedRoomEntry[], live: QueuedRoomEntry[]): QueuedRoomEntry[] {
  return mergeQueuedSnapshots(saved, live);
}

// One send failure rule for both flushers. Retryable failures
// never burn an attempt: offline, a 429, a timeout or a 5xx
// used to delete a queued photo after a few tries. A 401 is
// retryable too: the session expired, not the message, and
// the entry sends after signing in again. An upload that did
// not finish is retryable even though the server answers 400
// for the truncated body: the file is fine, the transfer was
// cut, and burning poison attempts dropped real photos. A
// real client error is poison: it burns one persisted
// attempt and drops after two, so a 400, 403, 404 or 413
// entry cannot block its room head forever. The headless
// flush used to retry poison entries with only an in memory
// park, resetting on every cold start and never dropping the
// entry.
export interface QueueSendFailure {
  retryable: boolean;
  attempts: number;
  drop: boolean;
}

export function queueSendFailure(
  entry: Pick<QueuedRoomEntry, 'attempts'>,
  status: number | undefined,
  message: string,
): QueueSendFailure {
  const isMissingFile = status === undefined
    && /queued file is no longer on this phone|enoent|no such file|file does not exist|file not found|missing file|couldn't be opened.*no such file|failed to find.*file/i.test(message);
  const isClientHttpError = typeof status === 'number'
    && status >= 400 && status < 500 && status !== 408 && status !== 429;
  const retryable = !isMissingFile && (status === 429 || status === 408 || status === 401
    || (typeof status === 'number' && status >= 500)
    || /upload (part )?did not finish|will retry automatically/i.test(message)
    || (!isClientHttpError && /Too many|wait a minute|server tak|Internet|pahuncha|pahunchi|Sign in|upload nahi hua|could not reach|could not be uploaded|did not respond|timed out|timeout|Network|fetch/i.test(message)));
  const attempts = retryable ? entry.attempts : entry.attempts + 1;
  return { retryable, attempts, drop: !retryable && attempts >= 2 };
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

// Copying into the durable queue folder must succeed before
// an entry is queued. Returning the picker or cache uri on a
// copy failure queued a volatile path: the entry looked saved,
// then the source was cleaned up and the queued photo could
// never send. Fail the enqueue instead, and clear any partial
// copy so a retry starts clean.
export async function persistQueuedFile(uri: string, clientId: string, fileName?: string): Promise<string> {
  const { Directory, File, Paths } = await import('expo-file-system');
  let target: InstanceType<typeof File> | null = null;
  let ownsCopyTarget = false;
  try {
    const dir = new Directory(Paths.document, 'room-queue');
    if (!dir.exists) dir.create({ intermediates: true });
    const safeName = (fileName || uri.split('/').pop() || 'media.bin').replace(/[^\w. -]/g, '_').slice(-80);
    target = new File(dir, `${safeClientId(clientId)}-${safeName}`);
    // Re-persisting an already queued file must not delete the source.
    if (uri === target.uri) {
      if (!target.exists || !((target.size ?? 0) > 0)) throw new Error('Queued source is empty.');
      return uri;
    }
    ownsCopyTarget = true;
    if (target.exists) target.delete();
    const source = new File(uri);
    // Some content URIs cannot report a size until copied. When the
    // source size is known, reject short/partial copies, not merely
    // zero-byte copies, before the durable queue accepts the draft.
    let sourceBytes: number | null = null;
    try { sourceBytes = source.size; } catch { /* size unavailable */ }
    source.copy(target);
    const copiedBytes = target.size ?? 0;
    if (!target.exists || !Number.isFinite(copiedBytes) || copiedBytes <= 0
      || (sourceBytes !== null && Number.isFinite(sourceBytes) && sourceBytes > 0 && copiedBytes !== sourceBytes)) {
      throw new Error('Queued file copy was incomplete.');
    }
  } catch {
    if (ownsCopyTarget) {
      try { if (target?.exists) target.delete(); } catch { /* partial copy cleanup */ }
    }
    throw new Error('That file could not be saved for sending. Free some phone storage and try again.');
  }
  return target.uri;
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
  return new File(uri).base64();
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
