import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LAST_SEEN_ISLAND_EXPAND_MS,
  LAST_SEEN_ISLAND_HOLD_MS,
  LAST_SEEN_ISLAND_SHRINK_MS,
  shouldShowAndroidLastSeenIsland,
} from '../shared/androidLastSeenIsland';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const island = readFileSync('client/AndroidLastSeenIsland.tsx', 'utf8');

describe('Android last seen island', () => {
  it('shows only on Android and only for last seen', () => {
    expect(shouldShowAndroidLastSeenIsland('android', 'lastSeen')).toBe(true);
    expect(shouldShowAndroidLastSeenIsland('ios', 'lastSeen')).toBe(false);
    expect(shouldShowAndroidLastSeenIsland('android', 'active')).toBe(false);
    expect(shouldShowAndroidLastSeenIsland('android', 'typing')).toBe(false);
    expect(shouldShowAndroidLastSeenIsland('android', 'group')).toBe(false);
    expect(shouldShowAndroidLastSeenIsland('android', undefined)).toBe(false);
  });

  it('expands holds long enough to read then shrinks back', () => {
    expect(LAST_SEEN_ISLAND_EXPAND_MS).toBeGreaterThan(0);
    expect(LAST_SEEN_ISLAND_HOLD_MS).toBeGreaterThanOrEqual(1500);
    expect(LAST_SEEN_ISLAND_SHRINK_MS).toBeGreaterThan(0);
    expect(island).toContain('Animated.sequence');
    expect(island).toContain('Animated.delay(LAST_SEEN_ISLAND_HOLD_MS)');
    expect(island).toContain('setVisible(false)');
  });

  it('animates transform and opacity on the native driver with no layout shift', () => {
    expect(island).toContain('useNativeDriver: true');
    expect(island).not.toContain('useNativeDriver: false');
    expect(island).toContain("position: 'absolute'");
    expect(island).toContain('pointerEvents="none"');
    expect(island).toContain('translateY');
    expect(island).toContain('scaleX');
    expect(island).toContain('scaleY');
  });

  it('captures the full label once per chat open on Android only', () => {
    expect(roomChat).toContain("Platform.OS !== 'android'");
    expect(roomChat).toContain('shouldShowAndroidLastSeenIsland(Platform.OS, status.kind)');
    expect(roomChat).toContain('lastSeenIsland?.roomId === activeRoom.id');
    expect(roomChat).toContain('label={lastSeenIsland.label}');
  });
});
