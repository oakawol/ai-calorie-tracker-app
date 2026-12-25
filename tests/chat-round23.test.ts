import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  albumDisplayReactions,
  resolveAlbumReaction,
} from '../shared/chatReactions';
import { createPendingReadBatch, type PendingReadMark } from '../shared/pendingRead';
import {
  clearPhotoBubbleCache,
  evictPhotoBubbleForMessage,
  peekPhotoBubbleSize,
  peekPhotoBubbleUri,
  photoBubbleIdentity,
  rememberPhotoBubbleSize,
  rememberPhotoBubbleUri,
} from '../shared/photoBubbleCache';
import {
  filterTombstonedMessages,
  mergeMissingMessages,
  mergeRoomTombstones,
  parseRoomTombstones,
  roomCacheKey,
} from '../shared/roomCacheLogic';
import {
  chatDisplayItemKey,
  chatDisplayKeyForMessage,
  heavyWindowSlice,
} from '../shared/roomChatLogic';
import { createSwipeScrollLock } from '../src/lib/messageSwipeAxis';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
    multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
  };
  return { storage };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));

beforeEach(() => {
  vi.resetModules();
  hoisted.storage.map.clear();
  vi.clearAllMocks();
  clearPhotoBubbleCache();
});

afterEach(() => {
  vi.useRealTimers();
  clearPhotoBubbleCache();
});

describe('round 23 finding 1 heavy anchor shared key and cap', () => {
  const items = Array.from({ length: 120 }, (_, index) => ({ key: `k${index}` }));
  const keyOf = (item: { key: string }) => item.key;

  it('anchored window caps at limit plus 25 with rows waiting below', () => {
    const window = heavyWindowSlice(items, 25, 'k10', keyOf);
    expect(window.visible).toHaveLength(50);
    expect(window.visible[0]?.key).toBe('k10');
    expect(window.visible.at(-1)?.key).toBe('k59');
    expect(window.capped).toBe(true);
    expect(window.hiddenBelow).toBe(60);
    expect(window.hidden).toBe(10);
  });

  it('arrivals past the cap never grow the anchored window', () => {
    const arrived = [...items, { key: 'k120' }, { key: 'k121' }];
    const window = heavyWindowSlice(arrived, 25, 'k10', keyOf);
    expect(window.visible).toHaveLength(50);
    expect(window.hiddenBelow).toBe(62);
  });

  it('shared display key names system stacks and deleted album photos', () => {
    expect(chatDisplayKeyForMessage({
      id: 's1', userId: 'me', kind: 'system', clientMessageId: 'c1',
    })).toBe('stack-me|c1');
    expect(chatDisplayKeyForMessage({
      id: 'p1', userId: 'other', kind: 'image', albumId: 'a1', albumCount: 3,
      clientMessageId: 'c2', deleted: true,
    })).toBe('message-other|c2');
    expect(chatDisplayKeyForMessage({
      id: 'p1', userId: 'other', kind: 'image', albumId: 'a1', albumCount: 3,
      clientMessageId: 'c2',
    })).toBe('album-other|a1');
    expect(chatDisplayItemKey({
      kind: 'message',
      message: { id: 'm1', userId: 'me', kind: 'text', clientMessageId: 'c3' },
    })).toBe('message-me|c3');
    expect(chatDisplayItemKey({ kind: 'stack', key: 'stack-me|c1' })).toBe('stack-me|c1');
  });

  it('screen pins, load older and show earlier use the shared key with fallback', () => {
    expect(screen).toContain('setHeavyAnchorKey(anchor.key);');
    expect(screen).toContain('setHeavyAnchorKey(chatDisplayKeyForMessage(firstOlder));');
    expect(screen).not.toContain('`album-${albumIdentity(firstOlder)');
    expect(screen).toContain('if (anchorIndex < 0) {');
    expect(screen).toContain('setHeavyDisplayLimit(current => current + 25);');
    expect(screen).toContain('heavyCappedRef.current = heavyWindow.capped;');
    expect(screen).toContain('atBottomRef.current = !heavyCappedRef.current');
  });

  it('new below pill clears anchor but keeps count until viewed', () => {
    const pill = screen.slice(screen.indexOf('{showBelowPill && ('),screen.indexOf('</FeedbackPressable>',screen.indexOf('{showBelowPill && (')));
    expect(pill).not.toContain('newBelowIdsRef.current.clear();');
    expect(pill).not.toContain('setNewBelowCount(0);');
    expect(screen).not.toContain('if (atBottomRef.current) {\n            newBelowIdsRef.current.clear();');
    expect(screen).toContain('if (viewedIdsRef.current.has(id)) newBelowIdsRef.current.delete(id);');
    expect(pill).toContain('setHeavyAnchorKey(null);');
    expect(pill).toContain('setHeavyDisplayLimit(25);');
  });
});

