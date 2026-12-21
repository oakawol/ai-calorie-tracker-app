export type ChatReactionLike = { emoji: string; userId?: string };

export interface AlbumMessageLike {
  id: string;
  userId?: string;
  albumId?: string;
  albumIndex?: number;
  albumCanonicalId?: string;
  albumCaption?: string;
  text?: string;
  createdAt: number;
  reactions?: readonly ChatReactionLike[];
}

// Album identity is sender scoped. Two senders can carry the
// same album id in one room and must never share a bubble,
// reaction group or caption.
export function sameAlbum(
  a: { userId?: string; albumId?: string },
  b: { userId?: string; albumId?: string },
): boolean {
  return Boolean(a.albumId)
    && a.albumId === b.albumId
    && (a.userId || 'unknown') === (b.userId || 'unknown');
}

// The caption rides on every album row from the server, so a
// partial page that starts mid album still shows it. The head
// photo text is the fallback for queued and older rows.
export function albumCaptionFor<T extends AlbumMessageLike>(
  messages: readonly T[],
): string {
  for (const message of messages) {
    if (message.albumCaption) return message.albumCaption;
  }
  return messages.find(message => message.albumIndex === 0)?.text ?? '';
}

// An album is one bubble, so it needs one canonical message for swipe
// reply, reactions, pin and the time tick: the lowest album index
// present, which carries the caption. A partial page that starts mid
// album still picks its lowest loaded index for display, while the
// server canonical id on every row keeps the action target stable
// when the head photo loads later.
export function albumCanonicalMessage<T extends AlbumMessageLike>(messages: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const message of messages) {
    if (!best) { best = message; continue; }
    const index = message.albumIndex ?? Number.MAX_SAFE_INTEGER;
    const bestIndex = best.albumIndex ?? Number.MAX_SAFE_INTEGER;
    if (index < bestIndex
      || (index === bestIndex && (message.createdAt < best.createdAt
        || (message.createdAt === best.createdAt && message.id < best.id)))) {
      best = message;
    }
  }
  return best;
}

// Reactions left on any photo of the album belong to the one bubble.
// One reaction per person wins, taken from the lowest album index they
// reacted on, so reacting to two photos never counts one person twice.
export function aggregateAlbumReactions<T extends AlbumMessageLike>(messages: readonly T[]): ChatReactionLike[] {
  if (!messages.some(message => message.reactions?.some(reaction => reaction.emoji))) return [];
  const ordered = [...messages].sort((a, b) => (
    (a.albumIndex ?? Number.MAX_SAFE_INTEGER) - (b.albumIndex ?? Number.MAX_SAFE_INTEGER)
    || a.createdAt - b.createdAt
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  ));
  const seenUsers = new Set<string>();
  const aggregate: ChatReactionLike[] = [];
  for (const message of ordered) {
    for (const reaction of message.reactions ?? []) {
      if (!reaction.emoji) continue;
      if (reaction.userId) {
        if (seenUsers.has(reaction.userId)) continue;
        seenUsers.add(reaction.userId);
      }
      aggregate.push(reaction);
    }
  }
  return aggregate;
}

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

export interface AlbumReactionTargetLike extends AlbumMessageLike {
  albumCount?: number;
  deleted?: boolean;
}

// Changing my reaction updates the photo that already holds it, even
// when that is not the canonical photo and even for a burst. Adding
// a second copy on the canonical photo left the old emoji winning
// the aggregate, so the change never showed.
export function resolveAlbumReaction<T extends AlbumReactionTargetLike>(
  messages: readonly T[],
  target: T,
  me: string,
  emoji: string,
  burst: boolean,
): { targetId: string; displayTargetId: string; mine: boolean; previousReactions: readonly ChatReactionLike[]; existingEmoji: string | null } {
  const group = target.albumId && (target.albumCount ?? 0) > 1
    ? messages.filter(message => sameAlbum(message, target) && !message.deleted)
    : messages.filter(message => message.id === target.id);
  const existing = group.find(message => message.reactions?.some(
    reaction => reaction.userId === me && reaction.emoji,
  ));
  const existingEmoji = existing?.reactions?.find(
    reaction => reaction.userId === me && reaction.emoji,
  )?.emoji ?? null;
  const actual = existing ?? albumCanonicalMessage(group) ?? target;
  // No loaded copy holds my reaction. Target the stable server
  // canonical photo even when the head is not loaded yet, so
  // the reaction does not move to another photo when it loads.
  const canonicalId = !existing
    ? group.find(message => message.albumCanonicalId)?.albumCanonicalId
      ?? target.albumCanonicalId
    : undefined;
  return {
    targetId: canonicalId ?? actual.id,
    displayTargetId: actual.id,
    mine: Boolean(existing && !burst && existingEmoji === emoji),
    previousReactions: actual.reactions ?? [],
    existingEmoji,
  };
}
