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

// Fresh page wins for matching ids. Cached older messages stay above.
// Queued local messages stay at the end until the server confirms them.
export function mergeCachedWithFresh<T extends CacheMessageLike>(
  cached: T[],
  fresh: T[],
  queued: T[] = [],
): MergeResult<T> {
  const cachedIds = new Set(cached.map(message => message.id));
  const freshClientIds = new Set(fresh.map(message => message.clientMessageId).filter(Boolean));
  const freshIds = fresh.filter(message => !cachedIds.has(message.id)).map(message => message.id);
  const freshById = new Map(fresh.map(message => [message.id, message]));
  const keptCached = cached.filter(message => !freshById.has(message.id));
  const keptQueued = queued.filter(message => !freshClientIds.has(message.clientMessageId));
  const messages = [...keptCached, ...fresh, ...keptQueued]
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
    return {
      ...room,
      lastMessage: message as unknown as R['lastMessage'],
      unread: isActive || !fromOther ? (isActive ? 0 : room.unread) : room.unread + (alreadyCounted ? 0 : 1),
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
