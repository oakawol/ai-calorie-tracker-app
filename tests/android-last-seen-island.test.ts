import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('Android chat presence', () => {
  it('uses only the existing header presence label without a duplicate animated popup', () => {
    expect(roomChat).toContain('headerPresenceStatus({');
    expect(roomChat).toContain('status.label');
    expect(roomChat).not.toContain('AndroidLastSeenIsland');
    expect(roomChat).not.toContain('lastSeenIsland');
    expect(roomChat).not.toContain('setLastSeenIsland');
    expect(existsSync('client/AndroidLastSeenIsland.tsx')).toBe(false);
    expect(existsSync('shared/androidLastSeenIsland.ts')).toBe(false);
  });
});
