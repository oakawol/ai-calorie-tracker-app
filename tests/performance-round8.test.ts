import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chatDayLabel } from '../shared/dates';
import {
  getSessionVoicePlaybackRate,
  loadVoicePlaybackRateForMessage,
  resetSessionVoicePlaybackRates,
  saveVoicePlaybackRateForMessage,
  setSessionVoicePlaybackRate,
  VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY,
} from '../shared/voicePlaybackRate';


const secure = vi.hoisted(() => ({
  map: new Map<string, string>(),
  getItemAsync: vi.fn(async (key: string) => secure.map.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => { secure.map.set(key, value); }),
  deleteItemAsync: vi.fn(async (key: string) => { secure.map.delete(key); }),
  appStateListener: null as ((state: string) => void) | null,
}));

vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: secure.getItemAsync,
  setItemAsync: secure.setItemAsync,
  deleteItemAsync: secure.deleteItemAsync,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      secure.appStateListener = listener;
      return { remove: () => undefined };
    },
  },
}));

vi.mock('expo-file-system', () => {
  const store = ((globalThis as Record<string, unknown>).__round8MockFs ??= {
    files: new Map<string, Uint8Array>(),
    dirs: new Set<string>(),
    fileConstructions: 0,
  }) as { files: Map<string, Uint8Array>; dirs: Set<string>; fileConstructions: number };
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
    constructor(...parts: unknown[]) { store.fileConstructions += 1; this.path = join(parts); }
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
    open() {
      const bytes = store.files.get(this.path) ?? new Uint8Array();
      return { readBytes: (count: number) => bytes.slice(0, count), close: () => undefined };
    }
  }
  return { Directory, File, Paths: { document: '/docs', cache: '/cache' } };
});

const read = (path: string) => readFileSync(path, 'utf8');
const mockFs = () => ((globalThis as Record<string, unknown>).__round8MockFs ??= {
  files: new Map<string, Uint8Array>(),
  dirs: new Set<string>(),
  fileConstructions: 0,
}) as {
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
  fileConstructions: number;
};

beforeEach(() => {
  vi.resetModules();
  secure.map.clear();
  secure.appStateListener = null;
  vi.clearAllMocks();
  resetSessionVoicePlaybackRates();
  mockFs().files.clear();
  mockFs().dirs.clear();
  mockFs().fileConstructions = 0;
});

describe('audit round 8 token cache', () => {
  it('reads secure storage once and updates memory on sign in and clear', async () => {
    secure.map.set('reshape.oracle.session.v1', 'token-one');
    const auth = await import('../src/lib/oracleAuth');
    const tokens = await Promise.all([
      auth.oracleSessionToken(),
      auth.oracleSessionToken(),
      auth.oracleSessionToken(),
      auth.oracleSessionToken(),
      auth.oracleSessionToken(),
    ]);
    expect(tokens).toEqual(['token-one', 'token-one', 'token-one', 'token-one', 'token-one']);
    expect(secure.getItemAsync).toHaveBeenCalledTimes(1);
    await auth.oracleSessionToken();
    expect(secure.getItemAsync).toHaveBeenCalledTimes(1);

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ token: 'token-two', user: { id: 'user-1', email: 'a@example.com' } }),
    })));
    await auth.verifyEmailOtp('a@example.com', '123456');
    expect(await auth.oracleSessionToken()).toBe('token-two');
    expect(secure.getItemAsync).toHaveBeenCalledTimes(1);
    expect(secure.setItemAsync).toHaveBeenCalledTimes(1);

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'expired' }),
    })));
    await expect(auth.oracleCurrentUser()).resolves.toBeNull();
    expect(secure.deleteItemAsync).toHaveBeenCalledTimes(1);
    expect(await auth.oracleSessionToken()).toBeNull();
    expect(secure.getItemAsync).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('reads fresh from storage after the app goes to background', async () => {
    secure.map.set('reshape.oracle.session.v1', 'token-one');
    const auth = await import('../src/lib/oracleAuth');
    expect(await auth.oracleSessionToken()).toBe('token-one');
    secure.map.set('reshape.oracle.session.v1', 'token-outside');
    expect(await auth.oracleSessionToken()).toBe('token-one');
    secure.appStateListener?.('background');
    expect(await auth.oracleSessionToken()).toBe('token-outside');
    expect(secure.getItemAsync).toHaveBeenCalledTimes(2);
    expect(await auth.oracleSessionToken()).toBe('token-outside');
    expect(secure.getItemAsync).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed storage read as signed out', async () => {
    secure.getItemAsync.mockRejectedValueOnce(new Error('locked'));
    const auth = await import('../src/lib/oracleAuth');
    expect(await auth.oracleSessionToken()).toBeNull();
    secure.map.set('reshape.oracle.session.v1', 'token-one');
    expect(await auth.oracleSessionToken()).toBe('token-one');
    expect(secure.getItemAsync).toHaveBeenCalledTimes(2);
  });
});