describe('round 23 finding 2 hidden cleanup photo bubble full evict', () => {
  it('identity evict removes client id and server id forms in full', () => {
    const message = { id: 'srv1', userId: 'other', clientMessageId: 'client1' };
    const clientIdentity = photoBubbleIdentity(message);
    const serverIdentity = 'other|srv1';
    rememberPhotoBubbleUri('room', clientIdentity, 'file:///client.jpg');
    rememberPhotoBubbleSize('room', clientIdentity, 800, 600);
    rememberPhotoBubbleUri('room', serverIdentity, 'file:///server.jpg');
    rememberPhotoBubbleUri('other-room', clientIdentity, 'file:///keep.jpg');
    evictPhotoBubbleForMessage('room', message);
    expect(peekPhotoBubbleUri('room', clientIdentity)).toBeNull();
    expect(peekPhotoBubbleSize('room', clientIdentity)).toBeNull();
    expect(peekPhotoBubbleUri('room', serverIdentity)).toBeNull();
    expect(peekPhotoBubbleUri('other-room', clientIdentity)).toBe('file:///keep.jpg');
  });

  it('hidden and cleanup events carry identity and screen evicts by it', () => {
    expect(server).toContain("type: 'message_hidden', roomId, messageId, hidden");
    expect(server).toContain('identity,');
    expect(server).toContain('identities: (deletedIdentitiesByRoom.get(room.id) || [])');
    expect(roomChat).toContain('export function removeCachedRoomMediaByIdentity(');
    expect(roomChat).toContain('evictPhotoBubbleForMessage(roomId, identity);');
    expect(screen).toContain('const identity = event.identity');
    expect(screen).toContain('const identityById = new Map((event.identities ?? [])');
    expect(screen).toContain('handleDeletedMessage(event.roomId, event.messageId, identity);');
    expect(screen).toContain('handleDeletedMessage(event.roomId, messageId, identityById.get(messageId) ?? loadedById.get(messageId), false);');
  });
});

