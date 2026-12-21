import { beforeEach, describe, expect, it, vi } from 'vitest';
import { roomCacheKey } from '../shared/roomCacheLogic';
import type { ChatRoom } from '../src/lib/roomChat';

const state = vi.hoisted(() => ({
  data: new Map<string, string>(),
  failWrites: false,
  read: vi.fn<(key: string) => Promise<string | null>>(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: state.read,
    setItem: async (key: string, value: string) => { if (state.failWrites) throw new Error('disk unavailable'); state.data.set(key, value); },
    removeItem: async (key: string) => { state.data.delete(key); },
    multiRemove: async (keys: string[]) => { keys.forEach(key => state.data.delete(key)); },
    getAllKeys: async () => [...state.data.keys()],
  },
}));
beforeEach(() => { vi.resetModules(); state.data.clear(); state.failWrites = false; state.read.mockReset(); state.read.mockImplementation(async key => state.data.get(key) ?? null); });

describe('chat cache recovery and write coalescing', () => {
  it('clears all private account keys even when the stored index is malformed', async () => {
    const { clearRoomCache } = await import('../src/lib/roomCache');
    state.data.set(roomCacheKey('owner', 'index'), JSON.stringify({ invalid: true }));
    state.data.set(roomCacheKey('owner', 'room.secret'), JSON.stringify({ messages: [] }));
    state.data.set(roomCacheKey('other', 'room.secret'), JSON.stringify({ messages: [] }));
    await clearRoomCache('owner');
    expect([...state.data.keys()]).toEqual([roomCacheKey('other', 'room.secret')]);
  });
  it('ignores malformed messages and pinned arrays instead of crashing cached open', async () => {
    const { loadCachedRoomMessages } = await import('../src/lib/roomCache');
    state.data.set(roomCacheKey('owner', 'room.room'), JSON.stringify({
      messages: [null, { id: 'good', roomId: 'room', createdAt: 1 }, { id: 'other', roomId: 'wrong', createdAt: 1 }],
      pinnedMessageIds: { bad: true }, hasMore: 'bad', savedAt: 1,
    }));
    const cached = await loadCachedRoomMessages('owner', 'room');
    expect(cached?.messages.map(m => m.id)).toEqual(['good']);
    expect(cached?.pinnedMessageIds).toEqual([]);
  });
  it('shares one resolver for a burst of pending saves and persists the latest room list', async () => {
    const { saveCachedRooms, flushCachedRooms, loadCachedRooms } = await import('../src/lib/roomCache');
    const promises = Array.from({ length: 1000 }, (_, i) => saveCachedRooms('owner', [{ id: 'room', name: String(i), members: [] } as unknown as ChatRoom], 'owner'));
    expect(new Set(promises).size).toBe(1);
    await flushCachedRooms('owner');
    await Promise.all(promises);
    expect((await loadCachedRooms('owner'))?.rooms[0]?.name).toBe('999');
  });
  it('does not return a cache read after its account generation is invalidated during tombstone IO', async () => {
    const { loadCachedRoomMessages, clearRoomCache } = await import('../src/lib/roomCache');
    state.data.set(roomCacheKey('owner', 'room.room'), JSON.stringify({
      messages: [{ id: 'sensitive', roomId: 'room', createdAt: 1 }], pinnedMessageIds: [], hasMore: false, savedAt: 1,
    }));
    let finish!: (value: string | null) => void;
    state.read.mockImplementation(async key => key.includes('tombstones.') ? new Promise(resolve => { finish = resolve; }) : state.data.get(key) ?? null);
    const loading = loadCachedRoomMessages('owner', 'room');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const clearing = clearRoomCache('owner');
    finish(null);
    expect(await loading).toBeNull();
    await clearing;
  });
  it('does not resurrect a hidden message when the tombstone write fails and a stale save follows', async () => {
    const { saveCachedRoomMessages, recordRoomTombstones, loadCachedRoomMessages } = await import('../src/lib/roomCache');
    const rows = [{ id: 'gone', roomId: 'room', userId: 'x', createdAt: 1 }, { id: 'keep', roomId: 'room', userId: 'x', createdAt: 2 }] as import('../src/lib/roomChat').RoomMessage[];
    await saveCachedRoomMessages('owner', 'room', rows, false, []);
    state.failWrites = true;
    await recordRoomTombstones('owner', 'room', ['gone']);
    expect((await loadCachedRoomMessages('owner', 'room'))?.messages.map(m => m.id)).toEqual(['keep']);
    state.failWrites = false;
    await saveCachedRoomMessages('owner', 'room', rows, false, []);
    expect((await loadCachedRoomMessages('owner', 'room'))?.messages.map(m => m.id)).toEqual(['keep']);
  });
  it('fails closed rather than painting stale media when tombstone storage cannot be read', async () => {
    const { loadCachedRoomMessages } = await import('../src/lib/roomCache');
    state.data.set(roomCacheKey('owner', 'room.room'), JSON.stringify({messages:[{id:'hidden',roomId:'room',createdAt:1}],pinnedMessageIds:[],hasMore:false,savedAt:1}));
    state.read.mockImplementation(async key => {
      if (key.includes('tombstones.')) throw new Error('storage failed');
      return state.data.get(key) ?? null;
    });
    expect(await loadCachedRoomMessages('owner', 'room')).toBeNull();
  });
});