describe('audit round 8 day label cache', () => {
  it('labels today yesterday and older days in both styles', () => {
    const now = new Date(2026, 11, 21, 12, 0, 0);
    expect(chatDayLabel(new Date(2026, 11, 21, 1, 0, 0).getTime(), 'plain', now)).toBe('Today');
    expect(chatDayLabel(new Date(2026, 11, 20, 23, 0, 0).getTime(), 'weekday', now)).toBe('Yesterday');
    expect(chatDayLabel(new Date(2026, 11, 18, 9, 0, 0).getTime(), 'plain', now))
      .toBe(new Date(2026, 11, 18, 12).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }));
    expect(chatDayLabel(new Date(2026, 11, 18, 9, 0, 0).getTime(), 'weekday', now))
      .toBe(new Date(2026, 11, 18, 12).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
  });

  it('formats once per local day and never serves a stale today', () => {
    const spy = vi.spyOn(Date.prototype, 'toLocaleDateString');
    const now = new Date(2027, 0, 10, 12, 0, 0);
    const first = chatDayLabel(new Date(2027, 0, 5, 8, 0, 0).getTime(), 'plain', now);
    const callsAfterFirst = spy.mock.calls.length;
    expect(chatDayLabel(new Date(2027, 0, 5, 22, 0, 0).getTime(), 'plain', now)).toBe(first);
    expect(spy.mock.calls.length).toBe(callsAfterFirst);
    // Same message day one day later is yesterday relative to the new
    // today only when it matches. Here Jan 9 was older on Jan 10 and
    // becomes yesterday on Jan 10 for a Jan 9 message, then plain
    // again on Jan 11. The today part of the key keeps it honest.
    const jan9 = new Date(2027, 0, 9, 8, 0, 0).getTime();
    expect(chatDayLabel(jan9, 'plain', new Date(2027, 0, 10, 12))).toBe('Yesterday');
    expect(chatDayLabel(jan9, 'plain', new Date(2027, 0, 11, 12))).not.toBe('Yesterday');
    expect(chatDayLabel(jan9, 'plain', new Date(2027, 0, 9, 12))).toBe('Today');
    spy.mockRestore();
  });

  it('caps the cache and both chat screens use the shared label', () => {
    const dates = read('shared/dates.ts');
    expect(dates).toContain('DAY_LABEL_CACHE_MAX = 128');
    expect(dates).toContain('dayLabelCache.size > DAY_LABEL_CACHE_MAX');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain("chatDayLabel(at, 'weekday')");
    expect(read('client/screens/AiChatScreen.tsx')).toContain('chatDayLabel(at)');
  });
});

