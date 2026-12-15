import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HEADER_PRESENCE_ACTION_ANIMATION_MS,
  shouldHideHeaderPresenceActions,
} from '../shared/headerPresenceActions';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('header presence actions', () => {
  it('hides music and search only while another member records or types', () => {
    expect(shouldHideHeaderPresenceActions(0, 0)).toBe(false);
    expect(shouldHideHeaderPresenceActions(1, 0)).toBe(true);
    expect(shouldHideHeaderPresenceActions(0, 1)).toBe(true);
    expect(shouldHideHeaderPresenceActions(2, 3)).toBe(true);
  });

  it('animates both header actions away and back without removing back avatar title or menu', () => {
    expect(HEADER_PRESENCE_ACTION_ANIMATION_MS).toBe(260);
    expect(roomChat).toContain('const hideHeaderPresenceActions = shouldHideHeaderPresenceActions(activeRecorderCount, activeTyperCount);');
    expect(roomChat).toContain('toValue: hideHeaderPresenceActions ? 0 : 1');
    expect(roomChat.match(/<HeaderPresenceActionSlot/g)).toHaveLength(2);
    expect(roomChat).toContain('accessibilityLabel="Music party"');
    expect(roomChat).toContain('accessibilityLabel="Search in room"');
    expect(roomChat).toContain('accessibilityLabel="Back to Social list"');
    expect(roomChat).toContain('accessibilityLabel="Change group icon"');
    expect(roomChat).toContain('accessibilityLabel="Room members and invite code"');
    expect(roomChat).toContain('accessibilityLabel="Room options"');
    expect(roomChat).toContain("pointerEvents={hidden ? 'none' : 'auto'}");
  });
});
