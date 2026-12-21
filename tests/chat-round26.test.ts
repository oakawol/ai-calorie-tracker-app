import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chooseAlbumUploadTrack,
  earliestQueuedAlbumUpload,
  firstViewableHeavyAnchor,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const offlineQueue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');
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

describe('round 26 finding 1 queue 401 upload did not finish retryable', () => {
  it('401 and truncated uploads never burn a poison attempt', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    for (const [status, message] of [
      [401, 'Sign in again.'],
      [401, 'Photo could not be uploaded.'],
      [400, 'The photo upload did not finish. Please try again.'],
      [400, 'The document upload did not finish. Please try again.'],
      [400, 'The video upload did not finish. Please try again.'],
      [400, 'The audio upload did not finish. Please try again.'],
      [400, 'Video upload part did not finish. It will retry automatically.'],
    ] as const) {
      expect(queue.queueSendFailure({ attempts: 1 }, status, message))
        .toEqual({ retryable: true, attempts: 1, drop: false });
    }
  });

  it('real client errors stay poison', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    expect(queue.queueSendFailure({ attempts: 1 }, 400, 'Bad request').drop).toBe(true);
    expect(queue.queueSendFailure({ attempts: 1 }, 403, 'Forbidden').drop).toBe(true);
    expect(queue.queueSendFailure({ attempts: 0 }, 404, 'Room not found'))
      .toEqual({ retryable: false, attempts: 1, drop: false });
  });
});

describe('round 26 finding 2 heavy anchor only heavy nonsearch first viewable on latch', () => {
  const items = [
    { key: 'unread', ids: [] as string[] },
    { key: 'message-a', ids: ['a'] },
    { key: 'album-b', ids: ['b1', 'b2'] },
  ];
  const keyOf = (item: typeof items[number]) => item.key;
  const idsOf = (item: typeof items[number]) => item.ids;

  it('first viewable message row anchors, divider skipped', () => {
    expect(firstViewableHeavyAnchor(items, true, false, keyOf, idsOf))
      .toEqual({ key: 'message-a', ids: ['a'] });
  });

  it('light chat and search never anchor', () => {
    expect(firstViewableHeavyAnchor(items, false, false, keyOf, idsOf)).toBeNull();
    expect(firstViewableHeavyAnchor(items, true, true, keyOf, idsOf)).toBeNull();
    expect(firstViewableHeavyAnchor([], true, false, keyOf, idsOf)).toBeNull();
  });

  it('latch render, scroll, load older and show earlier all gate', () => {
    expect(screen).toContain('if (heavyChat && !previousHeavyChatRef.current && activeRoomId');
    expect(screen).toContain('firstViewableHeavyAnchor(');
    expect(screen).toContain('stored.info.viewableItems.map(entry => entry.item)');
    expect(screen).toContain('const anchor = heavyBottomExitAnchor(');
    expect(screen).toContain('if (firstOlder && heavyChatRef.current) {');
    expect(screen).toContain('if (roomSearch.trim()) {\n              setHeavyDisplayLimit(current => current + 25);');
    expect(screen).toContain('const anchorKey = heavyAnchorKey ?? latchAnchorKey;');
  });
});

describe('round 26 finding 3 unread jump highlight border reserve album flags', () => {
  it('border space always reserved and highlight applies last', () => {
    const bubbleStart = screen.indexOf('styles.bubble,');
    const bubble = screen.slice(bubbleStart, screen.indexOf('!!message.forwarded', bubbleStart));
    expect(bubble).toContain('borderWidth: 2,');
    expect(bubble).toContain('borderColor: unreadHighlighted ? UNREAD_ACCENT');
    expect(bubble).toContain(': jumpHighlighted || mentionHighlighted ? dm.accent');
    // The own and other background styles no longer override
    // the highlight border away.
    expect(bubble).not.toContain("borderColor: 'transparent', borderWidth: 0");
    expect(bubble.indexOf('borderWidth: 2,'))
      .toBeGreaterThan(bubble.indexOf('activeTheme.rxBg'));
  });

  it('flags scan the whole album and stack', () => {
    expect(screen).toContain('albumMessages?.some(entry => unreadHighlight.has(entry.id))');
    expect(screen).toContain('albumMessages?.some(entry => entry.id === highlightId)');
    expect(screen).toContain('albumMessages?.some(entry => entry.mentions?.includes(me))');
    expect(screen).toContain('item.messages.some(entry => entry.id === highlightId)');
    expect(screen).toContain('item.messages.some(entry => pinnedIdSet.has(entry.id))');
    expect(screen).toContain('item.messages.some(entry => freshIds.has(entry.id))');
    expect(screen).toContain('group.some(entry => entry.id === highlightId) ? dm.accent : dm.line');
  });
});

describe('round 26 finding 4 emoji attach music in flow not cover', () => {
  it('in flow panels do not cover, expanded music modal does', () => {
    const covered = screen.slice(
      screen.indexOf('const chatCovered ='),
      screen.indexOf('chatCoveredRef.current = chatCovered;'),
    );
    expect(covered).not.toContain('showEmoji');
    expect(covered).not.toContain('showAttach');
    expect(covered).not.toContain('stickerMode');
    expect(covered).toContain('musicExpanded');
    expect(covered).toContain('showRoomSearch');
    expect(screen).toContain('Emoji, sticker and attach panels sit in flow above the');
  });
});

