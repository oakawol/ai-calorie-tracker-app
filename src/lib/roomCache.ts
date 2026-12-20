import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatRoom, RoomMessage } from './roomChat';
import { cacheableMessages, roomCacheKey } from '../../shared/roomCacheLogic';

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
const knownIndexByUser = new Map<string, string[]>();
const generationByUser = new Map<string, number>();
const operationByUser = new Map<string, Promise<unknown>>();
const pendingRoomsSave = new Map<string, {
  timer: ReturnType<typeof setTimeout>;
  rooms: ChatRoom[];
  me: string;
  generation: number;
  resolvers: (() => void)[];
}>();

const lastHashByKey = new Map<string, string>();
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

async function writeJson(key: string, value: unknown): Promise<void> {
  const json = JSON.stringify(value) ?? '';
  const hash = jsonHash(json);
  if (lastHashByKey.get(key) === hash) return;
  try {
    await AsyncStorage.setItem(key, json);
    lastHashByKey.set(key, hash);
  } catch {
    // Cache is best effort. The server copy stays the source of truth.
  }
}

async function knownRoomIds(userId: string): Promise<string[]> {
  const cached = knownIndexByUser.get(userId);
  if (cached) return cached;
  const known = (await readJson<string[]>(indexKey(userId))) ?? [];
  knownIndexByUser.set(userId, known);
  return known;
}

async function writeKnownRoomIds(userId: string, roomIds: string[]): Promise<void> {
  knownIndexByUser.set(userId, roomIds);
  await writeJson(indexKey(userId), roomIds);
}

export function loadCachedRooms(userId: string): Promise<CachedRooms | null> {
  if (!userId) return Promise.resolve(null);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return null;
    const cached = await readJson<CachedRooms>(roomsKey(userId));
    if (generationFor(userId) !== generation) return null;
    if (!cached || !Array.isArray(cached.rooms)) return null;
    return cached;
  });
}

async function writeCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  await writeJson(roomsKey(userId), { rooms, me, savedAt: Date.now() } satisfies CachedRooms);
  // Prune message caches for rooms the account no longer belongs to.
  const keep = new Set(rooms.map(room => room.id));
  const known = await knownRoomIds(userId);
  const stale = known.filter(roomId => !keep.has(roomId));
  if (stale.length) {
    for (const roomId of stale) lastHashByKey.delete(roomKey(userId, roomId));
    await AsyncStorage.multiRemove(stale.map(roomId => roomKey(userId, roomId))).catch(() => undefined);
    await writeKnownRoomIds(userId, known.filter(roomId => keep.has(roomId)));
  }
}

export function saveCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const generation = generationFor(userId);
  const pending = pendingRoomsSave.get(userId);
  if (pending && pending.generation === generation) {
    clearTimeout(pending.timer);
    pending.rooms = rooms;
    pending.me = me;
  }
  const entry = pending && pending.generation === generation
    ? pending
    : { timer: null as unknown as ReturnType<typeof setTimeout>, rooms, me, generation, resolvers: [] as (() => void)[] };
  if (entry !== pending) pendingRoomsSave.set(userId, entry);
  return new Promise(resolve => {
    entry.resolvers.push(resolve);
    entry.timer = setTimeout(() => {
      if (pendingRoomsSave.get(userId) === entry) pendingRoomsSave.delete(userId);
      if (generationFor(userId) !== entry.generation) {
        entry.resolvers.forEach(done => done());
        return;
      }
      void enqueue(userId, async () => {
        if (generationFor(userId) !== entry.generation) return;
        await writeCachedRooms(userId, entry.rooms, entry.me);
      }).finally(() => {
        entry.resolvers.forEach(done => done());
      });
    }, 800);
  });
}

export function loadCachedRoomMessages(userId: string, roomId: string): Promise<CachedRoomMessages | null> {
  if (!userId || !roomId) return Promise.resolve(null);
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return null;
    const cached = await readJson<CachedRoomMessages>(roomKey(userId, roomId));
    if (generationFor(userId) !== generation) return null;
    if (!cached || !Array.isArray(cached.messages)) return null;
    return cached;
  });
}

export function saveCachedRoomMessages(
  userId: string,
  roomId: string,
  messages: RoomMessage[],
  hasMore: boolean,
  pinnedMessageIds: string[],
): Promise<void> {
  if (!userId || !roomId) return Promise.resolve();
  const generation = generationFor(userId);
  return enqueue(userId, async () => {
    if (generationFor(userId) !== generation) return;
    const clean = cacheableMessages(messages);
    await writeJson(roomKey(userId, roomId), {
      messages: clean,
      hasMore,
      pinnedMessageIds,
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
    await AsyncStorage.removeItem(roomKey(userId, roomId)).catch(() => undefined);
    const known = await knownRoomIds(userId);
    await writeKnownRoomIds(userId, known.filter(id => id !== roomId));
  });
}

export function clearRoomCache(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  generationByUser.set(userId, generationFor(userId) + 1);
  const pending = pendingRoomsSave.get(userId);
  if (pending) {
    clearTimeout(pending.timer);
    pendingRoomsSave.delete(userId);
    pending.resolvers.forEach(done => done());
  }
  return enqueue(userId, async () => {
    const known = await knownRoomIds(userId);
    knownIndexByUser.delete(userId);
    const prefix = roomCacheKey(userId, '');
    for (const key of [...lastHashByKey.keys()]) {
      if (key.startsWith(prefix)) lastHashByKey.delete(key);
    }
    await AsyncStorage.multiRemove([
      roomsKey(userId),
      indexKey(userId),
      ...known.map(roomId => roomKey(userId, roomId)),
    ]).catch(() => undefined);
  });
}
