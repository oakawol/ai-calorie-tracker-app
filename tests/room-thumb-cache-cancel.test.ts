import { afterEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ error: 'Chat media cache was cleared.' }));
vi.mock('../src/lib/oracleAuth', () => ({ CALORIE_API_URL: 'https://example.test', oracleSessionToken: async () => 'token' }));
vi.mock('../src/lib/chatMediaCache', () => ({
  activeChatMediaCacheAccount: () => 'owner',
  cachedChatMediaThumbUriSync: () => null, cachedChatMediaUriSync: () => null,
  loadCachedChatMedia: async () => '',
  loadCachedChatMediaThumb: async (options: { download: () => Promise<unknown> }) => {
    await options.download();
    throw new Error(state.error);
  },
  registerChatMemoryCacheClear: () => undefined, registerChatMemoryRoomCacheClear: () => undefined,
  removeCachedChatMedia: () => undefined, removeCachedChatMediaThumb: () => undefined,
}));
afterEach(() => { vi.unstubAllGlobals(); state.error = 'Chat media cache was cleared.'; });
describe('chat thumb invalidation stress audit', () => {
  it('does not fall back to deleted thumbnail bytes after cache invalidation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'Content-Type': 'image/jpeg' },
    })));
    const { roomImageThumbDataUri } = await import('../src/lib/roomChat');
    const message = { id: 'message', roomId: 'room', kind: 'image', createdAt: 1 } as import('../src/lib/roomChat').RoomMessage;
    await expect(roomImageThumbDataUri('room', 'message', message)).rejects.toThrow('Chat media cache was cleared.');
  });
  it('cancels a direct in-flight thumbnail on room cache clear', async () => {
    let settle!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(resolve => { settle = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const { roomImageThumbDataUri, evictRoomThumbCache } = await import('../src/lib/roomChat');
    const job = roomImageThumbDataUri('direct-room', 'message');
    const result = expect(job).rejects.toThrow('Chat media cache was cleared.');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    evictRoomThumbCache('direct-room');
    settle(new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } }));
    await result;
  });

  it('still uses already-downloaded bytes for a real storage write failure', async () => {
    state.error = 'Disk is full.';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'Content-Type': 'image/jpeg' },
    })));
    const { roomImageThumbDataUri } = await import('../src/lib/roomChat');
    const message = { id: 'disk-failure', roomId: 'room', kind: 'image', createdAt: 1 } as import('../src/lib/roomChat').RoomMessage;
    await expect(roomImageThumbDataUri('room', 'disk-failure', message)).resolves.toContain('data:image/jpeg;base64,');
  });
});
