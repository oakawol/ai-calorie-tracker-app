import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyHiddenToRooms,
  applyMessageToRooms,
  applyMessageUpdateToRooms,
  mergeCachedWithFresh,
  mergeFetchedMessages,
  type CacheMessageLike,
  type CacheRoomLike,
} from '../shared/roomCacheLogic';
import {
  deriveUnreadAnchor,
  isAtOrAfterUnreadAnchor,
  unreadMessageIds,
  viewedReadMark,
  type UnreadMessageLike,
} from '../shared/unreadChat';
import { getSocialUnread, setSocialUnread, subscribeSocialUnread } from '../shared/socialUnread';
import {
  mergeLoadedQueue,
  nextQueuedEntry,
  QUEUE_PARK_AFTER_FAILURES,
  QUEUE_PARK_MS,
  queueRetryDelayMs,
  type QueuedRoomEntry,
} from '../src/lib/roomOfflineQueue';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');

const msg = (id: string, createdAt: number, extra: Partial<CacheMessageLike> = {}): CacheMessageLike => ({
  id, roomId: 'room1', userId: 'other', createdAt, ...extra,
});
const room = (id: string, unread = 0, mentionUnread = 0): CacheRoomLike => ({
  id, unread, mentionUnread, lastMessage: null, wallpaper: null, icon: null, pinnedMessageIds: [],
});
const entry = (clientId: string, roomId: string, createdAt: number, extra: Partial<QueuedRoomEntry> = {}): QueuedRoomEntry => ({
  clientId, roomId, kind: 'text', text: clientId, createdAt, attempts: 0, ...extra,
});

describe('fresh page truth inside its window', () => {
  it('drops a deleted for me cached row inside the window and keeps older rows', () => {
    const cached = [msg('old', 1, { seq: 1 }), msg('gone', 3, { seq: 3 }), msg('kept', 4, { seq: 4 })];
    const fresh = [msg('win', 2, { seq: 2 }), msg('kept', 4, { seq: 4 }), msg('new', 5, { seq: 5 })];
    const merged = mergeCachedWithFresh(cached, fresh);
    expect(merged.messages.map(item => item.id)).toEqual(['old', 'win', 'kept', 'new']);
  });

  it('a complete fresh page drops cached rows older than its window too', () => {
    const cached = [msg('gone', 1, { seq: 1 }), msg('a', 2, { seq: 2 })];
    const fresh = [msg('a', 2, { seq: 2 })];
    const merged = mergeCachedWithFresh(cached, fresh, [], { freshComplete: true });
    expect(merged.messages.map(item => item.id)).toEqual(['a']);
  });

  it('drops the newest cached row when the fresh page ends before it', () => {
    const cached = [msg('a', 1, { seq: 1 }), msg('gone', 9, { seq: 9 })];
    const fresh = [msg('a', 1, { seq: 1 })];
    expect(mergeCachedWithFresh(cached, fresh).messages.map(item => item.id)).toEqual(['a']);
  });

  it('mergeFetched drops snapshot rows missing inside the window only', () => {
    const snapshot = [msg('old', 1, { seq: 1 }), msg('gone', 3, { seq: 3 }), msg('kept', 4, { seq: 4 })];
    const socketArrival = msg('socket', 6, { seq: 6 });
    const queued = msg('local-q', 7, { queued: true, clientMessageId: 'q' });
    const current = [...snapshot, socketArrival, queued];
    const fetched = [msg('win', 2, { seq: 2 }), msg('kept', 4, { seq: 4 }), msg('new', 5, { seq: 5 })];
    const merged = mergeFetchedMessages(current, fetched, snapshot);
    expect(merged.map(item => item.id)).toEqual(['old', 'win', 'kept', 'new', 'socket', 'local-q']);
  });
});

describe('viewable guard wiring', () => {
  it('blocks read marking in background and search and reruns later', () => {
    expect(screen).toContain("if (AppState.currentState !== 'active' || showRoomSearchRef.current) return;");
    expect(screen).toContain('lastViewableRef.current = { roomId, info };');
    expect(screen).toContain('handleViewableItems(current.info)');
    expect(screen).toContain('handleViewableItems(stored.info)');
  });
});

describe('album cancel wiring', () => {
  it('unsends landed photos from both cancel paths', () => {
    expect(screen).toContain('const unsendLandedAlbum = useCallback((albumId: string) => {');
    expect(screen.match(/unsendLandedAlbum\(albumId\);/g)?.length).toBe(2);
    expect(screen).toContain('landedAlbumRef.current.set(entry.albumId, landed);');
  });
});

