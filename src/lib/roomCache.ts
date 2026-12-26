import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatRoom, RoomMessage } from './roomChat';
import {
  cacheableMessages,
  filterTombstonedMessages,
  mergePrefetchedRoomCache,
  mergeRoomTombstones,
  parseRoomTombstones,
  ROOM_TOMBSTONE_MAX,
  roomCacheKey,
} from '../../shared/roomCacheLogic';

// Account scoped chat cache.
// Social and DM open from here first and refresh from the server behind.
// Logout and account switch clear the previous account cache.

export interface CachedRooms {
  rooms: ChatRoom[];
  me: string;
  savedAt: number;
}

export interface CachedRoomMessages {
  messages: RoomMessage[];
  hasMore: boolean;
  pinnedMessageIds: string[];
  savedAt: number;
}

const indexKey = (userId: string) => roomCacheKey(userId, 'index');
const roomsKey = (userId: string) => roomCacheKey(userId, 'rooms');
const roomKey = (userId: string, roomId: string) => roomCacheKey(userId, `room.${roomId}`);
const tombstoneKey = (userId: string, roomId: string) => roomCacheKey(userId, `tombstones.${roomId}`);
const pendingRemovalKey = (userId: string) => roomCacheKey(userId, 'pendingRemovals');
const blockedRoomKeys = new Set<string>();
const pendingRemovalsByUser = new Map<string, Set<string>>();
const knownIndexByUser = new Map<string, string[]>();
const generationByUser = new Map<string, number>();
const roomWriteRevisions = new Map<string, number>();
const overflowAtByRoom = new Map<string, number>();
export interface RoomCacheWriteFence {
  readonly key: string;
  readonly accountGeneration: number;
  readonly roomRevision: number;
}
export function captureRoomCacheWriteFence(userId: string, roomId: string): RoomCacheWriteFence {
  const key = roomKey(userId, roomId);
  return { key, accountGeneration: generationFor(userId), roomRevision: roomWriteRevisions.get(key) ?? 0 };
}
function isRoomCacheWriteCurrent(userId: string, roomId: string, fence: RoomCacheWriteFence): boolean {
  const current = captureRoomCacheWriteFence(userId, roomId);
  return current.key === fence.key && current.accountGeneration === fence.accountGeneration && current.roomRevision === fence.roomRevision;
}
function invalidateRoomCacheWrites(userId: string, roomId: string): void {
  const key = roomKey(userId, roomId);
  roomWriteRevisions.set(key, (roomWriteRevisions.get(key) ?? 0) + 1);
}
const operationByUser = new Map<string, Promise<unknown>>();
// Rooms saves debounce for 800 ms, but never starve: a busy
// room list kept resetting the timer, so a secret, mute or
// leave change could sit unwritten while updates kept landing,
// and a kill or background then revived the stale list, secret
// room showing in the normal list included. The first pending
// save sets a hard deadline, urgent changes flush at once, and
// backgrounding flushes whatever is pending.
export const ROOMS_SAVE_DEBOUNCE_MS = 800;
export const ROOMS_SAVE_MAX_WAIT_MS = 3000;
const pendingRoomsSave = new Map<string, {
  timer: ReturnType<typeof setTimeout> | null;
  rooms: ChatRoom[];
  me: string;
  generation: number;
  firstAt: number;
  promise: Promise<void>;
  resolve: () => void;
}>();

