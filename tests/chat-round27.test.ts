import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { heavyWindowSlice, sortQueuedEntries } from '../shared/roomChatLogic';
import { arrivalActuallySeen, shouldCountNewBelow } from '../shared/unreadChat';
import { createMessageSwipeTouchGuard } from '../src/lib/messageSwipeAxis';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const offlineQueue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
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
});

const entry = (clientId: string, roomId: string, createdAt: number, extra: object = {}) => ({
  clientId, roomId, kind: 'text' as const, text: '', createdAt, attempts: 0, ...extra,
});

describe('round 27 finding 1 anchor trap hiddenBelow pill advance', () => {
  it('capped anchored window reports rows hidden below', () => {
    const items = Array.from({ length: 80 }, (_, index) => `row-${index}`);
    const window = heavyWindowSlice(items, 25, 'row-10', item => item);
    expect(window.capped).toBe(true);
    expect(window.hiddenBelow).toBe(20);
  });

  it('pill shows for hidden rows even with no new arrivals and tap advances', () => {
    expect(screen).toContain('const hiddenBelowItems = heavyWindow.hiddenBelow;');
    expect(screen).toContain('const showBelowPill = !showRoomSearch && (newBelowCount > 0 || hiddenBelowItems > 0);');
    expect(screen).toContain('{showBelowPill && (');
    expect(screen).toContain('`↓ ${hiddenBelowItems} below`');
    const pill = screen.slice(screen.indexOf('{showBelowPill && ('));
    expect(pill).toContain('setHeavyAnchorKey(null);');
    expect(pill).toContain('scrollToOffset({ offset: Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current), animated: true })');
  });
});

describe('round 27 finding 2 anchor first viewable on scroll', () => {
  it('leaving the bottom anchors without dropping rendered rows', () => {
    const scroll = screen.slice(
      screen.indexOf('if (wasAtBottom && !atBottomRef.current && composerFollowRoomRef.current !== activeRoomId)'),
      screen.indexOf('} else if (!wasAtBottom && atBottomRef.current)'),
    );
    expect(scroll).toContain('heavyBottomExitAnchor(');
    expect(scroll).toContain('displayItemsRef.current');
    expect(scroll).toContain('setHeavyAnchorKey(anchor.key);');
    expect(scroll).not.toContain('firstViewableHeavyAnchor(');
  });
});

describe('round 27 finding 3 secret background normal cleanup only secret surface', () => {
  it('full cleanup gates on the secret surface ref', () => {
    const hide = screen.slice(
      screen.indexOf('const hideSecretReveal = useCallback'),
      screen.indexOf('const expireSecretGrace = useCallback'),
    );
    expect(hide).toContain('if ((wasRevealed || closeSecretRoom) && secretSurfaceRef.current) {');
    expect(screen).toContain('secretSurfaceRef.current = secretActiveRoomRef.current');
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
  });
});

describe('round 27 finding 4 queue cancel inflight failure file settle', () => {
  it('deferred file cleanup settles once', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    queue.deferQueueFileCleanup({
      clientId: 'c1', fileUri: 'file:///room-queue/a.jpg', lensOverlayUri: 'file:///room-queue/l.png',
    } as never);
    expect(queue.takeDeferredQueueFileCleanup('c1'))
      .toEqual(['file:///room-queue/a.jpg', 'file:///room-queue/l.png']);
    expect(queue.takeDeferredQueueFileCleanup('c1')).toEqual([]);
  });

  it('cancel defers claimed files and both flushers settle cancelled failure', () => {
    expect(screen).toContain('if (isQueueEntryClaimed(entry.clientId)) {\n      deferQueueFileCleanup(entry);');
    expect(screen).toContain('removeQueuedEntryFiles(entry);');
    const failure = screen.slice(screen.indexOf('} catch (e) {', screen.indexOf('const flushQueue')));
    expect(failure.indexOf('if (isQueueEntryCancelled(entry))'))
      .toBeLessThan(failure.indexOf('const failure = queueSendFailure'));
    expect(failure).toContain('takeDeferredQueueFileCleanup(entry.clientId)');
    expect(roomChat).toContain('takeDeferredQueueFileCleanup(entry.clientId)');
  });
});

