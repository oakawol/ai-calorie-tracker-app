import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import {
  activePrivatePhotoCacheAccount,
  cachedPrivatePhotoUriSync,
  clearPrivatePhotoCache,
  loadCachedPrivatePhotoUri,
  removeCachedPrivatePhoto,
  seedCachedPrivatePhoto,
  setActivePrivatePhotoCacheAccount,
} from '../src/lib/privatePhotoCache';
import {
  PRIVATE_PHOTO_CACHE_LIMIT,
  findPrivatePhotoCacheFile,
  parsePrivatePhotoCacheFileName,
  privatePhotoCacheAccountFolder,
  privatePhotoCacheExtensionForMime,
  privatePhotoCacheFileName,
  privatePhotoCacheFilesToPrune,
  privatePhotoCacheIdentity,
  privatePhotoCacheMemoryKey,
} from '../shared/privatePhotoCacheLogic';

// In memory phone filesystem. State lives on globalThis so a module
// reset can simulate an app restart against the same stored files.
vi.mock('expo-file-system', () => {
  const store = ((globalThis as Record<string, unknown>).__privatePhotoMockFs ??= {
    files: new Map<string, Uint8Array>(),
    dirs: new Set<string>(),
  }) as { files: Map<string, Uint8Array>; dirs: Set<string> };
  const join = (parts: unknown[]): string => parts
    .map(part => (typeof part === 'string' ? part : (part as { path: string }).path))
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/^file:\/\//, '');
  class Directory {
    path: string;
    constructor(...parts: unknown[]) { this.path = join(parts); }
    get name() { return this.path.split('/').pop() || ''; }
    get uri() { return `file://${this.path}`; }
    get exists() {
      return store.dirs.has(this.path)
        || [...store.files.keys()].some(file => file.startsWith(`${this.path}/`));
    }
    create() {
      const parts = this.path.split('/');
      for (let index = 1; index <= parts.length; index += 1) store.dirs.add(parts.slice(0, index).join('/'));
    }
    list() {
      const children: unknown[] = [];
      const seenDirs = new Set<string>();
      for (const file of store.files.keys()) {
        if (!file.startsWith(`${this.path}/`)) continue;
        const rest = file.slice(this.path.length + 1);
        if (rest.includes('/')) {
          const dir = `${this.path}/${rest.split('/')[0]}`;
          if (!seenDirs.has(dir)) { seenDirs.add(dir); children.push(new Directory(dir)); }
        } else {
          children.push(new File(file));
        }
      }
      return children;
    }
    delete() {
      for (const file of [...store.files.keys()]) {
        if (file === this.path || file.startsWith(`${this.path}/`)) store.files.delete(file);
      }
      for (const dir of [...store.dirs]) {
        if (dir === this.path || dir.startsWith(`${this.path}/`)) store.dirs.delete(dir);
      }
    }
  }
  class File {
    path: string;
    constructor(...parts: unknown[]) { this.path = join(parts); }
    get name() { return this.path.split('/').pop() || ''; }
    get uri() { return `file://${this.path}`; }
    get exists() { return store.files.has(this.path); }
    get size() { return store.files.get(this.path)?.length ?? null; }
    create() { if (!store.files.has(this.path)) store.files.set(this.path, new Uint8Array()); }
    write(bytes: Uint8Array) { store.files.set(this.path, new Uint8Array(bytes)); }
    delete() { store.files.delete(this.path); }
    rename(newName: string) {
      const bytes = store.files.get(this.path);
      if (!bytes) throw new Error('missing file');
      store.files.delete(this.path);
      this.path = `${this.path.slice(0, this.path.lastIndexOf('/'))}/${newName}`;
      store.files.set(this.path, bytes);
    }
  }
  return {
    Directory,
    File,
    Paths: { document: '/docs', cache: '/cache' },
    __resetMockFs: () => { store.files.clear(); store.dirs.clear(); },
    __listMockFiles: () => [...store.files.keys()],
  };
});

