import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatClockLabel, chatDayLabel, chatTimeLabel } from '../shared/dates';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('compact chat preserves functionality', () => {
  it('uses clock time inside bubbles and retains day dividers and list date labels', () => {
    const yesterday = new Date(2026, 11, 20, 10, 21).getTime();
    const today = new Date(2026, 11, 21, 11, 0);
    expect(chatDayLabel(yesterday, 'weekday', today)).toBe('Yesterday');
    expect(chatTimeLabel(yesterday, today)).toBe('Yesterday');
    expect(chatClockLabel(yesterday)).not.toBe('Yesterday');
    expect(screen).toContain('chatClockLabel(message.createdAt)');
    expect(screen).toContain('timeLabel(room.lastMessage.createdAt)');
    expect(screen).toContain('{showDay && (');
  });
  it('does not outline unboxed emoji in custom incoming bubbles but preserves highlights', () => {
    expect(screen).toContain('bareMedia || bareEmoji');
    expect(screen).toContain('!own && activeTheme && !bareMedia && !bareEmoji');
    expect(screen).toContain('borderColor: unreadHighlighted ? UNREAD_ACCENT');
  });
  it('uses one header surface, retains custom palette, keeps controls and secret indicator', () => {
    expect(screen).toContain("showWallpaperPhoto ? '#181818' : activeTheme?.bgColors[0] ?? presetWallpaper?.bg ?? dm.bg");
    expect(screen).toContain('backgroundColor: headerBackground');
    expect(screen).not.toContain('HeaderPresenceActionSlot');
    expect(screen).toContain('accessibilityLabel="Secret chat on"');
    expect(screen).toContain('onDismiss={finishProfileHandoff}');
  });
  it('guards album tray result by room session and draft identity', () => {
    expect(screen).toContain('openRoomTokenRef.current !== roomToken');
    expect(screen).toContain('current.id === albumDraft.id');
    expect(screen).toContain('openRoomTokenRef.current === draft.roomToken');
  });
});
