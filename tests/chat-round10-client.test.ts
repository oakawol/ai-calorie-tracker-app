import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mentionedNames, parseRichTextSegments } from '../shared/roomChatLogic';
import { applyTypingEvent, pruneTypers } from '../shared/typingPresence';
import { applyVoiceRecordingEvent, pruneVoiceRecorders } from '../shared/voiceRecordingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('round 10 chat client', () => {
  it('keeps presence state identical for fresh heartbeats and absent stops', () => {
    const typing = applyTypingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', typing: true }, 1000);
    expect(applyTypingEvent(typing, { roomId: 'r', userId: '1', displayName: 'Aviral', typing: true }, 3000)).toBe(typing);
    expect(applyTypingEvent(typing, { roomId: 'r', userId: '2', displayName: 'Dost', typing: false }, 3000)).toBe(typing);
    const refreshed = applyTypingEvent(typing, { roomId: 'r', userId: '1', displayName: 'Aviral', typing: true }, 5000);
    expect(refreshed).not.toBe(typing);
    expect(pruneTypers(refreshed, 9499)).toBe(refreshed);
    expect(pruneTypers(refreshed, 9501)).toEqual({});
    const renamed = applyTypingEvent(typing, { roomId: 'r', userId: '1', displayName: 'New Name', typing: true }, 2000);
    expect(renamed.r?.['1']?.displayName).toBe('New Name');

    const recording = applyVoiceRecordingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', recording: true }, 1000);
    expect(applyVoiceRecordingEvent(recording, { roomId: 'r', userId: '1', displayName: 'Aviral', recording: true }, 5000)).toBe(recording);
    expect(applyVoiceRecordingEvent(recording, { roomId: 'r', userId: '2', displayName: 'Dost', recording: false }, 5000)).toBe(recording);
    const recordingRefreshed = applyVoiceRecordingEvent(recording, { roomId: 'r', userId: '1', displayName: 'Aviral', recording: true }, 9000);
    expect(recordingRefreshed).not.toBe(recording);
    expect(pruneVoiceRecorders(recordingRefreshed, 20999)).toBe(recordingRefreshed);
    expect(pruneVoiceRecorders(recordingRefreshed, 21001)).toEqual({});
  });

  it('finds a later valid mention after an invalid first match', () => {
    expect(parseRichTextSegments('@Avirals @Aviral hi', ['Aviral'])).toEqual([
      { text: '@Avirals ' },
      { text: '@Aviral', mention: true },
      { text: ' hi' },
    ]);
    expect(mentionedNames('@Avirals @Aviral and @everyone', ['Aviral'])).toEqual(['aviral', 'everyone']);
  });

  it('keeps mention and url parsing order and trailing punctuation', () => {
    expect(parseRichTextSegments('Hi @Gym Dost dekho https://example.com/a.', ['Gym Dost', 'Aviral'])).toEqual([
      { text: 'Hi ' },
      { text: '@Gym Dost', mention: true },
      { text: ' dekho ' },
      { text: 'https://example.com/a', url: 'https://example.com/a' },
      { text: '.' },
    ]);
    expect(parseRichTextSegments('@Aviral Kumarx @Aviral ok', ['Aviral Kumar', 'Aviral'])).toEqual([
      { text: '@Aviral', mention: true },
      { text: ' Kumarx ' },
      { text: '@Aviral', mention: true },
      { text: ' ok' },
    ]);
    expect(parseRichTextSegments('see https://example.com/@Aviral end', ['Aviral'])).toEqual([
      { text: 'see ' },
      { text: 'https://example.com/@Aviral', url: 'https://example.com/@Aviral' },
      { text: ' end' },
    ]);
    expect(parseRichTextSegments('', ['Aviral'])).toEqual([]);
    expect(parseRichTextSegments('plain text', ['Aviral'])).toEqual([{ text: 'plain text' }]);
  });

  it('repaints only fresh or highlighted rows and clears fresh state', () => {
    expect(roomChat).toContain('prev.fresh === next.fresh');
    expect(roomChat).toContain('prev.highlighted === next.highlighted');
    expect(roomChat).toContain('fresh={item.kind === \'message\' || item.kind === \'album\' ? freshIds.has(item.message.id) : false}');
    expect(roomChat).toContain('item.messages.some(entry => unreadHighlight.has(entry.id))');
    expect(roomChat).toContain('a.firstOfRun === b.firstOfRun && a.lastOfRun === b.lastOfRun');
    expect(roomChat).toContain('setTimeout(() => { if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured)) setFreshIds(new Set()); }, 700);');
  });

  it('memoises heavy chat selection and passes notification busy to social rows', () => {
    expect(roomChat).toContain('const heavyChat = useMemo(');
    expect(roomChat).toContain('const visibleDisplayItems = heavyWindow.visible;');
    expect(roomChat).toContain('notificationBusy={expandedRoomActionsId === room.id && notificationBusy}');
    expect(roomChat).toContain('void notificationBusy;');
  });
});