describe('offline queue load and poison entry', () => {
  it('merges saved and live entries by client id in time order', () => {
    const saved = [entry('a', 'room1', 1), entry('b', 'room1', 2)];
    const live = [entry('c', 'room1', 3), entry('b', 'room1', 2, { text: 'live b' })];
    const merged = mergeLoadedQueue(saved, live);
    expect(merged.map(item => item.clientId)).toEqual(['a', 'b', 'c']);
    expect(merged[1]?.text).toBe('live b');
  });

  it('blocks saves and flush until the saved queue loads', () => {
    expect(screen).toContain('if (queueLoadedOwnerRef.current !== owner) return;');
    expect(screen).toContain('const mergedQueue = mergeLoadedQueue(saved, queueRef.current);');
  });

  it('lets other rooms pass a backed off entry and keeps room order', () => {
    const entries = [
      entry('a1', 'room1', 1, { albumId: 'album-1', albumIndex: 0, albumCount: 2 }),
      entry('a2', 'room1', 2, { albumId: 'album-1', albumIndex: 1, albumCount: 2 }),
      entry('b1', 'room2', 3),
    ];
    const retryAt = new Map([['a1', 10000]]);
    expect(nextQueuedEntry(entries, retryAt, 5000)?.clientId).toBe('b1');
    expect(nextQueuedEntry(entries, new Map(), 5000)?.clientId).toBe('a1');
    const afterB = entries.filter(item => item.clientId !== 'b1');
    expect(nextQueuedEntry(afterB, retryAt, 5000)).toBeNull();
    expect(nextQueuedEntry(afterB, retryAt, 10000)?.clientId).toBe('a1');
  });

  it('backs off per entry and parks after the failure cap', () => {
    expect(queueRetryDelayMs(1)).toBe(5000);
    expect(queueRetryDelayMs(3)).toBe(45000);
    expect(queueRetryDelayMs(QUEUE_PARK_AFTER_FAILURES)).toBe(QUEUE_PARK_MS);
    expect(screen).toContain('queueFailureRef.current.set(entry.clientId, { failures, retryAt: Date.now() + delay });');
  });
});

describe('unread drop on delete and hide', () => {
  it('hidden unread message drops unread and mention and preview', () => {
    const target = msg('m1', 10, { seq: 5, mentions: ['me'] });
    const rooms = [{ ...room('room1', 3, 1), lastMessage: target, lastReadSeq: 2, pinnedMessageIds: ['m1'] }];
    const next = applyHiddenToRooms(rooms, 'room1', 'm1', { me: 'me', message: target });
    expect(next[0]?.unread).toBe(2);
    expect(next[0]?.mentionUnread).toBe(0);
    expect(next[0]?.lastMessage).toBeNull();
    expect(next[0]?.pinnedMessageIds).toEqual([]);
  });

  it('deleted unread message drops counts even when it is not the preview', () => {
    const rooms = [{ ...room('room1', 2, 1), lastMessage: msg('m9', 20, { seq: 9 }), lastReadSeq: 2 }];
    const next = applyMessageUpdateToRooms(rooms, msg('m1', 10, { seq: 5, deleted: true }), {
      me: 'me', wasUnread: true, mentioned: true,
    });
    expect(next[0]?.unread).toBe(1);
    expect(next[0]?.mentionUnread).toBe(0);
    expect(next[0]?.lastMessage?.id).toBe('m9');
  });

  it('screen refreshes the room when the preview row is removed', () => {
    expect(screen).toContain('const removedUnreadInfo = useCallback((roomId: string, candidate: RoomMessage | null | undefined) => {');
    expect(screen).toContain('refreshForUnknownRoom();');
  });
});

describe('stale and duplicate socket messages', () => {
  it('ignores a message at or below the newest known sequence', () => {
    const rooms = [
      { ...room('room1', 1), lastMessage: msg('m5', 50, { seq: 5 }) },
      { ...room('room2', 0), lastMessage: msg('x1', 60, { seq: 6, roomId: 'room2' }) },
    ];
    const stale = applyMessageToRooms(rooms, msg('m4', 40, { seq: 4, mentions: ['me'] }), 'me', null);
    expect(stale).toBe(rooms);
    const duplicate = applyMessageToRooms(rooms, msg('m5', 50, { seq: 5 }), 'me', null);
    expect(duplicate).toBe(rooms);
    expect(rooms[0]?.unread).toBe(1);
  });

  it('screen and bridge track seen socket ids', () => {
    expect(screen).toContain('seenSocketMessageRef.current.has(seenKey)');
    expect(bridge).toContain('seenSocketMessages.has(seenKey)');
  });
});

