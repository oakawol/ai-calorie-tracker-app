export type ChatReactionLike = { emoji: string };

export const REACTION_CHIP_HEIGHT = 24;
export const REACTION_CHIP_BELOW_BUBBLE = 18;
export const REACTION_CHIP_CORNER_INSET = 10;
export const REACTION_CHIP_RESERVED_SPACE = 22;

export function reactionChipAnchor(own: boolean) {
  return {
    side: own ? 'right' as const : 'left' as const,
    inset: REACTION_CHIP_CORNER_INSET,
    bottom: -REACTION_CHIP_BELOW_BUBBLE,
    reservedSpace: REACTION_CHIP_RESERVED_SPACE,
    transformOrigin: own ? '100% 25%' : '0% 25%',
  };
}

export function reactionChipSummary(reactions: readonly ChatReactionLike[]) {
  const distinct: string[] = [];
  for (const reaction of reactions) {
    if (reaction.emoji && !distinct.includes(reaction.emoji)) distinct.push(reaction.emoji);
  }
  const shown = distinct.slice(0, 3);
  const count = reactions.length;
  return {
    emojis: shown,
    count,
    label: count > 1 ? `${shown.join(' ')} ${count}` : shown.join(' '),
  };
}