describe('round 27 finding 5 album landed unsend persist retry', () => {
  it('pending unsends persist, dedupe and clear only when done', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.recordPendingMessageUnsends('owner1', [
      { roomId: 'r1', messageId: 'm1' },
      { roomId: 'r1', messageId: 'm1' },
      { roomId: 'r1', messageId: 'm2' },
    ]);
    expect(await queue.loadPendingMessageUnsends('owner1')).toEqual([
      { roomId: 'r1', messageId: 'm1' },
      { roomId: 'r1', messageId: 'm2' },
    ]);
    await queue.clearPendingMessageUnsends('owner1', [{ roomId: 'r1', messageId: 'm1' }]);
    expect(await queue.loadPendingMessageUnsends('owner1'))
      .toEqual([{ roomId: 'r1', messageId: 'm2' }]);
    expect(await queue.loadPendingMessageUnsends('owner2')).toEqual([]);
  });

  it('failed read/write keeps unrelated pending unsends and settled removals', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const a = {roomId:'room',messageId:'a'}, b = {...a,messageId:'b'}, c = {...a,messageId:'c'};
    await queue.recordPendingMessageUnsends('owner1',[a]);
    hoisted.storage.getItem.mockRejectedValueOnce(new Error('storage'));
    await queue.recordPendingMessageUnsends('owner1',[b]);
    expect(await queue.loadPendingMessageUnsends('owner1')).toEqual([a,b]);
    hoisted.storage.getItem.mockRejectedValueOnce(new Error('storage')).mockRejectedValueOnce(new Error('storage'));
    await queue.recordPendingMessageUnsends('owner1',[c]);
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('storage'));
    await queue.clearPendingMessageUnsends('owner1',[b]);
    expect(await queue.loadPendingMessageUnsends('owner1')).toEqual([a,c]);
    expect(JSON.parse(hoisted.storage.map.get('reshape.pendingUnsends.owner1')!)).toEqual([a,c]);
  });

  it('deletion invalidates failed pending unsend changes only for its owner', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const a = {roomId:'room',messageId:'a'}, b = {...a,messageId:'b'};
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('storage'));
    await queue.recordPendingMessageUnsends('owner1',[a]);
    hoisted.storage.setItem.mockRejectedValueOnce(new Error('storage'));
    await queue.recordPendingMessageUnsends('owner2',[b]);
    await queue.clearRoomQueueForAccount('owner1');
    expect(await queue.loadPendingMessageUnsends('owner1')).toEqual([]);
    expect(await queue.loadPendingMessageUnsends('owner2')).toEqual([b]);
  });

  it('landed album unsend records before delete and retries on flush and foreground', () => {
    const unsend = screen.slice(
      screen.indexOf('const unsendLandedAlbum = useCallback'),
      screen.indexOf('const cancelAlbumUpload'),
    );
    expect(unsend).toContain('void unsendMessagesPersisted(');
    expect(unsend).not.toContain('deleteRoomMessage(roomId, id).catch');
    const helper = screen.slice(
      screen.indexOf('const unsendMessagesPersisted = useCallback'),
      screen.indexOf('const retryPendingUnsends = useCallback'),
    );
    expect(helper.indexOf('await recordPendingMessageUnsends(owner, items);'))
      .toBeLessThan(helper.indexOf('await deleteRoomMessage(item.roomId, item.messageId, token);'));
    expect(screen).toContain('void retryPendingUnsends();');
    expect(roomChat).toContain('await loadPendingMessageUnsends(ownerId)');
  });
});

