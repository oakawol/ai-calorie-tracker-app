import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyMessageToRooms,
  applyMessageUpdateToRooms,
  mergeCachedWithFresh,
  mergeFetchedMessages,
  type CacheMessageLike,
  type CacheRoomLike,
} from '../shared/roomCacheLogic';
import { getSocialUnreadRevision, setSocialUnread } from '../shared/socialUnread';
import {
  remainingMentionUnread,
  shownAlbumMessages,
  viewedReadAt,
  type UnreadMessageLike,
} from '../shared/unreadChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const profile = readFileSync('client/RoomProfile.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');

const msg = (id: string, createdAt: number, extra: Partial<CacheMessageLike> = {}): CacheMessageLike => ({
  id, roomId: 'room1', userId: 'other', createdAt, ...extra,
});
const room = (id: string, unread = 0, mentionUnread = 0): CacheRoomLike => ({
  id, unread, mentionUnread, lastMessage: null, wallpaper: null, icon: null, pinnedMessageIds: [],
});

describe('system unread clear', () => {
  const messages: UnreadMessageLike[] = [
    { id: 'sys', userId: 'other', createdAt: 300, kind: 'system' },
    { id: 'mine-sys', userId: 'me', createdAt: 400, kind: 'system' },
  ];
  it('a viewed system message from someone else advances the read mark', () => {
    expect(viewedReadAt(messages, new Set(['sys']), 250, 'me')).toBe(300);
  });
  it('an unviewed system message still blocks, and own system never advances alone', () => {
    expect(viewedReadAt(messages, new Set(['mine-sys']), 250, 'me')).toBe(250);
    const hole: UnreadMessageLike[] = [
      { id: 'sys', userId: 'other', createdAt: 300, kind: 'system' },
      { id: 'new', userId: 'other', createdAt: 400 },
    ];
    expect(viewedReadAt(hole, new Set(['new']), 250, 'me')).toBe(250);
    expect(viewedReadAt(hole, new Set(['sys', 'new']), 250, 'me')).toBe(400);
  });
});

describe('pending read flush on leave and switch', () => {
  it('keeps the pending mark and flushes it on leave, exit and room switch', () => {
    expect(screen).toContain('pendingReadRef.current = { roomId, at: mark.at, seq: mark.seq, prevReadAt, prevReadSeq };');
    expect(screen).toContain('const flushPendingRead = useCallback(() => {');
    // leaveChat, openRoom and the exit transition all flush.
    expect(screen.match(/flushPendingRead\(\);/g)?.length).toBeGreaterThanOrEqual(4);
    expect(screen).not.toContain("if (readMarkTimerRef.current) { clearTimeout(readMarkTimerRef.current); readMarkTimerRef.current = null; }\n      if (typingTimer.current)");
  });
});

