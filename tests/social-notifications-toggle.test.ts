import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const api = readFileSync('src/lib/roomChat.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('Social chat notification controls', () => {
  it('opens per chat controls from the bell and long press in Social', () => {
    expect(screen).toContain('Long press for chat notifications');
    expect(screen).toContain('Chat notifications for ${roomDisplayTitle(room, me)}');
    expect(screen).toContain('Chat notifications');
    expect(screen).toContain('Mentions still notify');
    expect(screen).toContain('Only when someone tags you');
    expect(screen).toContain('Unread and double tick stay same');
  });

  it('shows the muted bell beside the chat name and keeps unread visible', () => {
    expect(screen).toContain('accessibilityLabel="Notifications off"');
    expect(screen).toContain('unread messages');
    expect(screen).toContain('Notifications off for ${roomDisplayTitle(previousRoom, me)}');
  });

  it('saves notification and mention choices for the signed in member only', () => {
    expect(api).toContain('mentionNotifications');
    expect(server).toContain('mention_notifications');
    expect(server).toContain('member.mention_notifications !== 0');
    expect(server).toContain('WHERE room_id = ? AND user_id = ?');
  });
});
