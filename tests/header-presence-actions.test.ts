import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HEADER_PRESENCE_ACTION_ANIMATION_MS,
  shouldHideHeaderPresenceActions,
} from '../shared/headerPresenceActions';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('header presence actions', () => {
  it('hides right actions only while another member records or types', () => {
    expect(shouldHideHeaderPresenceActions(0, 0)).toBe(false);
    expect(shouldHideHeaderPresenceActions(1, 0)).toBe(true);
    expect(shouldHideHeaderPresenceActions(0, 1)).toBe(true);
    expect(shouldHideHeaderPresenceActions(2, 3)).toBe(true);
  });

  it('keeps all right header actions available during active presence', () => {
    expect(HEADER_PRESENCE_ACTION_ANIMATION_MS).toBe(260);
    expect(roomChat).not.toContain('const hideHeaderPresenceActions');
    expect(roomChat).not.toContain('headerPresenceActionProgress');
    expect(roomChat).not.toContain('<HeaderPresenceActionSlot');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
    expect(roomChat).toContain('placeholder="Search in chat"');
    expect(roomChat).toContain('accessibilityLabel="Close search"');
    expect(roomChat).toContain('accessibilityLabel="Back to Social list"');
    expect(roomChat).toContain('accessibilityLabel="View profile photo" disabled={!headerPeer} onPress={viewHeaderPeer}');
    expect(roomChat.match(/accessibilityLabel="Open chat profile"/g)).toHaveLength(2);
    const centered = roomChat.slice(roomChat.indexOf('accessibilityLabel="Compact centered chat header"'), roomChat.indexOf('{showRoomSearch ? (\n        <RoomMessageSearch'));
    expect(centered).toContain('accessibilityLabel="Open chat profile"');
    expect(centered).toContain('accessibilityLabel="Chat menu"');
    expect(centered).not.toContain('Search in chat');
    expect(centered).toContain('!!activeRoom.secret && <Lock accessibilityLabel="Secret chat on"');
    expect(centered).toContain('accessibilityLabel={status.label}');
    expect(centered).not.toContain('Secret ·');
    expect(roomChat).toContain('accessibilityLabel="Chat menu" hitSlop={0} onPress={() => { profileHandoffRef.current = null; setShowMembers(true); }}');
    expect(roomChat).toContain('onSearch={() => handoffRoomProfile(() => setShowRoomSearch(true))}');
  });
});
