import { mediaBatchIdentity } from './mediaBatch';
// Unread chat opening logic shared by the room list and the room screen.
// A chat with unread messages opens at the first unread message with a
// New messages divider. Only messages the user actually views count as
// read, so opening the room never clears the whole badge at once.

export interface UnreadMessageLike {
  id: string;
  userId: string;
  createdAt: number;
  seq?: number;
  deleted?: boolean;
  kind?: string;
  mentions?: string[];
  albumId?: string;
  albumIndex?: number;
  albumCount?: number;
  clientMessageId?: string;
}

export interface UnreadAnchor {
  firstUnreadId: string;
  firstUnreadAt: number;
  firstUnreadSeq?: number;
  count: number;
}

export const UNREAD_ACCENT = '#FF2E63';

export function isUnreadMessage(message: UnreadMessageLike, me: string, lastReadAt: number, lastReadSeq?: number): boolean {
  if (message.userId === me || message.deleted) return false;
  if (typeof message.seq === 'number' && typeof lastReadSeq === 'number') return message.seq > lastReadSeq;
  return message.createdAt > lastReadAt;
}

// Sequence decides first. Two rows can share one millisecond while
// only the later sequence is unread. Time is the fallback for old
// rows with no sequence.
export function isAtOrAfterUnreadAnchor(message: UnreadMessageLike, anchor: UnreadAnchor): boolean {
  if (message.id === anchor.firstUnreadId) return true;
  if (typeof message.seq === 'number' && typeof anchor.firstUnreadSeq === 'number') {
    return message.seq >= anchor.firstUnreadSeq;
  }
  return message.createdAt >= anchor.firstUnreadAt;
}

// Server values win when present because the first page may not include
// the first unread message. Local messages fill the gap for cached rooms.
export function deriveUnreadAnchor(
  messages: UnreadMessageLike[],
  me: string,
  lastReadAt: number,
  server?: { firstUnreadId?: string | null; firstUnreadAt?: number | null; firstUnreadSeq?: number | null; count?: number | null; lastReadSeq?: number | null },
): UnreadAnchor | null {
  const local = messages.filter(message => isUnreadMessage(message, me, lastReadAt, server?.lastReadSeq ?? undefined));
  const serverCount = typeof server?.count === 'number' ? server.count : null;
  const count = Math.max(serverCount ?? 0, local.length);
  if (count <= 0) return null;
  if (server?.firstUnreadId) {
    const known = messages.find(message => message.id === server.firstUnreadId);
    return {
      firstUnreadId: server.firstUnreadId,
      firstUnreadAt: server.firstUnreadAt ?? known?.createdAt ?? local[0]?.createdAt ?? 0,
      firstUnreadSeq: server.firstUnreadSeq ?? known?.seq,
      count,
    };
  }
  if (!local.length) return null;
  const first = [...local].sort((a, b) => {
    if (typeof a.seq === 'number' && typeof b.seq === 'number') return a.seq - b.seq;
    return a.createdAt - b.createdAt;
  })[0] as UnreadMessageLike;
  return { firstUnreadId: first.id, firstUnreadAt: first.createdAt, firstUnreadSeq: first.seq, count };
}

export function unreadMessageIds(messages: UnreadMessageLike[], me: string, anchor: UnreadAnchor | null): string[] {
  if (!anchor) return [];
  const ids: string[] = [];
  for (const message of messages) {
    if (message.userId !== me && !message.deleted && isAtOrAfterUnreadAnchor(message, anchor)) ids.push(message.id);
  }
  return ids;
}

// Messages below the viewport that the user has not seen yet. Background
// arrivals while scrolled up join the same count.
export function countNotViewed(unreadIds: string[], viewedIds: ReadonlySet<string>): number {
  return unreadIds.filter(id => !viewedIds.has(id)).length;
}

// Read receipts only move forward through a contiguous run of viewed
// messages. Viewing the newest message while an older unread message
// was never seen must not mark that older message read on the server,
// so the walk stops at the first unviewed message from someone else.
// Own and deleted messages are transparent: they never block the walk
// and never advance it on their own. A viewed system message does
// advance it: the server counts system messages as unread, so a
// system-only unread cleared locally but never marked read on the
// server came back on the next refresh. The contiguous walk still
// stops at any unviewed hole below it. Messages sharing one
// timestamp advance together or not at all, because a read time equal
// to that timestamp would clear every message stamped with it.
export interface ViewedReadMark {
  at: number;
  seq?: number;
}

