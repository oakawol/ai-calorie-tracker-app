import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('deleted room messages', () => {
  it('does not attach swipe gestures to deleted messages', () => {
    expect(roomChat).toContain('disabled={message.deleted || !!message.queued}');
    expect(swipe).toContain('if (disabled) return <>{children}</>;');
  });

  it('does not open reply reactions or long press actions for deleted messages', () => {
    expect(roomChat).toContain('if (!message.deleted && !message.queued) { setReplyTo(message); setEditing(null);');
    expect(roomChat).toContain('if (!message.deleted && !message.queued) setReactionFor(reactionTarget);');
    expect(roomChat).toContain("onLongPress={message.deleted || (message.kind === 'game' && message.game?.status === 'active') ? undefined : () => { if (message.kind === 'video') void hapticStrongSelection(); else void hapticTabSelect(); setActionFor(message); }}");
    expect(roomChat).toContain('message={reactionFor && !reactionFor.deleted ? reactionFor : null}');
    expect(roomChat).toContain('message={actionFor && !actionFor.deleted ? actionFor : null}');
  });
});