const mockFs = FileSystem as unknown as {
  __resetMockFs(): void;
  __listMockFiles(): string[];
};
const read = (path: string) => readFileSync(path, 'utf8');
const jpeg = (fill: number) => ({ bytes: new Uint8Array([0xff, 0xd8, fill, fill, 0xff, 0xd9]), mimeType: 'image/jpeg' });

let accountCounter = 0;
let lastAccount: string | null = null;
function activate(): string {
  accountCounter += 1;
  lastAccount = `account-${accountCounter}`;
  setActivePrivatePhotoCacheAccount(lastAccount);
  return lastAccount;
}

beforeEach(() => {
  if (lastAccount) clearPrivatePhotoCache(lastAccount);
  lastAccount = null;
  setActivePrivatePhotoCacheAccount(null);
  (Platform as { OS: string }).OS = 'ios';
  mockFs.__resetMockFs();
});

describe('private photo cache naming', () => {
  it('hashes account and photo ids so no raw id touches a path', () => {
    const folder = privatePhotoCacheAccountFolder('user one@example.com');
    expect(folder).toMatch(/^account-[a-f0-9]{32}$/);
    expect(folder).not.toContain('user');
    expect(folder).not.toBe(privatePhotoCacheAccountFolder('user two@example.com'));
    const name = privatePhotoCacheFileName('photo/secret id', 1234, '.JPG');
    expect(name).toBe(`1234-${privatePhotoCacheIdentity('photo/secret id')}.jpg`);
    expect(name).not.toContain('secret');
    expect(parsePrivatePhotoCacheFileName(name)).toEqual({
      storedAt: 1234,
      identity: privatePhotoCacheIdentity('photo/secret id'),
      extension: 'jpg',
    });
    expect(parsePrivatePhotoCacheFileName('notes.txt')).toBeNull();
    expect(privatePhotoCacheExtensionForMime('image/png')).toBe('png');
    expect(privatePhotoCacheExtensionForMime(null)).toBe('jpg');
  });

  it('keeps memory keys isolated between similar account ids', () => {
    const first = privatePhotoCacheMemoryKey('user', 'photo-1');
    const second = privatePhotoCacheMemoryKey('user-2', 'photo-1');
    expect(second.startsWith(first.split('|')[0]!)).toBe(false);
  });

  it('finds the newest copy and prunes past 200 photos', () => {
    expect(PRIVATE_PHOTO_CACHE_LIMIT).toBe(200);
    const files = Array.from({ length: 205 }, (_, index) => ({
      name: privatePhotoCacheFileName(`photo-${index}`, 1000 + index, 'jpg'),
      uri: `file:///photo-${index}.jpg`,
    }));
    const prune = privatePhotoCacheFilesToPrune(files);
    expect(prune.map(file => file.uri)).toEqual([
      'file:///photo-4.jpg',
      'file:///photo-3.jpg',
      'file:///photo-2.jpg',
      'file:///photo-1.jpg',
      'file:///photo-0.jpg',
    ]);
    const duplicate = { name: privatePhotoCacheFileName('photo-204', 500, 'jpg'), uri: 'file:///old-copy.jpg' };
    expect(findPrivatePhotoCacheFile([...files, duplicate], 'photo-204')?.uri).toBe('file:///photo-204.jpg');
    expect(privatePhotoCacheFilesToPrune([...files, duplicate])).toContainEqual(duplicate);
    expect(findPrivatePhotoCacheFile(files, 'missing')).toBeNull();
  });
});

