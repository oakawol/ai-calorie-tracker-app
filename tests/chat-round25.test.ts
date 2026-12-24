import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  albumGridLayout,
  latchedHeavyChat,
  shouldFollowAppendedMessage,
} from '../shared/roomChatLogic';
import {
  albumPhotoIsShown,
  messageStartsUnreadDividerGroup,
  shouldCountNewBelow,
  unreadDividerGroup,
} from '../shared/unreadChat';
import { createMessageSwipeTouchGuard } from '../src/lib/messageSwipeAxis';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const offlineQueue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');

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

const entry = (clientId: string, createdAt = 1000, attempts = 0) => ({
  clientId,
  roomId: 'room1',
  kind: 'text' as const,
  text: clientId,
  createdAt,
  attempts,
});

describe('round 25 finding 1 queue stale snapshots serialized merge save', () => {
  it('concurrent stale snapshots merge instead of replacing', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await Promise.all([
      queue.saveRoomQueue('user1', [entry('a1', 1000)] as never[]),
      // Stale snapshot from the other flusher, missing a1.
      queue.saveRoomQueue('user1', [entry('b1', 1001)] as never[]),
    ]);
    const loaded = await queue.loadRoomQueue('user1');
    expect(loaded.map(item => item.clientId)).toEqual(['a1', 'b1']);
  });

  it('a removal and a concurrent addition both survive', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.saveRoomQueue('user1', [entry('a1', 1000)] as never[]);
    await Promise.all([
      queue.removeRoomQueueEntries('user1', ['a1'], 'done'),
      queue.saveRoomQueue('user1', [entry('b1', 1001)] as never[]),
    ]);
    expect((await queue.loadRoomQueue('user1')).map(item => item.clientId)).toEqual(['b1']);
    // A stale snapshot still holding the landed entry cannot
    // write it back.
    await queue.saveRoomQueue('user1', [entry('a1', 1000), entry('b1', 1001)] as never[]);
    expect((await queue.loadRoomQueue('user1')).map(item => item.clientId)).toEqual(['b1']);
  });

  it('attempts only move forward across stale snapshots', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.saveRoomQueue('user1', [entry('p1', 1000, 1)] as never[]);
    await queue.saveRoomQueue('user1', [entry('p1', 1000, 0)] as never[]);
    expect((await queue.loadRoomQueue('user1'))[0]?.attempts).toBe(1);
    expect(queue.mergeQueuedSnapshots(
      [entry('p1', 1000, 2)] as never[],
      [entry('p1', 1000, 0), entry('p2', 1001, 0)] as never[],
    ).map(item => [item.clientId, item.attempts])).toEqual([['p1', 2], ['p2', 0]]);
  });

  it('load joins the serialized chain behind a pending save', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const saving = queue.saveRoomQueue('user1', [entry('a1')] as never[]);
    const loaded = await queue.loadRoomQueue('user1');
    await saving;
    expect(loaded.map(item => item.clientId)).toEqual(['a1']);
    expect(offlineQueue).toContain('function enqueueQueueOperation');
    expect(screen).toContain('The save\n    // merges into storage on a serialized chain');
  });
});

describe('round 25 finding 2 hidden album read socket overlay cover', () => {
  it('album photos past the shown tiles are not seen at the bottom', () => {
    const photo = (albumIndex: number) => ({ albumId: 'album1', albumIndex, albumCount: 9 });
    expect(albumPhotoIsShown(photo(4))).toBe(true);
    expect(albumPhotoIsShown(photo(5))).toBe(false);
    expect(albumPhotoIsShown(photo(3), true)).toBe(true);
    expect(albumPhotoIsShown(photo(4), true)).toBe(false);
    expect(albumPhotoIsShown({ albumCount: 1 })).toBe(true);
    expect(albumPhotoIsShown({})).toBe(true);
  });

  it('covered arrivals at the bottom count as new below', () => {
    const base = {
      atBottom: true,
      appActive: true,
      searchOpen: false,
      own: false,
      deleted: false,
      duplicate: false,
      stale: false,
    };
    expect(shouldCountNewBelow(base)).toBe(false);
    expect(shouldCountNewBelow({ ...base, covered: true })).toBe(true);
    expect(shouldCountNewBelow({ ...base, covered: true, own: true })).toBe(false);
  });

  it('socket and viewable paths gate on cover and hidden album', () => {
    expect(screen).toContain('const chatCovered = openingHidden || !screenFocused || showAiChat || showRoomSearch');
    expect(screen).toContain('|| !!actionFor || !!reactionFor || !!fullImage || !!fullVideo');
    expect(screen).toContain('const arrivalShown = true;');
    expect(screen).toContain('tileShown: arrivalShown,');
    expect(screen).toContain('covered: chatCoveredRef.current,');
    expect(screen).toContain('viewedIdsRef.current.add(event.message.id);');
    expect(screen).toContain('applyViewedChangeRef.current(event.roomId, mergedMessages);');
    expect(screen).not.toContain('queuePendingRead(event.roomId, event.message.createdAt, event.message.seq);');
    expect(screen).toContain('if (AppState.currentState !== \'active\' || chatCoveredRef.current) return;');
    expect(screen).toContain('}, [chatCovered, handleViewableItems]);');
  });
});

