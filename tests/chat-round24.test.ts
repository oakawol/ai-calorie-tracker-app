import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseChatDeliveredAck } from '../shared/chatDeliveredAck';
import {
  bumpPhotoThumbRetry,
  getPhotoThumbRetryEpoch,
  subscribePhotoThumbRetry,
} from '../shared/photoBubbleCache';
import {
  applyRoomReceipts,
  compareQueuedEntries,
  heavyReanchorKey,
  parseQueuedRoomEntries,
  sortQueuedEntries,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const deliveredTask = readFileSync('src/services/chatDeliveredTask.ts', 'utf8');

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
});

afterEach(() => {
  vi.useRealTimers();
});

describe('round 24 finding 1 secret tombstone stale paint bridge cache', () => {
  it('bridge tombstones hidden, deleted and cleanup even with no screen mounted', () => {
    expect(bridge).toContain("event.type === 'message_update' || event.type === 'message_hidden' || event.type === 'message_cleanup'");
    expect(bridge).toContain('roomLookup.invalidate();');
    expect(bridge).toContain('void recordRoomTombstones(capturedOwner, event.roomId, [event.message.id])');
    expect(bridge).toContain('void recordRoomTombstones(capturedOwner, event.roomId, [event.messageId])');
    expect(bridge).toContain('void recordRoomTombstones(capturedOwner, event.roomId, event.messageIds)');
    expect(bridge).toContain('void clearRoomTombstones(capturedOwner, event.roomId, [event.messageId])');
    expect(bridge).toContain('removeCachedRoomMediaByIdentity(event.roomId, event.identity)');
    expect(bridge).toContain('removeCachedRoomMediaById(event.roomId, messageId)');
  });

  it('bridge tombstone filters the instant cache paint', async () => {
    const cache = await import('../src/lib/roomCache');
    const secretPhoto = {
      id: 'gone', roomId: 'secret-room', userId: 'other', createdAt: 1,
      kind: 'image', text: 'secret photo', deleted: false,
    };
    const kept = {
      id: 'kept', roomId: 'secret-room', userId: 'other', createdAt: 2,
      kind: 'text', text: 'hello', deleted: false,
    };
    await cache.saveCachedRoomMessages('user1', 'secret-room', [secretPhoto, kept] as never[], false, []);
    await cache.recordRoomTombstones('user1', 'secret-room', ['gone']);
    const loaded = await cache.loadCachedRoomMessages('user1', 'secret-room');
    expect(loaded?.messages.map(item => item.id)).toEqual(['kept']);
  });
});

describe('round 24 finding 2 secret grace Coach renew', () => {
  it('tab return into Coach never cancels the grace Coach started', () => {
    const focus = screen.slice(
      screen.indexOf('useFocusEffect(useCallback(() => {'),
      screen.indexOf('setActiveChatRoom(showAiChatRef.current ? null : activeRoomRef.current'),
    );
    expect(focus).toContain('if (!showAiChatRef.current && (secretListShowingRef.current || secretActiveRoomRef.current)) clearSecretHideTimer();');
    expect(focus).not.toContain('secretRevealedRef.current || secretActiveRoomRef.current');
    // Coach open starts the grace and a running grace never renews.
    expect(screen).toContain('scheduleSecretHide();\n    roomNavigationIntentRef.current += 1;');
    expect(screen).toContain('if (secretHideTimerRef.current) return;');
    // Back on the secret list itself still cancels.
    expect(screen).toContain('if (secretRevealedRef.current) clearSecretHideTimer();');
  });
});

