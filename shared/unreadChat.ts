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
// Own, deleted and system messages are transparent: they never block
// the walk and never advance it on their own. Messages sharing one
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
        message.userId !== me && !message.deleted && message.kind !== 'system'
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
