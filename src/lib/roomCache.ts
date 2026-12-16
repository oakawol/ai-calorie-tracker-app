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

export async function loadCachedRooms(userId: string): Promise<CachedRooms | null> {
  if (!userId) return null;
  const cached = await readJson<CachedRooms>(roomsKey(userId));
  if (!cached || !Array.isArray(cached.rooms)) return null;
  return cached;
}

export async function saveCachedRooms(userId: string, rooms: ChatRoom[], me: string): Promise<void> {
  if (!userId) return;
  await writeJson(roomsKey(userId), { rooms, me, savedAt: Date.now() } satisfies CachedRooms);
  // Prune message caches for rooms the account no longer belongs to.
  const keep = new Set(rooms.map(room => room.id));
  const known = (await readJson<string[]>(indexKey(userId))) ?? [];
  const stale = known.filter(roomId => !keep.has(roomId));
  if (stale.length) {
    await AsyncStorage.multiRemove(stale.map(roomId => roomKey(userId, roomId))).catch(() => undefined);
    await writeJson(indexKey(userId), known.filter(roomId => keep.has(roomId)));
  }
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
  const known = (await readJson<string[]>(indexKey(userId))) ?? [];
  if (!known.includes(roomId)) await writeJson(indexKey(userId), [...known, roomId]);
}

export async function removeCachedRoom(userId: string, roomId: string): Promise<void> {
  if (!userId || !roomId) return;
  await AsyncStorage.removeItem(roomKey(userId, roomId)).catch(() => undefined);
  const known = (await readJson<string[]>(indexKey(userId))) ?? [];
  await writeJson(indexKey(userId), known.filter(id => id !== roomId));
}

export async function clearRoomCache(userId: string): Promise<void> {
  if (!userId) return;
  const known = (await readJson<string[]>(indexKey(userId))) ?? [];
  await AsyncStorage.multiRemove([
    roomsKey(userId),
    indexKey(userId),
    ...known.map(roomId => roomKey(userId, roomId)),
  ]).catch(() => undefined);
}