// Sequence lets one viewed row in a shared millisecond advance
// without clearing its unseen neighbour. Rows with no sequence
// still move as one time group for the old time only read mark.
export function viewedReadMark(
  messages: UnreadMessageLike[],
  viewedIds: ReadonlySet<string>,
  previous: number,
  me?: string,
  previousSeq?: number,
): ViewedReadMark {
  const compare = (a: UnreadMessageLike, b: UnreadMessageLike): number => {
    if (typeof a.seq === 'number' && typeof b.seq === 'number' && a.seq !== b.seq) return a.seq - b.seq;
    return a.createdAt - b.createdAt;
  };
  let ordered = messages;
  for (let index = 1; index < messages.length; index += 1) {
    if (compare(messages[index - 1]!, messages[index]!) > 0) {
      ordered = [...messages].sort(compare);
      break;
    }
  }
  let at = previous;
  let seq = previousSeq;
  let index = 0;
  while (index < ordered.length) {
    const first = ordered[index] as UnreadMessageLike;
    let end = index + 1;
    if (typeof first.seq !== 'number') {
      while (end < ordered.length && (ordered[end] as UnreadMessageLike).createdAt === first.createdAt) end += 1;
    }
    let countable = 0;
    let beyond = false;
    let allViewed = true;
    for (let groupIndex = index; groupIndex < end; groupIndex += 1) {
      const message = ordered[groupIndex] as UnreadMessageLike;
      if (message.userId === me || message.deleted) continue;
      countable += 1;
      if (typeof message.seq === 'number' && typeof seq === 'number'
        ? message.seq > seq
        : typeof message.seq === 'number' ? message.createdAt >= at : message.createdAt > at) beyond = true;
      if (!viewedIds.has(message.id)) allViewed = false;
    }
    if (countable && beyond) {
      if (!allViewed) break;
      for (let groupIndex = index; groupIndex < end; groupIndex += 1) {
        const message = ordered[groupIndex] as UnreadMessageLike;
        if (message.userId === me || message.deleted) continue;
        at = Math.max(at, message.createdAt);
        if (typeof message.seq === 'number') seq = Math.max(seq ?? 0, message.seq);
      }
    }
    index = end;
  }
  return { at, seq };
}

export function viewedReadAt(
  messages: UnreadMessageLike[],
  viewedIds: ReadonlySet<string>,
  previous: number,
  me?: string,
): number {
  return viewedReadMark(messages, viewedIds, previous, me).at;
}

export function remainingUnread(totalKnown: number, viewedUnread: number): number {
  return Math.max(0, totalKnown - viewedUnread);
}

// The album grid shows only the first tiles (5, or 4 in heavy safe
// mode) with a +N overlay on the last one. Only those shown photos
// count as viewed when the album row is viewable; the hidden photos
// stay unread until the album is actually opened.
export function shownAlbumMessages<T extends UnreadMessageLike>(messages: T[], safeMode = false): T[] {
  const compare = (a: T, b: T): number => (a.albumIndex ?? 0) - (b.albumIndex ?? 0) || a.createdAt - b.createdAt;
  for (let index = 1; index < messages.length; index += 1) {
    if (compare(messages[index - 1]!, messages[index]!) > 0) {
      return [...messages].sort(compare).slice(0, safeMode ? 4 : 5);
    }
  }
  return messages.slice(0, safeMode ? 4 : 5);
}

// One arriving album photo is only seen at the bottom when its
// tile is in the grid. Photos past the shown tiles hide behind
// the +N overlay, so a socket arrival for one must stay unread
// exactly like the viewable handler already treats the row.
export function albumPhotoIsShown(
  message: Pick<UnreadMessageLike, 'albumId' | 'albumIndex' | 'albumCount'>,
  safeMode = false,
): boolean {
  if (!message.albumId || (message.albumCount ?? 0) <= 1) return true;
  return (message.albumIndex ?? 0) < (safeMode ? 4 : 5);
}

// The first unread message can sit inside a grouped row that
// started earlier: a later photo of an album whose first tiles
// were read, or a later system message in a stack. Placing the
// divider at that message put it after the album row, or split
// the stack, so the unread part rendered above the divider.
// Name the grouped row instead and place the divider before it.
export type UnreadDividerGroup =
  | { kind: 'album'; identity: string }
  | { kind: 'media-batch'; identity: string }
  | { kind: 'stack'; startId: string };