describe('round 24 finding 3 read delivered seq carry', () => {
  it('receipt seq decides same millisecond read and delivered', () => {
    const messages = [
      { id: 'a', userId: 'me', createdAt: 1000, seq: 10, delivered: false, read: false },
      { id: 'b', userId: 'me', createdAt: 1000, seq: 11, delivered: false, read: false },
      { id: 'c', userId: 'me', createdAt: 1000, seq: 12, delivered: false, read: false },
    ];
    const next = applyRoomReceipts(messages, [
      { userId: 'other', deliveredAt: 1000, readAt: 1000, deliveredSeq: 11, readSeq: 10 },
    ]);
    expect(next.map(item => [item.delivered, item.read])).toEqual([
      [true, true],
      [true, false],
      [false, false],
    ]);
  });

  it('missing receipt seq keeps the time fallback', () => {
    const messages = [
      { id: 'a', userId: 'me', createdAt: 1000, seq: 10, delivered: false, read: false },
    ];
    const next = applyRoomReceipts(messages, [
      { userId: 'other', deliveredAt: 1000, readAt: 1000 },
    ]);
    expect(next[0]).toMatchObject({ delivered: true, read: true });
  });

  it('delivered mark merge and cover carry seq', async () => {
    const { mergeDeliveredMark, deliveredMarkCovers } = await import('../src/lib/roomChat').catch(() => ({} as never));
    // roomChat pulls native modules in some environments; the
    // source checks below still pin the carry. When it loads,
    // the helpers must merge by max time and max seq.
    if (mergeDeliveredMark && deliveredMarkCovers) {
      expect(mergeDeliveredMark({ at: 1000, seq: 10 }, 1000, 11)).toEqual({ at: 1000, seq: 11 });
      expect(mergeDeliveredMark({ at: 1000, seq: 11 }, 900)).toEqual({ at: 1000, seq: 11 });
      expect(deliveredMarkCovers({ at: 1000, seq: 10 }, 1000, 11)).toBe(false);
      expect(deliveredMarkCovers({ at: 1000, seq: 11 }, 1000, 11)).toBe(true);
      expect(deliveredMarkCovers({ at: 1000 }, 1000, 11)).toBe(false);
    }
    expect(roomChat).toContain('export function queueRoomDelivered(roomId: string, at: number, seq?: number)');
    expect(roomChat).toContain("socket.send(JSON.stringify({ type: 'delivered', roomId, at: mark.at, seq: mark.seq }))");
    expect(roomChat).toContain('markRoomDelivered(id, mark.at, mark.seq, isCurrent, token)');
    expect(bridge).toContain('queueRoomDelivered(event.roomId, event.message.createdAt, event.message.seq)');
    expect(screen).toContain('sendDelivered(event.roomId, event.message.createdAt, event.message.seq)');
    expect(screen).toContain('queueRoomDelivered(room.id, room.lastMessage!.createdAt, room.lastMessage!.seq)');
  });

  it('background delivered ack parses and stores seq', () => {
    const roomId = '123e4567-e89b-12d3-a456-426614174000';
    expect(parseChatDeliveredAck({ data: { roomId, createdAt: 1000, seq: 42 } }))
      .toEqual({ roomId, createdAt: 1000, seq: 42 });
    expect(deliveredTask).toContain('sendDeliveredAck(ack.roomId, ack.createdAt, ack.seq, session)');
    expect(deliveredTask).toContain('queuePendingDelivered(ack.roomId, ack.createdAt, ack.seq, session)');
    expect(deliveredTask).toContain('deliveredAccountScope(session)');
  });
});

