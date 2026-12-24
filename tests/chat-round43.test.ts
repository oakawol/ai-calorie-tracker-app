import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatToggleBlockedByQueue, chatToggleCommand } from '../shared/chatCommands';
import { chatSlideInClaimed, claimChatSlideIn } from '../shared/chatSlideIn';
import {
  mentionQueryForDraft,
  mentionedNames,
  parseRichTextSegments,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('round43 toggle queue order', () => {
  it('refuses a change while this room has queued sends', () => {
    const secret = chatToggleCommand('/secret')!;
    const silent = chatToggleCommand('/silent on')!;
    expect(chatToggleBlockedByQueue(secret, false, ['room1'], 'room1')).toBe(true);
    expect(chatToggleBlockedByQueue(silent, undefined, ['room2', 'room1'], 'room1')).toBe(true);
    expect(chatToggleBlockedByQueue(secret, false, ['room2'], 'room1')).toBe(false);
    expect(chatToggleBlockedByQueue(secret, false, [], 'room1')).toBe(false);
  });

  it('lets a repeat of the current value pass', () => {
    expect(chatToggleBlockedByQueue(chatToggleCommand('/secret')!, true, ['room1'], 'room1')).toBe(false);
    expect(chatToggleBlockedByQueue(chatToggleCommand('/unsilent')!, false, ['room1'], 'room1')).toBe(false);
  });

  it('checks the message queue and video uploads before applying', () => {
    const runner = screen.slice(
      screen.indexOf('const runChatToggleCommand'),
      screen.indexOf('const sendText'),
    );
    expect(runner).toContain('queueRef.current.map(entry => entry.roomId)');
    expect(runner).toContain("videoUploadsRef.current.filter(record => record.state !== 'done'");
    expect(runner).toContain('chatToggleBlockedByQueue(command, previous, queuedRoomIds, roomId)');
    expect(runner.indexOf('chatToggleBlockedByQueue')).toBeLessThan(runner.indexOf('applyRooms('));
    expect(runner).toContain('Wait for queued messages in this chat to send first.');
  });
});

describe('round43 pending notification fresh list', () => {
  it('opens only from the fresh server list', () => {
    const pending = screen.slice(
      screen.indexOf('const tryOpenPendingRoom'),
      screen.indexOf('const tryOpenPendingRoomRef'),
    );
    expect(pending).not.toContain('void openRoom(room)');
    expect(pending).toContain('const freshRoom = freshRooms.find(item => item.id === pending)');
    expect(pending).toContain('if (freshRoom && !freshRoom.secret && !localRoom?.secret) void openRoom(freshRoom)');
    expect(screen).toContain('Promise<ChatRoom[] | null>');
    expect(screen).toContain('return result.rooms;');
  });

  it('keeps the local secret guard and exact entry recheck', () => {
    const pending = screen.slice(
      screen.indexOf('const tryOpenPendingRoom'),
      screen.indexOf('const tryOpenPendingRoomRef'),
    );
    expect(pending).toContain('if (room?.secret)');
    expect(pending).toContain('currentEntry.setAt !== entry.setAt');
    expect(pending).toContain('pendingChatRoomForAccount(currentEntry, generationAccountRef.current)');
  });
});

describe('round43 mention unicode bare domains', () => {
  const names = ['Aviral', 'Sam'];
  const links = [
    'see münchen.de/@Aviral',
    'see xn--mnchen-3ya.de/@Aviral',
    'see example.xn--p1ai/@everyone',
    'see пример.рф/@Sam',
    'see भारत.भारत/@Aviral',
    'see example.भारत/@everyone',
    'see sub.भारत.भारत:8080/path/@Sam?next=@everyone',
    'see cafe\u0301.example/@Aviral',
  ];

  it('skips mentions inside unicode and punycode bare domains', () => {
    for (const text of links) {
      expect(mentionedNames(text, names), text).toEqual([]);
      expect(parseRichTextSegments(text, names).some(segment => segment.mention), text).toBe(false);
    }
  });

  it('still mentions people outside the link', () => {
    expect(mentionedNames('भारत.भारत/@Sam hi @Aviral', names)).toEqual(['aviral']);
    expect(mentionedNames('example.xn--p1ai/path hi @everyone', names)).toEqual(['everyone']);
    expect(mentionedNames('mail dost@münchen.de @everyone', names)).toEqual(['everyone']);
  });

  it('keeps suggestions quiet inside the same links', () => {
    expect(mentionQueryForDraft('see münchen.de/@Av')).toBeNull();
    expect(mentionQueryForDraft('see example.xn--p1ai/@Av')).toBeNull();
    expect(mentionQueryForDraft('see пример.рф/@Av')).toBeNull();
    expect(mentionQueryForDraft('see भारत.भारत/@Av')).toBeNull();
    expect(mentionQueryForDraft('see भारत.भारत hi @Av')).toBe('av');
  });
});

describe('round43 fresh slide play once', () => {
  it('claims each room message once', () => {
    const key = 'round43-room:round43-message';
    expect(chatSlideInClaimed(key)).toBe(false);
    expect(claimChatSlideIn(key)).toBe(true);
    expect(chatSlideInClaimed(key)).toBe(true);
    expect(claimChatSlideIn(key)).toBe(false);
    expect(claimChatSlideIn('round43-room:other-message')).toBe(true);
    expect(claimChatSlideIn('')).toBe(false);
  });

  it('starts a remounted fresh row settled', () => {
    const slide = screen.slice(
      screen.indexOf('function SlideInMessage'),
      screen.indexOf('type RoomComposerHandle'),
    );
    expect(slide).toContain('chatSlideInClaimed(slideKey)');
    expect(slide).toContain('fresh && !playedBeforeMount && !reducedMotion ? 0 : 1');
    expect(slide).toContain('if (!claimChatSlideIn(slideKey))');
    expect(screen).toContain('slideKey={`${room.id}:${message.id}`}');
  });
});
