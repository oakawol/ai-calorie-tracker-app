import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyTypingEvent, pruneTypers, typingLabel } from '../shared/typingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('typing presence', () => {
  it('tracks multiple typers and expiry', () => {
    let state = applyTypingEvent({}, { roomId: 'r', userId: '1', displayName: 'Aviral', typing: true }, 1000);
    state = applyTypingEvent(state, { roomId: 'r', userId: '2', displayName: 'Dost', typing: true }, 1000);
    expect(typingLabel(Object.values(state.r ?? {}))).toBe('Aviral and Dost typing…');
    expect(pruneTypers(state, 5600)).toEqual({});
  });

  it('shows bubble header and list status with recording priority', () => {
    expect(roomChat).toContain('TypingBubble');
    expect(roomChat).toContain('ChatPresenceLane');
    expect(roomChat).toContain('ListFooterComponent={(');
    expect(roomChat.indexOf('ListFooterComponent')).toBeLessThan(roomChat.indexOf('<ChatPresenceLane'));
    expect(roomChat.indexOf('<ChatPresenceLane')).toBeLessThan(roomChat.indexOf('{voicePreview ? ('));
    const lane = roomChat.slice(roomChat.indexOf('function ChatPresenceLane'), roomChat.indexOf('function durationLabel'));
    expect(lane).not.toContain("position: 'absolute'");
    expect(lane).toContain('marginTop: compact ? 6 : 8');
    expect(lane).toContain('paddingBottom: compact ? 2 : 4');
    expect(lane).toContain('minHeight: compact ? 60 : 68');
    expect(roomChat).toContain('typingLabel(Object.values(typersByRoom[activeRoom.id]');
    expect(roomChat).toContain('typingLabel(roomTypers)');
    expect(roomChat.indexOf('voiceRecordingLabel(roomRecorders)')).toBeLessThan(roomChat.indexOf('typingLabel(roomTypers)'));
  });
});
