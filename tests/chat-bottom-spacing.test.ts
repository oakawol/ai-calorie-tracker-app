import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roomChatListBottomPadding } from '../shared/chatKeyboard';
import { chatDistanceFromEnd, shouldSnapChatToEndOnLayoutChange } from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('room chat bottom: only visible overlays reserve extra space', () => {
  it.each([
    [false, false, false, 8],
    [true, false, false, 12],
    [false, true, false, 76],
    [true, true, false, 76],
    [false, false, true, 76],
    [true, false, true, 12],
    [false, true, true, 76],
    [true, true, true, 76],
  ] as const)('keyboard=%s upload=%s jump=%s -> %dpt', (keyboard, upload, jump, expected) => {
    expect(roomChatListBottomPadding(keyboard, upload, jump)).toBe(expected);
  });

  it('reproduces the measured blank space at the real scroll end and removes 68pt', () => {
    const viewport = 540;
    const rows = 1100;
    const oldPadding = 76;
    const newPadding = roomChatListBottomPadding(false, false, false);
    const end = rows + newPadding - viewport;
    expect(chatDistanceFromEnd(rows + newPadding, viewport, end)).toBe(0);
    expect(viewport - (rows - end)).toBe(8);
    expect(oldPadding - newPadding).toBe(68);
  });

  it('preserves true-end following during upload appearance without yanking dragged or reading history', () => {
    const delta = roomChatListBottomPadding(false, true, false) - roomChatListBottomPadding(false, false, false);
    expect(shouldSnapChatToEndOnLayoutChange({ atBottom: true, distanceBefore: 0, distanceAfter: delta })).toBe(true);
    expect(shouldSnapChatToEndOnLayoutChange({ atBottom: true, distanceBefore: 0, distanceAfter: delta, dragging: true })).toBe(false);
    expect(shouldSnapChatToEndOnLayoutChange({ atBottom: true, distanceBefore: 40, distanceAfter: 40 + delta })).toBe(false);
    expect(shouldSnapChatToEndOnLayoutChange({ atBottom: false, distanceBefore: 200, distanceAfter: 200 + delta })).toBe(false);
  });

  it('drives padding from the same room-scoped upload and jump-pill conditions used to render them', () => {
    expect(screen).toContain('const roomUploadBarVisible = (activeAlbumUpload?.roomId === activeRoom.id) || uploadProgress?.roomId === activeRoom.id;');
    expect(screen).toContain('const showBelowPill = !showRoomSearch && (newBelowCount > 0 || hiddenBelowItems > 0);');
    expect(screen).toContain('const showUnreadAbovePill = !showRoomSearch && unreadRemaining > 0 && chatAtBottom && !unreadDividerVisible && !!unreadAnchor && newBelowCount === 0 && hiddenBelowItems === 0;');
    expect(screen).toContain('roomChatListBottomPadding(keyboardOpen, roomUploadBarVisible, showUnreadAbovePill || showBelowPill)');
    expect(screen).toContain('paddingBottom: chatListBottomPadding');
    expect(screen).toContain('{showUnreadAbovePill && !!unreadAnchor && (');
    expect(screen).toContain('{showBelowPill && (');
    expect(screen).not.toContain('paddingBottom: keyboardOpen && !roomUploadBarVisible ? 12 : 76');
    expect(screen).toContain('onContentSizeChange={(_width, height) => {');
    expect(screen).toContain('scrollChatToEndIfNeeded(false, distanceBefore);');
  });
});