describe('round 26 finding 5 second album upload bar cancel by album id failed state', () => {
  const entry = (clientId: string, albumId: string, albumIndex: number, createdAt: number) => ({
    clientId,
    roomId: 'room1',
    kind: 'image' as const,
    text: '',
    albumId,
    albumIndex,
    albumCount: 3,
    createdAt,
    attempts: 0,
  });
  const first = [entry('a1', 'album-a', 0, 1000), entry('a2', 'album-a', 1, 1001)];
  const second = [entry('b1', 'album-b', 0, 2000), entry('b2', 'album-b', 1, 2001)];

  it('bar tracks the earliest queued album, second waits', () => {
    expect(earliestQueuedAlbumUpload([...second, ...first] as never[], 'room1'))
      .toEqual({ albumId: 'album-a', total: 3, roomId: 'room1' });
    const tracked = { albumId: 'album-a', total: 3, roomId: 'room1' };
    expect(chooseAlbumUploadTrack(tracked, [...first, ...second] as never[], 'room1'))
      .toBe(tracked);
    expect(chooseAlbumUploadTrack(null, [...first, ...second] as never[], 'room1'))
      .toEqual(tracked);
  });

  it('bar advances only after the tracked album drains or cancels', () => {
    const tracked = { albumId: 'album-a', total: 3, roomId: 'room1' };
    expect(chooseAlbumUploadTrack(tracked, second as never[], 'room1'))
      .toEqual({ albumId: 'album-b', total: 3, roomId: 'room1' });
    // Drained with nothing behind it keeps the sent flash.
    expect(chooseAlbumUploadTrack(tracked, [] as never[], 'room1')).toBe(tracked);
    expect(chooseAlbumUploadTrack(tracked, second as never[], 'room2')).toBeNull();
    expect(earliestQueuedAlbumUpload(second as never[], null)).toBeNull();
  });

  it('cancel and failed state name the album id', () => {
    expect(screen).toContain('const cancelAlbumUpload = (albumId: string) => {');
    expect(screen).toContain('onPress={() => cancelAlbumUpload(albumUpload.albumId)}');
    expect(screen).toContain('const [uploadFailedAlbumIds, setUploadFailedAlbumIds] = useState<Set<string>>(new Set());');
    expect(screen).toContain('uploadFailedAlbumIds.has(albumUpload.albumId)');
    expect(screen).not.toContain('setUploadFailedAlbumId(');
    // Sending a second album no longer clears the first failed
    // state or steals the tracked bar.
    const send = screen.slice(screen.indexOf('const sendAlbumDraft'), screen.indexOf('const unsendLandedAlbum'));
    expect(send).not.toContain('setUploadFailedAlbumIds(new Set())');
    expect(send).not.toContain('setActiveAlbumUpload({ albumId, total })');
    expect(screen).toContain('chooseAlbumUploadTrack(activeAlbumUpload, queue, activeRoomId)');
  });
});

describe('round 26 finding 6 list padding fixed overlay error pinned search upload no shift', () => {
  it('reserves upload space and otherwise keeps the keyboard viewport compact', () => {
    expect(screen).toContain(
      'contentContainerStyle={{ paddingHorizontal: 14, paddingTop: floatingHeaderClearance, paddingBottom: keyboardOpen && !roomUploadBarVisible ? 12 : 76 }}',
    );
    expect(screen).not.toContain('paddingTop: chatTopClearance');
    expect(screen).not.toContain('paddingBottom: (!!activeAlbumUpload');
    // Overlay clearance still places jump targets and the
    // skeleton below search, pinned and error bars.
    expect(screen).toContain('viewOffset: chatTopClearance');
    expect(screen).toContain('<SkeletonBubbles topPadding={chatTopClearance} />');
  });
});

describe('round 26 finding 7 queue file copy failure fail enqueue clear', () => {
  it('persist throws and clears the partial copy', () => {
    const persist = offlineQueue.slice(
      offlineQueue.indexOf('export async function persistQueuedFile'),
      offlineQueue.indexOf('export async function removeQueuedFile'),
    );
    expect(persist).toContain('throw new Error(\'That file could not be saved for sending.');
    expect(persist).toContain('try { if (target?.exists) target.delete(); } catch { /* partial copy cleanup */ }');
    expect(persist).not.toContain('return uri;\n  }\n}');
  });

  it('enqueue fails before queueing and clears copies made', () => {
    const enqueue = screen.slice(
      screen.indexOf('const enqueueMessage'),
      screen.indexOf('const enqueueAlbum'),
    );
    expect(enqueue).toContain('void removeQueuedFile(next.fileUri);');
    expect(enqueue).toContain('void removeQueuedFile(next.lensOverlayUri);');
    expect(enqueue).toContain('throw error;');
    expect(enqueue.indexOf('throw error;')).toBeLessThan(enqueue.indexOf('persistQueue('));
    const album = screen.slice(
      screen.indexOf('const enqueueAlbum'),
      screen.indexOf('useEffect(() => {\n    const owner = n.user?.id'),
    );
    expect(album).toContain('if (copyFailure) {');
    expect(album).toContain('persisted.forEach(entry => { if (entry) void removeQueuedFile(entry.fileUri); });');
    expect(album).toContain('throw copyFailure;');
    expect(album.indexOf('throw copyFailure;')).toBeLessThan(album.indexOf('persistQueue('));
  });

  it('album draft restores and its bar and failed state clear', () => {
    const send = screen.slice(screen.indexOf('const sendAlbumDraft'), screen.indexOf('const unsendLandedAlbum'));
    expect(send).toContain('setAlbumDraft(current => current ?? draft);');
    expect(send).toContain('setActiveAlbumUpload(current => current?.albumId === albumId ? null : current);');
    expect(send).toContain('next.delete(albumId);');
  });
});

describe('round 26 deferred areas stay untouched', () => {
  it('finger right reply and finger left reactions unchanged', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });
});
