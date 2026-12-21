import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatRoom, RoomMessage } from './roomChat';
import {
  cacheableMessages,
  filterTombstonedMessages,
  mergePrefetchedRoomCache,
  mergeRoomTombstones,
  parseRoomTombstones,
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
const knownIndexByUser = new Map<string, string[]>();
const generationByUser = new Map<string, number>();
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
  if (lastHashByKey.get(key) === hash) return true;
  try {
    await AsyncStorage.setItem(key, json);
    lastHashByKey.set(key, hash);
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
  return mergeRoomTombstones(stored, pendingTombstonesByKey.get(key) ?? []);
}

export function recordRoomTombstones(
  userId: string,
  roomId: string,
  messageIds: readonly string[],
): Promise<void> {
  if (!userId || !roomId || !messageIds.length) return Promise.resolve();
  const generation = generationFor(userId);
  const key = tombstoneKey(userId, roomId);
  pendingTombstonesByKey.set(key, mergeRoomTombstones(pendingTombstonesByKey.get(key) ?? [], messageIds));
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    const stored = await readStoredTombstones(key);
    if (generationFor(userId) !== generation) return;
    if (stored === null) {
      // Unknown prior privacy markers: never write a replacement that
      // might drop them. The cached page cannot safely be rendered.
      lastHashByKey.delete(roomKey(userId, roomId));
      await AsyncStorage.removeItem(roomKey(userId, roomId)).catch(() => undefined);
      return;
    }
    const pending = pendingTombstonesByKey.get(key);
    const next = mergeRoomTombstones(stored, pending ?? []);
    const persisted = await writeJson(key, next);
    if (persisted && pendingTombstonesByKey.get(key) === pending) pendingTombstonesByKey.delete(key);
    // Rewrite the cached list without the gone rows at once, so
    // the next instant open never paints them even before the
    // read filter runs.
    const cached = await readJson<CachedRoomMessages>(roomKey(userId, roomId));
    if (cached && Array.isArray(cached.messages)) {
      const messages = filterTombstonedMessages(
        validRoomMessages(cached.messages, roomId), next,
      );
      const pinnedMessageIds = validCacheIds(cached.pinnedMessageIds).filter(id => !next.includes(id));
      if (messages.length !== cached.messages.length
        || pinnedMessageIds.length !== validCacheIds(cached.pinnedMessageIds).length) {
        await writeJson(roomKey(userId, roomId), {
          ...cached, messages, pinnedMessageIds, savedAt: Date.now(),
        } satisfies CachedRoomMessages);
      }
    }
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
    const current = await readTombstones(userId, roomId);
    if (!current?.length) return;
    const next = mergeRoomTombstones(current, [], messageIds);
    if (next.length !== current.length) {
      const key = tombstoneKey(userId, roomId);
      if (await writeJson(key, next)) {
        const pending = pendingTombstonesByKey.get(key);
        if (pending) {
          const remaining = mergeRoomTombstones(pending, [], messageIds);
          if (remaining.length) pendingTombstonesByKey.set(key, remaining);
          else pendingTombstonesByKey.delete(key);
        }
      }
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
  if (stale.length) {
    for (const roomId of stale) {
      lastHashByKey.delete(roomKey(userId, roomId));
      lastHashByKey.delete(tombstoneKey(userId, roomId));
      pendingTombstonesByKey.delete(tombstoneKey(userId, roomId));
    }
    await AsyncStorage.multiRemove(stale.flatMap(roomId => [
      roomKey(userId, roomId), tombstoneKey(userId, roomId),
    ])).catch(() => undefined);
    await writeKnownRoomIds(userId, known.filter(roomId => keep.has(roomId)));
  }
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
  if (!userId || !roomId) return Promise.resolve(null);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return null;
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
    if (generationFor(userId) !== generation || tombstones === null) return null;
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
  options?: { prefetchStartedAt?: number },
): Promise<void> {
  if (!userId || !roomId) return Promise.resolve();
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    // A stale prefetch or debounced save must not write a
    // hidden or deleted row back into the cache.
    const tombstones = await readTombstones(userId, roomId);
    if (tombstones === null || generationFor(userId) !== generation) return;
    const privacyKey = tombstoneKey(userId, roomId);
    const pendingPrivacy = pendingTombstonesByKey.get(privacyKey);
    if (pendingPrivacy && await writeJson(privacyKey, tombstones) && pendingTombstonesByKey.get(privacyKey) === pendingPrivacy) pendingTombstonesByKey.delete(privacyKey);
    // Room tag guard: a list still holding the previous room
    // rows must never save under this room id. Rows without a
    // tag are legacy cache shape and stay.
    const own = validRoomMessages(messages, roomId);
    let clean = filterTombstonedMessages(cacheableMessages(own), tombstones);
    let nextHasMore = hasMore;
    let nextPinnedMessageIds = pinnedMessageIds;
    if (options?.prefetchStartedAt) {
      // A slow prefetch page must not overwrite a cache saved
      // after the fetch started: opening the room, a socket
      // message or an edit in that window is newer than the
      // page. Merge into that cache and keep its pinned set
      // and hasMore, which the stale page cannot know better.
      const existing = await readJson<CachedRoomMessages>(roomKey(userId, roomId));
      if (existing && Array.isArray(existing.messages)
        && existing.savedAt > options.prefetchStartedAt) {
        const existingOwn = validRoomMessages(existing.messages, roomId);
        clean = filterTombstonedMessages(
          cacheableMessages(mergePrefetchedRoomCache(existingOwn, own)),
          tombstones,
        );
        nextHasMore = existing.hasMore;
        nextPinnedMessageIds = validCacheIds(existing.pinnedMessageIds);
      }
    }
    if (generationFor(userId) !== generation) return;
    await writeJson(roomKey(userId, roomId), {
      messages: clean,
      hasMore: nextHasMore,
      pinnedMessageIds: nextPinnedMessageIds.filter(id => !tombstones.includes(id)),
      savedAt: Date.now(),
    } satisfies CachedRoomMessages);
    if (generationFor(userId) !== generation) return;
    const known = await knownRoomIds(userId);
    if (!known.includes(roomId)) await writeKnownRoomIds(userId, [...known, roomId]);
  });
}

