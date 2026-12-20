// Pure helpers for instant DM loading.
// Cached rooms and messages open first. Fresh server data merges behind.

export interface CacheRoomLike {
  id: string;
  unread: number;
  mentionUnread?: number;
  lastMessage: CacheMessageLike | null;
  wallpaper: unknown;
  icon: unknown;
  pinnedMessageIds?: string[];
}

export interface CacheMessageLike {
  id: string;
  roomId: string;
  userId: string;
  createdAt: number;
  clientMessageId?: string;
  queued?: boolean;
  localUri?: string;
  deleted?: boolean;
  kind?: string;
  text?: string;
  mentions?: string[];
  editedAt?: number;
  mediaStatus?: string;
  game?: { version?: number } | null;
}

export const ROOM_CACHE_FIRST_PAGE = 30;
export const ROOM_CACHE_MAX_MESSAGES = 60;
export const ROOM_CACHE_PREFETCH_ROOMS = 3;

export function roomCacheKey(userId: string, part: string): string {
  return `oakawol.roomCache.v1.${userId}.${part}`;
}

// Only server messages belong in the cache.
// Queued local messages live in the offline queue with their own files.
export function cacheableMessages<T extends CacheMessageLike>(messages: T[]): T[] {
  return messages
    .filter(message => !message.queued && !message.id.startsWith('local-'))
    .map(message => {
      const copy = { ...message };
      delete copy.localUri;
      delete copy.queued;
      return copy;
    })
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-ROOM_CACHE_MAX_MESSAGES);
}

export interface MergeResult<T> {
  messages: T[];
  freshIds: string[];
}

// Which copy of one message is newer. A fetch snapshot can predate a
// socket edit, delete, game move or media finish that already landed
// locally, so the fetched copy must not blindly win. Deletes are
// final, a later edit wins, a finished media state beats processing,
// and a higher game version wins. Ties keep the fetched copy, which
// is the server truth for fields with no freshness stamp.
export function fresherMessage<T extends CacheMessageLike>(local: T, fetched: T): T {
  if (local.deleted && !fetched.deleted) return local;
  if (fetched.deleted && !local.deleted) return fetched;
  const localEdited = local.editedAt ?? 0;
  const fetchedEdited = fetched.editedAt ?? 0;
  if (localEdited !== fetchedEdited) return localEdited > fetchedEdited ? local : fetched;
  const localGame = local.game?.version ?? 0;
  const fetchedGame = fetched.game?.version ?? 0;
  if (localGame !== fetchedGame) return localGame > fetchedGame ? local : fetched;
  if (local.mediaStatus && fetched.mediaStatus === 'processing' && local.mediaStatus !== 'processing') return local;
  return fetched;
}

// Merge a fetched page into the list currently on screen. The
// snapshot is the list as it stood when the fetch started: a message
// whose object changed since then was updated locally (socket edit,
// reaction, delete) while the fetch was in flight, and that newer
// local copy wins over the stale fetched copy. A message present in
// the snapshot but gone from the current list was hidden or deleted
// for me during the fetch and must not come back. Messages only in
// the current list (socket arrivals, queued sends) stay.
export function mergeFetchedMessages<T extends CacheMessageLike>(
  current: T[],
  fetched: T[],
  atFetchStart: T[] = [],
): T[] {
  const snapshotById = new Map(atFetchStart.map(message => [message.id, message]));
  const currentById = new Map(current.map(message => [message.id, message]));
  const currentByClientId = new Map(
    current.filter(message => message.clientMessageId).map(message => [message.clientMessageId as string, message]),
  );
  const merged: T[] = [];
  const usedCurrentIds = new Set<string>();
  for (const message of fetched) {
    const local = currentById.get(message.id)
      ?? (message.clientMessageId ? currentByClientId.get(message.clientMessageId) : undefined);
    if (!local) {
      // Hidden or deleted for me while the fetch was in flight.
      if (snapshotById.has(message.id)) continue;
      merged.push(message);
      continue;
    }
    usedCurrentIds.add(local.id);
    const snapshot = snapshotById.get(local.id)
      ?? (local.clientMessageId ? atFetchStart.find(item => item.clientMessageId === local.clientMessageId) : undefined);
    // Changed locally during the fetch: the local copy is newer.
    // A queued local copy the server just confirmed is the exception:
    // the fetched server copy replaces it.
    if (snapshot && snapshot !== local && !local.queued) merged.push(local);
    else merged.push(fresherMessage(local, message));
  }
  for (const message of current) {
    if (!usedCurrentIds.has(message.id)) merged.push(message);
  }
  return merged.sort((a, b) => a.createdAt - b.createdAt);
}