describe('round 25 finding 3 new divider grouped row before', () => {
  const anchor = { firstUnreadId: 'p2', firstUnreadAt: 3000, firstUnreadSeq: 3, count: 2 };

  it('album holding the first unread names the whole album row', () => {
    const messages = [
      { id: 'p0', userId: 'other', createdAt: 1000, seq: 1, kind: 'image', albumId: 'a1', albumIndex: 0, albumCount: 3 },
      { id: 'p1', userId: 'other', createdAt: 2000, seq: 2, kind: 'image', albumId: 'a1', albumIndex: 1, albumCount: 3 },
      { id: 'p2', userId: 'other', createdAt: 3000, seq: 3, kind: 'image', albumId: 'a1', albumIndex: 2, albumCount: 3 },
    ];
    const group = unreadDividerGroup(messages, 'me', anchor);
    expect(group).toEqual({ kind: 'album', identity: 'other|a1' });
    // The divider triggers on the first loaded album photo,
    // before the grouped row, not on the first unread photo.
    expect(messageStartsUnreadDividerGroup(messages[0]!, group)).toBe(true);
    expect(messageStartsUnreadDividerGroup(
      { ...messages[0]!, userId: 'someone-else' },
      group,
    )).toBe(false);
  });

  it('system stack holding the first unread names the stack start', () => {
    const messages = [
      { id: 's0', userId: 'system', createdAt: 1000, seq: 1, kind: 'system' },
      { id: 's1', userId: 'system', createdAt: 2000, seq: 2, kind: 'system' },
      { id: 's2', userId: 'system', createdAt: 3000, seq: 3, kind: 'system' },
    ];
    const group = unreadDividerGroup(messages, 'me', {
      firstUnreadId: 's2', firstUnreadAt: 3000, firstUnreadSeq: 3, count: 1,
    });
    expect(group).toEqual({ kind: 'stack', startId: 's0' });
    expect(messageStartsUnreadDividerGroup(messages[0]!, group)).toBe(true);
    expect(messageStartsUnreadDividerGroup(messages[2]!, group)).toBe(false);
  });

  it('plain first unread needs no group and both builders use it', () => {
    const messages = [
      { id: 't1', userId: 'other', createdAt: 3000, seq: 3, kind: 'text' },
    ];
    expect(unreadDividerGroup(messages, 'me', anchor)).toBeNull();
    expect(screen.match(/unreadDividerGroup\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(screen.match(/messageStartsUnreadDividerGroup\(/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('round 25 finding 4 stale heavy anchor search nonheavy', () => {
  it('search rows never replace the pre search anchor snapshot', () => {
    expect(screen).toContain('if (roomSearch.trim()) return;');
    expect(screen).toContain('previousDisplayItemsRef.current = { roomId: activeRoomId, items: displayItems };');
    expect(screen).toContain('heavyAnchorIdentityRef.current = anchoredRow ? displayItemMessageIds(anchoredRow) : [];');
    expect(screen).toContain('roomSearch.trim() ? null : effectiveHeavyAnchorKey');
  });
});

describe('round 25 finding 5 heavy threshold album height latch', () => {
  it('heavy latches for the open room and resets on room change', () => {
    let latch = latchedHeavyChat({ roomId: null, heavy: false }, 'room1', false);
    expect(latch).toEqual({ roomId: 'room1', heavy: false });
    latch = latchedHeavyChat(latch, 'room1', true);
    expect(latch.heavy).toBe(true);
    // Deletions drop the room under the threshold: still heavy.
    latch = latchedHeavyChat(latch, 'room1', false);
    expect(latch.heavy).toBe(true);
    expect(latchedHeavyChat(latch, 'room2', false)).toEqual({ roomId: 'room2', heavy: false });
    expect(latchedHeavyChat(latch, null, true)).toEqual({ roomId: null, heavy: false });
  });

  it('album height and shown count stay on the latched grid', () => {
    expect(albumGridLayout(9, true)).toEqual({ layoutCount: 4, extra: 5, height: 250 });
    expect(albumGridLayout(9, false)).toEqual({ layoutCount: 5, extra: 4, height: 280 });
    expect(screen).toContain('const latch = latchedHeavyChat(heavyLatchRef.current, activeRoomId, computed);');
    expect(screen).toContain('heavyChatRef.current = heavyChat;');
    expect(screen).toContain('const heavy = heavyChatRef.current;');
    expect(screen).toContain('shownAlbum = mediaBatchIdentity(item.message) ? [...item.messages].sort(compareMediaBatchOrder).slice(0, 4) : shownAlbumMessages(item.messages, heavy);');
  });
});

describe('round 25 finding 6 own queued confirmation yank bottom', () => {
  const queued = { id: 'local-c1', userId: 'me', clientMessageId: 'c1', queued: true };
  const confirmed = { id: 'server1', userId: 'me', clientMessageId: 'c1', queued: false };
  const other = { id: 'other1', userId: 'other' };

  it('confirmation in place never follows from scrolled up', () => {
    expect(shouldFollowAppendedMessage([other, queued], [other, confirmed], 'me', false)).toBe(false);
    expect(shouldFollowAppendedMessage([other, queued], [other, confirmed], 'me', true)).toBe(false);
  });

  it('confirmation landing last after another arrival does not yank', () => {
    expect(shouldFollowAppendedMessage([queued, other], [other, confirmed], 'me', false)).toBe(false);
    expect(shouldFollowAppendedMessage([queued, other], [other, confirmed], 'me', true)).toBe(true);
  });

  it('a new own send and bottom arrivals still follow', () => {
    expect(shouldFollowAppendedMessage([other], [other, queued], 'me', false)).toBe(true);
    expect(shouldFollowAppendedMessage([queued], [queued, other], 'me', false)).toBe(false);
    expect(shouldFollowAppendedMessage([queued], [queued, other], 'me', true)).toBe(true);
    expect(screen).toContain('trulyAtEndRef.current || composerFollowRoomRef.current === activeRoomId, chatDraggingRef.current');
  });
});

describe('round 25 finding 7 swipe disable mid swipe second finger long press', () => {
  it('disable mid swipe cancels until every finger leaves', () => {
    const guard = createMessageSwipeTouchGuard();
    expect(guard.begin(false, 1)).toBe(true);
    guard.setDisabled(true);
    expect(guard.cancelled()).toBe(true);
    guard.setDisabled(false);
    expect(guard.cancelled()).toBe(true);
    guard.end(0);
    expect(guard.cancelled()).toBe(false);
    expect(guard.begin(false, 1)).toBe(true);
  });

  it('a touch that began disabled never revives on enable', () => {
    const guard = createMessageSwipeTouchGuard();
    guard.begin(true, 1);
    guard.setDisabled(false);
    expect(guard.cancelled()).toBe(true);
    guard.end(0);
    expect(guard.cancelled()).toBe(false);
  });

  it('second finger cancels and its lift does not revive the swipe', () => {
    const guard = createMessageSwipeTouchGuard();
    guard.begin(false, 1);
    expect(guard.begin(false, 2)).toBe(false);
    expect(guard.cancelled()).toBe(true);
    guard.end(1);
    expect(guard.cancelled()).toBe(true);
    guard.end(0);
    expect(guard.cancelled()).toBe(false);
  });

  it('component guards release and keeps finger directions', () => {
    expect(messageSwipe).toContain('touchGuardRef.current.setDisabled(disabled);');
    expect(messageSwipe).toContain('gesture.numberActiveTouches <= 1');
    expect(messageSwipe).toContain('onTouchStart={noteTouchStart}');
    expect(screen).toContain('disabled={message.deleted || !!message.queued} guardRef={chatCoveredRef}');
    // Finger right is Reply and finger left is Reactions, unchanged.
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });
});

describe('round 25 finding 8 headless poison 4xx attempts claim owner token', () => {
  it('poison 4xx burns attempts and drops after two', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    expect(queue.queueSendFailure({ attempts: 0 }, 400, 'Bad request'))
      .toEqual({ retryable: false, attempts: 1, drop: false });
    expect(queue.queueSendFailure({ attempts: 1 }, 403, 'Forbidden'))
      .toEqual({ retryable: false, attempts: 2, drop: true });
    expect(queue.queueSendFailure({ attempts: 1 }, 413, 'Too large').drop).toBe(true);
    expect(queue.queueSendFailure({ attempts: 1 }, 404, 'Room not found').drop).toBe(true);
  });

  it('retryable failures never burn an attempt', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    for (const [status, message] of [
      [429, 'Too many requests'],
      [408, 'Timeout'],
      [500, 'Server error'],
      [undefined, 'Sign in again'],
      [undefined, 'Network request failed'],
    ] as const) {
      expect(queue.queueSendFailure({ attempts: 1 }, status, message))
        .toEqual({ retryable: true, attempts: 1, drop: false });
    }
  });

  it('only the claim owner token releases a reclaimed claim', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const start = 2_000_000;
    const first = queue.claimQueueEntryWithToken('c1', 'owner1', start);
    expect(first).toBeTruthy();
    expect(queue.claimQueueEntryWithToken('c1', 'owner2', start + 1000)).toBeNull();
    const second = queue.claimQueueEntryWithToken(
      'c1',
      'owner2',
      start + queue.QUEUE_CLAIM_ORPHAN_MS,
    );
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    // The slow first flusher finally cannot release the new claim.
    expect(queue.releaseQueueEntryClaim('c1', first!)).toBe(false);
    expect(queue.isQueueEntryClaimed('c1', start + queue.QUEUE_CLAIM_ORPHAN_MS)).toBe(true);
    expect(queue.releaseQueueEntryClaim('c1', second!)).toBe(true);
    expect(queue.isQueueEntryClaimed('c1', start + queue.QUEUE_CLAIM_ORPHAN_MS)).toBe(false);
  });

  it('headless flush persists attempts, drops poison and checks owner token', () => {
    const flush = roomChat.slice(roomChat.indexOf('export function flushRoomOfflineQueue'));
    expect(flush).toContain('const failure = queueSendFailure(');
    expect(flush).toContain('await removeRoomQueueEntries(ownerId, [entry.clientId], \'dropped\');');
    expect(flush).toContain('await saveRoomQueue(ownerId, [{ ...entry, attempts: failure.attempts }]);');
    expect(flush).toContain('const claimToken = claimQueueEntryWithToken(entry.clientId, ownerId);');
    expect(flush).toContain('releaseQueueEntryClaim(entry.clientId, claimToken);');
    expect(flush).toContain('const ownerTokenCurrent = async () => (');
    expect(flush.match(/ownerTokenCurrent\(\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(screen).toContain('const claimToken = claimQueueEntryWithToken(entry.clientId, owner);');
    expect(screen).toContain('releaseQueueEntryClaim(claimedEntry.clientId, claimedEntry.token);');
    expect(screen).toContain('markQueueEntryDropped(entry.clientId);');
    expect(screen).toContain('markQueueEntryDone(entry.clientId);');
  });
});

describe('queue read failures never overwrite unknown stored messages', () => {
  it('retries transient reads for save and removal, preserving other entries', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.saveRoomQueue('user1', [entry('old')]);
    hoisted.storage.getItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.saveRoomQueue('user1', [entry('new', 1001)]);
    expect((await queue.loadRoomQueue('user1')).map(m => m.clientId)).toEqual(['old','new']);
    hoisted.storage.getItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.removeRoomQueueEntries('user1', ['new']);
    expect((await queue.loadRoomQueue('user1')).map(m => m.clientId)).toEqual(['old']);
  });
  it('retains a failed batch and retries against actual stored messages', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.saveRoomQueue('user1', [entry('old')]);
    hoisted.storage.setItem.mockClear();
    hoisted.storage.getItem.mockRejectedValueOnce(new Error('Storage unavailable')).mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.saveRoomQueue('user1', [entry('new', 1001)]);
    expect(hoisted.storage.setItem).not.toHaveBeenCalled();
    expect((await queue.loadRoomQueue('user1')).map(m => m.clientId)).toEqual(['old','new']);
    expect(hoisted.storage.setItem).toHaveBeenCalledTimes(1);
  });
  it('retains failed writes across a newer save without reviving cancelled entries', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.saveRoomQueue('user1', [entry('old')]);
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.saveRoomQueue('user1', [entry('new', 1001), entry('cancelled', 1002)]);
    await queue.removeRoomQueueEntries('user1', ['cancelled'], 'cancelled');
    await queue.saveRoomQueue('user1', [entry('next', 1003)]);
    expect((await queue.loadRoomQueue('user1')).map(m => m.clientId)).toEqual(['old','new','next']);
  });
  it('clears failed pending saves only for the deleted account', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.saveRoomQueue('user1', [entry('old')]);
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await queue.saveRoomQueue('user2', [entry('other')]);
    await queue.clearRoomQueueForAccount('user1');
    expect(await queue.loadRoomQueue('user1')).toEqual([]);
    expect((await queue.loadRoomQueue('user2')).map(m => m.clientId)).toEqual(['other']);
  });
});


it('recovered storage durably removes a cancelled row before process restart', async () => {
  let queue = await import('../src/lib/roomOfflineQueue');
  await queue.saveRoomQueue('owner',[entry('cancel-me'),entry('keep',1001)]);
  hoisted.storage.getItem.mockRejectedValueOnce(new Error('storage')).mockRejectedValueOnce(new Error('storage'));
  await queue.removeRoomQueueEntries('owner',['cancel-me'],'cancelled');
  expect((await queue.loadRoomQueue('owner')).map(item=>item.clientId)).toEqual(['keep']);
  vi.resetModules();
  queue = await import('../src/lib/roomOfflineQueue');
  expect((await queue.loadRoomQueue('owner')).map(item=>item.clientId)).toEqual(['keep']);
});