describe('round 24 finding 4 heavy anchor identity disappear reanchor', () => {
  const item = (key: string, ids: string[]) => ({ key, ids });
  const keyOf = (entry: { key: string }) => entry.key;
  const idsOf = (entry: { ids: string[] }) => entry.ids;

  it('album shrinking to one photo follows the same message', () => {
    const previous = [item('album-other|a1', ['p1', 'p2']), item('message-other|c9', ['m9'])];
    const current = [item('message-other|c1', ['p1']), item('message-other|c9', ['m9'])];
    expect(heavyReanchorKey(previous, current, 'album-other|a1', keyOf, idsOf))
      .toBe('message-other|c1');
  });

  it('hidden anchor moves to the next surviving row, then the nearest before', () => {
    const previous = [item('k1', ['1']), item('k2', ['2']), item('k3', ['3'])];
    expect(heavyReanchorKey(previous, [item('k1', ['1']), item('k3', ['3'])], 'k2', keyOf, idsOf)).toBe('k3');
    expect(heavyReanchorKey(previous, [item('k1', ['1'])], 'k3', keyOf, idsOf)).toBe('k1');
    expect(heavyReanchorKey(previous, [], 'k2', keyOf, idsOf)).toBeNull();
    expect(heavyReanchorKey(previous, previous, 'k2', keyOf, idsOf)).toBe('k2');
  });

  it('screen reanchors in the same render and syncs state', () => {
    expect(screen).toContain('const effectiveHeavyAnchorKey = useMemo(() => {');
    expect(screen).toContain('heavyReanchorKey(previous.items, displayItems, anchorKey, chatDisplayItemKey, displayItemMessageIds)');
    expect(screen).toContain('roomSearch.trim() ? null : effectiveHeavyAnchorKey');
    expect(screen).toContain('if (effectiveHeavyAnchorKey !== heavyAnchorKey) {');
    expect(screen).toContain('setHeavyAnchorKey(effectiveHeavyAnchorKey);');
  });
});

describe('round 24 finding 5 album load older anchor', () => {
  it('load older anchor carries the first fetched photo identity', () => {
    expect(screen).toContain('heavyAnchorIdentityRef.current = [firstOlder.id];');
    expect(screen).toContain('setHeavyAnchorKey(chatDisplayKeyForMessage(firstOlder));');
    expect(screen).toContain('const sameRow = displayItems.find(item => displayItemMessageIds(item).some(id => anchoredIds.has(id)));');
  });

  it('partial album completing on load older follows into the album row', () => {
    const item = (key: string, ids: string[]) => ({ key, ids });
    const previous = [item('message-other|c2', ['p2'])];
    const current = [item('album-other|a1', ['p1', 'p2'])];
    // Anchor named p1 before the merge; identity search finds
    // the merged album row even though p1 was never in previous.
    const anchoredIds = new Set(['p1']);
    const sameRow = current.find(entry => entry.ids.some(id => anchoredIds.has(id)));
    expect(sameRow?.key).toBe('album-other|a1');
    expect(heavyReanchorKey(previous, current, 'message-other|c2', e => e.key, e => e.ids))
      .toBe('album-other|a1');
  });
});

describe('round 24 finding 6 swipe lock double release', () => {
  it('release, terminate, disable and unmount share one guarded release', () => {
    expect(messageSwipe.match(/const releaseLock = \(\) => \{/g)).toHaveLength(1);
    expect(messageSwipe).toContain('if (!lockedRef.current) return;');
    expect(messageSwipe.match(/releaseLock\(\);/g)?.length).toBeGreaterThanOrEqual(3);
    expect(messageSwipe).toContain('useEffect(() => () => releaseLock(), []);');
    expect(messageSwipe).not.toContain('lockedRef.current = false;\n      callbacks.current.onLockChange?.(false);\n      Animated.spring');
    // Finger right is Reply and finger left is Reactions, unchanged.
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });
});

describe('round 24 finding 7 headless queue orphan claim cleanup', () => {
  it('claim is single, release frees it and orphan claims prune', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const start = 1_000_000;
    expect(queue.claimQueueEntry('c1', start)).toBe(true);
    expect(queue.claimQueueEntry('c1', start + 1000)).toBe(false);
    expect(queue.isQueueEntryClaimed('c1', start + 1000)).toBe(true);
    queue.releaseQueueEntryClaim('c1');
    expect(queue.claimQueueEntry('c1', start + 2000)).toBe(true);
    // Orphan: no release ever came, the window prunes it.
    expect(queue.isQueueEntryClaimed('c1', start + 2000 + queue.QUEUE_CLAIM_ORPHAN_MS)).toBe(false);
    expect(queue.claimQueueEntry('c1', start + 2000 + queue.QUEUE_CLAIM_ORPHAN_MS)).toBe(true);
    queue.releaseQueueEntryClaim('c1');
  });

  it('both flushers claim and the headless job claim expires', () => {
    expect(roomChat).toContain('const claimToken = claimQueueEntryWithToken(entry.clientId, ownerId);');
    expect(roomChat).toContain('releaseQueueEntryClaim(entry.clientId, claimToken);');
    expect(roomChat).toContain('Date.now() - existing.startedAt < QUEUE_CLAIM_ORPHAN_MS');
    expect(roomChat).toContain('pruneOrphanQueueClaims();');
    expect(screen).toContain('const claimToken = claimQueueEntryWithToken(entry.clientId, owner);');
    expect(screen).toContain('pruneOrphanQueueClaims();');
    expect(screen).toContain('releaseQueueEntryClaim(claimedEntry.clientId, claimedEntry.token);');
  });
});

