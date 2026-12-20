// Unread chat opening logic shared by the room list and the room screen.
// A chat with unread messages opens at the first unread message with a
// New messages divider. Only messages the user actually views count as
// read, so opening the room never clears the whole badge at once.

export interface UnreadMessageLike {
  id: string;
  userId: string;
  createdAt: number;
  deleted?: boolean;
  kind?: string;
  mentions?: string[];
  albumIndex?: number;
}

export interface UnreadAnchor {
  firstUnreadId: string;
  firstUnreadAt: number;
  count: number;
}

export const UNREAD_ACCENT = '#FF2E63';

export function isUnreadMessage(message: UnreadMessageLike, me: string, lastReadAt: number): boolean {
  return message.userId !== me && !message.deleted && message.createdAt > lastReadAt;
}

// Server values win when present because the first page may not include
// the first unread message. Local messages fill the gap for cached rooms.
export function deriveUnreadAnchor(
  messages: UnreadMessageLike[],
  me: string,
  lastReadAt: number,
  server?: { firstUnreadId?: string | null; firstUnreadAt?: number | null; count?: number | null },
): UnreadAnchor | null {
  const local = messages.filter(message => isUnreadMessage(message, me, lastReadAt));
  const serverCount = typeof server?.count === 'number' ? server.count : null;
  const count = Math.max(serverCount ?? 0, local.length);
  if (count <= 0) return null;
  if (server?.firstUnreadId) {
    const known = messages.find(message => message.id === server.firstUnreadId);
    return {
      firstUnreadId: server.firstUnreadId,
      firstUnreadAt: server.firstUnreadAt ?? known?.createdAt ?? local[0]?.createdAt ?? 0,
      count,
    };
  }
  if (!local.length) return null;
  const first = local.reduce((oldest, message) => (message.createdAt < oldest.createdAt ? message : oldest), local[0] as UnreadMessageLike);
  return { firstUnreadId: first.id, firstUnreadAt: first.createdAt, count };
}

export function unreadMessageIds(messages: UnreadMessageLike[], me: string, anchor: UnreadAnchor | null): string[] {
  if (!anchor) return [];
  return messages
    .filter(message => message.userId !== me && !message.deleted && message.createdAt >= anchor.firstUnreadAt)
    .map(message => message.id);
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
export function viewedReadAt(
  messages: UnreadMessageLike[],
  viewedIds: ReadonlySet<string>,
  previous: number,
  me?: string,
): number {
  const ordered = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  let at = previous;
  let index = 0;
  while (index < ordered.length) {
    const stamp = (ordered[index] as UnreadMessageLike).createdAt;
    let end = index;
    while (end < ordered.length && (ordered[end] as UnreadMessageLike).createdAt === stamp) end += 1;
    if (stamp > at) {
      const group = ordered.slice(index, end).filter(message => (
        message.userId !== me && !message.deleted
      ));
      if (group.length) {
        if (!group.every(message => viewedIds.has(message.id))) break;
        at = stamp;
      }
    }
    index = end;
  }
  return at;
}

export function remainingUnread(totalKnown: number, viewedUnread: number): number {
  return Math.max(0, totalKnown - viewedUnread);
}

// The album grid shows only the first tiles (5, or 4 in heavy safe
// mode) with a +N overlay on the last one. Only those shown photos
// count as viewed when the album row is viewable; the hidden photos
// stay unread until the album is actually opened.
export function shownAlbumMessages<T extends UnreadMessageLike>(messages: T[], safeMode = false): T[] {
  return [...messages]
    .sort((a, b) => (a.albumIndex ?? 0) - (b.albumIndex ?? 0) || a.createdAt - b.createdAt)
    .slice(0, safeMode ? 4 : 5);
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