describe('round 27 finding 6 manual retry flush claimed head other rooms', () => {
  it('claimed head blocks only its room', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    expect(queue.claimQueueEntryWithToken('a1', 'headless')).toBeTruthy();
    const picked = queue.nextQueuedEntry(
      [entry('a1', 'room-a', 1000), entry('a2', 'room-a', 1001), entry('b1', 'room-b', 1002)] as never[],
      new Map(),
      Date.now(),
    );
    expect(picked?.clientId).toBe('b1');
  });

  it('manual retry during a running flush clears parks and reruns', () => {
    const flush = screen.slice(screen.indexOf('const flushQueue = useCallback'));
    expect(flush).toContain('retryAlbumId: retryAlbumId ?? flushAgainRef.current?.retryAlbumId ?? null');
    expect(flush).toContain('if (again && queueRef.current.length) void flushQueueRef.current(again.retryAlbumId ?? undefined);');
    expect(flush).not.toContain('if (!claimToken) break;');
    expect(roomChat).not.toContain('if (!claimToken) break;');
  });
});

describe('round 27 finding 7 queue order reserve tap album block total', () => {
  it('later tap waits behind a reserved album block in its room only', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const reservation = queue.reserveQueueOrder('room-a');
    const album = [0, 1, 2].map(index => entry(`p${index}`, 'room-a', 1000 + index, {
      kind: 'image', albumId: 'album-a1', albumIndex: index, albumCount: 3, queueSeq: reservation.seq,
    }));
    const laterText = entry('t1', 'room-a', 1001, { queueSeq: reservation.seq + 1 });
    const otherRoom = entry('b1', 'room-b', 1001, { queueSeq: reservation.seq + 1 });
    expect(queue.isQueueEntryOrderBlocked(laterText as never)).toBe(true);
    expect(queue.isQueueEntryOrderBlocked(album[0] as never)).toBe(false);
    expect(queue.isQueueEntryOrderBlocked(otherRoom as never)).toBe(false);
    // The album is still copying, so only the later text and
    // the other room entry are queued: the text waits, the
    // other room sends.
    expect(queue.nextQueuedEntry([laterText, otherRoom] as never[], new Map(), Date.now())?.clientId)
      .toBe('b1');
    reservation.release();
    expect(queue.isQueueEntryOrderBlocked(laterText as never)).toBe(false);
  });

  it('one sequence holds the whole album block ahead of a later tap', () => {
    const album = Array.from({ length: 30 }, (_, index) => entry(`p${index}`, 'room-a', 1000 + index, {
      kind: 'image', albumId: 'album-a1', albumIndex: index, albumCount: 30, queueSeq: 5000,
    }));
    const text = entry('t1', 'room-a', 1005, { queueSeq: 5001 });
    const sorted = sortQueuedEntries([text, ...[...album].reverse()] as never[]);
    expect(sorted.map((item: { clientId: string }) => item.clientId)).toEqual([...album.map(item => item.clientId), 't1']);
  });

  it('same millisecond albums never interleave', () => {
    const albumA = [0, 1].map(index => entry(`a${index}`, 'room-a', 1000 + index, {
      kind: 'image', albumId: 'album-aa', albumIndex: index, albumCount: 2,
    }));
    const albumB = [0, 1].map(index => entry(`b${index}`, 'room-a', 1000 + index, {
      kind: 'image', albumId: 'album-bb', albumIndex: index, albumCount: 2,
    }));
    const sorted = sortQueuedEntries([albumB[1]!, albumA[1]!, albumB[0]!, albumA[0]!] as never[]);
    expect(sorted.map((item: { clientId: string }) => item.clientId)).toEqual(['a0', 'a1', 'b0', 'b1']);
  });

  it('enqueue reserves before copying and releases after', () => {
    const enqueue = screen.slice(
      screen.indexOf('const enqueueAlbum = useCallback'),
      screen.indexOf('useEffect(() => {\n    const owner = n.user?.id'),
    );
    expect(enqueue.indexOf('const reservation = reserveQueueOrder(entries[0]?.roomId'))
      .toBeLessThan(enqueue.indexOf('await persistQueuedFile'));
    expect(enqueue).toContain('queueSeq: entry.queueSeq ?? reservation.seq');
    expect(enqueue).toContain('reservation.release();');
    expect(offlineQueue).toContain('export function reserveQueueOrder');
  });
});

