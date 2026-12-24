import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ownReadCursorIds } from '../shared/unreadChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('unread opening and Android chat load', () => {
  it('own read cursor from another device covers loaded rows by sequence', () => {
    const messages = [
      { id: 'a', userId: 'other', createdAt: 100, seq: 1 },
      { id: 'b', userId: 'other', createdAt: 100, seq: 2 },
      { id: 'c', userId: 'me', createdAt: 101, seq: 3 },
      { id: 'd', userId: 'other', createdAt: 102, seq: 4 },
    ];
    expect(ownReadCursorIds(messages, 'me', 100, 2)).toEqual(['a', 'b']);
  });

  it('unread chat opens at first unread and album bubble counts whole album', () => {
    expect(screen).toContain('jumpToMessageRef.current(latest.anchorId, true)');
    expect(screen).toContain("item.kind === 'album' ? item.messages.map(message => message.id)");
    expect(screen).toContain('const arrivalShown = true;');
  });

  it('Android renders fewer heavy rows and primes fewer media files', () => {
    expect(screen).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
    expect(screen).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(screen).toContain("windowSize={Platform.OS === 'android' ? 5 : 7}");
    expect(screen).toContain('messages.slice(-8)');
    expect(screen).toContain('cachePolicy="memory-disk"');
    expect(screen).not.toContain('cachePolicy="disk"');
  });
});
