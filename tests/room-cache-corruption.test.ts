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
  it('cleans every cached row across overlapping 500-ID cleanup batches, then rejects pre-cleanup writes', async () => {
    const { captureRoomCacheWriteFence, saveCachedRoomMessages, recordRoomTombstones, loadCachedRoomMessages } = await import('../src/lib/roomCache');
    const ids = Array.from({ length: 1000 }, (_, index) => `gone-${index}`);
    const rows = ids.slice(0, 60).map((id, index) => ({ id, roomId: 'room', userId: 'other', createdAt: index + 1 })) as import('../src/lib/roomChat').RoomMessage[];
    const kept = { id: 'keep', roomId: 'room', userId: 'other', createdAt: 2000 } as import('../src/lib/roomChat').RoomMessage;
    await saveCachedRoomMessages('owner', 'room', [...rows.slice(0, 59), kept], true, [ids[0]!, 'keep']);
    const writeFence = captureRoomCacheWriteFence('owner', 'room');
    const prefetchStartedAt = Date.now() - 10;
    await Promise.all([
      recordRoomTombstones('owner', 'room', ids.slice(0, 500)),
      recordRoomTombstones('owner', 'room', ids.slice(500)),
    ]);
    expect((await loadCachedRoomMessages('owner', 'room'))?.messages.map(row => row.id)).toEqual(['keep']);
    expect((await loadCachedRoomMessages('owner', 'room'))?.pinnedMessageIds).toEqual(['keep']);
    expect(JSON.parse(state.data.get(roomCacheKey('owner', 'tombstones.room'))!)).toHaveLength(500);
    // A network page or deferred snapshot created before the cleanup,
    // even containing an ID whose durable marker was compacted, is stale.
    await saveCachedRoomMessages('owner', 'room', rows, false, [ids[0]!], { prefetchStartedAt, writeFence });
    await saveCachedRoomMessages('owner', 'room', rows, false, [ids[0]!], { writeFence });
    await saveCachedRoomMessages('owner', 'room', rows, false, [ids[0]!], { prefetchStartedAt });
    expect((await loadCachedRoomMessages('owner', 'room'))?.messages.map(row => row.id)).toEqual(['keep']);
    expect((await loadCachedRoomMessages('owner', 'room'))?.pinnedMessageIds).toEqual(['keep']);
    // A new authoritative snapshot after cleanup can still persist.
    await saveCachedRoomMessages('owner', 'room', [kept], false, [], {
      writeFence: captureRoomCacheWriteFence('owner', 'room'),
    });
    expect((await loadCachedRoomMessages('owner', 'room'))?.hasMore).toBe(false);
  });
  it('keeps newer cache metadata when a stale prefetch started in the same millisecond', async () => {
    const { saveCachedRoomMessages, loadCachedRoomMessages } = await import('../src/lib/roomCache');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const fresh = { id: 'new', roomId: 'room', userId: 'other', createdAt: 2 } as import('../src/lib/roomChat').RoomMessage;
      const stale = { id: 'old', roomId: 'room', userId: 'other', createdAt: 1 } as import('../src/lib/roomChat').RoomMessage;
      await saveCachedRoomMessages('owner', 'room', [fresh], true, ['new']);
      await saveCachedRoomMessages('owner', 'room', [stale], false, [], { prefetchStartedAt: 1000 });
      const result = await loadCachedRoomMessages('owner', 'room');
      expect(result?.messages.map(row => row.id)).toEqual(['old', 'new']);
      expect(result?.pinnedMessageIds).toEqual(['new']);
      expect(result?.hasMore).toBe(true);
    } finally { clock.mockRestore(); }
  });

  it('fails closed on overflow when filtered cache persistence fails and later saves with an old fence are dropped', async () => {
    const { captureRoomCacheWriteFence, saveCachedRoomMessages, recordRoomTombstones, loadCachedRoomMessages } = await import('../src/lib/roomCache');
    const ids = Array.from({ length: 501 }, (_, index) => `gone-${index}`);
    const gone = { id: ids[0]!, roomId: 'room', userId: 'other', createdAt: 1 } as import('../src/lib/roomChat').RoomMessage;
    await saveCachedRoomMessages('owner', 'room', [gone], false, [gone.id]);
    const writeFence = captureRoomCacheWriteFence('owner', 'room');
    state.failWrites = true;
    await recordRoomTombstones('owner', 'room', ids);
    expect(await loadCachedRoomMessages('owner', 'room')).toBeNull();
    state.failWrites = false;
    await saveCachedRoomMessages('owner', 'room', [gone], false, [gone.id], { writeFence });
    expect(await loadCachedRoomMessages('owner', 'room')).toBeNull();
  });

  it('durably scrubs a dependent reply quote even if the target row was not in the cache', async () => {
    const { saveCachedRoomMessages, recordRoomTombstones, loadCachedRoomMessages } = await import('../src/lib/roomCache');
    const rows = [{ id: 'reply', roomId: 'r', userId: 'x', createdAt: 2,
      replyTo: { id: 'gone', userId: 'y', senderName: 'Y', kind: 'image', text: 'private', deleted: false, mimeType: 'image/jpeg', width: 20 },
    }] as import('../src/lib/roomChat').RoomMessage[];
    await saveCachedRoomMessages('owner', 'r', rows, false, []);
    await recordRoomTombstones('owner', 'r', ['gone']);
    const stored = JSON.parse(state.data.get(roomCacheKey('owner','room.r'))!);
    expect(stored.messages[0]?.replyTo).toMatchObject({ kind:'deleted',text:'',deleted:true });
    expect(stored.messages[0]?.replyTo.mimeType).toBeUndefined();
    expect((await loadCachedRoomMessages('owner','r'))?.messages[0]?.replyTo?.deleted).toBe(true);
  });

});