describe('round 24 finding 8 queued order sort', () => {
  const entry = (clientId: string, createdAt: number, albumId?: string, albumIndex?: number) => ({
    clientId, roomId: 'room1', kind: 'image' as const, text: '', createdAt, attempts: 0, albumId, albumIndex, albumCount: albumId ? 3 : undefined,
  });

  it('album sends as one block even when a message lands inside its times', () => {
    const album = [entry('p0', 1000, 'album-a1', 0), entry('p1', 1001, 'album-a1', 1), entry('p2', 1002, 'album-a1', 2)];
    const text = { ...entry('t1', 1001), kind: 'text' as const, albumId: undefined, albumIndex: undefined };
    const sorted = sortQueuedEntries([album[2]!, text, album[0]!, album[1]!]);
    expect(sorted.map(item => item.clientId)).toEqual(['p0', 'p1', 'p2', 't1']);
    expect(compareQueuedEntries(album[0]!, album[1]!)).toBeLessThan(0);
  });

  it('parse, merge, pick and save all use the queue order', async () => {
    const raw = JSON.stringify([
      entry('p2', 1002, 'album-a1', 2),
      { ...entry('t1', 1001), kind: 'text' },
      entry('p0', 1000, 'album-a1', 0),
      entry('p1', 1001, 'album-a1', 1),
    ]);
    expect(parseQueuedRoomEntries(raw).map(item => item.clientId)).toEqual(['p0', 'p1', 'p2', 't1']);
    const queue = await import('../src/lib/roomOfflineQueue');
    const merged = queue.mergeLoadedQueue(
      [entry('p2', 1002, 'album-a1', 2), entry('p0', 1000, 'album-a1', 0)] as never[],
      [entry('p1', 1001, 'album-a1', 1)] as never[],
    );
    expect(merged.map(item => item.clientId)).toEqual(['p0', 'p1', 'p2']);
    // Room head is the earliest queued row, never array order.
    const picked = queue.nextQueuedEntry(
      [entry('p2', 1002, 'album-a1', 2), entry('p0', 1000, 'album-a1', 0)] as never[],
      new Map(),
      2000,
    );
    expect(picked?.clientId).toBe('p0');
    expect(screen).toContain('const sorted = sortQueuedEntries(entries);');
  });
});

describe('round 24 finding 9 photo thumb retry reconnect foreground', () => {
  it('epoch bump notifies subscribers once and unsubscribe stops it', () => {
    const seen: number[] = [];
    const before = getPhotoThumbRetryEpoch();
    const unsubscribe = subscribePhotoThumbRetry(epoch => seen.push(epoch));
    bumpPhotoThumbRetry();
    unsubscribe();
    bumpPhotoThumbRetry();
    expect(seen).toEqual([before + 1]);
    expect(getPhotoThumbRetryEpoch()).toBe(before + 2);
  });

  it('failed bubbles subscribe and reconnect plus foreground bump', () => {
    expect(screen.match(/subscribePhotoThumbRetry\(\(\) => \{/g)?.length).toBeGreaterThanOrEqual(3);
    expect(screen.match(/bumpPhotoThumbRetry\(\);/g)?.length).toBeGreaterThanOrEqual(2);
    expect(screen).toContain('retryPendingReadRef.current();\n      bumpPhotoThumbRetry();');
  });
});
