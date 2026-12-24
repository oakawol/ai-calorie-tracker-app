import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAT_BUBBLE_TAIL_PATH, groupedTextBubbleCorners, showGroupedTextTail } from '../shared/chatBubbleGeometry';
import { DM_CHAT_DARK, DM_CHAT_LIGHT, contrastRatio } from '../shared/chatContrast';
import { sameMinuteChatRun } from '../shared/mediaBatch';
import { chatClockLabel } from '../shared/dates';

const source = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('iMessage V2 grouped text geometry', () => {
  it('mirrors the sender-side connected corners, preserving the other side', () => {
    expect(groupedTextBubbleCorners(true, true, false)).toEqual({ borderTopLeftRadius: 19, borderTopRightRadius: 19, borderBottomLeftRadius: 19, borderBottomRightRadius: 7 });
    expect(groupedTextBubbleCorners(true, false, true)).toEqual({ borderTopLeftRadius: 19, borderTopRightRadius: 7, borderBottomLeftRadius: 19, borderBottomRightRadius: 8 });
    expect(groupedTextBubbleCorners(false, false, true)).toEqual({ borderTopLeftRadius: 7, borderTopRightRadius: 19, borderBottomLeftRadius: 8, borderBottomRightRadius: 19 });
  });
  it('only shows a curved tail on last ordinary solid text bubble', () => {
    for (const palette of [DM_CHAT_DARK, DM_CHAT_LIGHT]) {
      expect(showGroupedTextTail('text', true, false, false, palette.own)).toBe(true);
      expect(showGroupedTextTail('text', true, false, false, palette.other)).toBe(true);
      expect(showGroupedTextTail('text', false, false, false, palette.own)).toBe(false);
      expect(showGroupedTextTail('text', true, true, false, palette.own)).toBe(false);
      expect(showGroupedTextTail('text', true, false, true, palette.own)).toBe(false);
      for (const kind of ['image', 'video', 'voice', 'document', 'game', 'steps', 'system']) {
        expect(showGroupedTextTail(kind, true, false, false, palette.own)).toBe(false);
      }
      expect(contrastRatio(palette.ownText, palette.own)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.otherText, palette.other)).toBeGreaterThanOrEqual(4.5);
    }
    expect(showGroupedTextTail('text', true, false, false, 'rgba(12, 24, 36, 0.8)')).toBe(false);
    expect(CHAT_BUBBLE_TAIL_PATH).toMatch(/C.*Q.*C/);
  });
  it('retains the same minute sender run and actual local 12-hour timestamps', () => {
    const time = new Date(2026, 11, 24, 19, 36).getTime();
    const first = { id: 'one', userId: 'sender', kind: 'text', createdAt: time };
    expect(sameMinuteChatRun(first, { ...first, id: 'two', createdAt: time + 30000 })).toBe(true);
    expect(sameMinuteChatRun(first, { ...first, id: 'two', userId: 'other' })).toBe(false);
    expect(sameMinuteChatRun(first, { ...first, id: 'two', createdAt: time + 60000 })).toBe(false);
    expect(chatClockLabel(time)).toBe('7:36 pm');
    expect(source).toContain("message.kind !== 'system' && firstOfRun");
    expect(source).toContain("own && (lastOfRun || tick === 'queued')");
    expect(source).toContain('chatClockLabel(message.createdAt)');
    expect(source).toContain('<View style={[styles.dayChip, activeTheme?.premiumArt && { backgroundColor: WALLPAPER_CONTRAST.pillBackground }]}>');
    expect(source.match(/dayChip: \{[^}]*\}/)?.[0]).not.toContain('backgroundColor');
  });
  it('removes the external row avatar only from two-member incoming chats', () => {
    expect(source).toContain("!own && room.memberCount !== 2 && message.kind !== 'voice'");
    expect(source).toContain('width: 28, height: lastOfRun ? 28 : 0');
    expect(source).toContain('activeRoom?.memberCount ?? 0');
    expect(source).toContain('<VoiceBubble roomId={room.id}');
    expect(source).toContain('accessibilityLabel="View profile photo"');
    expect(source).toContain('paddingHorizontal: 14, paddingTop: 8');
  });
  it('installs the tail within the bubble, without hit testing or layout shifts', () => {
    const tail = source.slice(source.indexOf('{bubbleTail && ('), source.indexOf('{!!message.forwarded && !message.deleted && (', source.indexOf('{bubbleTail && (')));
    expect(tail).toContain('pointerEvents="none"');
    expect(tail).toContain('accessible={false}');
    expect(tail).toContain('fill={bubbleFill}');
    expect(source).toContain("bubbleTail: { position: 'absolute'");
    expect(source).toContain("bubbleTailOwn: { right: -7 }");
    expect(source).toContain('bubbleTailOther: { left: -7, transform: [{ scaleX: -1 }] }');
    expect(tail).not.toContain('onPress');
  });
});