describe('same millisecond divider by sequence', () => {
  const messages: UnreadMessageLike[] = [
    { id: 'read', userId: 'other', createdAt: 300, seq: 10 },
    { id: 'unread', userId: 'other', createdAt: 300, seq: 11, mentions: ['me'] },
    { id: 'later', userId: 'other', createdAt: 300, seq: 12 },
  ];

  it('anchor carries sequence and divider compares sequence first', () => {
    const anchor = deriveUnreadAnchor(messages, 'me', 300, {
      firstUnreadId: 'unread', firstUnreadAt: 300, firstUnreadSeq: 11, count: 2, lastReadSeq: 10,
    });
    expect(anchor?.firstUnreadSeq).toBe(11);
    expect(isAtOrAfterUnreadAnchor(messages[0] as UnreadMessageLike, anchor as NonNullable<typeof anchor>)).toBe(false);
    expect(isAtOrAfterUnreadAnchor(messages[1] as UnreadMessageLike, anchor as NonNullable<typeof anchor>)).toBe(true);
    expect(unreadMessageIds(messages, 'me', anchor)).toEqual(['unread', 'later']);
  });

  it('viewed mark advances one sequence without clearing its neighbour', () => {
    const mark = viewedReadMark(messages, new Set(['unread']), 300, 'me', 10);
    expect(mark).toEqual({ at: 300, seq: 11 });
    const blocked = viewedReadMark(messages, new Set(['later']), 300, 'me', 10);
    expect(blocked.seq).toBe(10);
  });

  it('client carries firstUnreadSeq from room and page', () => {
    expect(roomChatLib).toContain('firstUnreadSeq?: number | null;');
    expect(roomChatLib).toContain("firstUnreadSeq: typeof body.firstUnreadSeq === 'number' ? body.firstUnreadSeq : null,");
    expect(screen).toContain('firstUnreadSeq: room.firstUnreadSeq');
    expect(screen).toContain('firstUnreadSeq: result.firstUnreadSeq');
  });
});

describe('icon and wallpaper room capture', () => {
  it('appends the system message only in the captured room', () => {
    expect(screen).toContain('const result = await setRoomWallpaperPhoto(roomId,');
    expect(screen).toContain('const result = await setRoomIconPhoto(roomId,');
    expect(screen.match(/if \(activeRoomRef\.current === roomId\) \{/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('OS badge sync', () => {
  it('social total subscription fires on every change', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeSocialUnread(value => seen.push(value));
    setSocialUnread(4);
    setSocialUnread(4);
    setSocialUnread(1);
    unsubscribe();
    expect(getSocialUnread()).toBe(1);
    expect(seen.slice(-2)).toEqual([4, 1]);
    setSocialUnread(0);
  });

  it('bridge writes the OS badge from the social total', () => {
    expect(bridge).toContain('subscribeSocialUnread(total => {');
    expect(bridge).toContain('module.setBadgeCountAsync(total)');
    expect(bridge).not.toContain('clearChatBadge');
  });
});

describe('typing and socket restart and leave and jump wiring', () => {
  it('typing clears on room switch with typing false for the old room', () => {
    expect(screen).toContain('socketRef.current?.sendTyping(typingRoomRef.current, false);');
    expect(screen).toContain('typingRoomRef.current = roomId;');
  });

  it('shared socket connecting is generation aware and clears old account state', () => {
    expect(roomChatLib).toContain('if (connectingGeneration === generation) return;');
    expect(roomChatLib).toContain('pendingDelivered.clear();');
    expect(roomChatLib).toContain('latestPresenceState = null;');
    expect(bridge).toContain('socketRef.current?.sendPresenceState(');
  });

  it('leaving drops queued sends and cancels video uploads for the room', () => {
    expect(screen).toContain('const leaveRoomAndClean = async (roomId: string) => {');
    expect(screen).toContain('persistQueue(queueRef.current.filter(entry => entry.roomId !== roomId))');
    expect(screen).toContain('cancelVideoUpload(record)');
    expect(screen.match(/leaveRoomAndClean\(room\.id\)/g)?.length).toBe(2);
  });

  it('jump retry counter resets per jump and per room open', () => {
    expect(screen.match(/scrollToIndexRetryRef\.current = 0;/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