describe('private photo disk cache', () => {
  it('downloads once, writes a file, then serves sync with no network', async () => {
    const account = activate();
    const download = vi.fn(async () => jpeg(7));
    const first = await loadCachedPrivatePhotoUri('meal-1', download, account);
    expect(first).toMatch(/^file:\/\/\/docs\/private-photo-cache\/account-[a-f0-9]{32}\/\d+-[a-f0-9]{32}\.jpg$/);
    expect(mockFs.__listMockFiles()).toHaveLength(1);
    expect(cachedPrivatePhotoUriSync('meal-1', account)).toBe(first);
    const second = await loadCachedPrivatePhotoUri('meal-1', download, account);
    expect(second).toBe(first);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('shares one download between rows showing the same photo', async () => {
    const account = activate();
    let release!: (value: ReturnType<typeof jpeg>) => void;
    const download = vi.fn(() => new Promise<ReturnType<typeof jpeg>>(resolve => { release = resolve; }));
    const first = loadCachedPrivatePhotoUri('meal-2', download, account);
    const second = loadCachedPrivatePhotoUri('meal-2', download, account);
    release(jpeg(3));
    expect(await first).toBe(await second);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('never serves the previous account, even if its folder delete failed', async () => {
    const first = activate();
    const uri = await loadCachedPrivatePhotoUri('progress-1', async () => jpeg(9), first);
    expect(uri).toContain('private-photo-cache');
    // Switch without clearing, as if the delete had failed.
    const second = activate();
    expect(cachedPrivatePhotoUriSync('progress-1', second)).toBeNull();
    expect(cachedPrivatePhotoUriSync('progress-1', first)).toBeNull();
    expect(cachedPrivatePhotoUriSync('progress-1')).toBeNull();
    await expect(loadCachedPrivatePhotoUri('progress-1', async () => jpeg(9), first)).rejects.toThrow('Sign in again.');
    // The new account downloads its own copy under its own folder.
    const own = await loadCachedPrivatePhotoUri('progress-1', async () => jpeg(4), second);
    expect(own).not.toBe(uri);
    expect(mockFs.__listMockFiles()).toHaveLength(2);
  });

  it('clear removes the account folder and blocks late downloads', async () => {
    const account = activate();
    await loadCachedPrivatePhotoUri('meal-3', async () => jpeg(1), account);
    let release!: (value: ReturnType<typeof jpeg>) => void;
    const late = loadCachedPrivatePhotoUri('meal-4', () => new Promise(resolve => { release = resolve; }), account);
    clearPrivatePhotoCache(account);
    lastAccount = null;
    expect(activePrivatePhotoCacheAccount()).toBeNull();
    expect(mockFs.__listMockFiles()).toHaveLength(0);
    release(jpeg(2));
    await expect(late).rejects.toThrow('Account changed.');
    expect(mockFs.__listMockFiles()).toHaveLength(0);
    setActivePrivatePhotoCacheAccount(account);
    expect(cachedPrivatePhotoUriSync('meal-3', account)).toBeNull();
    lastAccount = account;
  });

  it('orphan cleanup deletes the file and stops an in flight write', async () => {
    const account = activate();
    await loadCachedPrivatePhotoUri('meal-5', async () => jpeg(5), account);
    removeCachedPrivatePhoto('meal-5', account);
    expect(cachedPrivatePhotoUriSync('meal-5', account)).toBeNull();
    expect(mockFs.__listMockFiles()).toHaveLength(0);

    let release!: (value: ReturnType<typeof jpeg>) => void;
    const late = loadCachedPrivatePhotoUri('meal-6', () => new Promise(resolve => { release = resolve; }), account);
    removeCachedPrivatePhoto('meal-6', account);
    release(jpeg(6));
    await expect(late).rejects.toThrow('Account changed.');
    expect(mockFs.__listMockFiles()).toHaveLength(0);
  });

  it('seeds from upload bytes so the photo never downloads back', async () => {
    const account = activate();
    const seeded = seedCachedPrivatePhoto('progress-2', jpeg(8), account);
    expect(seeded).toMatch(/^file:\/\//);
    const download = vi.fn(async () => jpeg(8));
    expect(await loadCachedPrivatePhotoUri('progress-2', download, account)).toBe(seeded);
    expect(download).not.toHaveBeenCalled();
    expect(seedCachedPrivatePhoto('progress-3', jpeg(8), 'someone-else')).toBeNull();
  });

  it('prunes the account folder to the newest 200 photos', async () => {
    const account = activate();
    let now = 1_700_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => { now += 1000; return now; });
    try {
      for (let index = 0; index < 205; index += 1) {
        seedCachedPrivatePhoto(`photo-${index}`, jpeg(index % 250), account);
      }
    } finally {
      clock.mockRestore();
    }
    expect(mockFs.__listMockFiles()).toHaveLength(200);
    expect(cachedPrivatePhotoUriSync('photo-0', account)).toBeNull();
    expect(cachedPrivatePhotoUriSync('photo-4', account)).toBeNull();
    expect(cachedPrivatePhotoUriSync('photo-5', account)).toMatch(/^file:\/\//);
    expect(cachedPrivatePhotoUriSync('photo-204', account)).toMatch(/^file:\/\//);
  });

  it('falls back to bounded memory only on web', async () => {
    (Platform as { OS: string }).OS = 'web';
    const account = activate();
    const download = vi.fn(async () => jpeg(11));
    const uri = await loadCachedPrivatePhotoUri('meal-web', download, account);
    expect(uri).toMatch(/^data:image\/jpeg;base64,/);
    expect(mockFs.__listMockFiles()).toHaveLength(0);
    expect(cachedPrivatePhotoUriSync('meal-web', account)).toBe(uri);
    await loadCachedPrivatePhotoUri('meal-web', download, account);
    expect(download).toHaveBeenCalledTimes(1);
    clearPrivatePhotoCache(account);
    lastAccount = null;
    setActivePrivatePhotoCacheAccount(account);
    expect(cachedPrivatePhotoUriSync('meal-web', account)).toBeNull();
    lastAccount = account;
  });

  it('serves the stored file after an app restart with no download', async () => {
    const account = activate();
    const uri = await loadCachedPrivatePhotoUri('meal-restart', async () => jpeg(12), account);
    vi.resetModules();
    const restarted = await import('../src/lib/privatePhotoCache');
    restarted.setActivePrivatePhotoCacheAccount(account);
    expect(restarted.cachedPrivatePhotoUriSync('meal-restart', account)).toBe(uri);
    const download = vi.fn(async () => jpeg(12));
    expect(await restarted.loadCachedPrivatePhotoUri('meal-restart', download, account)).toBe(uri);
    expect(download).not.toHaveBeenCalled();
    restarted.clearPrivatePhotoCache(account);
    lastAccount = null;
  });
});

describe('private photo cache wiring', () => {
  it('stores in the private document folder, not the shared cache folder', () => {
    const cache = read('src/lib/privatePhotoCache.ts');
    expect(cache).toContain("new Directory(Paths.document, 'private-photo-cache'");
    expect(cache).not.toContain('Paths.cache');
    expect(cache).toContain('tempFile.rename(finalName)');
    expect(cache).toContain('privatePhotoCacheFilesToPrune(files)');
    expect(cache).toContain('directory.delete()');
  });

  it('clears on switch, guest, logout and account deletion', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('setActivePrivatePhotoCacheAccount(oracleUser.id)');
    expect(store).toContain('setActivePrivatePhotoCacheAccount(null)');
    expect(store.match(/clearPrivatePhotoCache\(/g)).toHaveLength(4);
    expect(store).toContain('removeCachedPrivatePhoto(photoId, owner)');
    expect(store).toContain('currentMutation({ owner, turn })');
    expect(store).toContain('seedCachedPrivatePhoto(photoId');
  });

  it('renders meal and progress photos from cache before any download', () => {
    const meal = read('client/PrivateMealPhoto.tsx');
    expect(meal).toContain('cachedPrivatePhotoUriSync(food.photoId)');
    expect(meal).toContain('loadCachedPrivatePhotoUri(food.photoId');
    expect(meal).not.toContain('oracleDownloadPhotoDataUri');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('cachedPrivatePhotoUriSync(photo.photoId, userId)');
    expect(progress).toContain('loadCachedPrivatePhotoUri(photo.photoId');
    expect(progress).not.toContain('oracleDownloadPhotoDataUri');
    const auth = read('src/lib/oracleAuth.ts');
    expect(auth).toContain('export async function oracleDownloadPhotoBytes');
  });
});
