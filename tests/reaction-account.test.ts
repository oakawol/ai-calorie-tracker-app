import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ token: vi.fn<() => Promise<string | null>>() }));
vi.mock('../src/lib/oracleAuth', () => ({
  CALORIE_API_URL: 'https://example.test/calorie-api', oracleSessionToken: state.token,
}));
vi.mock('../src/lib/chatMediaCache', () => ({
  activeChatMediaCacheAccount: () => null,
  cachedChatMediaThumbUriSync: () => null,
  cachedChatMediaUriSync: () => null,
  loadCachedChatMedia: async () => '',
  loadCachedChatMediaThumb: async () => '',
  registerChatMemoryCacheClear: () => undefined,
  registerChatMemoryRoomCacheClear: () => undefined,
  removeCachedChatMedia: () => undefined,
}));

beforeEach(() => { state.token.mockReset(); state.token.mockResolvedValue('old-token'); });
afterEach(() => vi.unstubAllGlobals());

describe('chat reaction account guard', () => {
  it('never obtains a token or sends an already-invalidated queued reaction', async () => {
    const { reactToMessage } = await import('../src/lib/roomChat');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await expect(reactToMessage('room', 'message', '🙂', false, () => false)).rejects.toThrow('Chat account changed');
    expect(state.token).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('drops a reaction if the account changes during asynchronous token retrieval', async () => {
    const { reactToMessage } = await import('../src/lib/roomChat');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    let finish!: (value: string) => void;
    state.token.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    let current = true;
    const reaction = reactToMessage('room', 'message', '🙂', true, () => current);
    current = false; finish('new-account-token');
    await expect(reaction).rejects.toThrow('Chat account changed');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the original action with the validated session token', async () => {
    const { reactToMessage } = await import('../src/lib/roomChat');
    const fetch = vi.fn(async () => new Response(JSON.stringify({ message: { id: 'message' } })));
    vi.stubGlobal('fetch', fetch);
    await expect(reactToMessage('room', 'message', '🙂', true, () => true)).resolves.toEqual({ id: 'message' });
    expect(fetch).toHaveBeenCalledWith('https://example.test/calorie-api/rooms/room/messages/message/react', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ emoji: '🙂', burst: true }),
      headers: expect.objectContaining({ Authorization: 'Bearer old-token' }),
    }));
  });
});

describe('chat receipt account guard', () => {
  it('aborts a read receipt whose account changes during token retrieval', async () => {
    const { markRoomRead } = await import('../src/lib/roomChat');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    let finish!: (value: string) => void;
    state.token.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    let current = true;
    const send = markRoomRead('room', 123, 4, () => current);
    current = false; finish('new-token');
    await expect(send).rejects.toThrow('Chat account changed');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not post a delayed delivery receipt using another session token', async () => {
    const { markRoomDelivered } = await import('../src/lib/roomChat');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    state.token.mockResolvedValue('new-token');
    await markRoomDelivered('room', 123, 4, () => true, 'old-token');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses the validated token and sequence for valid receipts', async () => {
    const { markRoomRead, markRoomDelivered } = await import('../src/lib/roomChat');
    const fetch = vi.fn(async () => new Response('{}')); vi.stubGlobal('fetch', fetch);
    await markRoomRead('room', 123, 4);
    await markRoomDelivered('room', 123, 4, () => true, 'old-token');
    for (const action of ['read', 'delivered']) {
      expect(fetch).toHaveBeenCalledWith(`https://example.test/calorie-api/rooms/room/${action}`, expect.objectContaining({
        method: 'POST', body: JSON.stringify({ at: 123, seq: 4 }),
        headers: expect.objectContaining({ Authorization: 'Bearer old-token' }),
      }));
    }
  });
});
