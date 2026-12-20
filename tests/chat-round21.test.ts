import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPendingReadBatch, type PendingReadMark } from '../shared/pendingRead';
import {
  cachedPhotoBubbleSize,
  cachedPhotoBubbleUri,
  clearPhotoBubbleCache,
  peekPhotoBubbleSize,
  peekPhotoBubbleUri,
  photoBubbleIdentity,
  rememberPhotoBubbleSize,
  rememberPhotoBubbleUri,
} from '../shared/photoBubbleCache';
import {
  albumGridLayout,
  refreshAlbumCountsAfterRemoval,
  refreshAlbumCountsAfterRestore,
} from '../shared/roomChatLogic';

vi.mock('expo-file-system', () => {
  class Directory {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = parts
        .map(part => (typeof part === 'string' ? part : (part as { path: string }).path))
        .join('/');
    }
    get uri() { return `file://${this.path}`; }
    get exists() { return false; }
    list() { return []; }
    delete() { return undefined; }
  }
  class File {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = parts
        .map(part => (typeof part === 'string' ? part : (part as { path: string }).path))
        .join('/');
    }
    get uri() { return `file://${this.path}`; }
    get exists() { return false; }
  }
  return { Directory, File, Paths: { document: '/docs', cache: '/cache' } };
});

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const chatMediaCache = readFileSync('src/lib/chatMediaCache.ts', 'utf8');
const settings = readFileSync('client/screens/SettingsScreen.tsx', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('round 21 finding 1 pending read rollback floor forward only', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function harness() {
    const sends: ReturnType<typeof deferred<void>>[] = [];
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: () => {
        const next = deferred<void>();
        sends.push(next);
        return next.promise;
      },
      onRollback: mark => { rollbacks.push(mark); },
    });
    return { batch, sends, rollbacks };
  }

  it('external floor queued behind a failing send is never overwritten back', async () => {
    const { batch, sends, rollbacks } = harness();
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    // Another device confirmed read up to 6000, ahead of the sent
    // mark. The next queued mark carries that as its prev point.
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 6000, prevReadSeq: 6 });
    expect(batch.peek()?.prevReadAt).toBe(6000);
    sends[0]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toHaveLength(0);
    expect(batch.peek()?.prevReadAt).toBe(6000);
    batch.flush();
    sends[1]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toEqual([
      expect.objectContaining({ at: 9000, seq: 9, prevReadAt: 6000, prevReadSeq: 6 }),
    ]);
  });

  it('external floor holds in both failure orders with both sends out', async () => {
    for (const order of [[0, 1], [1, 0]] as const) {
      const { batch, sends, rollbacks } = harness();
      batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
      batch.flush();
      batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 6000, prevReadSeq: 6 });
      batch.flush();
      for (const index of order) {
        sends[index]!.reject(new Error('offline'));
        await tick();
      }
      expect(rollbacks).toEqual([
        expect.objectContaining({ at: 9000, prevReadAt: 6000, prevReadSeq: 6 }),
      ]);
    }
  });

  it('optimistic prev never raises the floor in either failure order', async () => {
    for (const order of [[0, 1], [1, 0]] as const) {
      const { batch, sends, rollbacks } = harness();
      batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
      batch.flush();
      // Prev 5000 is the optimistic point of the first send. If
      // both fail it was never confirmed, floor stays 1000.
      batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
      batch.flush();
      for (const index of order) {
        sends[index]!.reject(new Error('offline'));
        await tick();
      }
      expect(rollbacks).toEqual([
        expect.objectContaining({ at: 9000, prevReadAt: 1000, prevReadSeq: 1 }),
      ]);
    }
  });

  it('newer failure then older success rolls back to the success point', async () => {
    const { batch, sends, rollbacks } = harness();
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    batch.flush();
    sends[1]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toHaveLength(0);
    sends[0]!.resolve(undefined);
    await tick();
    expect(rollbacks).toEqual([
      expect.objectContaining({ at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 }),
    ]);
  });

  it('older success then newer failure rolls back to the same point', async () => {
    const { batch, sends, rollbacks } = harness();
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
    batch.flush();
    sends[0]!.resolve(undefined);
    await tick();
    sends[1]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks).toEqual([
      expect.objectContaining({ at: 9000, prevReadAt: 5000, prevReadSeq: 5 }),
    ]);
  });

  it('three sends settle on the highest confirmed floor in mixed orders', async () => {
    // Marks 5000, 9000, 12000. Middle succeeds, newest fails,
    // oldest fails. Floor is the middle success in every order.
    const orders = [
      [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
    ] as const;
    for (const order of orders) {
      const { batch, sends, rollbacks } = harness();
      batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
      batch.flush();
      batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 5000, prevReadSeq: 5 });
      batch.flush();
      batch.queue({ roomId: 'room', at: 12000, seq: 12, prevReadAt: 9000, prevReadSeq: 9 });
      batch.flush();
      for (const index of order) {
        if (index === 1) sends[index]!.resolve(undefined);
        else sends[index]!.reject(new Error('offline'));
        await tick();
      }
      expect(rollbacks).toEqual([
        expect.objectContaining({ at: 12000, prevReadAt: 9000, prevReadSeq: 9 }),
      ]);
    }
  });

  it('retry after an external floor failure keeps the same floor', async () => {
    const { batch, sends, rollbacks } = harness();
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 6000, prevReadSeq: 6 });
    batch.flush();
    sends[0]!.reject(new Error('offline'));
    sends[1]!.reject(new Error('offline'));
    await tick();
    // Retry queues with the failed point as prev, as the screen
    // does before the rollback lands. Floor stays 6000.
    batch.queue({ roomId: 'room', at: 12000, seq: 12, prevReadAt: 9000, prevReadSeq: 9 });
    expect(batch.peek()?.prevReadAt).toBe(6000);
    batch.flush();
    sends[2]!.reject(new Error('offline'));
    await tick();
    expect(rollbacks.map(mark => [mark.at, mark.prevReadAt])).toEqual([
      [9000, 6000],
      [12000, 6000],
    ]);
  });
});

