import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('message long press and swipe actions', () => {
  it('shows reactions link actions Reply Pin and the correct delete action', () => {
    expect(overlay).toContain("MESSAGE_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍']");
    expect(overlay).toContain('More reactions');
    expect(overlay).toContain('>Open link</Text>');
    expect(overlay).toContain('>Copy link</Text>');
    expect(overlay).toContain('>Share link</Text>');
    expect(overlay).toContain('>Reply</Text>');
    expect(overlay).toContain("pinned ? 'Unpin' : 'Pin'");
    expect(roomChat).toContain('reactionsOnly');
    expect(overlay).toContain("own ? 'Unsend' : 'Delete for me'");
    for (const forbidden of ['Forward', 'Translate', '>Copy</Text>', 'Report', '>More</Text>', 'Edit']) {
      expect(overlay).not.toContain(forbidden);
    }
  });

  it('uses a small swipe threshold with right reply and left react', () => {
    expect(swipe).toContain('MESSAGE_SWIPE_TRIGGER = 18');
    expect(swipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(swipe).toContain('callbacks.current.onReply()');
    expect(swipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
    expect(swipe).toContain('callbacks.current.onReact()');
    expect(roomChat).toContain('disabled={message.deleted || !!message.queued} guardRef={chatCoveredRef}');
  });

  it('persists delete for me per user without a system message', () => {
    expect(server).toContain('CREATE TABLE IF NOT EXISTS room_message_hidden');
    expect(server).toContain("action === 'delete-for-me'");
    expect(server).toContain("action === 'undo-delete-for-me'");
    expect(server).toContain('room_message_hidden.user_id = ?');
    expect(roomChat).toContain('Undo delete for me');
    expect(roomChat).toContain("showToast('Message unsent')");
  });
});