describe('round 23 finding 3 cached hidden and deleted tombstones', () => {
  it('tombstone helpers parse, merge, remove and filter', () => {
    expect(parseRoomTombstones(['a', 'a', 3, '', 'b'])).toEqual(['a', 'b']);
    expect(parseRoomTombstones('nope')).toEqual([]);
    expect(mergeRoomTombstones(['a', 'b'], ['c', 'a'], ['b'])).toEqual(['a', 'c']);
    const messages = [
      { id: 'a', roomId: 'room', userId: 'other', createdAt: 1 },
      { id: 'b', roomId: 'room', userId: 'other', createdAt: 2 },
    ];
    expect(filterTombstonedMessages(messages, ['a']).map(item => item.id)).toEqual(['b']);
  });

  it('cache read and stale cache write never return a tombstoned row', async () => {
    const cache = await import('../src/lib/roomCache');
    const gone = {
      id: 'gone', roomId: 'room1', userId: 'other', createdAt: 1,
      kind: 'image', text: 'secret photo', deleted: false,
    };
    const kept = {
      id: 'kept', roomId: 'room1', userId: 'other', createdAt: 2,
      kind: 'text', text: 'hello', deleted: false,
    };
    await cache.saveCachedRoomMessages('user1', 'room1', [gone, kept] as never[], false, ['gone']);
    await cache.recordRoomTombstones('user1', 'room1', ['gone']);
    const loaded = await cache.loadCachedRoomMessages('user1', 'room1');
    expect(loaded?.messages.map(item => item.id)).toEqual(['kept']);
    expect(loaded?.pinnedMessageIds).toEqual([]);
    // A stale prefetch writes the old list back. The tombstone
    // filters the write, so the next open stays clean.
    await cache.saveCachedRoomMessages('user1', 'room1', [gone, kept] as never[], false, ['gone']);
    const raw = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'room.room1')) ?? '{}');
    expect(raw.messages.map((item: { id: string }) => item.id)).toEqual(['kept']);
    expect(raw.pinnedMessageIds).toEqual([]);
    // Undo clears the tombstone and the row can cache again.
    await cache.clearRoomTombstones('user1', 'room1', ['gone']);
    await cache.saveCachedRoomMessages('user1', 'room1', [gone, kept] as never[], false, []);
    const restored = await cache.loadCachedRoomMessages('user1', 'room1');
    expect(restored?.messages.map(item => item.id)).toEqual(['gone', 'kept']);
  });

  it('fetched deleted copy replaces the cached alive copy on merge', () => {
    const cached = [{
      id: 'p1', roomId: 'room', userId: 'other', createdAt: 1,
      kind: 'image', text: 'photo', deleted: false,
    }];
    const fetched = [{
      id: 'p1', roomId: 'room', userId: 'other', createdAt: 1,
      kind: 'deleted', text: '', deleted: true,
    }];
    const merged = mergeMissingMessages(cached as never[], fetched as never[]);
    expect(merged).toHaveLength(1);
    expect((merged[0] as unknown as { deleted: boolean }).deleted).toBe(true);
    expect((merged[0] as unknown as { text: string }).text).toBe('');
  });

  it('screen records tombstones on delete paths and clears on restore', () => {
    expect(screen).toContain('void recordRoomTombstones(generationAccountRef.current, roomId, [messageId]);');
    expect(screen).toContain('void clearRoomTombstones(captured.accountId, event.roomId, [event.messageId]);');
    expect(screen).toContain('void clearRoomTombstones(captured.accountId, roomId, [target.id]);');
    expect(screen).toContain('mergeMissingMessages(current, incoming, atFetchStart)');
  });
});

describe('round 23 finding 4 headless queue cancelled parked registry', () => {
  it('shared registry cancels by client and album and parks by client', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    queue.markQueueAlbumCancelled('album-x');
    queue.markQueueClientCancelled('client-y');
    expect(queue.isQueueEntryCancelled({ clientId: 'c1', albumId: 'album-x' })).toBe(true);
    expect(queue.isQueueEntryCancelled({ clientId: 'client-y' })).toBe(true);
    expect(queue.isQueueEntryCancelled({ clientId: 'c2', albumId: 'album-z' })).toBe(false);
    queue.recordQueueEntryFailure('c2', 8, 123456);
    expect(queue.queueEntryRetry('c2')).toEqual({ failures: 8, retryAt: 123456 });
    queue.clearQueueEntryRetry('c2');
    expect(queue.queueEntryRetry('c2')).toBeNull();
  });

  it('queue save and load filter cancelled entries from a stale snapshot', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const entry = (clientId: string, albumId?: string) => ({
      clientId, roomId: 'room1', kind: 'image', text: '', albumId,
      createdAt: 1, attempts: 0,
    });
    await queue.saveRoomQueue('user1', [entry('a1', 'album-x'), entry('b1')] as never[]);
    queue.markQueueAlbumCancelled('album-x');
    // Stale snapshot from the other flusher writes both back.
    await queue.saveRoomQueue('user1', [entry('a1', 'album-x'), entry('b1')] as never[]);
    const loaded = await queue.loadRoomQueue('user1');
    expect(loaded.map(item => item.clientId)).toEqual(['b1']);
  });

  it('headless flush rechecks cancelled and parked state around the send', () => {
    const flush = roomChat.slice(roomChat.indexOf('export function flushRoomOfflineQueue'));
    expect(flush).toContain('queueEntryRetry(entry.clientId)?.retryAt');
    expect(flush).toContain('if (isQueueEntryCancelled(entry)) {');
    expect(flush).toContain('landedId = await sendQueuedEntryHeadless(entry, token);');
    expect(flush).toContain('await deleteRoomMessage(entry.roomId, landedId, token)');
    expect(flush).toContain('recordQueueEntryFailure(entry.clientId, failures, Date.now() + delay);');
    expect(flush).not.toContain('offlineFlushFailures');
    expect(screen).toContain('markQueueAlbumCancelled(albumId);');
    expect(screen).toContain('markQueueClientCancelled(clientId);');
    expect(screen).toContain('recordQueueEntryFailure(entry.clientId, failures, Date.now() + delay);');
    expect(screen).not.toContain('cancelledAlbumIdsRef');
    expect(screen).not.toContain('queueFailureRef');
  });
});