export function unreadDividerGroup(
  messages: readonly UnreadMessageLike[],
  me: string,
  anchor: UnreadAnchor | null,
): UnreadDividerGroup | null {
  if (!anchor) return null;
  const index = messages.findIndex(message => (
    message.userId !== me && !message.deleted && isAtOrAfterUnreadAnchor(message, anchor)
  ));
  if (index < 0) return null;
  const first = messages[index]!;
  const batch = mediaBatchIdentity(first);
  if (batch) return {kind: 'media-batch', identity: batch};
  if (first.kind === 'image' && first.albumId && (first.albumCount ?? 0) > 1) {
    return { kind: 'album', identity: `${first.userId}|${first.albumId}` };
  }
  if (first.kind === 'system') {
    let start = index;
    while (start > 0 && messages[start - 1]!.kind === 'system') start -= 1;
    return { kind: 'stack', startId: messages[start]!.id };
  }
  return null;
}

export function messageStartsUnreadDividerGroup(
  message: UnreadMessageLike,
  group: UnreadDividerGroup | null,
): boolean {
  if (!group) return false;
  if (group.kind === 'stack') return message.id === group.startId;
  if (group.kind === 'media-batch') return mediaBatchIdentity(message) === group.identity;
  return message.kind === 'image' && !message.deleted && !!message.albumId
    && (message.albumCount ?? 0) > 1
    && `${message.userId}|${message.albumId}` === group.identity;
}

// Mention badge left after some unread messages were viewed. Known
// unviewed mentions count exactly. Unloaded unread messages may hold
// mentions we cannot see yet, so the previous badge caps that part
// instead of dropping it to zero early.
export function remainingMentionUnread(
  messages: UnreadMessageLike[],
  unreadIds: string[],
  viewedIds: ReadonlySet<string>,
  me: string,
  previousMentionUnread: number,
  unloadedCount: number,
): number {
  const unread = new Set(unreadIds);
  const known = messages.filter(message => (
    unread.has(message.id) && !viewedIds.has(message.id) && (message.mentions?.includes(me) ?? false)
  )).length;
  if (unloadedCount <= 0) return known;
  return Math.min(Math.max(0, previousMentionUnread), known + unloadedCount);
}

// The anchor count is the total known when it was derived. When a
// fresh server count arrives, the unloaded part is whatever loaded
// unread rows cannot account for. Recompute it instead of keeping
// the stale estimate from open time.
export function recomputeUnreadUnloaded(
  anchor: UnreadAnchor & { unloadedCount?: number },
  messages: UnreadMessageLike[],
  me: string,
  freshCount?: number,
): UnreadAnchor & { unloadedCount: number } {
  const loaded = unreadMessageIds(messages, me, anchor).length;
  const count = Math.max(freshCount ?? anchor.count, loaded);
  return { ...anchor, count, unloadedCount: Math.max(0, count - loaded) };
}

// Loading an older page moves unread rows from unloaded to loaded.
// Only the newly loaded unread rows shrink the unloaded estimate;
// a fresh arrival at the bottom must never shrink it.
export function anchorAfterLoadingOlder<T extends UnreadAnchor & { unloadedCount?: number }>(
  anchor: T,
  newlyLoaded: UnreadMessageLike[],
  me: string,
): T & { unloadedCount: number } {
  const moved = newlyLoaded.filter(message => (
    message.userId !== me && !message.deleted && isAtOrAfterUnreadAnchor(message, anchor)
  )).length;
  const current = anchor.unloadedCount ?? Math.max(0, anchor.count - moved);
  return { ...anchor, unloadedCount: Math.max(0, current - moved) };
}

// The new below pill counts only arrivals the user missed while
// scrolled up, or while a sheet, viewer, search or another tab
// covered the chat at the bottom. Arrivals seen at the bottom,
// in search, in background, or from me never join it; unread
// above the divider is separate.
export function shouldCountNewBelow(options: {
  atBottom: boolean;
  appActive: boolean;
  searchOpen: boolean;
  own: boolean;
  deleted: boolean;
  duplicate: boolean;
  stale: boolean;
  covered?: boolean;
  // The arrival joined a row that is not actually viewable, an
  // album above the viewport or a system stack already passed,
  // or its album tile hides behind the overlay. At the bottom
  // is not seen for those, so the pill counts them too.
  unseenArrival?: boolean;
}): boolean {
  return (!options.atBottom || !!options.covered || !!options.unseenArrival)
    && options.appActive && !options.searchOpen
    && !options.own && !options.deleted && !options.duplicate && !options.stale;
}

