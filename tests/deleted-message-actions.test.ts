import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('deleted room messages', () => {
  it('swipe gestures stay guarded off for deleted messages', () => {
    expect(roomChat).toContain('disabled={message.deleted || !!message.queued} guardRef={chatCoveredRef}');
    expect(swipe).toContain('if (isDisabled() || touchGuardRef.current.cancelled()) return false;');
    expect(swipe).not.toContain('if (disabled) return');
  });

  it('does not open reply reactions or long press actions for deleted messages', () => {
    expect(roomChat).toContain('onReply={() => { if (!message.deleted && !message.queued && !chatCoveredRef.current) {');
    expect(roomChat).toContain('if (!message.deleted && !message.queued) setReactionFor(reactionTarget);');
    expect(roomChat).toContain("onLongPress={message.deleted || (message.kind === 'game' && message.game?.status === 'active') ? undefined : () => { if (message.kind === 'video') void hapticStrongSelection(); else void hapticTabSelect(); setActionFor(message); }}");
    expect(roomChat).toContain('message={reactionFor && !reactionFor.deleted ? reactionFor : null}');
    expect(roomChat).toContain('message={actionFor && !actionFor.deleted ? actionFor : null}');
  });
});
