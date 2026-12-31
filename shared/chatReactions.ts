export type ChatReactionLike = { emoji: string; userId?: string };

// My reaction on a whole album, carried on every album row by
// the server. A partial page may not load the photo that holds
// my reaction, so the loaded rows alone cannot tell whether
// tapping the same emoji toggles it off or adds it again. The
// user id rides along because a broadcast row is serialized for
// the person who reacted and shared with the whole room: only
// the named user may read it as their own state. An empty
// emoji means the server checked and I have no reaction on
// this album, still tagged so a toggle off syncs. Null is a
// local optimistic clear. Missing means this row was
// serialized without a viewer.
export interface AlbumMyReaction {
  userId: string;
  emoji: string;
  messageId: string;
}

export interface AlbumMessageLike {
  id: string;
  userId?: string;
  albumId?: string;
  albumIndex?: number;
  albumCanonicalId?: string;
  albumCaption?: string;
  albumMyReaction?: AlbumMyReaction | null;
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
/** Pairwise comparison for the hot display grouping loop, without a
 * temporary array and iterator for every additional photo. */
export function preferAlbumCanonicalMessage<T extends AlbumMessageLike>(best: T, message: T): T {
  const index = message.albumIndex ?? Number.MAX_SAFE_INTEGER;
  const bestIndex = best.albumIndex ?? Number.MAX_SAFE_INTEGER;
  return index < bestIndex
    || (index === bestIndex && (message.createdAt < best.createdAt
      || (message.createdAt === best.createdAt && message.id < best.id)))
    ? message : best;
}

export function albumCanonicalMessage<T extends AlbumMessageLike>(messages: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const message of messages) {
    best = best ? preferAlbumCanonicalMessage(best, message) : message;
  }
  return best;
}

// Reactions left on any photo of the album belong to the one bubble.
// One reaction per person wins, taken from the lowest album index they
// reacted on, so reacting to two photos never counts one person twice.
export function aggregateAlbumReactions<T extends AlbumMessageLike>(messages: readonly T[]): ChatReactionLike[] {
  // An album often has one reacted tile out of many. Unreacted tiles
  // cannot contribute to the aggregate or alter per-user precedence.
  let ordered: T[] | undefined;
  for (const message of messages) {
    if (message.reactions?.some(reaction => reaction.emoji)) (ordered ??= []).push(message);
  }
  if (!ordered) return [];
  ordered.sort((a, b) => (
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

// My album reaction state from any loaded row of the album.
// Rows serialized for another viewer name that viewer, so they
// never count as mine.
export function albumMyReactionFor<T extends AlbumMessageLike>(
  messages: readonly T[],
  me: string,
): AlbumMyReaction | null {
  if (!me) return null;
  for (const message of messages) {
    const mine = message.albumMyReaction;
    if (mine && mine.userId === me && mine.emoji && mine.messageId) return mine;
  }
  return null;
}

// Chip reactions for one album bubble. The aggregate of loaded
// rows misses my reaction when it sits on a photo this page
// never loaded, so the album state adds it back. A loaded copy
// of my reaction already in the aggregate is never doubled.
export function albumDisplayReactions<T extends AlbumMessageLike>(
  messages: readonly T[],
  me: string,
): ChatReactionLike[] {
  const aggregate = aggregateAlbumReactions(messages);
  const mine = albumMyReactionFor(messages, me);
  if (!mine || aggregate.some(reaction => reaction.userId === me)) return aggregate;
  return [...aggregate, { userId: me, emoji: mine.emoji }];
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
    const emoji = reaction.emoji;
    if (emoji && !distinct.includes(emoji)) {
      distinct.push(emoji);
      if (distinct.length === 3) break; // remaining entries only affect the count below
    }
  }
  const shown = distinct;
  const count = reactions.length;
  return {
    emojis: shown,
    count,
    label: count > 1 ? `${shown.join(' ')} ${count}` : shown.join(' '),
  };
}

// A reaction response owns only the current viewer's slot. Do not restore a
// snapshot of all reactions: peers can react while our request is in flight.
export function withViewerReaction<T extends ChatReactionLike>(
  reactions: T[], userId: string, next: T | undefined, restoreAt?: number,
): T[] {
  const index = reactions.findIndex(reaction => reaction.userId === userId);
  if (reactions[index]?.emoji === next?.emoji) return reactions;
  const changed = reactions.slice();
  if (index >= 0) {
    if (next) changed[index] = next;
    else changed.splice(index, 1);
  } else if (next) {
    changed.splice(restoreAt !== undefined && restoreAt >= 0 ? restoreAt : changed.length, 0, next);
  }
  return changed;
}

// In the common case the server confirms exactly the optimistic state.
// Returning the same list also skips all downstream message-list selectors.
export function mapChangedReactionRows<T>(rows: T[], transform: (row: T) => T): T[] {
  let changed: T[] | undefined;
  for (let i = 0; i < rows.length; i++) {
    const before = rows[i]!; // bounded by rows.length above
    const row = transform(before);
    if (row !== before) {
      if (!changed) changed = rows.slice();
      changed[i] = row;
    }
  }
  return changed ?? rows;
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
  // Partial page: my reaction sits on a photo that is not
  // loaded. The album state on the loaded rows still names it,
  // so tapping the same emoji toggles off instead of sending
  // the same emoji again, and changing emoji targets the photo
  // that actually holds mine.
  const albumMine = existing ? null : albumMyReactionFor(group, me);
  const existingEmoji = existing?.reactions?.find(
    reaction => reaction.userId === me && reaction.emoji,
  )?.emoji ?? albumMine?.emoji ?? null;
  const actual = existing ?? albumCanonicalMessage(group) ?? target;
  // No loaded copy holds my reaction. Target the photo holding
  // mine when the album state names it, else the stable server
  // canonical photo even when the head is not loaded yet, so
  // the reaction does not move to another photo when it loads.
  const canonicalId = !existing
    ? albumMine?.messageId
      ?? group.find(message => message.albumCanonicalId)?.albumCanonicalId
      ?? target.albumCanonicalId
    : undefined;
  return {
    targetId: canonicalId ?? actual.id,
    displayTargetId: actual.id,
    mine: Boolean((existing || albumMine) && !burst && existingEmoji === emoji),
    // On a partial page the display row does not carry my
    // reaction, so the optimistic chip starts from the whole
    // album display set. Toggling off then removes my emoji
    // from the chip at once instead of leaving it behind.
    previousReactions: albumMine
      ? albumDisplayReactions(group, me)
      : actual.reactions ?? [],
    existingEmoji,
  };
}