export function removeCachedRoom(userId: string, roomId: string): Promise<void> {
  if (!userId || !roomId) return Promise.resolve();
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    lastHashByKey.delete(roomKey(userId, roomId));
    lastHashByKey.delete(tombstoneKey(userId, roomId));
    pendingTombstonesByKey.delete(tombstoneKey(userId, roomId));
    await AsyncStorage.multiRemove([
      roomKey(userId, roomId), tombstoneKey(userId, roomId),
    ]).catch(() => undefined);
    const known = await knownRoomIds(userId);
    await writeKnownRoomIds(userId, known.filter(id => id !== roomId));
  });
}

export function clearRoomCache(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  generationByUser.set(userId, generationFor(userId) + 1);
  const prefix = roomCacheKey(userId, '');
  for (const key of pendingTombstonesByKey.keys()) if (key.startsWith(prefix)) pendingTombstonesByKey.delete(key);
  const pending = pendingRoomsSave.get(userId);
  if (pending) {
    if (pending.timer) clearTimeout(pending.timer);
    pendingRoomsSave.delete(userId);
    pending.resolve();
  }
  return enqueue(userId, async () => {
    const known = await knownRoomIds(userId);
    knownIndexByUser.delete(userId);
    for (const key of [...lastHashByKey.keys()]) {
      if (key.startsWith(prefix)) lastHashByKey.delete(key);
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
      ...known.flatMap(roomId => [roomKey(userId, roomId), tombstoneKey(userId, roomId)]),
      ...storedKeys.filter(key => key.startsWith(prefix)),
    ]).catch(() => undefined);
  });
}
