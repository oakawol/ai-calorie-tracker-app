import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregateAlbumReactions } from '../shared/chatReactions';
import { presenceMembersEqual } from '../shared/presenceStatus';
import {
  applyHiddenToRooms,
  applyMessageUpdateToRooms,
  applyRoomFieldToRooms,
  clearUnreadInRooms,
  mergeFetchedMessages,
  type CacheMessageLike,
  type CacheRoomLike,
} from '../shared/roomCacheLogic';
import {
  applyRoomReceipts,
  mergeRoomMessageReceiptState,
  normalizeWaveform,
} from '../shared/roomChatLogic';
import { applyTypingEvent, pruneTypers } from '../shared/typingPresence';
import { applyVoiceRecordingEvent, pruneVoiceRecorders } from '../shared/voiceRecordingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const aiChat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');

const msg = (id: string, createdAt: number, extra: Partial<CacheMessageLike> = {}): CacheMessageLike => ({
  id, roomId: 'room1', userId: 'other', createdAt, ...extra,
});
const room = (id: string, extra: Partial<CacheRoomLike> = {}): CacheRoomLike => ({
  id, unread: 0, mentionUnread: 0, lastMessage: null, wallpaper: null, icon: null, pinnedMessageIds: [], ...extra,
});

describe('round 11 chat client', () => {
  it('keeps the last presence kind for the footer fade and stable presence arrays', () => {
    expect(roomChat).toContain('const lastPresence = useRef({ recorders, typers });');
    expect(roomChat).toContain('const shownRecorders = active ? recorders : lastPresence.current.recorders;');
    expect(roomChat).toContain('const shownTypers = active ? typers : lastPresence.current.typers;');
    expect(roomChat).not.toContain('lastRecorders');
    expect(roomChat).toContain('const activeTypers = useMemo(');
    expect(roomChat).toContain('const activeRecorders = useMemo(');
    expect(roomChat).toContain('recorders={activeRecorders}');
    expect(roomChat).toContain('typers={activeTypers}');
    expect(roomChat).toContain('typingLabel: activeTypers.length ? typingLabel(activeTypers) : undefined,');
  });

  it('stops typing presence when the draft is cleared by a send', () => {
    expect(roomChat).toContain('if (!next) stopTypingRef.current();');
    expect(roomChat).toContain("socketRef.current?.sendTyping(typingRoomRef.current, false);");
  });

  it('prunes presence only when something expired', () => {
    const typing = applyTypingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', typing: true }, 1000);
    expect(pruneTypers(typing, 2000)).toBe(typing);
    expect(pruneTypers(typing, 5501)).toEqual({});
    const recording = applyVoiceRecordingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', recording: true }, 1000);
    expect(pruneVoiceRecorders(recording, 2000)).toBe(recording);
    expect(pruneVoiceRecorders(recording, 13001)).toEqual({});
  });

  it('compares presence members field by field', () => {
    const members = [
      { userId: '1', displayName: 'Aviral', nickname: 'Bro', avatarId: 'a', joinedAt: 1, online: true, lastSeenAt: 5 },
      { userId: '2', displayName: 'Dost', joinedAt: 2, online: false, lastSeenAt: 9 },
    ];
    expect(presenceMembersEqual(members, members.map(member => ({ ...member })))).toBe(true);
    expect(presenceMembersEqual(members, [{ ...members[0]!, nickname: 'New' }, members[1]!])).toBe(false);
    expect(presenceMembersEqual(members, [{ ...members[0]!, online: false }, members[1]!])).toBe(false);
    expect(presenceMembersEqual(members, [members[1]!, members[0]!])).toBe(false);
    expect(presenceMembersEqual(members, [members[0]!])).toBe(false);
    expect(roomChat).toContain('presenceMembersEqual(presenceRoom.members, event.members)');
  });

  it('keeps receipt state identity when nothing upgrades', () => {
    const incoming = { userId: 'me', createdAt: 10, delivered: true, read: true };
    expect(mergeRoomMessageReceiptState({ ...incoming }, incoming)).toBe(incoming);
    const upgraded = mergeRoomMessageReceiptState(incoming, { ...incoming, delivered: false, read: false });
    expect(upgraded.delivered).toBe(true);
    expect(upgraded.read).toBe(true);
    const messages = [
      { userId: 'me', createdAt: 10, delivered: true, read: true },
      { userId: 'me', createdAt: 20, queued: true, delivered: false, read: false },
    ];
    expect(applyRoomReceipts(messages, [{ userId: 'other', deliveredAt: 30, readAt: 30 }])).toBe(messages);
    const pending = [{ userId: 'me', createdAt: 10, delivered: false, read: false }];
    const next = applyRoomReceipts(pending, [{ userId: 'other', deliveredAt: 30, readAt: 5 }]);
    expect(next[0]).toEqual({ userId: 'me', createdAt: 10, delivered: true, read: false });
  });

  it('returns the same room list for no-op room updates', () => {
    const rooms = [room('room1', { lastMessage: msg('m1', 1), pinnedMessageIds: ['m1'] }), room('room2')];
    expect(clearUnreadInRooms(rooms, 'room1')).toBe(rooms);
    expect(clearUnreadInRooms(rooms, 'missing')).toBe(rooms);
    expect(applyRoomFieldToRooms(rooms, 'room1', 'wallpaper', null)).toBe(rooms);
    expect(applyRoomFieldToRooms(rooms, 'missing', 'icon', { kind: 'emoji' })).toBe(rooms);
    expect(applyHiddenToRooms(rooms, 'missing', 'm1', { wasUnread: false, mentioned: false })).toBe(rooms);
    expect(applyHiddenToRooms(rooms, 'room2', 'm1', { wasUnread: false, mentioned: false })).toBe(rooms);
    expect(applyMessageUpdateToRooms(rooms, rooms[0]!.lastMessage as CacheMessageLike, { wasUnread: false, mentioned: false })).toBe(rooms);
    const cleared = clearUnreadInRooms([room('room1', { unread: 2, mentionUnread: 1 })], 'room1');
    expect(cleared[0]?.unread).toBe(0);
    expect(cleared[0]?.mentionUnread).toBe(0);
    expect(roomChat).toContain('if (next === roomsRef.current && !options?.confirmRoomFields');
  });

  it('keeps fetched merge truth with map lookups', () => {
    const snapshot = [msg('old', 1, { seq: 1 }), msg('gone', 3, { seq: 3 }), msg('kept', 4, { seq: 4 })];
    const current = [...snapshot, msg('socket', 6, { seq: 6 })];
    const fetched = [msg('win', 2, { seq: 2 }), msg('kept', 4, { seq: 4 }), msg('new', 5, { seq: 5 })];
    expect(mergeFetchedMessages(current, fetched, snapshot).map(item => item.id))
      .toEqual(['old', 'win', 'kept', 'new', 'socket']);
    expect(roomChat).toContain('function withReceiptState(current: RoomMessage[], merged: RoomMessage[]): RoomMessage[] {');
    expect(roomChat).not.toContain('current.find(old => old.id === item.id || (!!item.clientMessageId');
  });

  it('guards duplicate socket, unloaded update and pin updates', () => {
    expect(roomChat).toContain('if (duplicateSocket');
    expect(roomChat).toContain('const index = current.findIndex(item => item.id === event.message.id);');
    expect(roomChat).toContain('current.every((id, index) => id === event.pinnedMessageIds[index])');
  });

  it('keeps waveform and album reaction results', () => {
    expect(normalizeWaveform([], 4)).toEqual([0.18, 0.18, 0.18, 0.18]);
    expect(normalizeWaveform([0, 0.5, 1, 0.25], 2)).toEqual([0.5, 1]);
    expect(normalizeWaveform([Number.NaN, 2, -1], 3)).toEqual([1, 1, 0.12]);
    expect(aggregateAlbumReactions([
      { id: 'a', albumIndex: 1, createdAt: 2, reactions: [] },
      { id: 'b', albumIndex: 0, createdAt: 1 },
    ])).toEqual([]);
    expect(aggregateAlbumReactions([
      { id: 'a', albumIndex: 1, createdAt: 2, reactions: [{ userId: '1', emoji: '🔥' }] },
      { id: 'b', albumIndex: 0, createdAt: 1, reactions: [{ userId: '1', emoji: '❤️' }, { userId: '2', emoji: '🔥' }] },
    ])).toEqual([{ userId: '1', emoji: '❤️' }, { userId: '2', emoji: '🔥' }]);
  });

  it('caches day labels by calendar day in both chat lists', () => {
    expect(roomChat).toContain('if (message.createdAt < dayStart || message.createdAt >= dayEnd) {');
    expect(aiChat).toContain('if (message.createdAt < dayStart || message.createdAt >= dayEnd) {');
    expect(aiChat).toContain('owner, reducedMotion, spriteId, themeMode');
  });
});
