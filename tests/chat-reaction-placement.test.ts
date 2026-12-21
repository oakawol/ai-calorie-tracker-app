import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REACTION_CHIP_BELOW_BUBBLE,
  REACTION_CHIP_HEIGHT,
  REACTION_CHIP_RESERVED_SPACE,
  reactionChipAnchor,
  reactionChipSummary,
} from '../shared/chatReactions';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat reaction placement', () => {
  it('anchors received reactions to the lower left corner below the bubble', () => {
    const anchor = reactionChipAnchor(false);
    expect(anchor.side).toBe('left');
    expect(anchor.bottom).toBe(-18);
    expect(anchor.inset).toBe(10);
  });

  it('anchors own reactions to the lower right corner below the bubble', () => {
    const anchor = reactionChipAnchor(true);
    expect(anchor.side).toBe('right');
    expect(anchor.bottom).toBe(-18);
    expect(anchor.inset).toBe(10);
  });

  it('keeps most of the chip below the bubble with slight overlap only', () => {
    expect(REACTION_CHIP_BELOW_BUBBLE).toBeGreaterThan(REACTION_CHIP_HEIGHT / 2);
    expect(REACTION_CHIP_HEIGHT - REACTION_CHIP_BELOW_BUBBLE).toBeLessThanOrEqual(REACTION_CHIP_HEIGHT / 4);
    expect(REACTION_CHIP_RESERVED_SPACE).toBeGreaterThan(REACTION_CHIP_BELOW_BUBBLE);
  });

  it('shows distinct emojis with total count for multiple reactions', () => {
    expect(reactionChipSummary([{ emoji: '😂' }, { emoji: '❤️' }, { emoji: '😂' }]).label).toBe('😂 ❤️ 3');
    expect(reactionChipSummary([{ emoji: '🔥' }, { emoji: '🔥' }]).label).toBe('🔥 2');
    expect(reactionChipSummary([{ emoji: '👍' }]).label).toBe('👍');
  });

  it('wires the corner anchor into the room chat bubble', () => {
    expect(roomChat).toContain('reactionChipAnchor(own)');
    expect(roomChat).toContain('reactionChipSummary(displayReactions)');
    expect(roomChat).not.toContain('borderColor: dm.line, left: 16');
    expect(roomChat).toContain('marginTop: inlineTextMeta ? 1 : hasReactions ? REACTION_CHIP_RESERVED_SPACE : 3');
  });
});
