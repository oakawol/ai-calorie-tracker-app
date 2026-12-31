export interface TyperPresence {
  userId: string;
  displayName: string;
  avatarId?: string;
  expiresAt: number;
}

export type TypersByRoom = Record<string, Record<string, TyperPresence>>;
export const TYPING_TIMEOUT_MS = 4500;
// The composer sends a heartbeat every two seconds. Only coalesce
// very close duplicates, not a normal heartbeat: otherwise the next
// packet must arrive within 500ms of the original deadline.
const TYPING_DUPLICATE_WINDOW_MS = 1000;

export function applyTypingEvent(
  current: TypersByRoom,
  event: { roomId: string; userId: string; displayName: string; avatarId?: string; typing: boolean },
  at = Date.now(),
): TypersByRoom {
  const existing = current[event.roomId]?.[event.userId];
  const displayName = event.displayName.trim() || 'Friend';
  if (!event.typing && !existing) return current;
  if (event.typing && existing && existing.displayName === displayName
    && existing.avatarId === event.avatarId
    && existing.expiresAt - at > TYPING_TIMEOUT_MS - TYPING_DUPLICATE_WINDOW_MS) return current;
  const room = { ...(current[event.roomId] ?? {}) };
  if (event.typing) {
    room[event.userId] = {
      userId: event.userId,
      displayName,
      avatarId: event.avatarId,
      expiresAt: at + TYPING_TIMEOUT_MS,
    };
  } else delete room[event.userId];
  const next = { ...current };
  if (Object.keys(room).length) next[event.roomId] = room;
  else delete next[event.roomId];
  return next;
}

// Keep untouched room objects identical. MemoSocialRow compares these by
// reference; expiring a typer in one DM must not invalidate every other DM.
export function pruneRoomPresence<T extends { expiresAt: number }>(
  current: Record<string, Record<string, T>>,
  at: number,
): Record<string, Record<string, T>> {
  let next = current;
  for (const [roomId, participants] of Object.entries(current)) {
    let remaining = participants;
    for (const [userId, entry] of Object.entries(participants)) {
      if (entry.expiresAt > at) continue;
      if (remaining === participants) remaining = { ...participants };
      delete remaining[userId];
    }
    if (remaining === participants) continue;
    if (next === current) next = { ...current };
    if (Object.keys(remaining).length) next[roomId] = remaining;
    else delete next[roomId];
  }
  return next;
}

export function pruneTypers(current: TypersByRoom, at = Date.now()): TypersByRoom {
  return pruneRoomPresence(current, at);
}

export function nextPresenceExpiryAt(
  ...maps: Record<string, Record<string, { expiresAt: number }>>[]
): number | null {
  let next: number | null = null;
  for (const map of maps) {
    for (const room of Object.values(map)) {
      for (const presence of Object.values(room)) {
        if (next === null || presence.expiresAt < next) next = presence.expiresAt;
      }
    }
  }
  return next;
}

type VisiblePresence = { userId: string; displayName: string; avatarId?: string };

// Expiry is timer bookkeeping, not a visual prop. Compare the ordered
// people and their displayed identity, so a heartbeat does not repaint
// an unchanged row/lane but joins, leaves, names and avatars still do.
export function presenceListVisibleEqual(a: readonly VisiblePresence[], b: readonly VisiblePresence[]): boolean {
  return a === b || (a.length === b.length && a.every((person, index) => {
    const other = b[index]!;
    return person.userId === other.userId
      && person.displayName === other.displayName
      && person.avatarId === other.avatarId;
  }));
}

export function presenceSliceVisibleEqual(
  a: Readonly<Record<string, VisiblePresence>> | undefined,
  b: Readonly<Record<string, VisiblePresence>> | undefined,
): boolean {
  if (a === b) return true;
  return presenceListVisibleEqual(Object.values(a ?? {}), Object.values(b ?? {}));
}

export function typersVisibleEqual(a: readonly TyperPresence[], b: readonly TyperPresence[]): boolean {
  return presenceListVisibleEqual(a, b);
}

export function typingLabel(typers: TyperPresence[]): string {
  // Count people by user id, not by name: two members who share
  // a display name are two typers, and one member listed twice
  // is still one.
  const seen = new Set<string>();
  const names: string[] = [];
  for (const typer of typers) {
    const name = typer.displayName.trim();
    if (!name) continue;
    if (typer.userId) {
      if (seen.has(typer.userId)) continue;
      seen.add(typer.userId);
    }
    names.push(name);
  }
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} typing…`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? 'other' : 'others'} typing…`;
}