describe('round 23 finding 5 pending read hole and failed retry', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it('hole found while a send is in flight rolls back on success', async () => {
    const rollbacks: PendingReadMark[] = [];
    let resolveSend: () => void = () => undefined;
    const batch = createPendingReadBatch({
      send: () => new Promise<void>(resolve => { resolveSend = resolve; }),
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.clearIfRoom('room');
    expect(rollbacks).toHaveLength(0);
    resolveSend();
    await Promise.resolve();
    await Promise.resolve();
    expect(rollbacks).toEqual([
      expect.objectContaining({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 }),
    ]);
    // Hole blocked marks never retry.
    expect(batch.retryFailed()).toEqual([]);
  });

  it('pending clear with a send in flight rolls back exactly once', async () => {
    const rollbacks: PendingReadMark[] = [];
    let resolveSend: () => void = () => undefined;
    const batch = createPendingReadBatch({
      send: () => new Promise<void>(resolve => { resolveSend = resolve; }),
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 });
    batch.clearIfRoom('room');
    expect(rollbacks).toHaveLength(1);
    expect(rollbacks[0]).toMatchObject({ at: 9000, prevReadAt: 1000 });
    resolveSend();
    await Promise.resolve();
    await Promise.resolve();
    expect(rollbacks).toHaveLength(1);
  });

  it('failed mark retries on demand and confirms', async () => {
    const rollbacks: PendingReadMark[] = [];
    const sends: PendingReadMark[] = [];
    let fail = true;
    const batch = createPendingReadBatch({
      send: mark => {
        sends.push(mark);
        return fail ? Promise.reject(new Error('offline')) : Promise.resolve();
      },
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    await Promise.resolve();
    await Promise.resolve();
    expect(rollbacks).toHaveLength(1);
    fail = false;
    const requeued = batch.retryFailed();
    expect(requeued).toEqual([
      expect.objectContaining({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000 }),
    ]);
    await Promise.resolve();
    await Promise.resolve();
    expect(sends).toHaveLength(2);
    expect(batch.retryFailed()).toEqual([]);
  });

  it('foreground and socket live retry the failed mark', () => {
    expect(screen).toContain('const retryPendingRead = useCallback(() => {');
    expect(screen).toContain('pendingReadBatchRef.current.retryFailed()');
    expect(screen).toContain('retryPendingReadRef.current();');
    const foreground = screen.slice(screen.indexOf("state !== 'active' || chatCoveredRef.current"));
    expect(foreground).toContain('retryPendingReadRef.current();');
  });
});

describe('round 23 finding 6 swipe scroll lock counted reset', () => {
  it('counted lock flips only on first acquire and last release', () => {
    const lock = createSwipeScrollLock();
    expect(lock.acquire()).toBe(true);
    expect(lock.acquire()).toBe(false);
    expect(lock.count()).toBe(2);
    expect(lock.release()).toBe(false);
    expect(lock.count()).toBe(1);
    expect(lock.release()).toBe(true);
    expect(lock.release()).toBe(false);
    expect(lock.count()).toBe(0);
  });

  it('reset drops every held lock at once', () => {
    const lock = createSwipeScrollLock();
    lock.acquire();
    lock.acquire();
    expect(lock.reset()).toBe(true);
    expect(lock.count()).toBe(0);
    expect(lock.release()).toBe(false);
    expect(lock.reset()).toBe(false);
  });

  it('finger right is reply and finger left is reactions, reset on leave', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
    expect(messageSwipe).toContain('if (lockedRef.current) return;');
    expect(screen).toContain('const [swipeScrollLock] = useState(createSwipeScrollLock);');
    expect(screen).toContain('const swipeScrollLockRef = useRef(swipeScrollLock);');
    expect(screen).toContain('onLockChange={handleSwipeLockChange}');
    expect(screen.match(/resetSwipeScrollLock\(\);/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe('round 23 finding 7 album reaction toggle partial my state', () => {
  const partial = [
    {
      id: 'p2', userId: 'other', albumId: 'a', albumCount: 4, albumIndex: 2,
      albumCanonicalId: 'p0', createdAt: 3,
      reactions: [{ userId: 'someone', emoji: '🔥' }],
      albumMyReaction: { userId: 'me', emoji: '❤️', messageId: 'p0' },
    },
    {
      id: 'p3', userId: 'other', albumId: 'a', albumCount: 4, albumIndex: 3,
      albumCanonicalId: 'p0', createdAt: 4,
      reactions: [] as { userId: string; emoji: string }[],
      albumMyReaction: { userId: 'me', emoji: '❤️', messageId: 'p0' },
    },
  ];

  it('chip shows my reaction from the album state on a partial page', () => {
    expect(albumDisplayReactions(partial, 'me')).toEqual([
      { userId: 'someone', emoji: '🔥' },
      { userId: 'me', emoji: '❤️' },
    ]);
  });

  it('same emoji toggles off against the unloaded photo holding mine', () => {
    const resolved = resolveAlbumReaction(partial, partial[0]!, 'me', '❤️', false);
    expect(resolved.mine).toBe(true);
    expect(resolved.targetId).toBe('p0');
    expect(resolved.displayTargetId).toBe('p2');
    expect(resolved.existingEmoji).toBe('❤️');
    expect(resolved.previousReactions).toContainEqual({ userId: 'me', emoji: '❤️' });
  });

  it('different emoji changes mine on the photo holding it', () => {
    const resolved = resolveAlbumReaction(partial, partial[0]!, 'me', '👍', false);
    expect(resolved.mine).toBe(false);
    expect(resolved.targetId).toBe('p0');
    expect(resolved.existingEmoji).toBe('❤️');
  });

  it('another viewer state never counts as mine', () => {
    const theirs = partial.map(item => ({
      ...item,
      albumMyReaction: { userId: 'someone', emoji: '❤️', messageId: 'p0' },
    }));
    const resolved = resolveAlbumReaction(theirs, theirs[0]!, 'me', '❤️', false);
    expect(resolved.mine).toBe(false);
    expect(resolved.existingEmoji).toBeNull();
    expect(albumDisplayReactions(theirs, 'me')).toEqual([
      { userId: 'someone', emoji: '🔥' },
    ]);
  });

  it('server carries my reaction state and screen syncs siblings', () => {
    expect(server).toContain('my_reaction_emoji');
    expect(server).toContain('albumMyReaction: albumState?.myReaction,');
    expect(server).toContain('albumMyReaction: viewerId ? state?.myReaction');
    expect(screen).toContain('albumDisplayReactions(albumMessages, me)');
    expect(screen).toContain('albumMyReaction: optimisticMyReaction');
    expect(screen).toContain("event.message.albumMyReaction?.userId === meRef.current");
  });
});