describe('audit round 8 voice rates load once', () => {
  it('shares one storage read across bubbles and saves', async () => {
    const values = new Map<string, string>([
      [VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY, JSON.stringify({ one: 1.5, two: 2 })],
    ]);
    const storage = {
      getItem: vi.fn(async (key: string) => values.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    };
    const rates = await Promise.all([
      loadVoicePlaybackRateForMessage(storage, 'one'),
      loadVoicePlaybackRateForMessage(storage, 'two'),
      loadVoicePlaybackRateForMessage(storage, 'three'),
    ]);
    expect(rates).toEqual([1.5, 2, 1]);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    await saveVoicePlaybackRateForMessage(storage, 'three', 2);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(values.get(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY) ?? '{}'))
      .toEqual({ one: 1.5, two: 2, three: 2 });
    expect(await loadVoicePlaybackRateForMessage(storage, 'three')).toBe(2);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
  });

  it('keeps an early session change over the stored value', async () => {
    const values = new Map<string, string>([
      [VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY, JSON.stringify({ one: 1.5, two: 2 })],
    ]);
    const storage = {
      getItem: vi.fn(async (key: string) => values.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    };
    setSessionVoicePlaybackRate('one', 1);
    expect(await loadVoicePlaybackRateForMessage(storage, 'one')).toBe(1);
    expect(getSessionVoicePlaybackRate('two')).toBe(2);
  });

  it('retries after a failed read and serializes concurrent saves', async () => {
    const values = new Map<string, string>();
    let failRead = true;
    const storage = {
      getItem: vi.fn(async (key: string) => {
        if (failRead) throw new Error('nope');
        return values.get(key) ?? null;
      }),
      setItem: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    };
    expect(await loadVoicePlaybackRateForMessage(storage, 'one')).toBe(1);
    failRead = false;
    values.set(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY, JSON.stringify({ one: 2 }));
    expect(await loadVoicePlaybackRateForMessage(storage, 'one')).toBe(2);
    expect(storage.getItem).toHaveBeenCalledTimes(2);
    await Promise.all([
      saveVoicePlaybackRateForMessage(storage, 'two', 1.5),
      saveVoicePlaybackRateForMessage(storage, 'three', 2),
    ]);
    expect(JSON.parse(values.get(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY) ?? '{}'))
      .toEqual({ one: 2, two: 1.5, three: 2 });
    expect(storage.getItem).toHaveBeenCalledTimes(2);
  });
});

describe('audit round 8 media verify once', () => {
  it('serves chat media from memory after one verify and forgets on remove and clear', async () => {
    const cache = await import('../src/lib/chatMediaCache');
    cache.setActiveChatMediaCacheAccount('user-1');
    const uri = await cache.loadCachedChatMedia({
      roomId: 'room-1',
      messageId: 'message-1',
      kind: 'photo',
      createdAt: 1000,
      extension: 'jpg',
      download: async () => ({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' }),
    });
    mockFs().fileConstructions = 0;
    for (let index = 0; index < 5; index += 1) {
      expect(cache.cachedChatMediaUriSync('room-1', 'message-1', 'photo')).toBe(uri);
    }
    expect(mockFs().fileConstructions).toBe(0);
    cache.removeCachedChatMedia('room-1', 'message-1', 'photo');
    expect(cache.cachedChatMediaUriSync('room-1', 'message-1', 'photo')).toBeNull();

    const uri2 = await cache.loadCachedChatMedia({
      roomId: 'room-1',
      messageId: 'message-2',
      kind: 'photo',
      createdAt: 2000,
      extension: 'jpg',
      download: async () => ({ bytes: new Uint8Array([4, 5, 6]), mimeType: 'image/jpeg' }),
    });
    expect(cache.cachedChatMediaUriSync('room-1', 'message-2', 'photo')).toBe(uri2);
    cache.clearChatMediaRoomCache('room-1');
    expect(cache.cachedChatMediaUriSync('room-1', 'message-2', 'photo')).toBeNull();
    cache.clearChatMediaCache('user-1');
    cache.setActiveChatMediaCacheAccount(null);
  });

  it('serves private photos from memory after one verify and forgets on remove and clear', async () => {
    const cache = await import('../src/lib/privatePhotoCache');
    cache.setActivePrivatePhotoCacheAccount('user-1');
    const uri = cache.seedCachedPrivatePhoto('photo-1', {
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'image/jpeg',
    });
    expect(uri).toBeTruthy();
    mockFs().fileConstructions = 0;
    for (let index = 0; index < 5; index += 1) {
      expect(cache.cachedPrivatePhotoUriSync('photo-1')).toBe(uri);
    }
    expect(mockFs().fileConstructions).toBe(0);
    cache.removeCachedPrivatePhoto('photo-1');
    expect(cache.cachedPrivatePhotoUriSync('photo-1')).toBeNull();

    const uri2 = cache.seedCachedPrivatePhoto('photo-2', {
      bytes: new Uint8Array([4, 5, 6]),
      mimeType: 'image/jpeg',
    });
    expect(cache.cachedPrivatePhotoUriSync('photo-2')).toBe(uri2);
    cache.clearPrivatePhotoCache('user-1');
    expect(cache.cachedPrivatePhotoUriSync('photo-2')).toBeNull();
  });

  it('drops verified marks in prune paths', () => {
    const chat = read('src/lib/chatMediaCache.ts');
    expect(chat).toContain('verified.get(key) === remembered');
    expect(chat).toContain('chatMediaCacheIdentityGroup(identity)');
    const priv = read('src/lib/privatePhotoCache.ts');
    expect(priv).toContain('verified.get(key) === remembered');
    expect(priv).toContain('prunedIdentities.add(parsed.identity)');
  });
});

describe('audit round 8 emoji and account key', () => {
  it('precomputes emoji category rows once', () => {
    const picker = read('client/EmojiReactionPicker.tsx');
    expect(picker).toContain('getCategorySection');
    expect(picker).toContain('if (categorySection) return categorySection');
    expect(picker).not.toContain('EMOJI_DATA.filter');
  });

  it('hashes the room account key once per token', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain('accountKeyCache?.token === token');
    expect(roomChat).toContain('accountKeyCache = null');
  });
});
