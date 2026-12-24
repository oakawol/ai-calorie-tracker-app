import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const steps = readFileSync('client/StepsChatCard.tsx', 'utf8');

describe('approved chat formatting', () => {
  it('keeps the steps card compact with one line labels', () => {
    expect(steps).toContain('maxWidthRatio = 0.82');
    expect(steps).toContain('const RING_SIZE = 112');
    expect(steps).toContain('const ringRadius = ringSize / 2 - 8');
    expect(steps).toContain('>EST. DISTANCE</Text>');
    expect(steps).not.toContain('FootprintStep');
    expect(steps).toContain('Real steps from {snapshot.source}');
  });

  it('uses one integrated reply bubble', () => {
    expect(room).toContain('borderLeftWidth: 4');
    expect(room).toContain("accessibilityLabel=\"Go to original message\"");
    expect(room).not.toContain('replied`');
    expect(room).toContain('maxWidthRatio={hasReply ? 0.74 : 0.82}');
  });

  it('shows group names only on the first message of a run', () => {
    expect(room).toContain('const showGroupName = !own && room.memberCount > 2 && firstOfRun');
    expect(room).toContain('const lastOfRun =');
    expect(room).not.toContain("fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginBottom: 3, paddingHorizontal: 4 }}>{message.senderName}");
  });

  it('keeps reaction avatar and timestamp clear', () => {
    expect(room).toContain('marginTop: hasReactions ? REACTION_CHIP_RESERVED_SPACE : 3');
    expect(room).toContain('const showMessageMeta = pinned');
    expect(room).toContain("own && (lastOfRun || tick === 'queued')");
    expect(room).toContain('reactionChipAnchor(own)');
    expect(room).toContain("anchor.side === 'right' ? { right: anchor.inset } : { left: anchor.inset }");
  });
});
