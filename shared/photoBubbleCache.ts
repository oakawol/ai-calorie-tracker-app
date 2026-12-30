// Photo bubble size and shown image cache, per message.
//
// A photo row remounts when it scrolls back, when an album tile key
// changes from the local id to the server id, and when the list
// recycles. Without this cache an older photo with no stored
// dimensions probed its shape again on every remount, starting from
// the square placeholder and jumping to the real height, and a
// just sent photo dropped its local image for a spinner while the
// server thumbnail loaded.
//
// Identity is the sender user id plus the client message id when
// there is one, so the local queued photo and the server message
// that replaces it share one entry. The sender part matters: two
// senders can carry the same client message id in one room, and
// their photos must never share a size or a shown image. A local
// queued photo carries the signed in user id, matching the server
// message that replaces it. The shown uri is the last image actually on screen for
// that message: the local file, its oriented display copy, or the
// thumbnail. It stays on screen until a replacement thumbnail is
// ready, then swaps once with no spinner flash. Memory only, bounded,
// and cleared on account switch with the other chat media caches.

export interface PhotoBubbleSize {
  width: number;
  height: number;
}

const PHOTO_BUBBLE_CACHE_MAX = 300;

const sizes = new Map<string, PhotoBubbleSize>();
const shownUris = new Map<string, string>();

export function photoBubbleIdentity(message: {
  id: string;
  userId?: string;
  clientMessageId?: string;
}): string {
  return `${message.userId || 'unknown'}|${message.clientMessageId || message.id}`;
}

function cacheKey(roomId: string, identity: string): string {
  return `${roomId}|${identity}`;
}

function touch<T>(map: Map<string, T>, key: string): T | null {
  const value = map.get(key);
  if (value === undefined) return null;
  map.delete(key);
  map.set(key, value);
  return value;
}

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > PHOTO_BUBBLE_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

// Render safe reads. The cached reads touch the LRU order, which
// is a cache mutation, so render code uses these peeks instead.
export function peekPhotoBubbleSize(
  roomId: string,
  identity: string,
): PhotoBubbleSize | null {
  return sizes.get(cacheKey(roomId, identity)) ?? null;
}

export function peekPhotoBubbleUri(
  roomId: string,
  identity: string,
): string | null {
  return shownUris.get(cacheKey(roomId, identity)) ?? null;
}

// The server acknowledgement can omit either dimension (or report zero).
// Do not mix a single new dimension with a cached one or replace a real
// queued-photo shape with the square placeholder on the same identity.
export function resolvePhotoBubbleDimensions(
  roomId: string,
  identity: string,
  width: number | null | undefined,
  height: number | null | undefined,
  remembered: PhotoBubbleSize | null,
): PhotoBubbleSize | null {
  if (typeof width === 'number' && typeof height === 'number'
    && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { width, height };
  }
  return peekPhotoBubbleSize(roomId, identity) ?? remembered;
}

export function cachedPhotoBubbleSize(
  roomId: string,
  identity: string,
): PhotoBubbleSize | null {
  return touch(sizes, cacheKey(roomId, identity));
}

export function rememberPhotoBubbleSize(
  roomId: string,
  identity: string,
  width: number | null | undefined,
  height: number | null | undefined,
): void {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) return;
  if (width <= 0 || height <= 0) return;
  remember(sizes, cacheKey(roomId, identity), { width, height });
}

export function cachedPhotoBubbleUri(
  roomId: string,
  identity: string,
): string | null {
  return touch(shownUris, cacheKey(roomId, identity));
}

export function rememberPhotoBubbleUri(
  roomId: string,
  identity: string,
  uri: string | null | undefined,
): void {
  if (!uri) return;
  // A web data uri can be the whole file. Never retain a large one.
  if (uri.startsWith('data:') && uri.length > 1_500_000) return;
  remember(shownUris, cacheKey(roomId, identity), uri);
}

export function clearPhotoBubbleCache(): void {
  sizes.clear();
  shownUris.clear();
}

// One message left the room view for good: deleted, unsent or
// cancelled while queued. Its shown uri and size must not stay
// behind for a later message reusing the identity, and the
// photo itself must not linger in memory after deletion.
export function evictPhotoBubble(roomId: string, identity: string): void {
  const key = cacheKey(roomId, identity);
  sizes.delete(key);
  shownUris.delete(key);
}

// The shown uri failed to load, for example its cached file
// was pruned or cleared under it. Forget only the uri so the
// bubble refetches the thumbnail; the probed size stays, so
// the row height never jumps during recovery.
export function forgetPhotoBubbleUri(roomId: string, identity: string): void {
  shownUris.delete(cacheKey(roomId, identity));
}

// Leaving a room drops every photo bubble entry for it. Other
// rooms keep their warm sizes and shown uris.
export function evictPhotoBubbleRoom(roomId: string): void {
  const prefix = `${roomId}|`;
  for (const key of [...sizes.keys()]) {
    if (key.startsWith(prefix)) sizes.delete(key);
  }
  for (const key of [...shownUris.keys()]) {
    if (key.startsWith(prefix)) shownUris.delete(key);
  }
}

// Delete and cleanup events sometimes carry only a message id.
// Rows without a client message id key their bubble by that id,
// so those entries can still be evicted by suffix. Rows with a
// client id are evicted through evictPhotoBubble with the full
// sender scoped identity from the loaded message.
export function evictPhotoBubbleByMessageId(roomId: string, messageId: string): void {
  const prefix = `${roomId}|`;
  const suffix = `|${messageId}`;
  for (const key of [...sizes.keys()]) {
    if (key.startsWith(prefix) && key.endsWith(suffix)) sizes.delete(key);
  }
  for (const key of [...shownUris.keys()]) {
    if (key.startsWith(prefix) && key.endsWith(suffix)) shownUris.delete(key);
  }
}

// Hidden and cleanup events name the sender and client id of
// the gone photo, with no content. That full identity is the
// only way to evict a bubble keyed by client id when the photo
// was never loaded on this phone, or was already filtered out
// of the list before the event ran. Evict every identity the
// event and the loaded copy can name: client id form and
// server id form, so no shown uri or size survives the hide.
export function evictPhotoBubbleForMessage(
  roomId: string,
  message: { id: string; userId?: string; clientMessageId?: string },
): void {
  evictPhotoBubble(roomId, photoBubbleIdentity(message));
  if (message.clientMessageId) {
    evictPhotoBubble(roomId, `${message.userId || 'unknown'}|${message.id}`);
  }
  evictPhotoBubbleByMessageId(roomId, message.id);
}

// A thumbnail fetch that failed offline left its bubble on the
// tap to view fallback forever: nothing changed its effect
// inputs when the socket reconnected or the app foregrounded,
// so it never retried until a remount. Failed bubbles subscribe
// here and the screen bumps the epoch on reconnect and on
// foreground. Only failed bubbles listen, so a bump never
// rerenders photos that already show.
let photoThumbRetryEpoch = 0;
const photoThumbRetryListeners = new Set<(epoch: number) => void>();

export function getPhotoThumbRetryEpoch(): number {
  return photoThumbRetryEpoch;
}

export function subscribePhotoThumbRetry(listener: (epoch: number) => void): () => void {
  photoThumbRetryListeners.add(listener);
  return () => { photoThumbRetryListeners.delete(listener); };
}

export function bumpPhotoThumbRetry(): number {
  photoThumbRetryEpoch += 1;
  for (const listener of [...photoThumbRetryListeners]) {
    try { listener(photoThumbRetryEpoch); } catch { /* one bubble only */ }
  }
  return photoThumbRetryEpoch;
}