// Fresh page wins for matching ids, unless the cached copy is
// provably newer (see fresherMessage). Cached older messages stay
// above. Queued local messages stay at the end until the server
// confirms them.
export function mergeCachedWithFresh<T extends CacheMessageLike>(
  cached: T[],
  fresh: T[],
  queued: T[] = [],
): MergeResult<T> {
  const cachedIds = new Set(cached.map(message => message.id));
  const freshClientIds = new Set(fresh.map(message => message.clientMessageId).filter(Boolean));
  const freshIds = fresh.filter(message => !cachedIds.has(message.id)).map(message => message.id);
  const cachedById = new Map(cached.map(message => [message.id, message]));
  const freshById = new Map(fresh.map(message => [message.id, message]));
  const keptCached = cached.filter(message => !freshById.has(message.id));
  const mergedFresh = fresh.map(message => {
    const local = cachedById.get(message.id);
    return local ? fresherMessage(local, message) : message;
  });
  const keptQueued = queued.filter(message => !freshClientIds.has(message.clientMessageId));
  const messages = [...keptCached, ...mergedFresh, ...keptQueued]
    .sort((a, b) => a.createdAt - b.createdAt);
  return { messages, freshIds };
}

// A socket message updates the room list locally.
// No full room list fetch is needed for one new message.
export function applyMessageToRooms<R extends CacheRoomLike, M extends CacheMessageLike>(
  rooms: R[],
  message: M,
  me: string,
  activeRoomId: string | null,
): R[] {
  let found = false;
  const next = rooms.map(room => {
    if (room.id !== message.roomId) return room;
    found = true;
    const isActive = activeRoomId === room.id;
    const fromOther = message.userId !== me;
    const alreadyCounted = room.lastMessage?.id === message.id;
    // A mention of me raises the mention badge with the unread badge,
    // and seeing the room (active here means seen at the bottom)
    // clears both together. The mention badge used to never move
    // locally, so it lagged until the next full room refresh.
    const mentionsMe = fromOther && !message.deleted && (message.mentions?.includes(me) ?? false);
    const counted = fromOther && !isActive && !alreadyCounted;
    return {
      ...room,
      lastMessage: message as unknown as R['lastMessage'],
      unread: isActive ? 0 : room.unread + (counted ? 1 : 0),
      mentionUnread: isActive ? 0 : (room.mentionUnread ?? 0) + (counted && mentionsMe ? 1 : 0),
    };
  });
  if (!found) return rooms;
  return next.sort((a, b) => (b.lastMessage?.createdAt ?? 0) - (a.lastMessage?.createdAt ?? 0));
}

export function applyHiddenToRooms<R extends CacheRoomLike>(
  rooms: R[],
  roomId: string,
  messageId: string,
): R[] {
  return rooms.map(room => {
    if (room.id !== roomId) return room;
    return {
      ...room,
      lastMessage: room.lastMessage?.id === messageId ? null : room.lastMessage,
      pinnedMessageIds: (room.pinnedMessageIds ?? []).filter(id => id !== messageId),
    };
  });
}

export function applyRoomFieldToRooms<R extends CacheRoomLike>(
  rooms: R[],
  roomId: string,
  field: 'wallpaper' | 'icon',
  value: unknown,
): R[] {
  return rooms.map(room => (room.id === roomId ? { ...room, [field]: value } : room));
}

export function clearUnreadInRooms<R extends CacheRoomLike>(rooms: R[], roomId: string): R[] {
  return rooms.map(room => (room.id === roomId ? { ...room, unread: 0, mentionUnread: 0 } : room));
}

// A message_update (edit, delete, reaction, game move, media finish)
// refreshes the room list preview when it is the room's last
// message. Without this the Social list kept showing the old text,
// or a deleted message as if it were still there, until a refresh.
export function applyMessageUpdateToRooms<R extends CacheRoomLike, M extends CacheMessageLike>(
  rooms: R[],
  message: M,
): R[] {
  let changed = false;
  const next = rooms.map(room => {
    if (room.id !== message.roomId || room.lastMessage?.id !== message.id) return room;
    changed = true;
    return { ...room, lastMessage: message as unknown as R['lastMessage'] };
  });
  return changed ? next : rooms;
}