describe('round 27 finding 8 tall row viewability read', () => {
  it('view area coverage pair unions with the item pair', () => {
    expect(screen).toContain('viewabilityConfig: { itemVisiblePercentThreshold: 35 }');
    expect(screen).toContain('viewabilityConfig: { viewAreaCoveragePercentThreshold: 60 }');
    expect(screen).toContain("handleViewableItems(info, 'tall');");
    expect(screen).toContain('viewableBySourceRef.current.bySource.set(source, info.viewableItems);');
    expect(screen).toContain('viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}');
  });
});

describe('round 27 finding 9 album system seen actual viewability pill', () => {
  it('grouped arrival seen only when its row is actually viewable', () => {
    const base = { tileShown: true, atBottom: true, covered: false, appActive: true };
    expect(arrivalActuallySeen({ ...base, grouped: true, rowViewable: false })).toBe(false);
    expect(arrivalActuallySeen({ ...base, grouped: true, rowViewable: true })).toBe(true);
    expect(arrivalActuallySeen({ ...base, grouped: false, rowViewable: false })).toBe(true);
    expect(arrivalActuallySeen({ ...base, grouped: true, rowViewable: true, tileShown: false })).toBe(false);
    expect(arrivalActuallySeen({ ...base, grouped: false, rowViewable: true, covered: true })).toBe(false);
  });

  it('unseen grouped arrival counts the pill even at the bottom', () => {
    const options = {
      atBottom: true, appActive: true, searchOpen: false, own: false,
      deleted: false, duplicate: false, stale: false, covered: false,
    };
    expect(shouldCountNewBelow({ ...options, unseenArrival: true })).toBe(true);
    expect(shouldCountNewBelow({ ...options, unseenArrival: false })).toBe(false);
    expect(screen).toContain('unseenArrival: !seenAtBottom,');
    expect(screen).toContain('const joinsSystemStack =');
    expect(screen).toContain('const arrivalRowViewable =');
    // A viewable system stack arrival marks read instead of
    // leaving the unread stuck.
    expect(screen).not.toContain("&& event.message.kind !== 'system'\n            && !event.message.deleted;");
  });
});

describe('round 27 finding 10 covered rerender rows ref guard', () => {
  it('cover state stays out of row render identity', () => {
    expect(screen).toContain('guardRef={chatCoveredRef}');
    expect(screen).not.toContain('chatCovered ? 1 : 0');
    expect(screen).not.toContain('busy, replyTo, chatCovered]);');
    expect(messageSwipe).toContain('guardRef?: { current: boolean };');
    expect(messageSwipe).toContain('disabledRef.current || !!guardRefRef.current?.current');
  });
});

describe('round 27 finding 11 album progress tag id room', () => {
  it('progress carries entry album and room and only matching progress drives the bar', () => {
    expect(screen).toContain('clientId: entry.clientId, albumId: entry.albumId, roomId: entry.roomId, label, fraction');
    expect(screen).toContain('uploadProgress?.roomId === activeRoom.id');
    expect(screen).toContain('(!albumUpload || uploadProgress.albumId === albumUpload.albumId)');
    expect(screen).toContain('clearUploadProgress(entry.clientId)');
    expect(screen).not.toContain('const [uploadLabel, setUploadLabel]');
  });
});

describe('round 27 finding 12 swipe guard release outside', () => {
  it('settle clears a cancelled dead touch so the next swipe starts clean', () => {
    const guard = createMessageSwipeTouchGuard();
    expect(guard.begin(false, 1)).toBe(true);
    guard.noteTouches(2);
    expect(guard.cancelled()).toBe(true);
    guard.settle();
    expect(guard.cancelled()).toBe(false);
    expect(guard.begin(false, 1)).toBe(true);
    expect(guard.cancelled()).toBe(false);
  });

  it('pan release and terminate settle the guard and touch ids', () => {
    expect(messageSwipe).toContain('touchGuardRef.current.settle();');
    expect(messageSwipe).toContain('activeTouchIdsRef.current.clear();');
    const release = messageSwipe.slice(messageSwipe.indexOf('onPanResponderRelease'));
    expect(release.indexOf('touchGuardRef.current.settle();'))
      .toBeLessThan(release.indexOf('onPanResponderTerminate'));
  });
});

describe('round 27 deferred areas stay untouched', () => {
  it('finger right reply and finger left reactions unchanged', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });
});
