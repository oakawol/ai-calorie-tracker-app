import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyMessageUpdateToRooms,
  fresherMessage,
  mergeCachedWithFresh,
  mergeFetchedMessages,
  plainValuesEqual,
  type CacheMessageLike,
} from '../shared/roomCacheLogic';
import { mergeChatMessages } from '../shared/chatText';
import { shownAlbumMessages, viewedReadMark } from '../shared/unreadChat';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

function message(id: string, createdAt: number, extra: Partial<CacheMessageLike> = {}): CacheMessageLike {
  return { id, roomId: 'r', userId: 'other', createdAt, seq: createdAt, ...extra };
}

describe('round 13 chat client', () => {
  it('compares plain message values without treating undefined fields as changes', () => {
    const local = { id: 'm1', text: 'hi', reactions: [{ userId: 'a', emoji: 'x' }], localUri: undefined };
    const fetched = JSON.parse(JSON.stringify(local)) as typeof local;
    expect(plainValuesEqual(local, fetched)).toBe(true);
    expect(plainValuesEqual(local, { ...fetched, text: 'edited' })).toBe(false);
    expect(plainValuesEqual({ at: new Date(1) }, { at: new Date(1) })).toBe(false);
    const cyclic: Record<string, unknown> = { id: 'm1' };
    cyclic.self = cyclic;
    const cyclicCopy: Record<string, unknown> = { id: 'm1' };
    cyclicCopy.self = cyclicCopy;
    expect(plainValuesEqual(cyclic, cyclicCopy)).toBe(false);
  });

  it('keeps the on screen message object when a fetched copy is identical', () => {
    const current = [message('m1', 1), message('m2', 2), message('m3', 3)];
    const fetched = JSON.parse(JSON.stringify(current.slice(1))) as CacheMessageLike[];
    expect(fresherMessage(current[1]!, fetched[0]!)).toBe(current[1]);
    expect(mergeFetchedMessages(current, fetched, current)).toBe(current);
    expect(mergeCachedWithFresh(current, fetched).messages).toBe(current);
    const edited = [{ ...fetched[0]!, text: 'edited', editedAt: 9 }, fetched[1]!];
    const merged = mergeFetchedMessages(current, edited, current);
    expect(merged).not.toBe(current);
    expect(merged[1]).toBe(edited[0]);
    expect(merged[2]).toBe(current[2]);
  });

  it('keeps the room object when a duplicate message update changes nothing', () => {
    const lastMessage = message('m2', 2);
    const rooms = [{
      id: 'r', unread: 1, mentionUnread: 0, lastMessage, wallpaper: null, icon: null,
    }];
    const duplicate = JSON.parse(JSON.stringify(lastMessage)) as CacheMessageLike;
    expect(applyMessageUpdateToRooms(rooms, duplicate)).toBe(rooms);
    const edited = { ...duplicate, text: 'edited' };
    const next = applyMessageUpdateToRooms(rooms, edited);
    expect(next).not.toBe(rooms);
    expect(next[0]?.lastMessage).toBe(edited);
  });

  it('keeps the coach message list when incoming messages are all duplicates', () => {
    const current = [
      { id: 'c1', role: 'user' as const, content: 'hi', createdAt: 1, clientMessageId: 'k1' },
      { id: 'c2', role: 'assistant' as const, content: 'hello', createdAt: 2, clientMessageId: 'k2' },
    ];
    const duplicates = JSON.parse(JSON.stringify(current)) as typeof current;
    expect(mergeChatMessages(current, duplicates)).toBe(current);
    expect(mergeChatMessages(current, [])).toBe(current);
    const optimistic = [{ id: 'local-k3', role: 'user' as const, content: 'yo', createdAt: 3, clientMessageId: 'k3' }];
    const confirmed = [{ id: 'c3', role: 'user' as const, content: 'yo', createdAt: 3, clientMessageId: 'k3' }];
    expect(mergeChatMessages(optimistic, confirmed)).toEqual(confirmed);
    const unsorted = [current[1]!, current[0]!];
    expect(mergeChatMessages(unsorted, []).map(item => item.id)).toEqual(['c1', 'c2']);
  });

  it('walks viewed messages in order without changing the read mark rules', () => {
    const messages = [
      { id: 'm1', userId: 'other', createdAt: 10, seq: 1 },
      { id: 'm2', userId: 'me', createdAt: 11, seq: 2 },
      { id: 'm3', userId: 'other', createdAt: 12, seq: 3 },
      { id: 'm4', userId: 'other', createdAt: 13, seq: 4 },
    ];
    expect(viewedReadMark(messages, new Set(['m1', 'm3']), 0, 'me', 0)).toEqual({ at: 12, seq: 3 });
    expect(viewedReadMark(messages, new Set(['m1', 'm4']), 0, 'me', 0)).toEqual({ at: 10, seq: 1 });
    expect(viewedReadMark([...messages].reverse(), new Set(['m1', 'm3', 'm4']), 0, 'me', 0))
      .toEqual({ at: 13, seq: 4 });
    const sameTime = [
      { id: 'a', userId: 'other', createdAt: 10 },
      { id: 'b', userId: 'other', createdAt: 10 },
    ];
    expect(viewedReadMark(sameTime, new Set(['a']), 0, 'me')).toEqual({ at: 0, seq: undefined });
    expect(viewedReadMark(sameTime, new Set(['a', 'b']), 0, 'me')).toEqual({ at: 10, seq: undefined });
  });

  it('shows album tiles in album order from sorted and unsorted rows', () => {
    const sorted = [0, 1, 2, 3, 4, 5].map(index => ({
      id: `p${index}`, userId: 'other', createdAt: index, albumIndex: index,
    }));
    expect(shownAlbumMessages(sorted).map(item => item.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(shownAlbumMessages([...sorted].reverse(), true).map(item => item.id))
      .toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('skips identical room lists and duplicate socket updates in the screen', () => {
    expect(roomChat).toContain('return plainValuesEqual(previous, candidate) ? previous : candidate;');
    expect(roomChat).toContain('merged.every((room, index) => room === roomsRef.current[index])');
    expect(roomChat).toContain('if (plainValuesEqual(existing, mergedMessage)) return current;');
    expect(roomChat).toContain('if (plainValuesEqual(current[index], mergedMessage) && base === current) return current;');
    expect(roomChat).toContain('if (merged === current) return current;');
    expect(roomChat).toContain('return changed ? next : merged;');
  });

  it('does not scan every message for heavy mode when no album is viewable', () => {
    expect(roomChat).toContain('const heavy = heavyChatRef.current;');
    expect(roomChat).toContain('shownAlbum = mediaBatchIdentity(item.message) ? [...item.messages].sort(compareMediaBatchOrder).slice(0, 4) : shownAlbumMessages(item.messages, heavy);');
    expect(roomChat).not.toContain("messagesRef.current.filter(message => message.kind === 'image'");
    expect(roomChat).toContain('existing.message = mediaBatch ? ([existing.message, message].sort(compareMediaBatchOrder)[0] ?? message) : albumCanonicalMessage([existing.message, message]) ?? message;');
    expect(roomChat).toContain('const memberNamesRef = useRef<string[]>([]);');
  });
});