describe('unknown room refresh', () => {
  it('socket message, pending tap and other-device read refresh an unknown room', () => {
    expect(screen).toContain('const refreshForUnknownRoom = useCallback(() => {');
    expect(screen).toContain('!roomsRef.current.some(room => room.id === event.roomId)');
    expect(screen.match(/refreshForUnknownRoom\(\);/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('message_update room list', () => {
  it('updates the preview only when it is the last message', () => {
    const rooms = [{ ...room('room1', 1), lastMessage: msg('m1', 10, { text: 'old' }) }, room('room2')];
    const edited = applyMessageUpdateToRooms(rooms, msg('m1', 10, { text: 'new', editedAt: 20 }));
    expect(edited[0]?.lastMessage?.text).toBe('new');
    expect(edited[0]?.unread).toBe(1);
    const deleted = applyMessageUpdateToRooms(edited, msg('m1', 10, { text: '', deleted: true }));
    expect(deleted[0]?.lastMessage?.deleted).toBe(true);
    const other = applyMessageUpdateToRooms(rooms, msg('m0', 5, { text: 'older edit' }));
    expect(other).toBe(rooms);
    expect(screen).toContain('applyMessageUpdateToRooms(roomsRef.current, event.message, { me: meRef.current, message: previous ?? null, ...removed })');
  });
});

describe('mention badge increment and clear', () => {
  it('increments with unread, ignores duplicates, clears when seen', () => {
    let rooms = [room('room1'), room('room2')];
    rooms = applyMessageToRooms(rooms, msg('m1', 10, { mentions: ['me'] }), 'me', null);
    expect(rooms.find(item => item.id === 'room1')).toMatchObject({ unread: 1, mentionUnread: 1 });
    rooms = applyMessageToRooms(rooms, msg('m1', 10, { mentions: ['me'] }), 'me', null);
    expect(rooms.find(item => item.id === 'room1')).toMatchObject({ unread: 1, mentionUnread: 1 });
    rooms = applyMessageToRooms(rooms, msg('m2', 11, { mentions: ['someone'] }), 'me', null);
    expect(rooms.find(item => item.id === 'room1')).toMatchObject({ unread: 2, mentionUnread: 1 });
    rooms = applyMessageToRooms(rooms, msg('m3', 12, { mentions: ['me'] }), 'me', 'room1');
    expect(rooms.find(item => item.id === 'room1')).toMatchObject({ unread: 0, mentionUnread: 0 });
  });

  it('remaining mention counts known unviewed and caps unloaded', () => {
    const messages: UnreadMessageLike[] = [
      { id: 'a', userId: 'other', createdAt: 1, mentions: ['me'] },
      { id: 'b', userId: 'other', createdAt: 2, mentions: ['me'] },
      { id: 'c', userId: 'other', createdAt: 3 },
    ];
    expect(remainingMentionUnread(messages, ['a', 'b', 'c'], new Set(['a']), 'me', 2, 0)).toBe(1);
    expect(remainingMentionUnread(messages, ['a', 'b', 'c'], new Set(['a', 'b']), 'me', 2, 0)).toBe(0);
    expect(remainingMentionUnread(messages, ['a'], new Set(['a']), 'me', 3, 2)).toBe(2);
  });
});

describe('stale fetch merge freshness', () => {
  it('a local update during the fetch wins over the stale fetched copy', () => {
    const atStart = [msg('a', 1, { text: 'old' }), msg('b', 2, { text: 'keep' })];
    const current = [msg('a', 1, { text: 'edited live', editedAt: 50 }), atStart[1]!, msg('c', 3)];
    const fetched = [msg('a', 1, { text: 'old' }), msg('b', 2, { text: 'keep' })];
    const merged = mergeFetchedMessages(current, fetched, atStart);
    expect(merged.map(item => item.id)).toEqual(['a', 'b', 'c']);
    expect(merged[0]?.text).toBe('edited live');
  });

  it('a message hidden during the fetch does not come back', () => {
    const atStart = [msg('a', 1), msg('b', 2)];
    const merged = mergeFetchedMessages([atStart[1]!], atStart, atStart);
    expect(merged.map(item => item.id)).toEqual(['b']);
  });

  it('deleted and edited copies beat stale copies without a snapshot', () => {
    const merged = mergeCachedWithFresh(
      [msg('a', 1, { deleted: true }), msg('b', 2, { text: 'new', editedAt: 90 })],
      [msg('a', 1, { text: 'alive' }), msg('b', 2, { text: 'old', editedAt: 10 })],
    );
    expect(merged.messages[0]?.deleted).toBe(true);
    expect(merged.messages[1]?.text).toBe('new');
  });

  it('screen fetches merge with a fetch-start snapshot', () => {
    expect(screen).toContain('mergeFetchedMessages(current, merged.messages, atFetchStart, { freshComplete: !result.hasMore })');
    expect(screen.match(/mergeFetchedMessages\(current, result\.messages, atFetchStart, \{ freshComplete: !result\.hasMore \}\)/g)).toHaveLength(2);
  });
});

describe('album viewability only shown', () => {
  it('shows 5 tiles, 4 in safe mode, in album order', () => {
    const album: UnreadMessageLike[] = [3, 0, 6, 1, 5, 2, 4].map(index => ({
      id: `p${index}`, userId: 'other', createdAt: index, albumIndex: index,
    }));
    expect(shownAlbumMessages(album).map(item => item.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(shownAlbumMessages(album, true).map(item => item.id)).toEqual(['p0', 'p1', 'p2', 'p3']);
    expect(screen).toContain('shownAlbumMessages(item.messages, heavy).map(message => message.id)');
  });
});

describe('nickname drafts seed only on open', () => {
  it('presence member updates do not reseed drafts', () => {
    expect(profile).toContain('nicknameSeededRoomRef');
    expect(profile).toContain('if (nicknameSeededRoomRef.current === room.id || !room.members.length) return;');
  });
});

describe('undo delete room guard', () => {
  it('restores on the server but only inserts into the same open room', () => {
    expect(screen).toContain('const restored = await undoDeleteRoomMessageForMe(roomId, target.id);');
    expect(screen).toContain('if (restored && activeRoomRef.current === roomId)');
    expect(screen).not.toContain('undoDeleteRoomMessageForMe(activeRoom.id');
  });
});

describe('badge revision bump on same total', () => {
  it('a same-total write still invalidates an earlier poll', () => {
    setSocialUnread(4);
    const revisionAtPollStart = getSocialUnreadRevision();
    setSocialUnread(4);
    expect(getSocialUnreadRevision()).toBe(revisionAtPollStart + 1);
    expect(setSocialUnread(9, revisionAtPollStart)).toBe(false);
    setSocialUnread(0);
  });
});

describe('wallpaper error honest', () => {
  it('a failed preset change fakes nothing and keeps the sheet open', () => {
    expect(screen).not.toContain('local-wp-');
    expect(screen).toContain("showToast('Wallpaper could not be changed. Please try again.');");
  });
});

describe('auth_error slow retry', () => {
  it('schedules one slow retry instead of abandoning the socket', () => {
    expect(roomChatLib).toContain('export const ROOM_SOCKET_AUTH_RETRY_MS = 120000;');
    expect(roomChatLib).toContain('scheduleAuthRetry();');
  });
});
