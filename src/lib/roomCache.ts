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
const pendingRoomsSave = new Map<string, {
  timer: ReturnType<typeof setTimeout>;
  rooms: ChatRoom[];
  me: string;
  resolvers: (() => void)[];
}>();

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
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

export async function loadCachedRooms(userId: string): Promise<CachedRooms | null> {
  if (!userId) return null;
  const cached = await readJson<CachedRooms>(roomsKey(userId));
  if (!cached || !Array.isArray(cached.rooms)) return null;
  return cached;
}

async function writeCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  await writeJson(roomsKey(userId), { rooms, me, savedAt: Date.now() } satisfies CachedRooms);
  // Prune message caches for rooms the account no longer belongs to.
  const keep = new Set(rooms.map(room => room.id));
  const known = await knownRoomIds(userId);
  const stale = known.filter(roomId => !keep.has(roomId));
  if (stale.length) {
    await AsyncStorage.multiRemove(stale.map(roomId => roomKey(userId, roomId))).catch(() => undefined);
    await writeKnownRoomIds(userId, known.filter(roomId => keep.has(roomId)));
  }
}

export function saveCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const pending = pendingRoomsSave.get(userId);
  if (pending) {
    clearTimeout(pending.timer);
    pending.rooms = rooms;
    pending.me = me;
  }
  const entry = pending ?? { timer: null as unknown as ReturnType<typeof setTimeout>, rooms, me, resolvers: [] };
  if (!pending) pendingRoomsSave.set(userId, entry);
  return new Promise(resolve => {
    entry.resolvers.push(resolve);
    entry.timer = setTimeout(() => {
      pendingRoomsSave.delete(userId);
      void writeCachedRooms(userId, entry.rooms, entry.me).finally(() => {
        entry.resolvers.forEach(done => done());
      });
    }, 800);
  });
}

export async function loadCachedRoomMessages(userId: string, roomId: string): Promise<CachedRoomMessages | null> {
  if (!userId || !roomId) return null;
  const cached = await readJson<CachedRoomMessages>(roomKey(userId, roomId));
  if (!cached || !Array.isArray(cached.messages)) return null;
  return cached;
}

export async function saveCachedRoomMessages(
  userId: string,
  roomId: string,
  messages: RoomMessage[],
  hasMore: boolean,
  pinnedMessageIds: string[],
): Promise<void> {
  if (!userId || !roomId) return;
  const clean = cacheableMessages(messages);
  await writeJson(roomKey(userId, roomId), {
    messages: clean,
    hasMore,
    pinnedMessageIds,
    savedAt: Date.now(),
  } satisfies CachedRoomMessages);
  const known = await knownRoomIds(userId);
  if (!known.includes(roomId)) await writeKnownRoomIds(userId, [...known, roomId]);
}

export async function removeCachedRoom(userId: string, roomId: string): Promise<void> {
  if (!userId || !roomId) return;
  await AsyncStorage.removeItem(roomKey(userId, roomId)).catch(() => undefined);
  const known = await knownRoomIds(userId);
  await writeKnownRoomIds(userId, known.filter(id => id !== roomId));
}

export async function clearRoomCache(userId: string): Promise<void> {
  if (!userId) return;
  const pending = pendingRoomsSave.get(userId);
  if (pending) {
    clearTimeout(pending.timer);
    pendingRoomsSave.delete(userId);
    pending.resolvers.forEach(done => done());
  }
  const known = await knownRoomIds(userId);
  knownIndexByUser.delete(userId);
  await AsyncStorage.multiRemove([
    roomsKey(userId),
    indexKey(userId),
    ...known.map(roomId => roomKey(userId, roomId)),
  ]).catch(() => undefined);
}
