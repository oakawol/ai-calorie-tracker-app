import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  insertMessageInOrder,
  mergeMissingMessages,
  type CacheMessageLike,
} from '../shared/roomCacheLogic';
import { mergeChatMessages } from '../shared/chatText';
import { nextPresenceExpiryAt } from '../shared/typingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const aiChat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');

function message(id: string, seq: number, createdAt = seq): CacheMessageLike {
  return { id, roomId: 'r', userId: 'other', createdAt, seq };
}

describe('round 14 chat client', () => {
  it('inserts a delayed socket message in sequence order, not at the end', () => {
    const current = [message('m1', 1, 100), message('m3', 3, 100), message('m4', 4, 101)];
    const inserted = insertMessageInOrder(current, message('m2', 2, 100));
    expect(inserted.map(item => item.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(insertMessageInOrder(current, message('m5', 5, 102)).map(item => item.id))
      .toEqual(['m1', 'm3', 'm4', 'm5']);
    expect(insertMessageInOrder(current, message('m3', 3, 100))).toBe(current);
    const queued = { ...message('local-q', 0, 200), seq: undefined, queued: true };
    expect(insertMessageInOrder([...current, queued], message('m5', 5, 102)).map(item => item.id))
      .toEqual(['m1', 'm3', 'm4', 'm5', 'local-q']);
  });

  it('merges missing messages by sequence and keeps identity when nothing is new', () => {
    const current = [message('m2', 2, 100), message('m4', 4, 100)];
    const merged = mergeMissingMessages(current, [
      message('m4', 4, 100),
      message('m1', 1, 100),
      message('m3', 3, 100),
      message('m3', 3, 100),
    ]);
    expect(merged.map(item => item.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(mergeMissingMessages(merged, [message('m2', 2, 100)])).toBe(merged);
    const unsorted = [message('m2', 2), message('m1', 1)];
    expect(mergeMissingMessages(unsorted, []).map(item => item.id)).toEqual(['m1', 'm2']);
  });

  it('replaces many optimistic coach messages without changing merge rules', () => {
    const current = Array.from({ length: 50 }, (_, index) => ({
      id: `local-${index}`,
      role: 'user' as const,
      content: `q${index}`,
      createdAt: index,
      clientMessageId: `k${index}`,
    }));
    const confirmed = current.slice(40).map((item, offset) => ({
      ...item,
      id: `server-${40 + offset}`,
    }));
    const merged = mergeChatMessages(current, confirmed);
    expect(merged).toHaveLength(50);
    expect(merged[49]?.id).toBe('server-49');
    expect(mergeChatMessages(merged, confirmed)).toBe(merged);
    const unsorted = [merged[2]!, merged[0]!, merged[1]!];
    expect(mergeChatMessages(unsorted, []).map(item => item.createdAt)).toEqual([0, 1, 2]);
  });

  it('finds the next typing or recording expiry for one prune timer', () => {
    expect(nextPresenceExpiryAt({}, {})).toBeNull();
    expect(nextPresenceExpiryAt(
      { r1: { a: { expiresAt: 9000 }, b: { expiresAt: 5000 } } },
      { r2: { c: { expiresAt: 7000 } } },
    )).toBe(5000);
    expect(roomChat).toContain('const nextExpiryAt = nextPresenceExpiryAt(typersByRoom, voiceRecorders);');
    expect(roomChat).not.toContain('setInterval(() => { setVoiceRecorders(current => pruneVoiceRecorders(current));');
  });

  it('uses ordered inserts and missing-message merges in the room screen', () => {
    expect(roomChat).toContain('return insertMessageInOrder(current, event.message);');
    expect(roomChat).toContain('setMessages(current => restoreRoomReplyQuotes(refreshAlbumCountsAfterRestore(insertMessageInOrder(current, restored), restored), restored));');
    expect(roomChat).toContain('const merged = mergeMissingMessages(current, incoming, atFetchStart);');
    expect(roomChat).not.toContain('if (!merged.some(old => old.id === item.id)) merged.push(item);');
    expect(roomChat).toContain('mergeOpeningRoomCache(cachedMessages, current, queuedHere(), room.id)');
  });

  it('keeps message identity on nickname save and identical coach lists', () => {
    const nickname = roomChat.split('onNicknameSaved={')[1]!.split('onToast=')[0];
    expect(nickname).not.toContain('roomMessages(');
    expect(nickname).toContain('if (senderName === item.senderName && (!replyName || replyName === item.replyTo?.senderName)) return;');
    expect(roomChat).not.toContain('const fetched = result.messages.find(next => next.id === item.id);');
    expect(aiChat).toContain('plainValuesEqual(current, result.conversations) ? current : result.conversations');
    expect(aiChat).toContain('plainValuesEqual(current, result) ? current : result');
    expect(aiChat).toContain('plainValuesEqual(current, candidate) ? current : candidate');
  });
});
