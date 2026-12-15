import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');

describe('message forward option', () => {
  it('is removed from long press actions and picker UI', () => {
    expect(roomChat).not.toContain('Forward karo');
    expect(roomChat).not.toContain('forwardFor');
    expect(roomChat).not.toContain('Forward to ');
    expect(roomChat).not.toContain('forwardRoomMessage');
  });

  it('keeps other message actions', () => {
    expect(overlay).toContain('Reply');
    expect(overlay).toContain('Pin');
  });
});
