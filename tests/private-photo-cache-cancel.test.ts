import { describe, expect, it, vi } from 'vitest';
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
describe('private photo stress audit', () => {
  it('does not resurrect removed photos after 510 in-flight invalidations', async () => {
    const { setActivePrivatePhotoCacheAccount, loadCachedPrivatePhotoUri, removeCachedPrivatePhoto } = await import('../src/lib/privatePhotoCache');
    setActivePrivatePhotoCacheAccount('owner');
    const finishes: (() => void)[] = [];
    const jobs: Promise<string>[] = [];
    for (let i = 0; i < 510; i++) {
      const id = `photo-${i}`;
      jobs.push(loadCachedPrivatePhotoUri(id, () => new Promise(resolve => {
        finishes.push(() => resolve({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' }));
      })).catch(error => String(error)));
      removeCachedPrivatePhoto(id);
    }
    finishes.forEach(finish => finish());
    const results = await Promise.all(jobs);
    const resurrected = results.filter(result => result.startsWith('data:')).length;
    expect(resurrected).toBe(0);
  });
});
