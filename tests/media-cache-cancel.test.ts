import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));

describe('in-flight media invalidation', () => {
  it('never resurrects an older deleted download after hundreds of other deletes', async () => {
    const { loadCachedChatMedia, removeCachedChatMedia, cachedChatMediaUriSync, setActiveChatMediaCacheAccount } = await import('../src/lib/chatMediaCache');
    setActiveChatMediaCacheAccount('account');
    const finishes: (() => void)[] = [];
    const jobs: Promise<string>[] = [];
    for (let i = 0; i < 510; i++) {
      const messageId = `photo-${i}`;
      const request = loadCachedChatMedia({
        roomId: 'room', messageId, kind: 'photo', createdAt: 1,
        extension: 'jpg', download: () => new Promise(resolve => {
          finishes.push(() => resolve({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' }));
        }),
      });
      jobs.push(request.catch(error => String(error)));
      removeCachedChatMedia('room', messageId, 'photo');
    }
    finishes.forEach(finish => finish());
    const results = await Promise.all(jobs);
    expect(results.every(result => result.includes('cache was cleared'))).toBe(true);
    expect(cachedChatMediaUriSync('room', 'photo-0', 'photo')).toBeNull();
  });
});

it('does not restart a queued refresh after the original download was invalidated', async () => {
  const cache = await import('../src/lib/chatMediaCache');
  cache.setActiveChatMediaCacheAccount('account-refresh');
  let finish!: () => void;
  const options = { roomId:'r',messageId:'p',kind:'photo' as const,createdAt:1,extension:'jpg' };
  const first = cache.loadCachedChatMedia({...options,download:()=>new Promise(resolve=>{finish=()=>resolve({bytes:new Uint8Array([1]),mimeType:'image/jpeg'});})}).catch(String);
  const refreshDownload = vi.fn(async()=>({bytes:new Uint8Array([2]),mimeType:'image/jpeg'}));
  const refresh = cache.loadCachedChatMedia({...options,refresh:true,download:refreshDownload}).catch(String);
  cache.removeCachedChatMedia('r','p','photo');
  finish();
  expect(await first).toContain('cache was cleared');
  expect(await refresh).toContain('cache was cleared');
  expect(refreshDownload).not.toHaveBeenCalled();
  expect(cache.cachedChatMediaUriSync('r','p','photo')).toBeNull();
});