describe('round 21 finding 2 oriented fallback does not poison the cache', () => {
  it('both bubbles show the raw local file without remembering it', () => {
    for (const [from, to] of [
      ['function ImageBubble', 'function ImageBubbleWithCaption'],
      ['function AlbumTile', 'function AlbumBubble'],
    ] as const) {
      const slice = screen.slice(screen.indexOf(from), screen.indexOf(to));
      expect(slice).toContain('const show = (value: string | null, remember = true)');
      expect(slice).toContain('if (value && remember) rememberPhotoBubbleUri(roomId, identity, value);');
      expect(slice).toContain('oriented && oriented !== message.localUri');
      expect(slice).toContain('.then(value => show(value, value !== message.localUri))');
      expect(slice).toContain('.catch(() => show(message.localUri ?? null, false));');
      expect(slice).not.toContain('.catch(() => show(message.localUri ?? null));');
    }
    // First paint never uses a poisoned raw local entry either.
    const initial = screen.slice(
      screen.indexOf('function initialPhotoBubbleUri'),
      screen.indexOf('function ImageBubble'),
    );
    expect(initial).toContain('oriented && oriented !== message.localUri ? oriented : null');
  });
});

describe('round 21 finding 3 album grid height stable from album total', () => {
  it('layout count caps at five, four in safe mode, overlay past layout', () => {
    expect(albumGridLayout(1)).toEqual({ layoutCount: 1, extra: 0, height: 240 });
    expect(albumGridLayout(2)).toEqual({ layoutCount: 2, extra: 0, height: 190 });
    expect(albumGridLayout(3)).toEqual({ layoutCount: 3, extra: 0, height: 210 });
    expect(albumGridLayout(4)).toEqual({ layoutCount: 4, extra: 0, height: 250 });
    expect(albumGridLayout(5)).toEqual({ layoutCount: 5, extra: 0, height: 280 });
    expect(albumGridLayout(9)).toEqual({ layoutCount: 5, extra: 4, height: 280 });
    expect(albumGridLayout(9, true)).toEqual({ layoutCount: 4, extra: 5, height: 250 });
    expect(albumGridLayout(30, true)).toEqual({ layoutCount: 4, extra: 26, height: 250 });
  });

  it('bubble reserves layout height with blank slots and layout overlay', () => {
    const album = screen.slice(
      screen.indexOf('function AlbumBubble'),
      screen.indexOf('function VideoBubble'),
    );
    expect(album).toContain('const { layoutCount, extra, height } = albumGridLayout(albumTotal, safeMode);');
    expect(album).toContain('const shown = sorted.slice(0, layoutCount);');
    expect(album).toContain('index === layoutCount - 1 && extra > 0');
    expect(album).not.toContain('albumTotal - shown.length');
    expect(album).not.toContain('shown.length ===');
    // Blank reserved area only, no placeholder design.
    expect(album).toContain("key={`reserved-${index}`}");
    const reserved = album.slice(album.indexOf('if (!message)'), album.indexOf('return (', album.indexOf('if (!message)')));
    expect(reserved).not.toContain('ActivityIndicator');
    expect(reserved).not.toContain('Text');
  });

  it('deleted photo refreshes siblings to the actual remaining count', () => {
    const album = [0, 1, 2, 3, 4, 5].map(index => ({
      id: `p${index}`, albumId: 'album-a', albumCount: 9, deleted: false,
    }));
    // Partly loaded album of nine, one loaded photo deleted.
    const next = refreshAlbumCountsAfterRemoval(album, ['p2']);
    expect(next.filter(item => item.id !== 'p2').every(item => item.albumCount === 8)).toBe(true);
    expect(albumGridLayout(8)).toEqual({ layoutCount: 5, extra: 3, height: 280 });
    // Two deleted at once, cleanup style.
    const cleaned = refreshAlbumCountsAfterRemoval(album, new Set(['p0', 'p1']));
    expect(cleaned[2]?.albumCount).toBe(7);
    // Count never drops below the siblings still loaded.
    const small = [0, 1, 2].map(index => ({
      id: `s${index}`, albumId: 'album-b', albumCount: 3, deleted: false,
    }));
    expect(refreshAlbumCountsAfterRemoval(small, ['s0'])[1]?.albumCount).toBe(2);
    // Unknown removed id and other albums are untouched, same ref.
    expect(refreshAlbumCountsAfterRemoval(album, ['missing'])).toBe(album);
    const mixed = [...album, { id: 'x', albumId: 'album-c', albumCount: 4, deleted: false }];
    expect(refreshAlbumCountsAfterRemoval(mixed, ['p0']).at(-1)?.albumCount).toBe(4);
    // Undo restore takes the server actual count back, forward only.
    const restored = refreshAlbumCountsAfterRestore(next, {
      id: 'p2', albumId: 'album-a', albumCount: 9,
    });
    expect(restored.filter(item => item.id !== 'p2').every(item => item.albumCount === 9)).toBe(true);
  });

  it('every delete path refreshes the album count', () => {
    expect(screen.match(/refreshAlbumCountsAfterRemoval\(/g)?.length).toBeGreaterThanOrEqual(5);
    expect(screen).toContain('refreshAlbumCountsAfterRemoval(current, [event.message.id])');
    expect(screen).toContain('refreshAlbumCountsAfterRemoval(current, [event.messageId])');
    expect(screen).toContain('refreshAlbumCountsAfterRemoval(current, gone)');
    expect(screen).toContain('refreshAlbumCountsAfterRemoval(current, [target.id])');
    expect(screen).toContain('refreshAlbumCountsAfterRestore(insertMessageInOrder(current, restored), restored)');
  });
});

describe('round 21 finding 5 caption width shares the probed size', () => {
  it('caption reads shared state, never the cache during render', () => {
    const caption = screen.slice(
      screen.indexOf('function ImageBubbleWithCaption'),
      screen.indexOf('function AlbumTile'),
    );
    expect(caption).toContain('onSizeKnown={size => setKnown');
    expect(caption).toContain('maxWidth: captionWidth');
    expect(caption).toContain('size: peekPhotoBubbleSize(roomId, identity)');
    expect(caption).not.toContain('cachedPhotoBubbleSize');
    expect(caption).not.toContain('cachedPhotoBubbleUri');
    const image = screen.slice(
      screen.indexOf('function ImageBubble'),
      screen.indexOf('function ImageBubbleWithCaption'),
    );
    expect(image).toContain('onSizeKnownRef.current?.({ width, height });');
    expect(image).toContain('size: peekPhotoBubbleSize(roomId, identity)');
    expect(screen).toContain('<ImageBubbleWithCaption safeMode={heavyChat}');
    expect(screen).not.toContain('cachedPhotoBubbleSize(room.id');
  });

  it('peek reads do not move the cache order', () => {
    clearPhotoBubbleCache();
    rememberPhotoBubbleSize('room', 'a', 100, 50);
    rememberPhotoBubbleUri('room', 'a', 'file:///a.jpg');
    expect(peekPhotoBubbleSize('room', 'a')).toEqual({ width: 100, height: 50 });
    expect(peekPhotoBubbleUri('room', 'a')).toBe('file:///a.jpg');
    // Fill past the bound. If peeks touched the order, entry a
    // would survive eviction ahead of entries remembered after it.
    for (let index = 0; index < 300; index += 1) {
      rememberPhotoBubbleSize('room', `m${index}`, 10, 10);
      rememberPhotoBubbleUri('room', `m${index}`, `file:///${index}.jpg`);
      peekPhotoBubbleSize('room', 'a');
      peekPhotoBubbleUri('room', 'a');
    }
    expect(peekPhotoBubbleSize('room', 'a')).toBeNull();
    expect(peekPhotoBubbleUri('room', 'a')).toBeNull();
    clearPhotoBubbleCache();
  });
});

describe('round 21 finding 6 reply card long press', () => {
  it('reply card opens message options at 350 like the bubble', () => {
    const reply = screen.slice(
      screen.indexOf('accessibilityLabel="Go to original message"'),
      screen.indexOf('accessibilityLabel="Go to original message"') + 700,
    );
    expect(reply).toContain('onPress={() => message.replyTo && openReplyTarget(message.replyTo)}');
    expect(reply).toContain('onLongPress={message.deleted');
    expect(reply).toContain('setActionFor(message); }}');
    expect(reply).toContain('delayLongPress={350}');
  });
});

describe('round 21 chat cache privacy', () => {
  beforeEach(() => { clearPhotoBubbleCache(); });
  afterEach(() => { clearPhotoBubbleCache(); });

  it('two senders with the same client id never share a photo', () => {
    const mine = { id: 'server1', userId: 'user-a', clientMessageId: 'same-id' };
    const theirs = { id: 'server2', userId: 'user-b', clientMessageId: 'same-id' };
    expect(photoBubbleIdentity(mine)).not.toBe(photoBubbleIdentity(theirs));
    rememberPhotoBubbleSize('room', photoBubbleIdentity(mine), 1920, 1200);
    rememberPhotoBubbleUri('room', photoBubbleIdentity(mine), 'file:///mine.jpg');
    rememberPhotoBubbleSize('room', photoBubbleIdentity(theirs), 800, 1600);
    rememberPhotoBubbleUri('room', photoBubbleIdentity(theirs), 'file:///theirs.jpg');
    expect(cachedPhotoBubbleUri('room', photoBubbleIdentity(mine))).toBe('file:///mine.jpg');
    expect(cachedPhotoBubbleUri('room', photoBubbleIdentity(theirs))).toBe('file:///theirs.jpg');
    expect(cachedPhotoBubbleSize('room', photoBubbleIdentity(mine)))
      .toEqual({ width: 1920, height: 1200 });
    expect(cachedPhotoBubbleSize('room', photoBubbleIdentity(theirs)))
      .toEqual({ width: 800, height: 1600 });
  });

  it('local queued photo bridges to the server message of the signed user', () => {
    const local = { id: 'local-client1', userId: 'signed-user', clientMessageId: 'client1' };
    const server = { id: 'server9', userId: 'signed-user', clientMessageId: 'client1' };
    expect(photoBubbleIdentity(local)).toBe(photoBubbleIdentity(server));
    rememberPhotoBubbleUri('room', photoBubbleIdentity(local), 'file:///local.jpg');
    expect(cachedPhotoBubbleUri('room', photoBubbleIdentity(server))).toBe('file:///local.jpg');
    // The queued message carries the signed in user id first.
    expect(screen).toContain('userId: n.user?.id || me || \'me\',');
  });

  it('central clear drops photo bubble and registered thumb fallback', async () => {
    const cache = await import('../src/lib/chatMediaCache');
    let thumbClears = 0;
    cache.registerChatMemoryCacheClear(() => { thumbClears += 1; });
    rememberPhotoBubbleSize('room', 'user-a|client1', 100, 100);
    rememberPhotoBubbleUri('room', 'user-a|client1', 'data:image/jpeg;base64,abc');
    cache.clearChatMediaCache('user-a');
    expect(cachedPhotoBubbleSize('room', 'user-a|client1')).toBeNull();
    expect(cachedPhotoBubbleUri('room', 'user-a|client1')).toBeNull();
    expect(thumbClears).toBe(1);
    // Even with no account id the memory caches clear.
    rememberPhotoBubbleUri('room', 'user-a|client1', 'file:///x.jpg');
    cache.clearChatMediaCache(null);
    expect(cachedPhotoBubbleUri('room', 'user-a|client1')).toBeNull();
    expect(thumbClears).toBe(2);
  });

  it('thumb data uri fallback registers with the central clear', () => {
    expect(roomChat).toContain('registerChatMemoryCacheClear(clearRoomThumbCache);');
    expect(chatMediaCache).toContain('clearPhotoBubbleCache();');
    expect(chatMediaCache).toContain('export function clearChatMemoryCaches()');
    const clear = chatMediaCache.slice(chatMediaCache.indexOf('export function clearChatMediaCache'));
    expect(clear.indexOf('clearChatMemoryCaches();'))
      .toBeLessThan(clear.indexOf('if (!accountId) return;'));
  });

  it('settings sign out delete and switch all route through central clear', () => {
    // Settings clear chat media cache button.
    expect(settings).toContain('clearChatMediaCache(n.user?.id);');
    // Account switch, guest load, delete account, sign out.
    expect(store.match(/clearChatMediaCache\(userRef\.current\.id\)/g)).toHaveLength(2);
    expect(store.match(/clearChatMediaCache\(owner\)/g)).toHaveLength(2);
    const signOut = store.slice(store.indexOf('async signOut()'));
    expect(signOut).toContain('clearChatMediaCache(owner);');
    const deleteAccount = store.slice(store.indexOf('async deleteAccount()'));
    expect(deleteAccount).toContain('clearChatMediaCache(owner);');
    // Room screen account switch keeps its explicit clears too.
    expect(screen).toContain('clearChatMediaCache(previous);');
    expect(screen).toContain('clearRoomThumbCache();');
    expect(screen).toContain('clearPhotoBubbleCache();');
  });
});
