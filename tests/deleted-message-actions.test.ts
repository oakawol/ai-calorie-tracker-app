import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('deleted room messages', () => {
  it('does not attach swipe gestures to deleted messages', () => {
    expect(roomChat).toContain('disabled={message.deleted}');
    expect(roomChat).toContain('if (disabled) return <>{children}</>;');
  });

  it('does not open reply reactions or long press actions for deleted messages', () => {
    expect(roomChat).toContain('if (!message.deleted) { setReplyTo(message); setEditing(null); }');
    expect(roomChat).toContain('if (!message.deleted) setReactionFor(message);');
    expect(roomChat).toContain("onLongPress={message.deleted ? undefined : () => setActionFor(message)}");
    expect(roomChat).toContain('{reactionFor && !reactionFor.deleted && (');
    expect(roomChat).toContain('visible={!!actionFor && !actionFor.deleted}');
  });
});
