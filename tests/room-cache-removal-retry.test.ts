import { beforeEach, describe, expect, it, vi } from 'vitest';
import { roomCacheKey } from '../shared/roomCacheLogic';
import type { ChatRoom, RoomMessage } from '../src/lib/roomChat';

const state = vi.hoisted(() => ({
  data: new Map<string, string>(),
  failRemove: false,
  remove: vi.fn<(keys: string[]) => Promise<void>>(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => state.data.get(key) ?? null,
    setItem: async (key: string, value: string) => { state.data.set(key, value); },
    removeItem: async (key: string) => { state.data.delete(key); },
    multiRemove: state.remove,
    getAllKeys: async () => [...state.data.keys()],
  },
}));
beforeEach(() => {
  vi.resetModules();
  state.data.clear();
  state.failRemove = false;
  state.remove.mockReset();
  state.remove.mockImplementation(async keys => {
    if (state.failRemove) throw new Error('storage unavailable');
    keys.forEach(key => state.data.delete(key));
  });
});

const owner = 'owner', roomId = 'r';
const room = { id: roomId, members: [], secret: true } as unknown as ChatRoom;
const message = (id: string, at: number) => ({ id, roomId, userId: 'other', kind: 'text', createdAt: at, text: id }) as RoomMessage;
const roomKey = roomCacheKey(owner, 'room.r'), indexKey = roomCacheKey(owner, 'index');
const removalKey = roomCacheKey(owner, 'pendingRemovals');

async function setup() {
  const cache = await import('../src/lib/roomCache');
  await cache.saveCachedRoomMessages(owner, roomId, [message('old', 1)], false, []);
  await cache.saveCachedRooms(owner, [room], owner, { immediate: true });
  return cache;
}

describe('room cache removal retry and membership fence', () => {
  it('keeps failed prune IDs indexed, blocks old cache, and retries on the next room list save', async () => {
    const cache = await setup();
    state.failRemove = true;
    await cache.saveCachedRooms(owner, [], owner, { immediate: true });
    expect(state.data.has(roomKey)).toBe(true);
    expect(JSON.parse(state.data.get(indexKey)!)).toEqual([roomId]);
    expect(JSON.parse(state.data.get(removalKey)!)).toEqual([roomId]);
    expect(await cache.loadCachedRoomMessages(owner, roomId)).toBeNull();
    // Even an ordinary save initiated after the failed remove must
    // not repopulate the old chat or release the membership fence.
    await cache.saveCachedRoomMessages(owner, roomId, [message('stale', 2)], false, []);
    expect(JSON.parse(state.data.get(roomKey)!).messages[0].id).toBe('old');
    state.failRemove = false;
    await cache.saveCachedRooms(owner, [], owner, { immediate: true });
    expect(state.remove).toHaveBeenCalledTimes(2);
    expect(state.data.has(roomKey)).toBe(false);
    expect(JSON.parse(state.data.get(indexKey)!)).toEqual([]);
    expect(JSON.parse(state.data.get(removalKey)!)).toEqual([]);
    expect(await cache.loadCachedRoomMessages(owner, roomId)).toBeNull();
  });

  it('persists an explicit failed removal fence across module reload, then retries before verified rejoin', async () => {
    const old = await setup();
    const oldFence = old.captureRoomCacheWriteFence(owner, roomId);
    state.failRemove = true;
    await old.removeCachedRoom(owner, roomId);
    expect(state.data.has(roomKey)).toBe(true);
    expect(JSON.parse(state.data.get(indexKey)!)).toEqual([roomId]);
    expect(await old.loadCachedRoomMessages(owner, roomId)).toBeNull();
    // Same process: a network page captured before removal remains
    // invalid even if it claimed that membership had been verified.
    await old.saveCachedRoomMessages(owner, roomId, [message('stale', 2)], false, [], { writeFence: oldFence, verifiedMembership: true });
    expect(JSON.parse(state.data.get(roomKey)!).messages[0].id).toBe('old');
    vi.resetModules();
    const cache = await import('../src/lib/roomCache');
    expect(await cache.loadCachedRoomMessages(owner, roomId)).toBeNull();
    state.failRemove = false;
    const fence = cache.captureRoomCacheWriteFence(owner, roomId);
    await cache.saveCachedRoomMessages(owner, roomId, [message('joined', 3)], false, [], { writeFence: fence, verifiedMembership: true });
    expect((await cache.loadCachedRoomMessages(owner, roomId))?.messages.map(row => row.id)).toEqual(['joined']);
    expect(JSON.parse(state.data.get(removalKey)!)).toEqual([]);
    expect(JSON.parse(state.data.get(indexKey)!)).toEqual([roomId]);
  });

  it('does not unblock a fully removed room for an unverified write even after successful storage cleanup', async () => {
    const cache = await setup();
    await cache.removeCachedRoom(owner, roomId);
    expect(state.data.has(roomKey)).toBe(false);
    const fence = cache.captureRoomCacheWriteFence(owner, roomId);
    await cache.saveCachedRoomMessages(owner, roomId, [message('late', 2)], false, [], { writeFence: fence });
    expect(await cache.loadCachedRoomMessages(owner, roomId)).toBeNull();
    await cache.saveCachedRoomMessages(owner, roomId, [message('fresh', 3)], false, [], { writeFence: fence, verifiedMembership: true });
    expect((await cache.loadCachedRoomMessages(owner, roomId))?.messages.map(row => row.id)).toEqual(['fresh']);
  });

  it('a second explicit removal invalidates a fresh-membership request captured during an earlier failed cleanup', async () => {
    const cache = await setup();
    state.failRemove = true;
    await cache.removeCachedRoom(owner, roomId);
    const fence = cache.captureRoomCacheWriteFence(owner, roomId);
    state.failRemove = false;
    await cache.removeCachedRoom(owner, roomId);
    await cache.saveCachedRoomMessages(owner, roomId, [message('late-verified', 2)], false, [], { writeFence: fence, verifiedMembership: true });
    expect(await cache.loadCachedRoomMessages(owner, roomId)).toBeNull();
  });
});