// Seen means actually viewable, not merely at the bottom. A
// new album photo joins its album row wherever that row sits,
// and a system message joins its stack: both can land far
// above the viewport while the list rests at the bottom, and
// marking them seen cleared unread the user never saw. A
// plain new row at the bottom follows into view, so it needs
// no viewable row yet. Grouped arrivals need their row in the
// actual viewable set, and an album tile past the shown grid
// is never seen from the row alone.
export function arrivalActuallySeen(options: {
  grouped: boolean;
  rowViewable: boolean;
  tileShown: boolean;
  atBottom: boolean;
  covered: boolean;
  appActive: boolean;
}): boolean {
  if (!options.appActive || options.covered || !options.tileShown) return false;
  if (options.grouped) return options.rowViewable;
  return options.atBottom;
}

// With no opening anchor, arrivals while scrolled up still raise the
// room badge. Viewing them must clear it again: count loaded unread
// rows past the read mark that were never viewed.
export function unviewedUnreadAfterMark(
  messages: UnreadMessageLike[],
  me: string,
  viewedIds: ReadonlySet<string>,
  lastReadAt: number,
  lastReadSeq?: number,
): { count: number; mentions: number } {
  let count = 0;
  let mentions = 0;
  for (const message of messages) {
    if (message.userId === me || message.deleted || viewedIds.has(message.id)) continue;
    if (!isUnreadMessage(message, me, lastReadAt, lastReadSeq)) continue;
    count += 1;
    if (message.mentions?.includes(me)) mentions += 1;
  }
  return { count, mentions };
}

// Reconnect fetch with an existing anchor. The server count excludes
// read marks it already received and includes viewed rows behind a
// hole or a mark still in flight, so loaded rows still unread on the
// server are the bridge between the server count and the unloaded
// part. Subtracting only not viewed rows counted viewed loaded rows
// as unloaded too and inflated the remaining badge.
export function reconnectUnreadState(
  anchor: UnreadAnchor & { unloadedCount?: number },
  messages: UnreadMessageLike[],
  me: string,
  viewedIds: ReadonlySet<string>,
  serverUnread: number,
  lastReadAt?: number | null,
  lastReadSeq?: number | null,
): { count: number; unloadedCount: number; remaining: number } {
  const ids = new Set(unreadMessageIds(messages, me, anchor));
  const loadedServerUnread = messages.filter(message => (
    ids.has(message.id)
    && (lastReadAt === undefined && lastReadSeq === undefined
      ? true
      : isUnreadMessage(message, me, lastReadAt ?? 0, lastReadSeq ?? undefined))
  ));
  const unloadedCount = Math.max(0, Math.floor(serverUnread) - loadedServerUnread.length);
  const remainingLoaded = loadedServerUnread.filter(message => !viewedIds.has(message.id)).length;
  return {
    count: ids.size + unloadedCount,
    unloadedCount,
    remaining: remainingLoaded + unloadedCount,
  };
}

// Unloaded unread rows sit before the loaded page. Advancing the read
// mark over viewed loaded rows would clear that unseen hole on the
// server, so the mark stays put until the hole is loaded. The local
// remaining badge still drops for the rows actually viewed.
// Own read cursor from another device. Every loaded row at or
// before the cursor was read there, even when this device never
// scrolled it into view. Sequence wins over time when present.
export function roomReadCursorCovers(
  message: Pick<UnreadMessageLike, 'createdAt' | 'seq'>,
  at: number,
  seq?: number,
): boolean {
  return typeof seq === 'number' && typeof message.seq === 'number' ? message.seq <= seq : message.createdAt <= at;
}

export function ownReadCursorIds(
  messages: UnreadMessageLike[],
  me: string,
  at: number,
  seq?: number,
): string[] {
  return messages.filter(message => (
    message.userId !== me && !message.deleted
    && roomReadCursorCovers(message, at, seq)
  )).map(message => message.id);
}

export function gatedViewedReadMark(
  messages: UnreadMessageLike[],
  viewedIds: ReadonlySet<string>,
  previous: number,
  me: string | undefined,
  previousSeq: number | undefined,
  unloadedCount: number,
): ViewedReadMark {
  if (unloadedCount > 0) return { at: previous, seq: previousSeq };
  return viewedReadMark(messages, viewedIds, previous, me, previousSeq);
}