const lastHashByKey = new Map<string, string>();
const lastConfirmedAtByKey = new Map<string, number>();
// Keep privacy invalidations until durable storage confirms them. A
// transient disk error cannot resurrect a hidden message in this session.
const pendingTombstonesByKey = new Map<string, string[]>();
// Hash the stored JSON text itself, so a payload is stringified
// once on write and never re-stringified after a read. savedAt is
// written last and normalized here, so the same content saved at
// a new time still hashes the same and the write is skipped.
function jsonHash(json: string): string {
  const normalized = json.replace(/,"savedAt":\d+(?=\}$)/, ',"savedAt":0');
  let first = 0x811c9dc5;
  let second = 5381;
  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second, 33) ^ code;
  }
  return `${normalized.length}:${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
}

function generationFor(userId: string): number {
  return generationByUser.get(userId) ?? 0;
}

function enqueue<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = operationByUser.get(userId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  operationByUser.set(userId, run);
  void run.catch(() => undefined).finally(() => {
    if (operationByUser.get(userId) === run) operationByUser.delete(userId);
  });
  return run;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    lastHashByKey.set(key, jsonHash(raw));
    return parsed;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<boolean> {
  const json = JSON.stringify(value) ?? '';
  const hash = jsonHash(json);
  if (lastHashByKey.get(key) === hash) {
    lastConfirmedAtByKey.set(key, Date.now());
    return true;
  }
  try {
    await AsyncStorage.setItem(key, json);
    lastHashByKey.set(key, hash);
    lastConfirmedAtByKey.set(key, Date.now());
    return true;
  } catch {
    // Cache is best effort. The server copy stays the source of truth.
    return false;
  }
}

function validCacheIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))] : [];
}
function validRoomMessages(value: unknown, roomId: string): RoomMessage[] {
  return Array.isArray(value) ? value.filter((message): message is RoomMessage =>
    Boolean(message && typeof message === 'object' && typeof message.id === 'string'
      && Number.isFinite(message.createdAt) && (!message.roomId || message.roomId === roomId))) : [];
}
async function knownRoomIds(userId: string): Promise<string[]> {
  const cached = knownIndexByUser.get(userId);
  if (cached) return cached;
  const known = validCacheIds(await readJson<unknown>(indexKey(userId)));
  knownIndexByUser.set(userId, known);
  return known;
}

async function writeKnownRoomIds(userId: string, roomIds: string[]): Promise<void> {
  knownIndexByUser.set(userId, roomIds);
  await writeJson(indexKey(userId), roomIds);
}

// A transient removal failure must not orphan old private rows. Keep
// the pending IDs in durable storage as well as the known index. Read
// the small marker once per account session, before opening any room.
async function pendingRoomRemovals(userId: string): Promise<Set<string> | null> {
  const existing = pendingRemovalsByUser.get(userId);
  if (existing) return existing;
  const key = pendingRemovalKey(userId);
  try {
    const raw = await AsyncStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return null;
    if (raw) lastHashByKey.set(key, jsonHash(raw));
    const pending = new Set(validCacheIds(value));
    pendingRemovalsByUser.set(userId, pending);
    for (const roomId of pending) blockedRoomKeys.add(roomKey(userId, roomId));
    return pending;
  } catch { return null; }
}
function blockRoomCache(userId: string, roomId: string, force = false): void {
  const key = roomKey(userId, roomId);
  if (blockedRoomKeys.has(key) && !force) return;
  blockedRoomKeys.add(key);
  invalidateRoomCacheWrites(userId, roomId);
}
async function persistPendingRemovals(userId: string, pending: Set<string>): Promise<boolean> {
  return writeJson(pendingRemovalKey(userId), [...pending]);
}
async function removePendingRoomCaches(userId: string, roomIds: readonly string[], pending: Set<string>): Promise<boolean> {
  if (!roomIds.length) return true;
  for (const roomId of roomIds) {
    blockRoomCache(userId, roomId);
    pending.add(roomId);
  }
  // Persist the fail-closed marker before attempting the remove. If
  // the storage is entirely unavailable, retain the memory fence and
  // the existing known index; never claim the removal succeeded.
  const revisions = new Map(roomIds.map(roomId => [roomId, captureRoomCacheWriteFence(userId, roomId)]));
  await persistPendingRemovals(userId, pending);
  try {
    await AsyncStorage.multiRemove(roomIds.flatMap(roomId => [roomKey(userId, roomId), tombstoneKey(userId, roomId)]));
  } catch { return false; }
  for (const roomId of roomIds) {
    lastHashByKey.delete(roomKey(userId, roomId));
    lastConfirmedAtByKey.delete(roomKey(userId, roomId));
    lastHashByKey.delete(tombstoneKey(userId, roomId));
    lastConfirmedAtByKey.delete(tombstoneKey(userId, roomId));
    overflowAtByRoom.delete(roomKey(userId, roomId));
    // A new hide received during storage IO is still queued and
    // must persist its pending markers rather than being cleared.
    if (isRoomCacheWriteCurrent(userId, roomId, revisions.get(roomId)!)) {
      pendingTombstonesByKey.delete(tombstoneKey(userId, roomId));
    }
    pending.delete(roomId);
  }
  // Successful deletion may update the known index. A pending marker
  // write failure is harmless here: it only causes a safe retry.
  const markerCleared = await persistPendingRemovals(userId, pending);
  if (!markerCleared) roomIds.forEach(roomId => pending.add(roomId));
  const removed = new Set(roomIds);
  const known = await knownRoomIds(userId);
  await writeKnownRoomIds(userId, known.filter(roomId => !removed.has(roomId)));
  // Do not permit a new page while an older durable pending marker
  // could delete it on restart. Retrying this cleanup is safe.
  return markerCleared;
}

// Gone message ids for one room, persisted with the cache.
// Reads and writes filter them, so a hidden, deleted or
// cleaned up message cannot return from an old cached list or
// a stale save landing after the hide.
async function readStoredTombstones(key: string): Promise<string[] | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    lastHashByKey.set(key, jsonHash(raw));
    return parseRoomTombstones(parsed);
  } catch { return null; }
}
async function readTombstones(userId: string, roomId: string): Promise<string[] | null> {
  const key = tombstoneKey(userId, roomId);
  const stored = await readStoredTombstones(key);
  // A failure is not evidence that there are no hidden messages.
  if (stored === null) return null;
  return mergePendingTombstones(stored, pendingTombstonesByKey.get(key) ?? []);
}

// A pending cleanup may contain multiple full server batches. Never
// truncate pending IDs before the cached page has been cleaned.
function mergePendingTombstones(current: readonly string[], add: readonly string[], remove: readonly string[] = []): string[] {
  const removed = new Set(remove);
  return [...new Set([...current, ...add].filter(id => id && !removed.has(id)))];
}
async function discardCachedPage(key: string): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(key);
    lastHashByKey.delete(key);
    lastConfirmedAtByKey.delete(key);
    return true;
  } catch { return false; }
}
async function rewriteCachedPageWithoutGone(userId: string, roomId: string, gone: readonly string[], requireDurable = false): Promise<boolean> {
  const key = roomKey(userId, roomId);
  const cached = await readJson<CachedRoomMessages>(key);
  // Unknown or malformed storage cannot be used to prove it safe to
  // drop older markers. Removing the page is the safe fallback.
  if (!cached || !Array.isArray(cached.messages)) return requireDurable ? discardCachedPage(key) : true;
  const messages = filterTombstonedMessages(validRoomMessages(cached.messages, roomId), gone);
  const goneSet = new Set(gone);
  const originalPins = validCacheIds(cached.pinnedMessageIds);
  const pinnedMessageIds = originalPins.filter(id => !goneSet.has(id));
  if (messages.length === cached.messages.length && messages.every((message, index) => message === cached.messages[index]) && pinnedMessageIds.length === originalPins.length) return true;
  return await writeJson(key, { ...cached, messages, pinnedMessageIds, savedAt: Date.now() } satisfies CachedRoomMessages)
    || (requireDurable ? discardCachedPage(key) : false);
}

export function recordRoomTombstones(
  userId: string,
  roomId: string,
  messageIds: readonly string[],
): Promise<void> {
  if (!userId || !roomId || !messageIds.length) return Promise.resolve();
  const generation = generationFor(userId);
  const key = tombstoneKey(userId, roomId);
  invalidateRoomCacheWrites(userId, roomId);
  pendingTombstonesByKey.set(key, mergePendingTombstones(pendingTombstonesByKey.get(key) ?? [], messageIds));
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    const stored = await readStoredTombstones(key);
    if (generationFor(userId) !== generation) return;
    if (stored === null) {
      await discardCachedPage(roomKey(userId, roomId));
      return;
    }
    const pending = pendingTombstonesByKey.get(key);
    const gone = mergePendingTombstones(stored, pending ?? []);
    const overflow = gone.length > ROOM_TOMBSTONE_MAX;
    if (overflow) {
      overflowAtByRoom.set(roomKey(userId, roomId), Date.now());
      // Clean every matching cached row before discarding any marker.
      // A kill between these operations cannot revive a dropped ID.
      if (!await rewriteCachedPageWithoutGone(userId, roomId, gone, true)) return;
    }
    const persisted = await writeJson(key, mergeRoomTombstones([], gone));
    if (persisted && pendingTombstonesByKey.get(key) === pending) pendingTombstonesByKey.delete(key);
    if (!overflow) await rewriteCachedPageWithoutGone(userId, roomId, gone);
  });
}

export function clearRoomTombstones(
  userId: string,
  roomId: string,
  messageIds: readonly string[],
): Promise<void> {
  if (!userId || !roomId || !messageIds.length) return Promise.resolve();
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    const key = tombstoneKey(userId, roomId);
    const pending = pendingTombstonesByKey.get(key);
    const current = await readTombstones(userId, roomId);
    if (!current?.length || generationFor(userId) !== generation) return;
    const next = mergePendingTombstones(current, [], messageIds);
    if (next.length === current.length) return;
    if (next.length > ROOM_TOMBSTONE_MAX) {
      overflowAtByRoom.set(roomKey(userId, roomId), Date.now());
      if (!await rewriteCachedPageWithoutGone(userId, roomId, next, true)) return;
    }
    if (await writeJson(key, mergeRoomTombstones([], next)) && pendingTombstonesByKey.get(key) === pending) {
      pendingTombstonesByKey.delete(key);
    }
  });
}

export function loadCachedRooms(userId: string): Promise<CachedRooms | null> {
  if (!userId) return Promise.resolve(null);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return null;
    const cached = await readJson<CachedRooms>(roomsKey(userId));
    if (generationFor(userId) !== generation) return null;
    if (!cached || !Array.isArray(cached.rooms)) return null;
    const rooms = cached.rooms.filter(room => room && typeof room.id === 'string');
    return rooms.length === cached.rooms.length ? cached : { ...cached, rooms };
  });
}

async function writeCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  await writeJson(roomsKey(userId), { rooms, me, savedAt: Date.now() } satisfies CachedRooms);
  // Prune message caches for rooms the account no longer belongs to.
  const keep = new Set(rooms.map(room => room.id));
  const known = await knownRoomIds(userId);
  const stale = known.filter(roomId => !keep.has(roomId));
  for (const roomId of stale) blockRoomCache(userId, roomId, true);
  const pending = await pendingRoomRemovals(userId);
  if (!pending) return;
  // A previous failed prune is retried even if the room reappears in
  // the list. Old rows must be gone before a new membership can cache.
  const removals = [...new Set([...stale, ...pending])];
  if (removals.length) await removePendingRoomCaches(userId, removals, pending);
}

function flushPendingRoomsSave(
  userId: string,
  entry: NonNullable<ReturnType<typeof pendingRoomsSave.get>>,
): Promise<void> {
  if (pendingRoomsSave.get(userId) !== entry) return Promise.resolve();
  pendingRoomsSave.delete(userId);
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  if (generationFor(userId) !== entry.generation) {
    entry.resolve();
    return Promise.resolve();
  }
  return enqueue(userId, async () => {
    if (generationFor(userId) !== entry.generation) return;
    await writeCachedRooms(userId, entry.rooms, entry.me);
  }).catch(() => undefined).finally(() => {
    entry.resolve();
  });
}

// Write the pending rooms list now. Backgrounding calls this so
// no debounced change is left behind when the app may be killed.
export function flushCachedRooms(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const entry = pendingRoomsSave.get(userId);
  return entry ? flushPendingRoomsSave(userId, entry) : Promise.resolve();
}

export function saveCachedRooms(
  userId: string,
  rooms: ChatRoom[],
  me: string,
  options?: { immediate?: boolean },
): Promise<void> {
  if (!userId) return Promise.resolve();
  const generation = generationFor(userId);
  let entry = pendingRoomsSave.get(userId);
  if (entry && entry.generation === generation) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.rooms = rooms;
    entry.me = me;
  } else {
    if (entry) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.resolve();
    }
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    entry = {
      timer: null, rooms, me, generation,
      firstAt: Date.now(), promise, resolve,
    };
    pendingRoomsSave.set(userId, entry);
  }
  const pending = entry;
  const promise = pending.promise;
  if (options?.immediate) {
    void flushPendingRoomsSave(userId, pending);
    return promise;
  }
  const wait = Math.min(
    ROOMS_SAVE_DEBOUNCE_MS,
    Math.max(0, pending.firstAt + ROOMS_SAVE_MAX_WAIT_MS - Date.now()),
  );
  pending.timer = setTimeout(() => {
    void flushPendingRoomsSave(userId, pending);
  }, wait);
  return promise;
}

export function loadCachedRoomMessages(userId: string, roomId: string): Promise<CachedRoomMessages | null> {
  if (!userId || !roomId || blockedRoomKeys.has(roomKey(userId, roomId))) return Promise.resolve(null);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return null;
    const pending = await pendingRoomRemovals(userId);
    if (!pending || blockedRoomKeys.has(roomKey(userId, roomId))) return null;
    const cached = await readJson<CachedRoomMessages>(roomKey(userId, roomId));
    if (generationFor(userId) !== generation) return null;
    if (!cached || !Array.isArray(cached.messages)) return null;
    // A cache poisoned by an old room switch heals here: rows
    // tagged with another room never paint in this one.
    const ownMessages = validRoomMessages(cached.messages, roomId);
    const pinned = validCacheIds(cached.pinnedMessageIds);
    // A hide or account switch during slow storage IO must win over a
    // previously captured room read, even if the caller still awaits it.
    const tombstones = await readTombstones(userId, roomId);
    if (generationFor(userId) !== generation || tombstones === null || blockedRoomKeys.has(roomKey(userId, roomId))) return null;
    return {
      ...cached,
      hasMore: cached.hasMore === true,
      messages: tombstones.length ? filterTombstonedMessages(ownMessages, tombstones) : ownMessages,
      pinnedMessageIds: pinned.filter(id => !tombstones.includes(id)),
    };
  });
}

export function saveCachedRoomMessages(
  userId: string,
  roomId: string,
  messages: RoomMessage[],
  hasMore: boolean,
  pinnedMessageIds: string[],
  options?: { prefetchStartedAt?: number; writeFence?: RoomCacheWriteFence; verifiedMembership?: boolean },
): Promise<void> {
  if (!userId || !roomId) return Promise.resolve();
  const fence = options?.writeFence ?? captureRoomCacheWriteFence(userId, roomId);
  const current = () => isRoomCacheWriteCurrent(userId, roomId, fence);
  return enqueue(userId, async () => {
    if (!current()) return;
    const pending = await pendingRoomRemovals(userId);
    if (!pending || !current()) return;
    const storageKey = roomKey(userId, roomId);
    if (blockedRoomKeys.has(storageKey)) {
      // Only a fresh membership-proving page, with a fence captured
      // before network IO, can start a new cache after removal.
      if (!options?.verifiedMembership || !options.writeFence) return;
      if (pending.has(roomId) && !await removePendingRoomCaches(userId, [roomId], pending)) return;
      if (!current()) return;
      blockedRoomKeys.delete(storageKey);
    }
    const overflowAt = overflowAtByRoom.get(roomKey(userId, roomId));
    if (options?.prefetchStartedAt !== undefined && overflowAt !== undefined && options.prefetchStartedAt <= overflowAt) return;
    // A stale prefetch or debounced save must not write a
    // hidden or deleted row back into the cache.
    const tombstones = await readTombstones(userId, roomId);
    if (tombstones === null || !current()) return;
    const privacyKey = tombstoneKey(userId, roomId);
    const pendingPrivacy = pendingTombstonesByKey.get(privacyKey);
    // Room tag guard: a list still holding the previous room
    // rows must never save under this room id. Rows without a
    // tag are legacy cache shape and stay.
    const own = validRoomMessages(messages, roomId);
    let clean = filterTombstonedMessages(cacheableMessages(own), tombstones);
    let nextHasMore = hasMore;
    let nextPinnedMessageIds = pinnedMessageIds;
    if (options?.prefetchStartedAt !== undefined) {
      // A slow prefetch page must not overwrite a cache saved
      // after the fetch started: opening the room, a socket
      // message or an edit in that window is newer than the
      // page. Merge into that cache and keep its pinned set
      // and hasMore, which the stale page cannot know better.
      const existing = await readJson<CachedRoomMessages>(storageKey);
      if (existing && Array.isArray(existing.messages)
        && Math.max(existing.savedAt, lastConfirmedAtByKey.get(storageKey) ?? 0) >= options.prefetchStartedAt) {
        const existingOwn = validRoomMessages(existing.messages, roomId);
        clean = filterTombstonedMessages(
          cacheableMessages(mergePrefetchedRoomCache(existingOwn, own)),
          tombstones,
        );
        nextHasMore = existing.hasMore;
        nextPinnedMessageIds = validCacheIds(existing.pinnedMessageIds);
      }
    }
    if (!current()) return;
    const saved = await writeJson(roomKey(userId, roomId), {
      messages: clean,
      hasMore: nextHasMore,
      pinnedMessageIds: nextPinnedMessageIds.filter(id => !tombstones.includes(id)),
      savedAt: Date.now(),
    } satisfies CachedRoomMessages);
    if (!saved || !current()) return;
    // Only after safe cache persistence may this save settle pending
    // privacy writes and compact their full set to the disk bound.
    if (pendingPrivacy) {
      if (tombstones.length > ROOM_TOMBSTONE_MAX) overflowAtByRoom.set(roomKey(userId, roomId), Date.now());
      if (await writeJson(privacyKey, mergeRoomTombstones([], tombstones)) && pendingTombstonesByKey.get(privacyKey) === pendingPrivacy) pendingTombstonesByKey.delete(privacyKey);
    }
    if (!current()) return;
    const known = await knownRoomIds(userId);
    if (!known.includes(roomId)) await writeKnownRoomIds(userId, [...known, roomId]);
  });
}

export function removeCachedRoom(userId: string, roomId: string): Promise<void> {
  if (!userId || !roomId) return Promise.resolve();
  blockRoomCache(userId, roomId, true);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    const pending = await pendingRoomRemovals(userId);
    if (!pending || generationFor(userId) !== generation) return;
    await removePendingRoomCaches(userId, [roomId], pending);
  });
}

export function clearRoomCache(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  generationByUser.set(userId, generationFor(userId) + 1);
  const prefix = roomCacheKey(userId, '');
  pendingRemovalsByUser.delete(userId);
  for (const key of blockedRoomKeys) if (key.startsWith(prefix)) blockedRoomKeys.delete(key);
  for (const key of roomWriteRevisions.keys()) if (key.startsWith(prefix)) roomWriteRevisions.delete(key);
  for (const key of overflowAtByRoom.keys()) if (key.startsWith(prefix)) overflowAtByRoom.delete(key);
  for (const key of pendingTombstonesByKey.keys()) if (key.startsWith(prefix)) pendingTombstonesByKey.delete(key);
  const pending = pendingRoomsSave.get(userId);
  if (pending) {
    if (pending.timer) clearTimeout(pending.timer);
    pendingRoomsSave.delete(userId);
    pending.resolve();
  }
  return enqueue(userId, async () => {
    pendingRemovalsByUser.delete(userId);
    for (const key of blockedRoomKeys) if (key.startsWith(prefix)) blockedRoomKeys.delete(key);
    const known = await knownRoomIds(userId);
    knownIndexByUser.delete(userId);
    for (const key of [...lastHashByKey.keys()]) {
      if (key.startsWith(prefix)) lastHashByKey.delete(key);
    }
    for (const key of [...lastConfirmedAtByKey.keys()]) {
      if (key.startsWith(prefix)) lastConfirmedAtByKey.delete(key);
    }
    // Scan this account prefix as well as the index. An index
    // write that failed, or an older build, could leave a room
    // message key behind, and a secret room must not survive
    // logout or account deletion in an orphan key. The prefix
    // carries the account id, so no other account is touched.
    const storedKeys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    await AsyncStorage.multiRemove([
      roomsKey(userId),
      indexKey(userId),
      pendingRemovalKey(userId),
      ...known.flatMap(roomId => [roomKey(userId, roomId), tombstoneKey(userId, roomId)]),
      ...storedKeys.filter(key => key.startsWith(prefix)),
    ]).catch(() => undefined);
  });
}
