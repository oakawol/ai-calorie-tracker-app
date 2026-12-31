import { CALORIE_API_URL, oracleSessionToken, oracleSessionTokenForOwner } from './oracleAuth';
import type { ChatThemeId } from '../../shared/chatThemes';
import type { FaceLensSpec, FaceLensTrack } from '../../shared/faceLenses';
import { detectRoomImageMimeType, normalizeRoomImageMimeType, resolveRoomImageMimeType, roomImageExtension, roomImageUsesOrientedPreview } from '../../shared/roomImage';
import { classifyRoomMediaFile } from '../../shared/roomMediaFormats';
import { chatMediaCacheAccountFolder, chatMediaCacheKind, chatMediaCacheRoomFolder, selectChatMediaCacheWindow } from '../../shared/chatMediaCacheLogic';
import {
  activeChatMediaCacheAccount,
  captureChatMediaSession,
  cachedChatMediaLastAccessSync,
  cachedChatMediaThumbUriSync,
  cachedChatMediaUriSync,
  loadCachedChatMedia,
  loadCachedChatMediaThumb,
  registerChatMemoryCacheClear,
  registerChatMemoryRoomCacheClear,
  removeCachedChatMedia,
  removeCachedChatMediaThumb,
} from './chatMediaCache';
import { sanitizeRoomMusicState } from '../../shared/roomMusic';
import { bytesToBase64 } from '../../shared/base64';
import { uploadRoomFile } from './roomFileUpload';
import { downloadRoomFile } from './roomFileDownload';
import { runUntilInterrupted } from './requestDeadline';
import { sha256 } from '../../shared/sha256';
import type { StepsSnapshot } from '../../shared/stepsCard';
import { parseVideoStorageStatus, trustedVideoSourceUrl, type VideoStorageStatus } from '../../shared/videoStorage';
import type { ChatLinkPreview } from '../../shared/linkPreview';
import type { ChatGameAction, ChatGameState, ChatGameType } from '../../shared/chatGames';
import { secretUnreadCount, socialUnreadTotal } from '../../shared/secretChat';
import { requireDeletedRoomMessage } from '../../shared/roomCacheLogic';
import type { AlbumActualUpdate } from '../../shared/roomChatLogic';
import type { AlbumMyReaction } from '../../shared/chatReactions';
import {
  evictPhotoBubbleByMessageId, evictPhotoBubbleForMessage,
} from '../../shared/photoBubbleCache';
import {
  claimQueueEntryWithToken, clearPendingMessageUnsends, clearQueueEntryRetry,
  isPermanentPendingUnsendFailure, isQueueEntryCancelled, loadPendingMessageUnsends, loadRoomQueue,
  roomQueueAccountGeneration,
  recordPendingMessageUnsends, removeQueuedFile, takeDeferredQueueFileCleanup,
  planQueuedSend, pruneOrphanQueueClaims, queueEntryRetry, queueRetryDelayMs, queueSendFailure,
  HEADLESS_QUEUE_RETRY_MS, headlessQueueRetryDelayMs,
  QUEUE_CLAIM_ORPHAN_MS, queuedFileBase64, recordQueueClaimRacePark, recordQueueEntryFailure, releaseQueueEntryClaim,
  removeRoomQueueEntries, saveRoomQueue, type QueuedRoomEntry,
} from './roomOfflineQueue';

export type { FaceLensSpec, FaceLensTrack };
export type { StepsSnapshot };
export type { ChatGameAction, ChatGameState, ChatGameType };

export { ROOM_IMAGE_MAX_BYTES } from '../../shared/roomImage';

export interface RoomMember {
  userId: string;
  displayName: string;
  nickname?: string;
  avatarId?: string;
  joinedAt: number;
  online: boolean;
  lastSeenAt?: number;
}

export interface RoomReaction { userId: string; emoji: string }

export type RoomWallpaperPresetId = ChatThemeId;

export interface RoomWallpaper {
  kind: 'preset' | 'photo';
  id?: RoomWallpaperPresetId;
  updatedBy?: string;
  updatedAt?: number;
}

export interface RoomIcon {
  kind: 'photo' | 'preset' | 'emoji';
  value?: string;
  updatedBy?: string;
  updatedAt?: number;
}

export type RoomMediaFilter =
  | 'original' | 'golden-hour' | 'farm-morning' | 'matcha' | 'rose' | 'peach'
  | 'vintage' | 'film' | 'mono' | 'noir' | 'sepia' | 'cool-blue' | 'ocean'
  | 'sunset' | 'lavender' | 'mint' | 'honey' | 'cocoa' | 'berry' | 'neon-night'
  | 'dreamy' | 'soft-glow' | 'vivid' | 'faded' | 'autumn' | 'winter' | 'candy'
  | 'retro-game';

export type RoomLinkPreview = ChatLinkPreview;

export interface RoomMessage {
  id: string;
  roomId: string;
  userId: string;
  senderName: string;
  senderAvatar?: string;
  kind: 'text' | 'image' | 'voice' | 'video' | 'document' | 'steps' | 'game' | 'deleted' | 'system';
  text: string;
  replyTo: { id: string; userId?: string; senderName: string; kind: string; text: string; deleted: boolean; durationMs?: number; bytes?: number; fileName?: string; mimeType?: string; originalMimeType?: string; originalBytes?: number; width?: number; height?: number } | null;
  mimeType?: string;
  bytes: number;
  originalMimeType?: string;
  originalBytes?: number;
  previewMimeType?: string;
  previewBytes?: number;
  formatLabel?: string;
  durationMs: number;
  createdAt: number;
  seq?: number;
  editedAt?: number;
  deleted: boolean;
  reactions: RoomReaction[];
  delivered: boolean;
  read: boolean;
  mediaStatus?: 'ready' | 'processing' | 'failed';
  mediaStorage?: 'cloud' | 'server';
  voiceNote?: boolean;
  voiceCleaned?: boolean;
  fileName?: string;
  width?: number;
  height?: number;
  original?: boolean;
  albumId?: string;
  albumIndex?: number;
  albumCount?: number;
  // Stable album head and caption on every album row, so a
  // partial page that starts mid album shows the caption and
  // targets the same canonical photo as the full album.
  albumCanonicalId?: string;
  albumCaption?: string;
  // My reaction on the whole album, named by user id. A
  // partial page may not load the photo holding it, so the
  // toggle reads this state. Null is a checked none.
  albumMyReaction?: AlbumMyReaction | null;
  forwarded?: boolean;
  clientMessageId?: string;
  mentions?: string[];
  linkPreview?: RoomLinkPreview;
  waveform?: number[];
  steps?: StepsSnapshot;
  game?: ChatGameState;
  queued?: boolean;
  // Session only tap order on my queued and just confirmed
  // bubbles, so display order follows the tap, not copy time.
  queueSeq?: number;
  localUri?: string;
}

export interface ChatRoom {
  id: string;
  name: string;
  inviteCode: string;
  ownerId: string;
  createdAt: number;
  memberCount: number;
  members: RoomMember[];
  unread: number;
  mentionUnread?: number;
  firstUnreadId?: string | null;
  firstUnreadAt?: number | null;
  firstUnreadSeq?: number | null;
  lastReadAt?: number;
  lastReadSeq?: number;
  lastMessage: RoomMessage | null;
  wallpaper: RoomWallpaper | null;
  icon: RoomIcon | null;
  pinned: boolean;
  muted?: boolean;
  mentionNotifications?: boolean;
  silentSend?: boolean;
  secret?: boolean;
  imageCount?: number;
  largeAlbum?: boolean;
  pinnedMessageIds: string[];
  pinnedMessages?: RoomMessage[];
}

export interface RoomMusicReaction { userId: string; emoji: string }

export interface RoomMusicSong {
  id: string;
  songId: string;
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  authorName: string;
  streamUrl: string | null;
  durationMs: number;
  addedBy: string;
  addedByName: string;
  createdAt: number;
  reactions: RoomMusicReaction[];
}

export interface RoomMusicInvitePerson { userId: string; displayName: string }

export interface RoomMusicInvite {
  id: string;
  queueId: string;
  hostUserId: string;
  hostName: string;
  createdAt: number;
  title: string;
  thumbnailUrl: string | null;
  songId: string | null;
  accepted: RoomMusicInvitePerson[];
  declined: RoomMusicInvitePerson[];
  waiting: RoomMusicInvitePerson[];
}

export interface RoomMusicState {
  roomId: string;
  queue: RoomMusicSong[];
  currentQueueId: string | null;
  status: 'playing' | 'paused' | 'idle';
  positionMs: number;
  effectivePositionMs: number;
  updatedAt: number;
  serverNow: number;
  hostUserId: string | null;
  hostName: string | null;
  hostOnline: boolean;
  durationMs: number;
  ownerId: string;
  version: number;
  searchConfigured: boolean;
  durationReportConfigured: boolean;
  recipientCount: number;
  notice: string | null;
  invite: RoomMusicInvite | null;
}

export interface RoomMusicSearchResult {
  songId: string;
  title: string;
  authorName: string;
  album?: string;
  durationMs: number;
  thumbnailUrl: string | null;
  streamUrl: string;
}

// Identity of a hidden or cleaned up message, with no
// content. It lets the client evict the photo bubble cache
// entry keyed by sender and client id in full.
export interface GoneMessageIdentity {
  id: string;
  userId?: string;
  clientMessageId?: string;
  kind?: string;
}

export type RoomSocketEvent =
  | { type: 'ready'; userId: string }
  | { type: 'message'; roomId: string; message: RoomMessage }
  | { type: 'message_update'; roomId: string; message: RoomMessage; reactionBurst?: { messageId: string; userId: string; emoji: string }; gameNotice?: { text: string; version: number } }
  | { type: 'message_hidden'; roomId: string; messageId: string; hidden: boolean; message?: RoomMessage; album?: AlbumActualUpdate; identity?: GoneMessageIdentity }
  | { type: 'message_cleanup'; roomId: string; userId: string; messageIds: string[]; albums?: AlbumActualUpdate[]; identities?: GoneMessageIdentity[] }
  | { type: 'typing'; roomId: string; userId: string; displayName: string; avatarId?: string; typing: boolean }
  | { type: 'recording'; roomId: string; userId: string; displayName: string; recording: boolean }
  | { type: 'presence'; roomId: string; members: RoomMember[] }
  | { type: 'read'; roomId: string; userId: string; at: number; seq?: number; receipts?: { userId: string; deliveredAt: number; readAt: number; deliveredSeq?: number; readSeq?: number; joinedAt?: number }[] }
  | { type: 'delivered'; roomId: string; userId: string; at: number; seq?: number; receipts?: { userId: string; deliveredAt: number; readAt: number; deliveredSeq?: number; readSeq?: number; joinedAt?: number }[] }
  | { type: 'wallpaper'; roomId: string; wallpaper: RoomWallpaper | null }
  | { type: 'room_icon'; roomId: string; icon: RoomIcon | null }
  | { type: 'room_secret'; roomId: string; secret: boolean }
  | { type: 'room_owner'; roomId: string; ownerId: string }
  | { type: 'pins'; roomId: string; pinnedMessageIds: string[] }
  | { type: 'music'; roomId: string; music: RoomMusicState }
  | { type: 'pong' }
  | { type: 'auth_error' };

// Every chat JSON request gets a deadline. A hung request used to
// spin forever and block the offline queue head behind it. Callers
// may pass a longer deadline for large media payloads. Zero means
// the default, never no timeout. The abort timer stays armed until
// the response body has been read, so a body that stalls after the
// headers also times out instead of hanging the caller.
export const CHAT_REQUEST_TIMEOUT_MS = 30000;

async function call(path: string, init: RequestInit = {}, timeoutMs = 0, knownToken?: string | null): Promise<Record<string, unknown>> {
  if (init.signal?.aborted) throw new Error('Request cancelled.');
  const token = knownToken === undefined ? await oracleSessionToken() : knownToken;
  if (init.signal?.aborted) throw new Error('Request cancelled.');
  if (!token) throw new Error('Sign in with your Oakawol email account to use chat rooms.');
  let response: Response;
  let body: Record<string, unknown> = {};
  const controller = new AbortController();
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(
    () => controller.abort(),
    timeoutMs > 0 ? timeoutMs : CHAT_REQUEST_TIMEOUT_MS,
  );
  try {
    response = await fetch(`${CALORIE_API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    try { body = await response.json() as Record<string, unknown>; } catch { /* empty */ }
    if (controller.signal.aborted) {
      throw new Error('The server did not respond in time and the request timed out. Please try again.');
    }
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('The server did not respond in time and the request timed out. Please try again.');
    }
    if (error instanceof Error && error.message.includes('timed out')) throw error;
    throw new Error('Your message could not reach the Oakawol server. Check your internet connection.');
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
  if (!response.ok) {
    throw Object.assign(
      new Error(typeof body.error === 'string' ? body.error : 'Request failed. Please try again.'),
      { status: response.status },
    );
  }
  return body;
}

const post = (path: string, body: unknown, timeoutMs = 0, knownToken?: string) => call(path, { method: 'POST', body: JSON.stringify(body) }, timeoutMs, knownToken);

// Shared work lives only while it runs.
// Nothing is kept after it settles.
const inFlightGets = new Map<string, Promise<unknown>>();
function dedupeGet<T>(key: string, work: () => Promise<T>): Promise<T> {
  const existing = inFlightGets.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const job = work();
  inFlightGets.set(key, job);
  const clear = () => { if (inFlightGets.get(key) === job) inFlightGets.delete(key); };
  void job.then(clear, clear);
  return job;
}
// Hash once per token. Room list, unread, profile and message calls
// all need this key and used to hash the same token every time.
let accountKeyCache: { token: string; key: string } | null = null;
async function accountKey(): Promise<{ token: string; key: string }> {
  const token = await oracleSessionToken();
  if (!token) {
    accountKeyCache = null;
    throw new Error('Sign in with your Oakawol email account to use chat rooms.');
  }
  if (accountKeyCache?.token === token) return accountKeyCache;
  accountKeyCache = { token, key: sha256(token).slice(0, 24) };
  return accountKeyCache;
}

export async function listRooms(): Promise<{ rooms: ChatRoom[]; me: string }> {
  const { token, key } = await accountKey();
  return dedupeGet(`rooms:${key}`, async () => {
    const body = await call('/rooms', {}, 0, token);
    return { rooms: (body.rooms as ChatRoom[]) ?? [], me: (body.me as { userId?: string })?.userId ?? '' };
  });
}

export interface UnreadSummary {
  // Normal badge total only. Secret rooms never count in it, so the
  // client adds secretCount exactly once for display.
  total: number;
  // Exact secret unread count, no room detail. Undefined from an
  // older server that does not send it yet, so the current count is
  // kept instead of being cleared by a poll that cannot know.
  secretCount?: number;
}

/** Light normal count plus secret count. Falls back to the room list on an older server. */
export async function getUnreadSummary(): Promise<UnreadSummary> {
  try {
    const { token, key } = await accountKey();
    return await dedupeGet(`unread:${key}`, async () => {
      const body = await call('/rooms/unread-total', {}, 0, token);
      return {
        total: typeof body.unread === 'number' ? body.unread : 0,
        secretCount: typeof body.secretCount === 'number' ? body.secretCount : undefined,
      };
    });
  } catch (error) {
    if ((error as { status?: number })?.status !== 404) throw error;
    const { rooms } = await listRooms();
    return { total: socialUnreadTotal(rooms), secretCount: secretUnreadCount(rooms) };
  }
}

// Displayed total, normal plus secret exactly once.
export async function getUnreadTotal(): Promise<number> {
  const summary = await getUnreadSummary();
  return summary.total + (summary.secretCount ?? 0);
}

export async function createRoom(name: string, displayName: string, avatarId?: string): Promise<ChatRoom> {
  const body = await post('/rooms', { name, displayName, avatarId });
  return body.room as ChatRoom;
}

export async function joinRoom(code: string, displayName: string, avatarId?: string): Promise<{ room: ChatRoom; alreadyMember: boolean }> {
  const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase();
  const body = await post('/rooms/join', { code: clean, displayName, avatarId });
  return { room: body.room as ChatRoom, alreadyMember: Boolean(body.alreadyMember) };
}
export async function copyClipboardText(text: string): Promise<boolean> {
  const specifier: string = 'expo-clipboard';
  const clipboard = await import(specifier).catch(() => null);
  if (!clipboard?.setStringAsync) return false;
  try {
    // A failed copy must report false so the caller never shows a
    // copied message for a link that is not on the clipboard.
    return await clipboard.setStringAsync(text) !== false;
  } catch {
    return false;
  }
}

const linkPreviewImageCache = new Map<string, Promise<string | null>>();
const resolvedLinkPreviewImages = new Map<string, string>();
const LINK_PREVIEW_DATA_MAX = 4_000_000;
let linkPreviewDataSize = 0;
function forgetLinkPreviewImage(key: string): void {
  linkPreviewImageCache.delete(key);
  const resolved = resolvedLinkPreviewImages.get(key);
  if (resolved) linkPreviewDataSize -= resolved.length;
  resolvedLinkPreviewImages.delete(key);
}
function linkPreviewCacheKey(roomId: string, messageId: string, kind: 'image' | 'favicon', previewVersion: string): string {
  return `${activeChatMediaCacheAccount() || 'guest'}:${roomId}:${messageId}:${kind}:${previewVersion}`;
}
export function peekRoomLinkPreviewImageUri(roomId: string, messageId: string, kind: 'image' | 'favicon', version = ''): string | null {
  return resolvedLinkPreviewImages.get(linkPreviewCacheKey(roomId, messageId, kind, version)) ?? null;
}
let linkPreviewImageGeneration = 0;
const linkPreviewRoomGenerations = new Map<string, number>();

// Sign out and account switch clear every link image with the
// rest of the chat memory caches. Leaving a room clears only
// that room. The generation stamps stop a load that started
// before the clear from filling the cache again after it.
export function clearRoomLinkPreviewImageCache(): void {
  linkPreviewImageGeneration += 1;
  linkPreviewRoomGenerations.clear();
  linkPreviewImageCache.clear();
  resolvedLinkPreviewImages.clear();
  linkPreviewDataSize = 0;
}

export function evictRoomLinkPreviewImageCache(roomId: string): void {
  linkPreviewRoomGenerations.set(roomId, (linkPreviewRoomGenerations.get(roomId) ?? 0) + 1);
  for (const key of [...linkPreviewImageCache.keys()]) {
    if (key.includes(`:${roomId}:`)) forgetLinkPreviewImage(key);
  }
}

registerChatMemoryCacheClear(clearRoomLinkPreviewImageCache);
registerChatMemoryRoomCacheClear(evictRoomLinkPreviewImageCache);

// Preview images stay on the private server. The phone loads them
// with the signed in session and keeps a small memory cache so a
// scrolling chat does not refetch the same card.
export function roomLinkPreviewImageUri(
  roomId: string,
  messageId: string,
  kind: 'image' | 'favicon',
  previewVersion = '',
): Promise<string | null> {
  // Editing a message to a new link keeps the same message id.
  // Without the preview identity in the key the cache served the
  // old link image and favicon for the new card.
  const accountId = activeChatMediaCacheAccount() || 'guest';
  const generation = linkPreviewImageGeneration;
  const roomGeneration = linkPreviewRoomGenerations.get(roomId) ?? 0;
  const key = linkPreviewCacheKey(roomId, messageId, kind, previewVersion);
  const cached = linkPreviewImageCache.get(key);
  if (cached) {
    linkPreviewImageCache.delete(key);
    linkPreviewImageCache.set(key, cached);
    return cached;
  }
  const load = (async () => {
    const assertCurrent = () => {
      if (generation !== linkPreviewImageGeneration
        || roomGeneration !== (linkPreviewRoomGenerations.get(roomId) ?? 0)
        || accountId !== (activeChatMediaCacheAccount() || 'guest')) throw new Error('Link preview is not available.');
    };
    const action = kind === 'favicon' ? 'link-favicon' : 'link-image';
    // Deadline through the body read. A hung preview fetch used
    // to sit in the cache as a promise that never settled, so
    // that card could never retry its image.
    const { bytes, contentType } = await fetchBytesWithTimeout(
      `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/${action}`,
      roomMediaRequestInit,
      15000,
      'Link preview is not available.',
      assertCurrent,
    ).catch(() => ({ bytes: new Uint8Array(), contentType: null }));
    if (!bytes.length) return null;
    const mimeType = contentType?.split(';')[0] || 'image/jpeg';
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) return null;
    if (generation !== linkPreviewImageGeneration
      || roomGeneration !== (linkPreviewRoomGenerations.get(roomId) ?? 0)
      || accountId !== (activeChatMediaCacheAccount() || 'guest')) return null;
    return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
  })().catch(() => null);
  while (linkPreviewImageCache.size >= 40) {
    const oldestKey = linkPreviewImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    forgetLinkPreviewImage(oldestKey);
  }
  linkPreviewImageCache.set(key, load);
  void load.then(result => {
    // Do not retain large previews as base64 in memory. A clear
    // during the load also drops the entry so the old account
    // image never rides into the next session.
    if ((!result || result.length > 700_000
      || generation !== linkPreviewImageGeneration
      || roomGeneration !== (linkPreviewRoomGenerations.get(roomId) ?? 0))
      && linkPreviewImageCache.get(key) === load) {
      forgetLinkPreviewImage(key);
    } else if (result && linkPreviewImageCache.get(key) === load) {
      resolvedLinkPreviewImages.set(key, result);
      linkPreviewDataSize += result.length;
      while (linkPreviewDataSize > LINK_PREVIEW_DATA_MAX) {
        const oldest = linkPreviewImageCache.keys().next().value;
        if (oldest === undefined) break;
        forgetLinkPreviewImage(oldest);
      }
    }
  });
  return load;
}

export async function pasteClipboardText(): Promise<string> {
  const specifier: string = 'expo-clipboard';
  const clipboard = await import(specifier).catch(() => null);
  if (!clipboard?.getStringAsync) return '';
  return String(await clipboard.getStringAsync().catch(() => ''));
}

export async function leaveRoom(roomId: string): Promise<void> {
  await post(`/rooms/${roomId}/leave`, {});
}

let lastRoomProfileKey = '';
let roomProfileInFlight: { key: string; job: Promise<void> } | null = null;
export async function updateRoomProfile(displayName: string, avatarId?: string, isCurrent: () => boolean = () => true): Promise<void> {
  if (!isCurrent()) return;
  const { token, key: account } = await accountKey();
  if (!isCurrent()) return;
  const key = `${account}:${JSON.stringify([displayName, avatarId ?? null])}`;
  if (key === lastRoomProfileKey && !roomProfileInFlight) return;
  while (roomProfileInFlight) {
    if (roomProfileInFlight.key === key) return roomProfileInFlight.job;
    await roomProfileInFlight.job.catch(() => undefined);
    // Never re-resolve queued old profile values under a new account.
    if (await oracleSessionToken().catch(() => null) !== token || !isCurrent()) return;
  }
  if (key === lastRoomProfileKey || !isCurrent()) return;
  const job = call('/rooms/profile', { method: 'PUT', body: JSON.stringify({ displayName, avatarId }) }, 0, token)
    .then(() => { lastRoomProfileKey = key; });
  roomProfileInFlight = { key, job };
  try {
    await job;
  } finally {
    if (roomProfileInFlight?.job === job) roomProfileInFlight = null;
  }
}

// First page stays small so a DM opens fast.
// Older pages can be bigger because the chat is already on screen.
export interface RoomUnreadInfo {
  unread?: number;
  firstUnreadId?: string | null;
  firstUnreadAt?: number | null;
  firstUnreadSeq?: number | null;
  lastReadAt?: number;
  lastReadSeq?: number;
}

export async function roomMessages(roomId: string, before?: number | string, search?: string, limit = 30): Promise<{ messages: RoomMessage[]; hasMore: boolean; pinnedMessageIds: string[]; searchTotal?: number; nextCursor?: string | null } & RoomUnreadInfo> {
  const pageSize = search?.trim() ? 50 : before ? Math.max(limit, 50) : limit;
  // Search pages with the same before cursor as history. It used to
  // drop the cursor, so search could never pass the first page.
  const query = search?.trim()
    ? `?q=${encodeURIComponent(search.trim())}&limit=${pageSize}${before ? `&before=${encodeURIComponent(String(before))}` : ''}`
    : before ? `?before=${before}&limit=${pageSize}` : `?limit=${pageSize}`;
  const { token, key } = await accountKey();
  return dedupeGet(`messages:${key}:${roomId}${query}`, async () => {
  const body = await call(`/rooms/${roomId}/messages${query}`, {}, 0, token);
  return {
    messages: (body.messages as RoomMessage[]) ?? [],
    hasMore: body.hasMore === true,
    pinnedMessageIds: (body.pinnedMessageIds as string[]) ?? [],
    searchTotal: typeof body.searchTotal === 'number' ? body.searchTotal : undefined,
    nextCursor: typeof body.nextCursor === 'string' ? body.nextCursor : null,
    unread: typeof body.unread === 'number' ? body.unread : undefined,
    firstUnreadId: (body.firstUnreadId as string | null) ?? null,
    firstUnreadAt: (body.firstUnreadAt as number | null) ?? null,
    firstUnreadSeq: typeof body.firstUnreadSeq === 'number' ? body.firstUnreadSeq : null,
    lastReadAt: typeof body.lastReadAt === 'number' ? body.lastReadAt : undefined,
    lastReadSeq: typeof body.lastReadSeq === 'number' ? body.lastReadSeq : undefined,
  };
  });
}

function requireRoomSendMessage(value: unknown, roomId: string): RoomMessage {
  const message = value as RoomMessage | undefined;
  if (!message || typeof message.id !== 'string' || !message.id
    || message.roomId !== roomId || typeof message.userId !== 'string' || !message.userId) {
    throw new Error('Invalid send response; will retry automatically.');
  }
  return message;
}

export async function sendRoomMessage(
  roomId: string,
  payload: { kind: 'text' | 'image' | 'voice' | 'steps'; steps?: StepsSnapshot; text?: string; replyTo?: string; mimeType?: string; dataBase64?: string; durationMs?: number; filter?: RoomMediaFilter; filterIntensity?: number; lensSpec?: FaceLensSpec; lensOverlayBase64?: string; clientMessageId?: string; waveform?: number[]; width?: number; height?: number; original?: boolean; fileName?: string },
  knownToken?: string,
): Promise<RoomMessage> {
  // A base64 media payload can legitimately take longer than a
  // small JSON request on a slow connection. It still gets a
  // deadline, and the queue retries it as retryable on timeout.
  const body = await post(
    `/rooms/${roomId}/messages`,
    payload,
    payload.dataBase64 || payload.lensOverlayBase64 ? 120000 : 0,
    knownToken,
  );
  return requireRoomSendMessage(body.message, roomId);
}



// Only an identified game card for this request can replace a rendered
// board. A malformed 200 is a failed move, not a successful undefined row.
function isGameReply(value: unknown, roomId: string, messageId?: string): value is RoomMessage {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<RoomMessage>;
  const game = row.game;
  return typeof row.id === 'string' && Boolean(row.id) && (!messageId || row.id === messageId)
    && row.roomId === roomId && row.kind === 'game' && !row.deleted && !!game
    && Number.isFinite(game.version) && !!game.board && typeof game.board === 'object'
    && !Array.isArray(game.board) && !!game.score && Array.isArray(game.declinedBy);
}

export async function createRoomGame(
  roomId: string,
  gameType: ChatGameType,
  clientMessageId?: string,
): Promise<RoomMessage> {
  const body = await post(`/rooms/${roomId}/games`, { gameType, clientMessageId });
  if (!isGameReply(body.message, roomId)) throw new Error('The server did not return the game invite. Refresh this chat.');
  return body.message;
}

export async function actOnRoomGame(
  roomId: string,
  messageId: string,
  action: ChatGameAction,
  expectedVersion: number,
): Promise<RoomMessage> {
  const timeoutError = 'Your move timed out because the server did not respond in time. Please try again.';
  return runUntilInterrupted(async (signal, check) => {
    const token = await oracleSessionToken();
    check();
    if (!token) throw new Error('Sign in with your Oakawol email account to use chat rooms.');
    let response: Response;
    let body: Record<string, unknown> = {};
    try {
      response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/game`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...action, expectedVersion }),
        signal,
      });
      check();
      const parsed: unknown = await response.json().catch(() => null);
      check();
      if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
    } catch (error) {
      check();
      if (error instanceof Error && error.message.includes('timed out')) throw error;
      throw new Error('Your move could not reach the Oakawol server. Check your internet connection.');
    }
    if (!response.ok) {
      const error = new Error(typeof body.error === 'string' ? body.error : 'That move did not work. Please try again.') as Error & { gameMessage?: RoomMessage; status?: number };
      error.status = response.status;
      if (isGameReply(body.message, roomId, messageId)) error.gameMessage = body.message;
      throw error;
    }
    if (!isGameReply(body.message, roomId, messageId)) throw new Error('The server did not return this game. Refresh this chat.');
    return body.message;
  }, CHAT_REQUEST_TIMEOUT_MS, undefined, timeoutError);
}

export async function forwardRoomMessage(
  roomId: string,
  messageId: string,
  targetRoomId: string,
  clientMessageId?: string,
): Promise<RoomMessage> {
  const body = await post(`/rooms/${roomId}/messages/${messageId}/forward`, { targetRoomId, clientMessageId });
  return body.message as RoomMessage;
}

export async function uploadRoomDocument(
  roomId: string,
  fileUri: string,
  mimeType: string,
  fileName: string,
  caption: string,
  replyTo: string | undefined,
  clientMessageId: string | undefined,
  onProgress: (fraction: number) => void,
  knownToken?: string,
): Promise<RoomMessage> {
  const token = knownToken ?? await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const params = new URLSearchParams({ name: fileName, caption });
  if (replyTo) params.set('replyTo', replyTo);
  if (clientMessageId) params.set('clientMessageId', clientMessageId);
  const body = await uploadRoomFile({
    url: `${CALORIE_API_URL}/rooms/${roomId}/messages/document?${params.toString()}`,
    fileUri,
    headers: {
      'Content-Type': mimeType || 'application/octet-stream',
      Authorization: `Bearer ${token}`,
    },
    timeoutMs: 120000,
    messages: {
      failed: 'Document could not be uploaded.',
      unreachable: 'Your document could not reach the Oakawol server. Check your internet connection.',
      cancelled: 'Document upload was cancelled.',
      timedOut: 'Document upload timed out. Please try again.',
    },
    onProgress,
  });
  return requireRoomSendMessage(body.message, roomId);
}

export async function uploadRoomAudio(
  roomId: string,
  fileUri: string,
  mimeType: string,
  fileName: string,
  caption: string,
  replyTo: string | undefined,
  clientMessageId: string | undefined,
  onProgress: (fraction: number) => void,
  options?: { voiceNote?: boolean; waveform?: number[]; durationMs?: number },
  knownToken?: string,
): Promise<RoomMessage> {
  const token = knownToken ?? await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const params = new URLSearchParams({ name: fileName, caption });
  if (replyTo) params.set('replyTo', replyTo);
  if (clientMessageId) params.set('clientMessageId', clientMessageId);
  if (options?.voiceNote) params.set('voiceNote', '1');
  if (options?.waveform?.length) params.set('waveform', options.waveform.map(value => Math.round(Math.max(0, Math.min(1, value)) * 1000) / 1000).join(','));
  if (options?.durationMs) params.set('durationMs', String(Math.round(options.durationMs)));
  const body = await uploadRoomFile({
    url: `${CALORIE_API_URL}/rooms/${roomId}/messages/audio?${params.toString()}`,
    fileUri,
    headers: {
      'Content-Type': mimeType || 'application/octet-stream',
      Authorization: `Bearer ${token}`,
    },
    timeoutMs: 120000,
    messages: {
      failed: 'Audio could not be uploaded.',
      unreachable: 'Your audio could not reach the Oakawol server. Check your internet connection.',
      cancelled: 'Audio upload was cancelled.',
      timedOut: 'Audio upload timed out. Please try again.',
    },
    onProgress,
  });
  return requireRoomSendMessage(body.message, roomId);
}

export interface RoomDocumentPreview {
  kind: 'document';
  format: string;
  fileName: string;
  bytes: number;
  safePreview: boolean;
  title?: string;
  text: string;
  truncated: boolean;
  pageCount?: number;
  entries: { name: string; bytes: number }[];
  warnings: string[];
}

export async function roomDocumentPreview(roomId: string, messageId: string): Promise<RoomDocumentPreview> {
  const body = await call(`/rooms/${roomId}/messages/${messageId}/preview`);
  return body.preview as RoomDocumentPreview;
}

const roomFileDownloads = new Map<string, Promise<string>>();
function dedupRoomFileDownload(key: string, work: () => Promise<string>): Promise<string> {
  const running = roomFileDownloads.get(key);
  if (running) return running;
  const job = work();
  roomFileDownloads.set(key, job);
  void job.then(
    () => { if (roomFileDownloads.get(key) === job) roomFileDownloads.delete(key); },
    () => { if (roomFileDownloads.get(key) === job) roomFileDownloads.delete(key); },
  );
  return job;
}

// Download folders carry the account and the room so leaving a room
// or deleting a message or switching account can remove exactly the
// files this client owns. A stamp guards work still in flight when
// cleanup runs so a late write never brings a deleted file back.
const downloadInvalidations = new Map<string, number>();
function downloadStamp(roomId: string, messageId: string, accountId: string | null): number {
  return (downloadInvalidations.get(`message:${roomId}:${messageId}`) ?? 0)
    + (downloadInvalidations.get(`room:${accountId ?? ''}:${roomId}`) ?? 0)
    + (downloadInvalidations.get(`account:${accountId ?? ''}`) ?? 0);
}
function invalidateDownloads(key: string): void {
  downloadInvalidations.set(key, (downloadInvalidations.get(key) ?? 0) + 1);
}
function downloadStillValid(roomId: string, messageId: string, accountId: string | null, stamp: number): boolean {
  return downloadStamp(roomId, messageId, accountId) === stamp
    && activeChatMediaCacheAccount() === accountId;
}

type FileSystemModule = typeof import('expo-file-system');
function roomDownloadDirectory(
  fs: FileSystemModule,
  kind: 'room-originals' | 'room-documents',
  roomId: string,
  accountId: string | null,
  create = true,
): InstanceType<FileSystemModule['Directory']> {
  const dir = new fs.Directory(
    fs.Paths.document,
    kind,
    chatMediaCacheAccountFolder(accountId || 'guest'),
    chatMediaCacheRoomFolder(roomId),
  );
  if (create && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
function roomVoiceDirectory(
  fs: FileSystemModule,
  roomId: string,
  accountId: string | null,
  create = true,
): InstanceType<FileSystemModule['Directory']> {
  const dir = new fs.Directory(
    fs.Paths.cache,
    'room-voice',
    chatMediaCacheAccountFolder(accountId || 'guest'),
    chatMediaCacheRoomFolder(roomId),
  );
  if (create && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
function roomPhotosDirectory(
  fs: FileSystemModule,
  roomId: string | undefined,
  accountId: string | null,
  create = true,
): InstanceType<FileSystemModule['Directory']> {
  const dir = roomId
    ? new fs.Directory(
        fs.Paths.cache,
        'room-photos',
        chatMediaCacheAccountFolder(accountId || 'guest'),
        chatMediaCacheRoomFolder(roomId),
      )
    : new fs.Directory(
        fs.Paths.cache,
        'room-photos',
        chatMediaCacheAccountFolder(accountId || 'guest'),
      );
  if (create && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
function deleteEntry(entry: { exists: boolean; delete: () => void }): void {
  try { if (entry.exists) entry.delete(); } catch { /* cleanup only */ }
}
function deleteFilesMatching(
  fs: FileSystemModule,
  dir: InstanceType<FileSystemModule['Directory']>,
  matches: (name: string) => boolean,
): void {
  try {
    if (!dir.exists) return;
    for (const item of dir.list()) {
      if (item instanceof fs.File && matches(item.name)) deleteEntry(item);
    }
  } catch { /* cleanup only */ }
}
function deleteLegacyMessageDownloads(fs: FileSystemModule, messageId: string): void {
  for (const kind of ['room-originals', 'room-documents'] as const) {
    deleteFilesMatching(fs, new fs.Directory(fs.Paths.document, kind), name => name.startsWith(`${messageId}-`));
  }
  deleteEntry(new fs.File(fs.Paths.cache, `room-voice-${messageId}.m4a`));
  deleteFilesMatching(fs, new fs.Directory(fs.Paths.cache), name => name.startsWith(`room-video-${messageId}.`));
}

export async function removeRoomDownloadsForMessage(
  roomId: string,
  messageId: string,
  accountId: string | null | undefined = activeChatMediaCacheAccount(),
): Promise<void> {
  invalidateDownloads(`message:${roomId}:${messageId}`);
  const fs = await import('expo-file-system').catch(() => null);
  if (!fs) return;
  for (const kind of ['room-originals', 'room-documents'] as const) {
    deleteFilesMatching(fs, roomDownloadDirectory(fs, kind, roomId, accountId ?? null, false), name => name.startsWith(`${messageId}-`));
  }
  deleteFilesMatching(fs, roomVoiceDirectory(fs, roomId, accountId ?? null, false), name => name === `room-voice-${messageId}.m4a`);
  deleteFilesMatching(fs, roomPhotosDirectory(fs, roomId, accountId ?? null, false), name => name.startsWith(`room-photo-${messageId}-`));
  deleteFilesMatching(fs, roomPhotosDirectory(fs, undefined, accountId ?? null, false), name => name.startsWith(`room-photo-${messageId}-`));
  deleteLegacyMessageDownloads(fs, messageId);
}

export async function removeRoomDownloadsForRoom(
  roomId: string,
  accountId: string | null | undefined = activeChatMediaCacheAccount(),
): Promise<void> {
  invalidateDownloads(`room:${accountId ?? ''}:${roomId}`);
  const fs = await import('expo-file-system').catch(() => null);
  if (!fs) return;
  for (const kind of ['room-originals', 'room-documents'] as const) {
    deleteEntry(roomDownloadDirectory(fs, kind, roomId, accountId ?? null, false));
  }
  deleteEntry(roomVoiceDirectory(fs, roomId, accountId ?? null, false));
  deleteEntry(roomPhotosDirectory(fs, roomId, accountId ?? null, false));
}

export async function clearRoomDownloadsForAccount(accountId: string | null | undefined): Promise<void> {
  if (!accountId) return;
  invalidateDownloads(`account:${accountId}`);
  const fs = await import('expo-file-system').catch(() => null);
  if (!fs) return;
  for (const kind of ['room-originals', 'room-documents'] as const) {
    deleteEntry(new fs.Directory(fs.Paths.document, kind, chatMediaCacheAccountFolder(accountId)));
    deleteFilesMatching(fs, new fs.Directory(fs.Paths.document, kind), () => true);
  }
  deleteEntry(new fs.Directory(fs.Paths.cache, 'room-voice', chatMediaCacheAccountFolder(accountId)));
  deleteEntry(new fs.Directory(fs.Paths.cache, 'room-photos', chatMediaCacheAccountFolder(accountId)));
  deleteFilesMatching(
    fs,
    new fs.Directory(fs.Paths.cache),
    name => (name.startsWith('room-photo-') && !name.startsWith('room-photo-save-'))
      || (name.startsWith('room-voice-') && name.endsWith('.m4a'))
      || (name.startsWith('room-video-') && !/-\d+-\d+\.[^.]+$/.test(name)),
  );
}


// Write to a temp file first, rename into place only when complete.
// A crash or failed write never leaves a partial file at the final
// name, and the temp file is cleaned up on failure.
async function writeRoomFileAtomic(
  FileClass: typeof import('expo-file-system').File,
  directory: ConstructorParameters<typeof import('expo-file-system').File>[0],
  finalName: string,
  bytes: Uint8Array | string,
): Promise<string> {
  const file = new FileClass(directory, finalName);
  const temp = new FileClass(directory, `.tmp-${finalName}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    const expectedLength = typeof bytes === 'string' ? (new FileClass(bytes).size ?? 0) : bytes.length;
    if (typeof bytes === 'string') {
      new FileClass(bytes).copy(temp);
    } else {
      temp.create();
      temp.write(bytes);
    }
    if ((temp.size ?? 0) !== expectedLength) throw new Error('This file could not be saved on this phone. Please try again.');
    if (file.exists) file.delete();
    temp.rename(finalName);
    if (typeof bytes === 'string') {
      try { new FileClass(bytes).delete(); } catch { /* temp cleanup only */ }
    }
  } catch (error) {
    try { if (temp.exists) temp.delete(); } catch { /* cleanup only */ }
    if (typeof bytes === 'string') {
      try { new FileClass(bytes).delete(); } catch { /* temp cleanup only */ }
    }
    throw error;
  }
  return file.uri;
}

// Native download completion (or HTTP 200) does not establish a
// complete payload. Validate the temporary file/bytes before replacing
// the destination, including cleanup of a stale invalidated download.
function validateRoomDownloadedPayload(
  FileClass: typeof import('expo-file-system').File,
  bytes: Uint8Array | string,
  expected: number,
  stillValid: boolean,
): void {
  const size = typeof bytes === 'string' ? (new FileClass(bytes).size ?? 0) : bytes.byteLength;
  if (stillValid && size > 0 && (!(expected > 0) || size === expected)) return;
  if (typeof bytes === 'string') {
    try { new FileClass(bytes).delete(); } catch { /* temp cleanup only */ }
  }
  throw new Error(stillValid ? 'This download was incomplete. Please try again.' : 'This message was deleted.');
}

export async function downloadRoomOriginal(roomId: string, message: RoomMessage): Promise<string> {
  if (message.deleted) throw new Error('This message was deleted.');
  const accountId = activeChatMediaCacheAccount();
  const stamp = downloadStamp(roomId, message.id, accountId);
  return dedupRoomFileDownload(`original:${accountId ?? 'guest'}:${roomId}:${message.id}:${stamp}`, () => downloadRoomOriginalOnce(roomId, message, accountId, stamp));
}

async function downloadRoomOriginalOnce(roomId: string, message: RoomMessage, accountId: string | null, stamp: number): Promise<string> {
  const fs = await import('expo-file-system');
  if (!downloadStillValid(roomId, message.id, accountId, stamp)) throw new Error('This message was deleted.');
  const dir = roomDownloadDirectory(fs, 'room-originals', roomId, accountId);
  const format = classifyRoomMediaFile(message.originalMimeType || message.mimeType, message.fileName);
  const fallbackName = `original.${format?.extension || 'bin'}`;
  const safeName = (message.fileName || fallbackName).replace(/[^\w. -]/g, '_').slice(-100);
  const finalName = `${message.id}-${safeName}`;
  const file = new fs.File(dir, finalName);
  const expected = message.originalBytes || message.bytes;
  if (!file.exists || !((file.size ?? 0) > 0) || (expected > 0 && file.size !== expected)) {
    const downloaded = await roomMediaDownload(roomId, message.id, 'original', () => downloadStillValid(roomId, message.id, accountId, stamp));
    const bytes = downloaded.fileUri ?? downloaded.bytes ?? new Uint8Array();
    validateRoomDownloadedPayload(fs.File, bytes, expected, downloadStillValid(roomId, message.id, accountId, stamp));
    const uri = await writeRoomFileAtomic(fs.File, dir, finalName, bytes);
    if (!downloadStillValid(roomId, message.id, accountId, stamp)) {
      deleteEntry(new fs.File(uri));
      throw new Error('This message was deleted.');
    }
    return uri;
  }
  return file.uri;
}

export async function downloadRoomDocument(roomId: string, message: RoomMessage): Promise<string> {
  if (message.deleted) throw new Error('This message was deleted.');
  const accountId = activeChatMediaCacheAccount();
  const stamp = downloadStamp(roomId, message.id, accountId);
  return dedupRoomFileDownload(`document:${accountId ?? 'guest'}:${roomId}:${message.id}:${stamp}`, async () => {
    const fs = await import('expo-file-system');
    if (!downloadStillValid(roomId, message.id, accountId, stamp)) throw new Error('This message was deleted.');
    const dir = roomDownloadDirectory(fs, 'room-documents', roomId, accountId);
    const safeName = (message.fileName || 'document.bin').replace(/[^\w. -]/g, '_').slice(-100);
    const finalName = `${message.id}-${safeName}`;
    const file = new fs.File(dir, finalName);
    const expected = message.originalBytes || message.bytes;
    if (!file.exists || !((file.size ?? 0) > 0) || (expected > 0 && file.size !== expected)) {
      const downloaded = await roomMediaDownload(roomId, message.id, 'original', () => downloadStillValid(roomId, message.id, accountId, stamp));
      const bytes = downloaded.fileUri ?? downloaded.bytes ?? new Uint8Array();
      validateRoomDownloadedPayload(fs.File, bytes, expected, downloadStillValid(roomId, message.id, accountId, stamp));
      const uri = await writeRoomFileAtomic(fs.File, dir, finalName, bytes);
      if (!downloadStillValid(roomId, message.id, accountId, stamp)) {
        deleteEntry(new fs.File(uri));
        throw new Error('This message was deleted.');
      }
      return uri;
    }
    return file.uri;
  });
}

// With at, only messages up to the newest viewed one count as read.
async function receiptToken(isCurrent: () => boolean): Promise<string | null> {
  if (!isCurrent()) throw new Error('Chat account changed.');
  const token = await oracleSessionToken();
  if (!isCurrent()) throw new Error('Chat account changed.');
  return token;
}

export async function markRoomRead(roomId: string, at?: number, seq?: number, isCurrent: () => boolean = () => true): Promise<void> {
  const account = activeChatMediaCacheAccount();
  const token = await receiptToken(() => isCurrent() && account === activeChatMediaCacheAccount());
  if (!isCurrent() || account !== activeChatMediaCacheAccount()) throw new Error('Chat account changed.');
  const body: { at?: number; seq?: number } = {};
  if (at && at > 0) body.at = Math.floor(at);
  if (typeof seq === 'number' && seq > 0) body.seq = Math.floor(seq);
  await call(`/rooms/${roomId}/read`, { method: 'POST', body: JSON.stringify(body) }, 0, token);
}

// A delivered receipt carries the message sequence with the
// time, like a read mark does. Time alone cannot order two
// messages from the same millisecond, so a delivered tick
// stopped one message short whenever a burst shared a time.
export interface DeliveredMark { at: number; seq?: number }

export function mergeDeliveredMark(
  current: DeliveredMark | undefined,
  at: number,
  seq?: number,
): DeliveredMark {
  const nextSeq = typeof seq === 'number' && Number.isFinite(seq) && seq > 0
    ? Math.floor(seq) : undefined;
  if (!current) return { at: Math.floor(at), seq: nextSeq };
  return {
    at: Math.max(current.at, Math.floor(at)),
    seq: nextSeq === undefined ? current.seq
      : current.seq === undefined ? nextSeq : Math.max(current.seq, nextSeq),
  };
}

export function deliveredMarkCovers(
  sent: DeliveredMark | undefined,
  at: number,
  seq?: number,
): boolean {
  if (!sent || sent.at < Math.floor(at)) return false;
  if (typeof seq === 'number' && seq > 0) {
    return typeof sent.seq === 'number' && sent.seq >= Math.floor(seq);
  }
  return true;
}

export async function markRoomDelivered(roomId: string, at: number, seq?: number, isCurrent: () => boolean = () => true, knownToken?: string | null): Promise<void> {
  if (!Number.isFinite(at) || at <= 0) return;
  const body: { at: number; seq?: number } = { at: Math.floor(at) };
  if (typeof seq === 'number' && seq > 0) body.seq = Math.floor(seq);
  const account = activeChatMediaCacheAccount();
  const token = await receiptToken(() => isCurrent() && account === activeChatMediaCacheAccount());
  if (!isCurrent() || account !== activeChatMediaCacheAccount() || (knownToken !== undefined && token !== knownToken)) return;
  await call(`/rooms/${roomId}/delivered`, { method: 'POST', body: JSON.stringify(body) }, 0, token);
}

// Delivered receipts batch together instead of one request per room
// on every list refresh. The newest receipt per room wins. While
// the shared room socket below is live the receipt rides that socket
// instead: one small frame, no HTTP request, and the bridge plus
// chat screen reporting the same message collapse into one receipt.
// HTTP stays the fallback while the socket is reconnecting, and a
// batched entry the socket already delivered is skipped at flush.
const deliveredBatch = new Map<string, DeliveredMark>();
let deliveredBatchTimer: ReturnType<typeof setTimeout> | null = null;
let deliveredBatchAccount: string | null = null;
let deliveryGeneration = 0;
function clearDeliveredBatch(): void {
  deliveryGeneration += 1;
  deliveredBatch.clear();
  if (deliveredBatchTimer) clearTimeout(deliveredBatchTimer);
  deliveredBatchTimer = null;
}
registerChatMemoryCacheClear(clearDeliveredBatch);
export function queueRoomDelivered(roomId: string, at: number, seq?: number): void {
  if (!Number.isFinite(at) || at <= 0) return;
  const value = Math.floor(at);
  // During a token check the receipt waits with the held sends:
  // the socket may still belong to the old account, and the HTTP
  // fallback would read whichever token is current at flush time.
  if (presenceHeld) {
    heldDeliveredSends.set(roomId, mergeDeliveredMark(heldDeliveredSends.get(roomId), value, seq));
    return;
  }
  if (queueSocketDelivered(roomId, value, seq)) return;
  const account = activeChatMediaCacheAccount();
  if (deliveredBatchAccount !== account) clearDeliveredBatch();
  deliveredBatchAccount = account;
  deliveredBatch.set(roomId, mergeDeliveredMark(deliveredBatch.get(roomId), value, seq));
  if (deliveredBatchTimer) return;
  const capturedGeneration = deliveryGeneration;
  const tokenAtQueue = oracleSessionToken().catch(() => null);
  const isCurrent = () => capturedGeneration === deliveryGeneration && account === activeChatMediaCacheAccount();
  deliveredBatchTimer = setTimeout(() => {
    deliveredBatchTimer = null;
    if (!isCurrent()) { deliveredBatch.clear(); return; }
    const entries = [...deliveredBatch.entries()]
      .filter(([id, mark]) => !socketDeliveredAlready(id, mark.at, mark.seq));
    deliveredBatch.clear();
    // A token check started after these queued: hold them with
    // the other held sends instead of posting under a token that
    // may belong to the new account.
    if (presenceHeld) {
      for (const [id, mark] of entries) {
        heldDeliveredSends.set(id, mergeDeliveredMark(heldDeliveredSends.get(id), mark.at, mark.seq));
      }
      return;
    }
    void tokenAtQueue.then(token => {
      if (!token || !isCurrent()) return;
      return Promise.all(entries.map(([id, mark]) => markRoomDelivered(id, mark.at, mark.seq, isCurrent, token).catch(() => undefined)));
    });
  }, 900);
}

export async function syncRoomDeliveryReceipts(): Promise<void> {
  const account = activeChatMediaCacheAccount();
  const capturedGeneration = deliveryGeneration;
  const { rooms, me } = await listRooms();
  if (account !== activeChatMediaCacheAccount() || capturedGeneration !== deliveryGeneration) return;
  rooms
    .filter(room => room.lastMessage && room.lastMessage.userId !== me)
    .forEach(room => queueRoomDelivered(room.id, room.lastMessage!.createdAt, room.lastMessage!.seq));
}

export async function reactToMessage(roomId: string, messageId: string, emoji: string, burst = false, isCurrent: () => boolean = () => true): Promise<RoomMessage> {
  // Reactions can wait behind an earlier request. An account switch
  // invalidates the queued action before it can use the new account's
  // token, including a switch during asynchronous token retrieval.
  if (!isCurrent()) throw new Error('Chat account changed.');
  const token = await oracleSessionToken();
  if (!isCurrent()) throw new Error('Chat account changed.');
  const body = await call(`/rooms/${roomId}/messages/${messageId}/react`, {
    method: 'POST', body: JSON.stringify(burst ? { emoji, burst: true } : { emoji }),
  }, 0, token);
  return body.message as RoomMessage;
}

export async function editRoomMessage(roomId: string, messageId: string, text: string): Promise<RoomMessage> {
  const body = await call(`/rooms/${roomId}/messages/${messageId}`, { method: 'PUT', body: JSON.stringify({ text }) });
  return body.message as RoomMessage;
}

export async function deleteRoomMessage(roomId: string, messageId: string, knownToken?: string): Promise<RoomMessage> {
  const body = await call(`/rooms/${roomId}/messages/${messageId}`, { method: 'DELETE' }, 0, knownToken);
  requireDeletedRoomMessage(body.message, messageId);
  return body.message as RoomMessage;
}

export async function deleteRoomMessageForMe(
  roomId: string,
  messageId: string,
): Promise<AlbumActualUpdate | undefined> {
  const body = await post(`/rooms/${roomId}/messages/${messageId}/delete-for-me`, {});
  return body.album as AlbumActualUpdate | undefined;
}

export async function undoDeleteRoomMessageForMe(roomId: string, messageId: string): Promise<RoomMessage | null> {
  const body = await post(`/rooms/${roomId}/messages/${messageId}/undo-delete-for-me`, {});
  return (body.message as RoomMessage | undefined) ?? null;
}

export interface RoomWallpaperResult { wallpaper: RoomWallpaper; message: RoomMessage; room: ChatRoom }

export async function setRoomWallpaperPreset(roomId: string, id: RoomWallpaperPresetId): Promise<RoomWallpaperResult> {
  const body = await call(`/rooms/${roomId}/wallpaper`, { method: 'PUT', body: JSON.stringify({ kind: 'preset', id }) });
  return { wallpaper: body.wallpaper as RoomWallpaper, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export async function setRoomWallpaperPhoto(roomId: string, mimeType: string, dataBase64: string): Promise<RoomWallpaperResult> {
  const body = await call(`/rooms/${roomId}/wallpaper`, { method: 'PUT', body: JSON.stringify({ kind: 'photo', mimeType, dataBase64 }) });
  return { wallpaper: body.wallpaper as RoomWallpaper, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export interface RoomIconResult { icon: RoomIcon | null; message: RoomMessage; room: ChatRoom }

export async function setRoomIconEmoji(roomId: string, value: string): Promise<RoomIconResult> {
  const body = await call(`/rooms/${roomId}/icon`, { method: 'PUT', body: JSON.stringify({ kind: 'emoji', value }) });
  return { icon: (body.icon as RoomIcon | null) ?? null, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export async function setRoomIconPreset(roomId: string, value: string): Promise<RoomIconResult> {
  const body = await call(`/rooms/${roomId}/icon`, { method: 'PUT', body: JSON.stringify({ kind: 'preset', value }) });
  return { icon: (body.icon as RoomIcon | null) ?? null, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export async function setRoomIconPhoto(roomId: string, mimeType: string, dataBase64: string): Promise<RoomIconResult> {
  const body = await call(`/rooms/${roomId}/icon`, { method: 'PUT', body: JSON.stringify({ kind: 'photo', mimeType, dataBase64 }) });
  return { icon: (body.icon as RoomIcon | null) ?? null, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export async function removeRoomIcon(roomId: string): Promise<RoomIconResult> {
  const body = await call(`/rooms/${roomId}/icon`, { method: 'PUT', body: JSON.stringify({ kind: 'none' }) });
  return { icon: null, message: body.message as RoomMessage, room: body.room as ChatRoom };
}

export async function setRoomNickname(roomId: string, userId: string, nickname: string): Promise<{ members: RoomMember[]; room: ChatRoom }> {
  const body = await call(`/rooms/${roomId}/nicknames/${userId}`, {
    method: 'PUT',
    body: JSON.stringify({ nickname }),
  });
  return { members: (body.members as RoomMember[]) ?? [], room: body.room as ChatRoom };
}

export type RoomLibraryKind = 'documents' | 'media' | 'links';

export async function roomLibrary(
  roomId: string,
  kind: RoomLibraryKind,
  cursor?: string | null,
  options?: { photosOnly?: boolean; signal?: AbortSignal },
): Promise<{ items: RoomMessage[]; hasMore: boolean; nextCursor: string | null; photoTotal?: number }> {
  const query = new URLSearchParams({ kind, limit: '30' });
  if (cursor) query.set('cursor', cursor);
  if (kind === 'media' && options?.photosOnly) query.set('photosOnly', '1');
  const body = await call(`/rooms/${roomId}/library?${query.toString()}`, { signal: options?.signal });
  return {
    items: (body.items as RoomMessage[]) ?? [],
    hasMore: body.hasMore === true,
    nextCursor: typeof body.nextCursor === 'string' ? body.nextCursor : null,
    photoTotal: typeof body.photoTotal === 'number' && Number.isSafeInteger(body.photoTotal) && body.photoTotal >= 0 ? body.photoTotal : undefined,
  };
}

export async function pinRoomMessage(
  roomId: string,
  messageId: string,
  pinned: boolean,
): Promise<{ pinned: boolean; pinnedMessageIds: string[]; message: RoomMessage }> {
  const body = await post(`/rooms/${roomId}/messages/${messageId}/pin`, { pinned });
  return {
    pinned: body.pinned === true,
    pinnedMessageIds: (body.pinnedMessageIds as string[]) ?? [],
    message: body.message as RoomMessage,
  };
}

function safeMusic(value: unknown, roomId: string): RoomMusicState {
  const music = sanitizeRoomMusicState(value, roomId);
  if (music) return music;
  return {
    roomId,
    queue: [],
    currentQueueId: null,
    status: 'idle',
    positionMs: 0,
    effectivePositionMs: 0,
    updatedAt: Date.now(),
    serverNow: Date.now(),
    hostUserId: null,
    hostName: null,
    hostOnline: false,
    durationMs: 0,
    ownerId: '',
    version: 0,
    searchConfigured: false,
    durationReportConfigured: false,
    recipientCount: 0,
    notice: 'The music got stuck. Your room is safe. You can add a new song.',
    invite: null,
  };
}

export async function roomMusicState(roomId: string): Promise<RoomMusicState> {
  const body = await call(`/rooms/${roomId}/music`, {}, 15000);
  return safeMusic(body.music, roomId);
}

export async function addRoomMusicSong(
  roomId: string,
  input: string,
  song?: RoomMusicSearchResult,
): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/queue`, { input, song }, 20000);
  return safeMusic(body.music, roomId);
}

export async function requestRoomMusic(
  roomId: string,
  payload: { input?: string; queueId?: string; song?: RoomMusicSearchResult },
): Promise<{ music: RoomMusicState; pushAttempted: boolean; recipientCount: number; notice: string | null }> {
  const body = await post(`/rooms/${roomId}/music/request`, payload, 20000);
  const music = safeMusic(body.music, roomId);
  return {
    music,
    pushAttempted: body.pushAttempted === true,
    recipientCount: typeof body.recipientCount === 'number' ? body.recipientCount : music.recipientCount,
    notice: typeof body.notice === 'string' ? body.notice : music.notice,
  };
}

export async function respondRoomMusicInvite(
  roomId: string,
  inviteId: string,
  status: 'accepted' | 'declined',
): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/respond`, { inviteId, status }, 15000);
  return safeMusic(body.music, roomId);
}

export async function removeRoomMusicSong(roomId: string, queueId: string): Promise<RoomMusicState> {
  const body = await call(`/rooms/${roomId}/music/queue/${queueId}`, { method: 'DELETE' }, 15000);
  return safeMusic(body.music, roomId);
}

export async function controlRoomMusic(
  roomId: string,
  payload: { type: 'play' | 'pause' | 'seek' | 'next' | 'stop' | 'ended' | 'play_item' | 'duration'; positionMs?: number; queueId?: string; durationMs?: number },
): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/control`, payload, 15000);
  return safeMusic(body.music, roomId);
}

export async function claimRoomMusicHost(roomId: string): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/host`, {}, 15000);
  return safeMusic(body.music, roomId);
}

export async function resetRoomMusic(roomId: string): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/reset`, {}, 15000);
  return safeMusic(body.music, roomId);
}

export async function reactRoomMusic(roomId: string, emoji: string): Promise<RoomMusicState> {
  const body = await post(`/rooms/${roomId}/music/react`, { emoji }, 15000);
  return safeMusic(body.music, roomId);
}

export async function searchRoomMusic(
  roomId: string,
  query: string,
): Promise<{ searchConfigured: boolean; results: RoomMusicSearchResult[] }> {
  const body = await call(`/rooms/${roomId}/music/search?q=${encodeURIComponent(query)}`, {}, 20000);
  return {
    searchConfigured: body.searchConfigured === true,
    results: Array.isArray(body.results) ? body.results as RoomMusicSearchResult[] : [],
  };
}

export async function pinChatRoom(roomId: string, pinned: boolean): Promise<{ pinned: boolean; room: ChatRoom }> {
  const body = await post(`/rooms/${roomId}/pin-room`, { pinned });
  return { pinned: body.pinned === true, room: body.room as ChatRoom };
}

export async function muteChatRoom(roomId: string, muted: boolean, mentionNotifications = true): Promise<{ muted: boolean; mentionNotifications: boolean; room: ChatRoom }> {
  const body = await post(`/rooms/${roomId}/mute-room`, { muted, mentionNotifications });
  return { muted: body.muted === true, mentionNotifications: body.mentionNotifications !== false, room: body.room as ChatRoom };
}

export async function setChatSilentSend(roomId: string, silent: boolean): Promise<{ silent: boolean; room: ChatRoom }> {
  const body = await post(`/rooms/${roomId}/silent-send`, { silent });
  return { silent: body.silent === true, room: body.room as ChatRoom };
}

export async function setChatSecret(roomId: string, secret: boolean): Promise<{ secret: boolean; room: ChatRoom }> {
  const body = await post(`/rooms/${roomId}/secret-room`, { secret });
  return { secret: body.secret === true, room: body.room as ChatRoom };
}

function discardMediaResponse(response: Response): void {
  try { void response.body?.cancel().catch(() => undefined); } catch { /* bridge may already be closed */ }
}

async function roomMediaRequestInit(timeoutMs: number): Promise<RequestInit> {
  const token = await oracleSessionToken(timeoutMs);
  if (!token) throw new Error('Sign in again.');
  return { headers: { Authorization: `Bearer ${token}` } };
}

async function fetchBytesWithTimeout(
  input: string,
  prepare: RequestInit | ((timeoutMs: number) => Promise<RequestInit>),
  timeoutMs: number,
  unavailableMessage: string,
  assertCurrent?: () => void,
): Promise<{ bytes: Uint8Array; contentType: string | null }> {
  const sameSession = captureChatMediaSession();
  assertCurrent?.();
  // Start the credential watchdog first so it can retire a hung shared
  // SecureStore read before a freed thumbnail slot tries the next item.
  const prepared = typeof prepare === 'function' ? prepare(timeoutMs) : prepare;
  return runUntilInterrupted(async (signal, check) => {
    const current = () => {
      check();
      assertCurrent?.();
      if (!sameSession()) throw new Error('Chat account changed.');
    };
    const init = await prepared;
    current();
    const response = await fetch(input, { ...init, signal });
    let consumed = false;
    try {
      current();
      if (!response.ok) throw new Error(unavailableMessage);
      const body = await response.arrayBuffer();
      consumed = true;
      current();
      return { bytes: new Uint8Array(body), contentType: response.headers.get('content-type') };
    } finally {
      if (!consumed) discardMediaResponse(response);
    }
  }, timeoutMs, undefined, unavailableMessage);
}

export async function roomMediaBytes(
  roomId: string,
  messageId: string,
  variant: 'media' | 'original' | 'preview' = 'media',
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const { bytes, contentType } = await fetchBytesWithTimeout(
    `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/${variant}`,
    roomMediaRequestInit,
    variant === 'preview' ? 60000 : 600000,
    'This media is no longer available.',
  );
  const mimeType = contentType?.split(';')[0] || 'application/octet-stream';
  return { bytes, mimeType };
}

export async function roomMediaDownload(
  roomId: string,
  messageId: string,
  variant: 'media' | 'original' | 'preview' = 'media',
  isCurrent: () => boolean = () => true,
) {
  const sameSession = captureChatMediaSession();
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error('This message was deleted.');
    if (!sameSession()) throw new Error('Chat account changed.');
  };
  assertCurrent();
  const token = await oracleSessionToken(30000);
  assertCurrent();
  if (!token) throw new Error('Sign in again.');
  const downloaded = await downloadRoomFile(
    `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/${variant}`,
    { Authorization: `Bearer ${token}` },
    variant === 'preview' ? 60000 : 600000,
    'This media is no longer available.',
  );
  if (!isCurrent() || !sameSession()) {
    if (downloaded.temporary && downloaded.fileUri) {
      try {
        const { File } = await import('expo-file-system');
        new File(downloaded.fileUri).delete();
      } catch { /* temp cleanup only */ }
    }
    assertCurrent();
  }
  return { ...downloaded, mimeType: downloaded.mimeType || 'application/octet-stream' };
}

async function fetchRoomVideoSource(
  roomId: string,
  messageId: string,
  isCurrent: () => boolean = () => true,
): Promise<{ uri: string; headers: Record<string, string>; storage: 'cloud' | 'server'; expiresAt: number | null }> {
  // Signing may finish after leave → re-enter on the same account.
  const sameSession = captureChatMediaSession();
  const current = () => isCurrent() && sameSession();
  if (!current()) throw new Error('Chat account changed.');
  const token = await oracleSessionToken();
  if (!current()) throw new Error('Chat account changed.');
  if (!token) throw new Error('Sign in again.');
  const fallback = {
    uri: `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/media`,
    headers: { Authorization: `Bearer ${token}` },
    storage: 'server' as const,
    expiresAt: null,
  };
  try {
    const body = await runUntilInterrupted(async (signal, check) => {
      const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/video-url`, {
        headers: { Authorization: `Bearer ${token}` }, signal,
      });
      let consumed = false;
      try {
        check();
        if (!current()) throw new Error('Chat account changed.');
        if (!response.ok) return null;
        const value = await response.json() as { url?: unknown; storage?: unknown; expiresAt?: unknown } | null;
        consumed = true;
        return value;
      } finally {
        if (!consumed) {
          try { void response.body?.cancel().catch(() => undefined); } catch { /* already closed */ }
        }
      }
    }, 15000);
    if (!current()) throw new Error('Chat account changed.');
    if (!body) return fallback;
    if (body.storage === 'cloud') {
      const uri = trustedVideoSourceUrl(body.url, CALORIE_API_URL);
      if (!uri) return fallback;
      return {
        uri,
        headers: {},
        storage: 'cloud',
        expiresAt: typeof body.expiresAt === 'number' ? body.expiresAt : null,
      };
    }
    if (typeof body.url === 'string' && body.url.startsWith(`/rooms/${roomId}/messages/${messageId}/media`)) {
      return { ...fallback, uri: `${CALORIE_API_URL}${body.url}` };
    }
    return fallback;
  } catch {
    if (!current()) throw new Error('Chat account changed.');
    return fallback;
  }
}

export async function roomVideoBytes(
  roomId: string,
  message: RoomMessage,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const source = await fetchRoomVideoSource(roomId, message.id);
  const { bytes, contentType } = await fetchBytesWithTimeout(
    source.uri,
    { headers: source.headers },
    600000,
    'This video is no longer available.',
  );
  const mimeType = contentType?.split(';')[0] || message.mimeType || 'video/mp4';
  return { bytes, mimeType };
}

export async function roomVideoDownload(roomId: string, message: RoomMessage) {
  const source = await fetchRoomVideoSource(roomId, message.id);
  const downloaded = await downloadRoomFile(
    source.uri,
    source.headers,
    600000,
    'This video is no longer available.',
  );
  return { ...downloaded, mimeType: downloaded.mimeType || message.mimeType || 'video/mp4' };
}

export async function videoStorageStatus(): Promise<VideoStorageStatus | null> {
  try {
    // Storage status has its own authed route with only the facts
    // Settings shows. Health detail is operator only now. An older
    // server without the route still answers on health, so fall
    // back there only on a 404.
    const sameSession = captureChatMediaSession();
    const credential = oracleSessionToken(15000);
    return await runUntilInterrupted(async (signal, check) => {
      const current = () => { check(); if (!sameSession()) throw new Error('Chat account changed.'); };
      const token = await credential;
      current();
      if (!token) return null;
      const headers = { Authorization: `Bearer ${token}` };
      let response = await fetch(`${CALORIE_API_URL}/storage/status`, { headers, signal });
      let consumed = false;
      try {
        current();
        if (response.status === 404) {
          discardMediaResponse(response);
          // Track only the new response for cleanup, never the previous one.
          consumed = true;
          response = await fetch(`${CALORIE_API_URL}/health`, { headers, signal });
          consumed = false;
          current();
        }
        if (!response.ok) return null;
        const body = await response.json() as { videoStorage?: unknown };
        consumed = true;
        current();
        return parseVideoStorageStatus(body?.videoStorage);
      } finally {
        if (!consumed) discardMediaResponse(response);
      }
    }, 15000);
  } catch {
    return null;
  }
}

export async function roomImageDataUri(roomId: string, messageId: string): Promise<string> {
  const { bytes, mimeType } = await roomMediaBytes(roomId, messageId);
  const resolved = resolveRoomImageMimeType({ bytes, mimeType }) || mimeType;
  return `data:${resolved};base64,${bytesToBase64(bytes)}`;
}

function roomImageCacheFormat(
  bytes: Uint8Array,
  mimeType: string | null | undefined,
  message?: RoomMessage,
): { extension: string; mimeType: string } | null {
  const resolved = resolveRoomImageMimeType({
    bytes,
    mimeType,
    fileName: message?.fileName,
    uri: message?.localUri,
  });
  return resolved ? { extension: roomImageExtension(resolved), mimeType: resolved } : null;
}

// The bubble reads the 720px server thumbnail first.
// The thumbnail and the original both live in private phone storage.
// Reopening a chat shows saved media from the first frame offline.
const thumbCache = new Map<string, { job: Promise<string>; uri?: string }>();
const THUMB_CACHE_MAX = 140;
const THUMB_DATA_MAX = 6_000_000;
let thumbDataChars = 0;
function forgetThumb(key: string): void {
  const uri = thumbCache.get(key)?.uri;
  if (uri?.startsWith('data:')) thumbDataChars -= uri.length;
  thumbCache.delete(key);
}
// In-flight jobs must survive LRU eviction as invalidatable references.
const pendingThumbJobs = new Map<string, Set<{ cancelled: boolean }>>();
function invalidateThumbs(matches: (key: string) => boolean): void {
  for (const key of thumbCache.keys()) if (matches(key)) forgetThumb(key);
  for (const [key, jobs] of pendingThumbJobs) {
    if (matches(key)) jobs.forEach(job => { job.cancelled = true; });
  }
}
function pruneThumbMemory(): void {
  while (thumbCache.size > THUMB_CACHE_MAX || thumbDataChars > THUMB_DATA_MAX) {
    const oldest = thumbCache.keys().next().value;
    if (oldest === undefined) break;
    forgetThumb(oldest);
  }
}
const THUMB_DOWNLOAD_LIMIT = 2;
let thumbDownloadsActive = 0;
const thumbDownloadWaiters: (() => void)[] = [];
async function withThumbDownloadLimit<T>(work: () => Promise<T>): Promise<T> {
  if (thumbDownloadsActive >= THUMB_DOWNLOAD_LIMIT) {
    // Bound the queue: scrolling a heavy chat otherwise enqueues a
    // download for every bubble ever mounted, starving visible ones
    // behind stale work at 2 at a time. Callers retry on remount.
    if (thumbDownloadWaiters.length >= 64) throw new Error('Thumbnail queue is full.');
    await new Promise<void>(resolve => thumbDownloadWaiters.push(resolve));
  } else {
    thumbDownloadsActive += 1;
  }
  try {
    return await work();
  } finally {
    const next = thumbDownloadWaiters.shift();
    if (next) next();
    else thumbDownloadsActive = Math.max(0, thumbDownloadsActive - 1);
  }
}
export function clearRoomThumbCache(): void {
  invalidateThumbs(() => true);
}

// Leaving a room drops its thumbnail data uri fallback entries.
// The key is account, room, message, so only that room entries
// go and other rooms keep their warm thumbnails.
export function evictRoomThumbCache(roomId: string): void {
  invalidateThumbs(key => key.includes(`:${roomId}:`));
}

// The thumbnail data uri fallback entries live in thumbCache.
// Register with the central chat media clear so Settings clear,
// sign out, delete account and account switch drop them with
// the saved files and the photo bubble cache.
registerChatMemoryCacheClear(clearRoomThumbCache);
registerChatMemoryRoomCacheClear(evictRoomThumbCache);

export function roomMediaCachedUriSync(roomId: string, message: RoomMessage): string | null {
  const kind = chatMediaCacheKind(message.kind);
  if (!kind || message.deleted || message.queued) return null;
  return cachedChatMediaUriSync(roomId, message.id, kind);
}

export function roomImagePreviewCachedUriSync(roomId: string, message: RoomMessage): string | null {
  if (message.deleted || message.queued) return null;
  return cachedChatMediaUriSync(roomId, `${message.id}-preview-v4`, 'photo');
}

export function roomMediaThumbCachedUriSync(roomId: string, message: RoomMessage): string | null {
  const kind = chatMediaCacheKind(message.kind);
  if (!kind || message.deleted || message.queued) return null;
  return cachedChatMediaThumbUriSync(roomId, message.id, kind);
}

export function removeCachedRoomMedia(roomId: string, message: RoomMessage): void {
  // Deleted or unsent photo: the bubble shown uri and size go
  // with the saved files and thumbnail fallback, in both the
  // client id and server id identity forms.
  evictPhotoBubbleForMessage(roomId, message);
  const kind = chatMediaCacheKind(message.kind);
  if (kind) {
    removeCachedChatMedia(roomId, message.id, kind);
  }
  invalidateThumbs(key => key.endsWith(`:${roomId}:${message.id}`));
}

// A shown thumbnail failed to load. Drop the thumbnail copies
// and the bubble shown uri so the next mount refetches it,
// while the saved original stays for the full view.
export function evictCachedRoomThumb(roomId: string, message: RoomMessage): void {
  const kind = chatMediaCacheKind(message.kind);
  if (kind) removeCachedChatMediaThumb(roomId, message.id, kind);
  invalidateThumbs(key => key.endsWith(`:${roomId}:${message.id}`));
}

export function removeCachedRoomMediaByIdentity(
  roomId: string,
  identity: GoneMessageIdentity,
): void {
  // Full identity evict: a bubble keyed by sender and client
  // id survives a message id only evict, so hidden and
  // cleanup events carry the identity and it is used here.
  evictPhotoBubbleForMessage(roomId, identity);
  removeCachedChatMedia(roomId, identity.id, 'photo');
  removeCachedChatMedia(roomId, identity.id, 'video');
  invalidateThumbs(key => key.endsWith(`:${roomId}:${identity.id}`));
}

export function removeCachedRoomMediaById(roomId: string, messageId: string): void {
  evictPhotoBubbleByMessageId(roomId, messageId);
  removeCachedChatMedia(roomId, messageId, 'photo');
  removeCachedChatMedia(roomId, messageId, 'video');
  invalidateThumbs(key => key.endsWith(`:${roomId}:${messageId}`));
}

async function roomThumbBytes(roomId: string, messageId: string, isCurrent: () => boolean): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const { bytes, contentType } = await fetchBytesWithTimeout(
    `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/thumb`,
    roomMediaRequestInit,
    30000,
    'Thumbnail not found.',
    () => { if (!isCurrent()) throw new Error('Chat media cache was cleared.'); },
  );
  if (!isCurrent()) throw new Error('Chat media cache was cleared.');
  return {
    bytes,
    mimeType: normalizeRoomImageMimeType(contentType) || 'image/jpeg',
  };
}

function cachedThumb(
  roomId: string,
  message?: RoomMessage,
  messageId = message?.id || '',
  accountId: string | null | undefined = activeChatMediaCacheAccount(),
  touchSaved = false,
): Promise<string> {
  if (message && !touchSaved) {
    const kind = chatMediaCacheKind(message.kind);
    const saved = kind
      ? cachedChatMediaThumbUriSync(roomId, message.id, kind, accountId)
      : null;
    if (saved) return Promise.resolve(saved);
  }
  const key = `${accountId || 'guest'}:${roomId}:${messageId}`;
  const hit = touchSaved ? undefined : thumbCache.get(key);
  if (hit) {
    // A settled file URI whose file was pruned or cleared (Settings
    // clear, LRU eviction) must not be served forever as a broken
    // image. The saved-file check above already missed, so it is gone.
    if (hit.uri?.startsWith('file://') && message && chatMediaCacheKind(message.kind)) {
      forgetThumb(key);
    } else {
      thumbCache.delete(key);
      thumbCache.set(key, hit);
      return hit.job;
    }
  }
  const removal = { cancelled: false };
  const jobs = pendingThumbJobs.get(key) ?? new Set<{ cancelled: boolean }>();
  jobs.add(removal);
  pendingThumbJobs.set(key, jobs);
  const isCurrent = () => !removal.cancelled && (accountId ?? null) === activeChatMediaCacheAccount();
  const job = withThumbDownloadLimit(async () => {
    if (!isCurrent()) throw new Error('Chat media cache was cleared.');
    const kind = message ? chatMediaCacheKind(message.kind) : null;
    if (message && kind) {
      let downloaded: { bytes: Uint8Array; mimeType: string } | null = null;
      try {
        const uri = await loadCachedChatMediaThumb({
          roomId,
          messageId: message.id,
          kind,
          createdAt: message.createdAt,
          accountId,
          resolveFormat: download => roomImageCacheFormat(download.bytes ?? download.header ?? new Uint8Array(), download.mimeType, message),
          repairFormat: header => roomImageCacheFormat(header, 'image/jpeg', message),
          download: async () => {
            downloaded = await roomThumbBytes(roomId, message.id, isCurrent);
            return downloaded;
          },
        });
        if (!isCurrent()) throw new Error('Chat media cache was cleared.');
        return uri;
      } catch (error) {
        // Only fall back to bytes already downloaded (cache write
        // failed). Re-fetching here doubled every failed thumb load,
        // and serving bytes after an account switch leaks the old
        // account thumb into the new session.
        const fallback = downloaded as { bytes: Uint8Array; mimeType: string } | null;
        if (!fallback || !isCurrent() || (error instanceof Error && error.message === 'Chat media cache was cleared.')) throw error;
        return `data:${fallback.mimeType};base64,${bytesToBase64(fallback.bytes)}`;
      }
    }
    const { bytes, mimeType } = await roomThumbBytes(roomId, messageId, isCurrent);
    return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
  });
  const entry: { job: Promise<string>; uri?: string } = { job };
  // A touch/refresh can replace an already-settled fallback for this key.
  const replaced = touchSaved ? thumbCache.get(key)?.uri : undefined;
  if (replaced?.startsWith('data:')) thumbDataChars -= replaced.length;
  thumbCache.set(key, entry);
  pruneThumbMemory();
  const settle = () => {
    jobs.delete(removal);
    if (!jobs.size && pendingThumbJobs.get(key) === jobs) pendingThumbJobs.delete(key);
  };
  void job.then(uri => {
    settle();
    if (thumbCache.get(key) === entry && isCurrent()) {
      entry.uri = uri;
      if (uri.startsWith('data:')) thumbDataChars += uri.length;
      pruneThumbMemory();
    }
  }, () => {
    settle();
    if (thumbCache.get(key) === entry) forgetThumb(key);
  });
  return job;
}
export async function roomImageThumbDataUri(roomId: string, messageId: string, message?: RoomMessage): Promise<string> {
  return cachedThumb(roomId, message, messageId);
}

// Full view shows the near original 2048px server preview first, then the untouched
// original crossfades over it. Camera formats and filtered photos keep
// the oriented preview as the final display copy. Gallery save still
// uses the exact stored original file.
// An older photo downloads once here and then stays in the phone cache.
// The server sends previewBytes as the original size when an older photo
// has no sharp preview yet. Trusting that number would reject the real 2048px
// preview download for a size mismatch, so only a different size counts.
export function trustedRoomPreviewBytes(_message: RoomMessage): number {
  // Sharp preview migration changes the byte size on first view, while
  // the message record can still carry the old preview size. A stale
  // size check rejected the sharper download, so size is not trusted.
  return 0;
}

export function roomImageUsesSafePreview(message: RoomMessage): boolean {
  return roomImageUsesOrientedPreview(message.originalMimeType || message.mimeType)
    || Boolean(message.formatLabel?.toLowerCase().includes('filtered'));
}

export function roomImageDisplayCacheId(message: RoomMessage): string {
  return roomImageUsesSafePreview(message) ? `${message.id}-preview-v4` : message.id;
}

// The signature repairs a wrong extension from an older cache record.
// JPEG, HEIC, HEIF, TIFF, BMP, SVG, AVIF and filtered photos use the
// oriented server preview for display. Other direct formats use original.
export async function roomImageFileUri(roomId: string, message: RoomMessage, refresh = false): Promise<string> {
  const safePreview = roomImageUsesSafePreview(message);
  return loadCachedChatMedia({
    roomId,
    messageId: roomImageDisplayCacheId(message),
    kind: 'photo',
    createdAt: message.createdAt,
    extension: roomImageExtension(
      safePreview ? message.previewMimeType || 'image/jpeg' : message.originalMimeType || message.mimeType,
      safePreview ? null : message.fileName,
    ),
    expectedBytes: safePreview ? trustedRoomPreviewBytes(message) : message.originalBytes || message.bytes,
    touch: true,
    refresh,
    resolveFormat: download => roomImageCacheFormat(
      download.bytes ?? download.header ?? new Uint8Array(),
      download.mimeType,
      safePreview ? { ...message, fileName: undefined, localUri: undefined } : message,
    ),
    repairFormat: header => roomImageCacheFormat(
      header,
      safePreview ? message.previewMimeType || 'image/jpeg' : message.originalMimeType || message.mimeType,
      safePreview ? { ...message, fileName: undefined, localUri: undefined } : message,
    ),
    download: () => roomMediaDownload(roomId, message.id, safePreview ? 'preview' : 'original'),
  });
}

export async function roomImagePreviewFileUri(roomId: string, message: RoomMessage): Promise<string> {
  return loadCachedChatMedia({
    roomId,
    messageId: `${message.id}-preview-v4`,
    kind: 'photo',
    createdAt: message.createdAt,
    extension: roomImageExtension(message.previewMimeType || 'image/jpeg'),
    expectedBytes: trustedRoomPreviewBytes(message),
    touch: true,
    resolveFormat: download => roomImageCacheFormat(download.bytes ?? download.header ?? new Uint8Array(), download.mimeType),
    repairFormat: header => roomImageCacheFormat(header, message.previewMimeType || 'image/jpeg'),
    download: () => roomMediaDownload(roomId, message.id, 'preview'),
  });
}

export async function roomImageLocalInfo(
  fileUri: string,
  message?: RoomMessage,
  roomId?: string,
  accountId: string | null | undefined = activeChatMediaCacheAccount(),
): Promise<{ uri: string; mimeType: string | null }> {
  const expectedAccount = accountId ?? null;
  let uri = fileUri;
  let detected: string | null = null;
  try {
    const fs = await import('expo-file-system');
    const { File } = fs;
    const file = new File(fileUri);
    const expectedSize = file.size ?? 0;
    if (file.exists && expectedSize > 0) {
      const handle = file.open();
      try {
        detected = detectRoomImageMimeType(handle.readBytes(64));
      } finally {
        handle.close();
      }
      const extension = detected ? roomImageExtension(detected) : null;
      const currentExtension = fileUri.split('?')[0]!.split('#')[0]!.split('.').pop()?.toLowerCase();
      if (extension && currentExtension !== extension && !(detected === 'image/jpeg' && currentExtension === 'jpeg')) {
        const targetRoomId = roomId ?? message?.roomId;
        const msgId = message?.id;
        const stamp = targetRoomId && msgId ? downloadStamp(targetRoomId, msgId, expectedAccount) : null;
        const repairValid = () => activeChatMediaCacheAccount() === expectedAccount
          && (stamp === null || !targetRoomId || !msgId || downloadStillValid(targetRoomId, msgId, expectedAccount, stamp));
        if (repairValid()) {
          const keySource = fileUri.split('?')[0]!.split('#')[0]!;
          let hash = 0;
          for (let i = 0; i < keySource.length; i += 1) {
            hash = ((hash << 5) - hash + keySource.charCodeAt(i)) | 0;
          }
          const dir = roomPhotosDirectory(fs, targetRoomId, expectedAccount, true);
          const msgPrefix = msgId && !/[/\\]/.test(msgId) ? `${msgId}-` : '';
          const targetName = `room-photo-${msgPrefix}${Math.abs(hash).toString(36)}-${expectedSize}.${extension}`;
          const copy = new File(dir, targetName);
          if (!copy.exists || (copy.size ?? 0) !== expectedSize) {
            const temp = new File(dir, `.tmp-${targetName}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
            try {
              if (!repairValid()) throw new Error('Chat account changed.');
              file.copy(temp);
              if ((temp.size ?? 0) !== expectedSize) {
                throw new Error('Repaired image copy was incomplete.');
              }
              if (!repairValid()) throw new Error('Chat account changed.');
              if (copy.exists) copy.delete();
              temp.rename(targetName);
              uri = copy.uri;
            } catch (error) {
              try { if (temp.exists) temp.delete(); } catch { /* cleanup only */ }
              throw error;
            }
          } else if (repairValid()) {
            uri = copy.uri;
          }
        }
      }
    }
  } catch {
    // The label checks below still give the viewer a safe fallback.
  }
  return {
    uri,
    mimeType: detected ?? resolveRoomImageMimeType({
      mimeType: message?.mimeType,
      fileName: message?.fileName,
      uri: fileUri,
    }),
  };
}

export async function roomImageFileInfo(
  roomId: string,
  message: RoomMessage,
  refresh = false,
): Promise<{ uri: string; mimeType: string | null }> {
  const accountId = activeChatMediaCacheAccount();
  const uri = await roomImageFileUri(roomId, message, refresh);
  return roomImageLocalInfo(uri, message, roomId, accountId);
}

export async function roomVideoFileUri(roomId: string, message: RoomMessage): Promise<string> {
  return loadCachedChatMedia({
    roomId,
    messageId: message.id,
    kind: 'video',
    createdAt: message.createdAt,
    extension: 'mp4',
    expectedBytes: message.previewBytes || message.bytes,
    touch: true,
    download: () => roomVideoDownload(roomId, message),
  });
}

export async function cacheRoomMediaFile(roomId: string, message: RoomMessage, fileUri: string): Promise<string> {
  const kind = chatMediaCacheKind(message.kind);
  if (!kind) return fileUri;
  if (kind === 'photo' && roomImageUsesSafePreview(message)) return fileUri;
  if (kind === 'video' && (message.originalMimeType || message.mimeType) !== 'video/mp4') return fileUri;
  return loadCachedChatMedia({
    roomId,
    messageId: message.id,
    kind,
    createdAt: message.createdAt,
    extension: kind === 'photo'
      ? roomImageExtension(message.originalMimeType || message.mimeType, message.fileName)
      : 'mp4',
    expectedBytes: kind === 'video'
      ? message.previewBytes || message.bytes
      : message.originalBytes || message.bytes,
    touch: true,
    resolveFormat: kind === 'photo'
      ? download => roomImageCacheFormat(download.bytes ?? download.header ?? new Uint8Array(), download.mimeType, message)
      : undefined,
    repairFormat: kind === 'photo'
      ? header => roomImageCacheFormat(header, message.mimeType, message)
      : undefined,
    download: async () => {
      const { File } = await import('expo-file-system');
      const file = new File(fileUri);
      let header = new Uint8Array();
      try {
        const handle = file.open();
        try { header = handle.readBytes(4096); } finally { handle.close(); }
      } catch { /* format falls back to the label */ }
      return {
        fileUri,
        byteLength: file.size ?? 0,
        header,
        mimeType: message.mimeType,
      };
    },
  });
}

const AUTO_MEDIA_PRIME_MAX_BYTES = 3 * 1024 * 1024;
const mediaPrimeQueue: { accountId: string; roomId: string; message: RoomMessage; phase: 'thumb' | 'media' }[] = [];
const mediaPrimeKeys = new Set<string>();
let mediaPrimeRunning = false;

async function runRoomMediaPrimeQueue(): Promise<void> {
  if (mediaPrimeRunning) return;
  mediaPrimeRunning = true;
  try {
    while (mediaPrimeQueue.length) {
      const next = mediaPrimeQueue.shift()!;
      const key = `${next.accountId}:${next.roomId}:${next.message.id}:${next.phase}`;
      if (activeChatMediaCacheAccount() !== next.accountId) {
        mediaPrimeKeys.delete(key);
        continue;
      }
      try {
        const kind = chatMediaCacheKind(next.message.kind);
        if (!kind) continue;
        if (next.phase === 'thumb') {
          // A saved window thumbnail gets a touch so the newest
          // window wins the prune. A missing one downloads with
          // the same fresh stamp and cannot prune itself.
          await cachedThumb(next.roomId, next.message, next.message.id, next.accountId, true).catch(() => undefined);
          continue;
        }
        const displayCacheId = kind === 'photo' ? roomImageDisplayCacheId(next.message) : next.message.id;
        const savedNow = cachedChatMediaUriSync(next.roomId, displayCacheId, kind, next.accountId);
        const primeBytes = kind === 'photo'
          ? roomImageUsesSafePreview(next.message)
            ? next.message.previewBytes || next.message.originalBytes || next.message.bytes || 0
            : next.message.originalBytes || next.message.bytes || 0
          : next.message.previewBytes || next.message.originalBytes || next.message.bytes || 0;
        // Never bypass AUTO_MEDIA_PRIME_MAX_BYTES or expectedBytes when
        // in-memory savedNow is stale: always validate expectedBytes and
        // refuse auto-download if the file exceeds the prime size cap.
        const canAutoDownload = primeBytes > 0 && primeBytes <= AUTO_MEDIA_PRIME_MAX_BYTES;
        if (savedNow || canAutoDownload) {
          const expectedBytes = kind === 'video'
            ? next.message.previewBytes || next.message.bytes
            : roomImageUsesSafePreview(next.message)
              // Same trusted size the viewer uses. The raw previewBytes
              // can be the original size for an older photo, and the
              // real preview download then failed its size check here
              // on every prime while the viewer accepted it.
              ? trustedRoomPreviewBytes(next.message)
              : next.message.originalBytes || next.message.bytes;
          await loadCachedChatMedia({
            touch: true,
            roomId: next.roomId,
            messageId: displayCacheId,
            kind,
            createdAt: next.message.createdAt,
            extension: kind === 'photo'
              ? roomImageExtension(
                  roomImageUsesSafePreview(next.message)
                    ? next.message.previewMimeType || 'image/jpeg'
                    : next.message.originalMimeType || next.message.mimeType,
                  roomImageUsesSafePreview(next.message) ? null : next.message.fileName,
                )
              : 'mp4',
            expectedBytes,
            accountId: next.accountId,
            resolveFormat: kind === 'photo'
              ? download => roomImageCacheFormat(
                  download.bytes ?? download.header ?? new Uint8Array(),
                  download.mimeType,
                  roomImageUsesSafePreview(next.message)
                    ? { ...next.message, fileName: undefined, localUri: undefined }
                    : next.message,
                )
              : undefined,
            repairFormat: kind === 'photo'
              ? header => roomImageCacheFormat(
                  header,
                  roomImageUsesSafePreview(next.message)
                    ? next.message.previewMimeType || 'image/jpeg'
                    : next.message.originalMimeType || next.message.mimeType,
                  roomImageUsesSafePreview(next.message)
                    ? { ...next.message, fileName: undefined, localUri: undefined }
                    : next.message,
                )
              : undefined,
            download: () => {
              if (!canAutoDownload) {
                return Promise.reject(new Error('Auto-prime skipped for large media.'));
              }
              return kind === 'video'
                ? roomVideoDownload(next.roomId, next.message)
                : roomMediaDownload(
                    next.roomId,
                    next.message.id,
                    roomImageUsesSafePreview(next.message) ? 'preview' : 'original',
                    () => activeChatMediaCacheAccount() === next.accountId,
                  );
            },
          });
        }
      } catch {
        // Background saving is best effort. Opening the item retries once.
      } finally {
        mediaPrimeKeys.delete(key);
      }
    }
  } finally {
    mediaPrimeRunning = false;
  }
}

// Save recent chat media without blocking chat opening. Thumbnails start
// first. Original files wait, stay one at a time, and large originals only
// download when the person opens them.
const mediaPrimeTimers = new Map<string, ReturnType<typeof setTimeout>>();
export function primeRoomMediaCache(roomId: string, messages: RoomMessage[], options?: { media?: boolean }): void {
  const accountId = activeChatMediaCacheAccount();
  if (!accountId) return;
  const window = selectChatMediaCacheWindow(messages);
  if (options?.media !== false) {
    const keep = new Set(window.map(message => message.id));
    for (let index = mediaPrimeQueue.length - 1; index >= 0; index -= 1) {
      const queued = mediaPrimeQueue[index]!;
      if (queued.accountId === accountId && queued.roomId === roomId && !keep.has(queued.message.id)) {
        mediaPrimeQueue.splice(index, 1);
        mediaPrimeKeys.delete(`${queued.accountId}:${queued.roomId}:${queued.message.id}:${queued.phase}`);
      }
    }
  }
  const enqueue = (phase: 'thumb' | 'media') => {
    // Saved window files touch first. Missing window files then
    // download with a fresh stamp. The newest window wins the
    // prune as one set and no member downloads again next prime.
    for (const pass of ['saved', 'missing'] as const) {
      for (const message of window) {
        const kind = chatMediaCacheKind(message.kind);
        if (!kind) continue;
        const mediaCacheId = kind === 'photo' ? roomImageDisplayCacheId(message) : message.id;
        const saved = phase === 'thumb'
          ? cachedChatMediaThumbUriSync(roomId, message.id, kind, accountId)
          : cachedChatMediaUriSync(roomId, mediaCacheId, kind, accountId);
        if (pass === 'saved' && !saved) continue;
        if (pass === 'missing' && saved) continue;
        if (saved) {
          const accessAt = cachedChatMediaLastAccessSync(
            roomId,
            phase === 'thumb' ? message.id : mediaCacheId,
            kind,
            phase === 'thumb',
            accountId,
          );
          if (accessAt && Date.now() - accessAt < 60000) continue;
        }
        if (phase === 'media' && !saved) {
          const bytes = kind === 'photo'
            ? roomImageUsesSafePreview(message)
              ? message.previewBytes || message.originalBytes || message.bytes || 0
              : message.originalBytes || message.bytes || 0
            : message.previewBytes || message.originalBytes || message.bytes || 0;
          // Unknown size is not zero size. Skip auto prime and tap loads it.
          if (!bytes || bytes > AUTO_MEDIA_PRIME_MAX_BYTES) continue;
        }
        const key = `${accountId}:${roomId}:${message.id}:${phase}`;
        if (mediaPrimeKeys.has(key)) continue;
        mediaPrimeKeys.add(key);
        mediaPrimeQueue.push({ accountId, roomId, message, phase });
        while (mediaPrimeQueue.length > 80) {
          const dropped = mediaPrimeQueue.shift()!;
          mediaPrimeKeys.delete(`${dropped.accountId}:${dropped.roomId}:${dropped.message.id}:${dropped.phase}`);
        }
      }
    }
    void runRoomMediaPrimeQueue();
  };
  enqueue('thumb');
  if (options?.media === false) return;
  const timerKey = `${accountId}:${roomId}`;
  const oldTimer = mediaPrimeTimers.get(timerKey);
  if (oldTimer) clearTimeout(oldTimer);
  mediaPrimeTimers.set(timerKey, setTimeout(() => {
    mediaPrimeTimers.delete(timerKey);
    if (activeChatMediaCacheAccount() === accountId) enqueue('media');
  }, 12000));
}

// Library pages find recent media even when many newer text messages fill
// the first chat page. This waits so opening a heavy chat stays light.
const libraryPrimeJobs = new Map<string, () => boolean>();
export async function primeRoomMediaCacheFromLibrary(roomId: string, stillCurrent: () => boolean = () => true): Promise<void> {
  const accountId = activeChatMediaCacheAccount();
  if (!accountId || !stillCurrent()) return;
  const primeKey = `${accountId}:${roomId}`;
  if (libraryPrimeJobs.get(primeKey)?.()) return;
  const current = () => libraryPrimeJobs.get(primeKey) === current
    && activeChatMediaCacheAccount() === accountId && stillCurrent();
  libraryPrimeJobs.set(primeKey, current);
  try {
    await new Promise(resolve => setTimeout(resolve, 8000));
    if (!current()) return;
    const found: RoomMessage[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 8; page += 1) {
      if (!current()) return;
      const result = await roomLibrary(roomId, 'media', cursor);
      if (!current()) return;
      found.push(...result.items);
      const photos = found.filter(message => message.kind === 'image' && !message.deleted).length;
      const videos = found.filter(message => message.kind === 'video' && !message.deleted && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed').length;
      if ((photos >= 10 && videos >= 10) || !result.hasMore || !result.nextCursor) break;
      cursor = result.nextCursor;
    }
    if (current()) primeRoomMediaCache(roomId, found);
  } finally {
    if (libraryPrimeJobs.get(primeKey) === current) libraryPrimeJobs.delete(primeKey);
  }
}

export async function roomImageLocalBase64(fileUri: string): Promise<string> {
  const { File } = await import('expo-file-system');
  return new File(fileUri).base64();
}

export async function roomImageBase64(roomId: string, messageId: string, message?: RoomMessage): Promise<string> {
  if (message) {
    const uri = await roomImageFileUri(roomId, message);
    const { File } = await import('expo-file-system');
    return new File(uri).base64();
  }
  const { bytes } = await roomMediaBytes(roomId, messageId);
  return bytesToBase64(bytes);
}

async function roomPhotoBytes(path: string, errorText: string, isCurrent: () => boolean = () => true): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const { bytes, contentType } = await fetchBytesWithTimeout(
    `${CALORIE_API_URL}${path}`,
    roomMediaRequestInit,
    30000,
    errorText,
    () => { if (!isCurrent()) throw new Error('Sign in again.'); },
  );
  const mimeType = contentType?.split(';')[0] || 'image/jpeg';
  return { bytes, mimeType };
}

async function roomPhotoDataUri(path: string, errorText: string, isCurrent?: () => boolean): Promise<string> {
  const { bytes, mimeType } = await roomPhotoBytes(path, errorText, isCurrent);
  if (isCurrent && !isCurrent()) throw new Error('Sign in again.');
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

export async function roomWallpaperDataUri(roomId: string, isCurrent?: () => boolean): Promise<string> {
  return roomPhotoDataUri(`/rooms/${roomId}/wallpaper/media`, 'Background photo not found.', isCurrent);
}

export async function roomIconDataUri(roomId: string): Promise<string> {
  return roomPhotoDataUri(`/rooms/${roomId}/icon/media`, 'Group icon photo not found.');
}

export async function roomIconBytes(roomId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
  return roomPhotoBytes(`/rooms/${roomId}/icon/media`, 'Group icon photo not found.');
}

export async function roomVoiceFileUri(roomId: string, message: RoomMessage): Promise<string> {
  if (message.deleted) throw new Error('This message was deleted.');
  const accountId = activeChatMediaCacheAccount();
  const stamp = downloadStamp(roomId, message.id, accountId);
  return dedupRoomFileDownload(`voice:${accountId ?? 'guest'}:${roomId}:${message.id}:${stamp}`, () => roomVoiceFileUriOnce(roomId, message, accountId, stamp));
}

async function roomVoiceFileUriOnce(roomId: string, message: RoomMessage, accountId: string | null, stamp: number): Promise<string> {
  const fs = await import('expo-file-system');
  if (!downloadStillValid(roomId, message.id, accountId, stamp)) throw new Error('This message was deleted.');
  const dir = roomVoiceDirectory(fs, roomId, accountId);
  const finalName = `room-voice-${message.id}.m4a`;
  const file = new fs.File(dir, finalName);
  const expected = message.previewBytes || message.bytes;
  if (!file.exists || !((file.size ?? 0) > 0) || (expected > 0 && file.size !== expected)) {
    const downloaded = await roomMediaDownload(roomId, message.id, 'preview', () => downloadStillValid(roomId, message.id, accountId, stamp));
    const bytes = downloaded.fileUri ?? downloaded.bytes ?? new Uint8Array();
    validateRoomDownloadedPayload(fs.File, bytes, expected, downloadStillValid(roomId, message.id, accountId, stamp));
    const uri = await writeRoomFileAtomic(fs.File, dir, finalName, bytes);
    if (!downloadStillValid(roomId, message.id, accountId, stamp)) {
      deleteEntry(new fs.File(uri));
      throw new Error('This message was deleted.');
    }
    return uri;
  }
  return file.uri;
}

export interface RoomSocket {
  sendPresenceState(foreground: boolean, activeRoomId: string | null): void;
  sendTyping(roomId: string, typing: boolean): void;
  sendRecording(roomId: string, recording: boolean): void;
  sendDelivered(roomId: string, at: number, seq?: number): void;
  close(): void;
}

// One shared room socket for every subscriber.
//
// The notification bridge stays subscribed for the whole signed in
// session and the chat screen subscribes while it is focused. Each
// used to open its own socket: two connections, two heartbeats, two
// retry loops, every server event parsed twice, and the server
// replayed presence plus delivery sync for both connections. Now
// connectRoomSocket only adds a subscriber to this shared socket
// and the returned close() only removes that subscriber. The socket
// itself closes when the last subscriber leaves. Events and live
// state fan out to every subscriber from the one parse, a late
// subscriber replays the ready state, and presence plus pending
// delivered receipts belong to the shared socket rather than to one
// subscriber, so the chat screen closing never drops the bridge
// presence and a reconnect replays the latest presence state.
interface RoomSocketSubscriber {
  onEvent: (event: RoomSocketEvent) => void;
  onState: (live: boolean) => void;
}
const roomSocketSubscribers = new Set<RoomSocketSubscriber>();
let socket: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let authRetry: ReturnType<typeof setTimeout> | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let authTimer: ReturnType<typeof setTimeout> | null = null;
let stallFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let attempts = 0;
let ready = false;
let live = false;
let readyUserId: string | null = null;
let lastPongAt = Date.now();
let connectingGeneration: number | null = null;
let generation = 0;
// Token the current socket, or the latest attempt, authenticated
// with. Undefined means no attempt yet in this shared session.
let socketToken: string | null | undefined;
let authFailed = false;
const pendingDelivered = new Map<string, DeliveredMark>();
// Newest delivered receipt already sent on this connection, per
// room. The bridge and the chat screen report the same message, so
// the second report drops instead of sending a duplicate receipt.
// Cleared when the connection drops so the next one re-syncs.
const socketDeliveredAt = new Map<string, DeliveredMark>();
let latestPresenceState: { foreground: boolean; activeRoomId: string | null } | null = null;
// While a late subscriber join checks whether the token changed,
// presence sends are retained but not flushed: the new subscriber
// may belong to a new account, and its presence must not go out on
// the old account socket before the restart.
let presenceHeld = false;
let presenceVerifyId = 0;
let heldReadyCallbacks: ((changed: boolean) => void)[] = [];
let presenceFreshDuringHold = false;
// Events arriving while a token check runs may belong to the old
// account. They wait here and replay only when the token proves
// unchanged. A changed token drops them with the old socket.
let heldSocketEvents: RoomSocketEvent[] = [];
// Typing, recording and delivered sends during the same token
// check wait here too. Presence was held, but these went straight
// out on the old account socket: a new account typing state or
// delivered receipt could land as the old account. Held sends
// replay only when the token proves unchanged and drop when the
// socket restarted, where live and heartbeat resends repair them.
const heldTypingSends = new Map<string, boolean>();
const heldRecordingSends = new Map<string, boolean>();
const heldDeliveredSends = new Map<string, DeliveredMark>();
let lastSentPresence: { socket: WebSocket; foreground: boolean; activeRoomId: string | null } | null = null;

function emitRoomSocketEvent(event: RoomSocketEvent): void {
  if (presenceHeld) {
    heldSocketEvents.push(event);
    while (heldSocketEvents.length > 500) heldSocketEvents.shift();
    return;
  }
  for (const subscriber of [...roomSocketSubscribers]) {
    if (!roomSocketSubscribers.has(subscriber)) continue;
    // One subscriber throwing must not break the others or the socket.
    try { subscriber.onEvent(event); } catch { /* subscriber only */ }
  }
}

function emitRoomSocketLive(next: boolean): void {
  if (live === next) return;
  live = next;
  for (const subscriber of [...roomSocketSubscribers]) {
    if (!roomSocketSubscribers.has(subscriber)) continue;
    try { subscriber.onState(next); } catch { /* subscriber only */ }
  }
}

const flushPresenceState = (): void => {
  if (presenceHeld || !ready || !socket || socket.readyState !== WebSocket.OPEN || !latestPresenceState) return;
  // The same presence on the same connection never sends twice.
  // A reconnect uses a new socket so it always sends once there.
  // The server ping keeps the stored presence fresh between sends.
  if (lastSentPresence?.socket === socket
    && lastSentPresence.foreground === latestPresenceState.foreground
    && lastSentPresence.activeRoomId === latestPresenceState.activeRoomId) return;
  try {
    socket.send(JSON.stringify({
      type: 'presence_state',
      foreground: latestPresenceState.foreground,
      activeRoomId: latestPresenceState.activeRoomId,
    }));
    lastSentPresence = { socket, foreground: latestPresenceState.foreground, activeRoomId: latestPresenceState.activeRoomId };
  } catch { /* reconnect handles it */ }
};

const flushDelivered = (): void => {
  if (presenceHeld || !ready || !socket || socket.readyState !== WebSocket.OPEN) return;
  for (const [roomId, mark] of [...pendingDelivered.entries()]) {
    try {
      socket.send(JSON.stringify({ type: 'delivered', roomId, at: mark.at, seq: mark.seq }));
      socketDeliveredAt.set(roomId, mergeDeliveredMark(socketDeliveredAt.get(roomId), mark.at, mark.seq));
      if (pendingDelivered.get(roomId) === mark) pendingDelivered.delete(roomId);
    } catch {
      return;
    }
  }
};

// True when the live shared socket owns this receipt, either sent
// now, already sent on this connection, or pending for the next
// ready. False means the caller should use the HTTP fallback.
function queueSocketDelivered(roomId: string, at: number, seq?: number): boolean {
  if (!ready) return false;
  if (deliveredMarkCovers(socketDeliveredAt.get(roomId), at, seq)) return true;
  pendingDelivered.set(roomId, mergeDeliveredMark(pendingDelivered.get(roomId), at, seq));
  flushDelivered();
  return true;
}

function socketDeliveredAlready(roomId: string, at: number, seq?: number): boolean {
  return ready && deliveredMarkCovers(socketDeliveredAt.get(roomId), at, seq);
}

function clearRoomSocketTimers(): void {
  if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
  if (authTimer) { clearTimeout(authTimer); authTimer = null; }
  if (stallFallbackTimer) { clearTimeout(stallFallbackTimer); stallFallbackTimer = null; }
}

const scheduleRetry = (): void => {
  if (!roomSocketSubscribers.size || authFailed) return;
  if (retry) clearTimeout(retry);
  attempts += 1;
  const baseDelay = Math.min(15000, 1000 * 2 ** Math.min(attempts, 4));
  const jitter = Math.round(baseDelay * (0.8 + Math.random() * 0.4));
  retry = setTimeout(() => {
    retry = null;
    kickConnect();
  }, jitter);
};

// After an auth_error the same token is not retried on the fast
// loop, but it is not abandoned forever either: the token can be
// refreshed in storage, or the server can recover, while the bridge
// subscriber stays mounted for the whole session. One slow retry
// re-reads the token and tries again; a new subscriber or a token
// change still recovers right away.
export const ROOM_SOCKET_AUTH_RETRY_MS = 120000;
const scheduleAuthRetry = (): void => {
  if (!roomSocketSubscribers.size) return;
  if (authRetry) clearTimeout(authRetry);
  authRetry = setTimeout(() => {
    authRetry = null;
    if (!roomSocketSubscribers.size) return;
    authFailed = false;
    kickConnect();
  }, ROOM_SOCKET_AUTH_RETRY_MS);
};

// Drops the current connection and retry state.
function stopSharedSocket(): void {
  generation += 1;
  // A storage read belonging to the stopped connection must not
  // be shared by a new session, or restart it when it settles.
  tokenVerifyPromise = null;
  socketLookupAbort?.abort();
  socketLookupAbort = null;
  presenceHeld = false;
  presenceVerifyId += 1;
  heldReadyCallbacks = [];
  heldSocketEvents = [];
  heldTypingSends.clear();
  heldRecordingSends.clear();
  heldDeliveredSends.clear();
  lastSentPresence = null;
  if (retry) { clearTimeout(retry); retry = null; }
  if (authRetry) { clearTimeout(authRetry); authRetry = null; }
  clearRoomSocketTimers();
  ready = false;
  readyUserId = null;
  authFailed = false;
  attempts = 0;
  socketDeliveredAt.clear();
  const current = socket;
  socket = null;
  emitRoomSocketLive(false);
  try { current?.close(); } catch { /* already closed */ }
}

function restartSharedSocket(token: string | null): void {
  stopSharedSocket();
  // A token change can mean a new account. Old room receipts and
  // old room presence must never ride the new account socket.
  // The bridge resends presence as soon as the socket is live.
  pendingDelivered.clear();
  clearDeliveredBatch();
  // Presence sent while the token check was held belongs to the
  // new session and replays. Older presence clears.
  if (!presenceFreshDuringHold) latestPresenceState = null;
  presenceFreshDuringHold = false;
  socketToken = token;
  kickConnect();
}

// Last subscriber left: close the socket and forget the session so
// the next subscriber starts clean with a fresh token read.
function resetSharedSocket(): void {
  stopSharedSocket();
  socketToken = undefined;
  latestPresenceState = null;
  presenceFreshDuringHold = false;
  pendingDelivered.clear();
  clearDeliveredBatch();
  live = false;
}

// The token can change under a live socket when the account switches
// while a subscriber stays mounted. Restart on the fresh token
// instead of keeping the old account connection alive.
let tokenVerifyPromise: Promise<boolean> | null = null;
let socketLookupAbort: AbortController | null = null;
function readRoomSocketToken(): Promise<string | null> {
  socketLookupAbort ??= new AbortController();
  return oracleSessionToken(CHAT_REQUEST_TIMEOUT_MS, socketLookupAbort.signal);
}
function verifyRoomSocketToken(): Promise<boolean> {
  if (socketToken === undefined) return Promise.resolve(false);
  if (tokenVerifyPromise) return tokenVerifyPromise;
  const verifyGeneration = generation;
  const job = (async () => {
    let token: string | null;
    try { token = await readRoomSocketToken(); }
    catch {
      // Unknown is not proof that the old account is still current.
      // Drop all held events/sends and force a fresh session read.
      if (verifyGeneration === generation && roomSocketSubscribers.size) {
        latestPresenceState = null;
        presenceFreshDuringHold = false;
        restartSharedSocket(null);
      }
      return true;
    }
    if (verifyGeneration !== generation || !roomSocketSubscribers.size) return true;
    if (token === socketToken) return false;
    restartSharedSocket(token);
    return true;
  })().finally(() => { if (tokenVerifyPromise === job) tokenVerifyPromise = null; });
  tokenVerifyPromise = job;
  return job;
}

// One hold path for every join that needs a token check. Held
// events replay in order when the token is unchanged and drop
// when the socket restarted for a new account.
function holdForTokenCheck(after?: (changed: boolean) => void): void {
  if (after) heldReadyCallbacks.push(after);
  const verifyId = ++presenceVerifyId;
  presenceHeld = true;
  void verifyRoomSocketToken().then(changed => {
    if (presenceVerifyId !== verifyId) return;
    const callbacks = heldReadyCallbacks;
    heldReadyCallbacks = [];
    presenceHeld = false;
    presenceFreshDuringHold = false;
    const held = heldSocketEvents;
    heldSocketEvents = [];
    const heldTyping = [...heldTypingSends.entries()];
    const heldRecording = [...heldRecordingSends.entries()];
    const heldDelivered = [...heldDeliveredSends.entries()];
    heldTypingSends.clear();
    heldRecordingSends.clear();
    heldDeliveredSends.clear();
    if (!changed) {
      held.forEach(event => emitRoomSocketEvent(event));
      // Held sends replay only on the proven same account socket.
      // A changed token dropped them in the restart, and live,
      // heartbeat and room refresh resends repair the new account.
      if (ready && socket && socket.readyState === WebSocket.OPEN) {
        for (const [roomId, typing] of heldTyping) {
          try { socket.send(JSON.stringify({ type: 'typing', roomId, typing })); } catch { /* offline */ }
        }
        for (const [roomId, recording] of heldRecording) {
          try { socket.send(JSON.stringify({ type: 'recording', roomId, recording })); } catch { /* offline */ }
        }
      }
      for (const [roomId, mark] of heldDelivered) {
        queueRoomDelivered(roomId, mark.at, mark.seq);
      }
      flushDelivered();
    }
    flushPresenceState();
    callbacks.forEach(callback => callback(changed));
  });
}

async function connectSharedSocket(gen: number): Promise<void> {
  let token: string | null;
  try { token = await readRoomSocketToken(); } catch { token = null; }
  if (connectingGeneration === gen) connectingGeneration = null;
  if (gen !== generation || !roomSocketSubscribers.size) {
    // Superseded by a restart, or everyone left, while the token
    // was being read. Kick again for whoever is subscribed now.
    kickConnect();
    return;
  }
  socketToken = token;
  if (!token) { emitRoomSocketLive(false); scheduleRetry(); return; }
  const url = `${CALORIE_API_URL.replace(/^http/, 'ws')}/rooms/socket`;
  const current = new WebSocket(url);
  socket = current;
  let forceClosing = false;
  const forceCloseSocket = (target: WebSocket, onlyWhenNotReady: boolean) => {
    if (forceClosing || socket !== target || (onlyWhenNotReady && ready)) return;
    forceClosing = true;
    clearRoomSocketTimers();
    ready = false;
    readyUserId = null;
    emitRoomSocketLive(false);
    try { target.close(); } catch { /* reconnect handles it */ }
    if (socket !== target) return; // A synchronous close already scheduled its retry.
    // Fallback cleanup/retry if a stalled native socket never emits onclose.
    if (stallFallbackTimer) clearTimeout(stallFallbackTimer);
    stallFallbackTimer = setTimeout(() => {
      stallFallbackTimer = null;
      if (socket !== target || (onlyWhenNotReady && ready)) return;
      socket = null;
      ready = false;
      readyUserId = null;
      lastSentPresence = null;
      socketDeliveredAt.clear();
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
      emitRoomSocketLive(false);
      scheduleRetry();
    }, 1000);
  };
  const stallAuthWatchdog = () => {
    authTimer = null;
    forceCloseSocket(current, true);
  };
  // CONNECTING can hang too, before onopen can install an auth watchdog.
  authTimer = setTimeout(stallAuthWatchdog, 15000);
  current.onopen = () => {
    if (forceClosing || socket !== current) return;
    try {
      current.send(JSON.stringify({ type: 'auth', token }));
    } catch {
      if (authTimer) clearTimeout(authTimer);
      stallAuthWatchdog();
      return;
    }
    // Heartbeat only starts after ready. A socket that opens but
    // never answers auth was a zombie: no retry, no live state.
    if (authTimer) clearTimeout(authTimer);
    authTimer = setTimeout(stallAuthWatchdog, 15000);
  };
  current.onmessage = event => {
    if (forceClosing || socket !== current) return;
    try {
      const parsed = JSON.parse(String(event.data)) as RoomSocketEvent;
      if (parsed.type === 'pong') {
        lastPongAt = Date.now();
      }
      if (parsed.type === 'ready') {
        if (forceClosing || current.readyState !== WebSocket.OPEN) return;
        if (authTimer) { clearTimeout(authTimer); authTimer = null; }
        if (stallFallbackTimer) { clearTimeout(stallFallbackTimer); stallFallbackTimer = null; }
        attempts = 0;
        ready = true;
        readyUserId = parsed.userId;
        authFailed = false;
        lastPongAt = Date.now();
        flushPresenceState();
        flushDelivered();
        emitRoomSocketLive(true);
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = setInterval(() => {
          if (socket !== current) return;
          if (Date.now() - lastPongAt > 65000) {
            if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
            forceCloseSocket(current, false);
            return;
          }
          try { current.send(JSON.stringify({ type: 'ping' })); } catch { /* reconnect handles it */ }
        }, 25000);
      }
      if (parsed.type === 'auth_error') {
        // Fan out to every subscriber and stop the fast retry for
        // this token. A slow retry, a new subscriber, or a token
        // change starts a fresh attempt.
        clearRoomSocketTimers();
        ready = false;
        readyUserId = null;
        authFailed = true;
        socketDeliveredAt.clear();
        socket = null;
        emitRoomSocketEvent(parsed);
        emitRoomSocketLive(false);
        try { current.close(); } catch { /* ignore */ }
        scheduleAuthRetry();
        void verifyRoomSocketToken();
        return;
      }
      if (parsed.type === 'music') {
        const music = sanitizeRoomMusicState(parsed.music, parsed.roomId);
        if (!music) return;
        emitRoomSocketEvent({ ...parsed, music });
        return;
      }
      emitRoomSocketEvent(parsed);
    } catch { /* ignore */ }
  };
  current.onerror = () => forceCloseSocket(current, false);
  current.onclose = () => {
    if (socket !== current) return;
    clearRoomSocketTimers();
    socket = null;
    ready = false;
    readyUserId = null;
    lastSentPresence = null;
    socketDeliveredAt.clear();
    emitRoomSocketLive(false);
    scheduleRetry();
  };
}

function kickConnect(): void {
  if (!roomSocketSubscribers.size || socket || retry || authFailed) return;
  // Only an attempt from this generation blocks a new attempt.
  // A stale attempt from before a token restart must not orphan
  // the socket by holding the connecting flag forever.
  if (connectingGeneration === generation) return;
  const gen = generation;
  connectingGeneration = gen;
  void connectSharedSocket(gen).catch(() => {
    if (connectingGeneration === gen) connectingGeneration = null;
    if (gen === generation && roomSocketSubscribers.size && !socket) {
      emitRoomSocketLive(false);
      scheduleRetry();
    }
  });
}

export function connectRoomSocket(onEvent: (event: RoomSocketEvent) => void, onState: (live: boolean) => void): RoomSocket {
  const subscriber: RoomSocketSubscriber = { onEvent, onState };
  const first = roomSocketSubscribers.size === 0;
  roomSocketSubscribers.add(subscriber);
  if (first) {
    kickConnect();
  } else if (ready && readyUserId) {
    // Late subscriber on a live socket: replay ready so it syncs
    // exactly like a fresh connection would. The replay waits for
    // the token check so a new account never syncs on old data.
    const userId = readyUserId;
    holdForTokenCheck(changed => {
      if (changed) return;
      queueMicrotask(() => {
        if (!roomSocketSubscribers.has(subscriber) || !ready || readyUserId !== userId) return;
        try { subscriber.onState(true); } catch { /* subscriber only */ }
        if (!roomSocketSubscribers.has(subscriber)) return;
        try { subscriber.onEvent({ type: 'ready', userId }); } catch { /* subscriber only */ }
      });
    });
  } else if (authFailed || retry) {
    // A new subscriber used to open its own socket right away, so
    // do not make it wait out the shared backoff or a dead auth.
    authFailed = false;
    if (retry) { clearTimeout(retry); retry = null; }
    if (authRetry) { clearTimeout(authRetry); authRetry = null; }
    kickConnect();
  } else {
    // A connection attempt is already running. Only a token change
    // under it needs a restart. Events wait for that check too.
    holdForTokenCheck();
  }

  let closed = false;
  return {
    sendPresenceState(foreground, activeRoomId) {
      if (closed) return;
      if (presenceHeld) presenceFreshDuringHold = true;
      latestPresenceState = { foreground, activeRoomId };
      flushPresenceState();
    },
    sendTyping(roomId, typing) {
      if (closed) return;
      if (presenceHeld) { heldTypingSends.set(roomId, typing); return; }
      if (!ready || !socket || socket.readyState !== WebSocket.OPEN) return;
      try { socket.send(JSON.stringify({ type: 'typing', roomId, typing })); } catch { /* offline */ }
    },
    sendRecording(roomId, recording) {
      if (closed) return;
      if (presenceHeld) { heldRecordingSends.set(roomId, recording); return; }
      if (!ready || !socket || socket.readyState !== WebSocket.OPEN) return;
      try { socket.send(JSON.stringify({ type: 'recording', roomId, recording })); } catch { /* offline */ }
    },
    sendDelivered(roomId, at, seq) {
      if (closed || !Number.isFinite(at) || at <= 0) return;
      const value = Math.floor(at);
      if (presenceHeld) {
        heldDeliveredSends.set(roomId, mergeDeliveredMark(heldDeliveredSends.get(roomId), value, seq));
        return;
      }
      if (queueSocketDelivered(roomId, value, seq)) return;
      pendingDelivered.set(roomId, mergeDeliveredMark(pendingDelivered.get(roomId), value, seq));
      // HTTP is the durable fallback only while the socket is reconnecting.
      // It batches so a burst of messages stays one small set of requests.
      queueRoomDelivered(roomId, value, seq);
    },
    close() {
      if (closed) return;
      closed = true;
      roomSocketSubscribers.delete(subscriber);
      // Only the last subscriber closes the shared socket. Presence
      // and pending receipts stay for whoever is still subscribed.
      if (roomSocketSubscribers.size === 0) resetSharedSocket();
    },
  };
}


export async function roomVideoThumbDataUri(roomId: string, messageId: string, message?: RoomMessage): Promise<string> {
  return cachedThumb(roomId, message, messageId);
}

export async function roomOriginalSource(
  roomId: string,
  messageId: string,
): Promise<{ uri: string; headers: Record<string, string> }> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  return {
    uri: `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/original`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

export async function roomVideoSource(
  roomId: string,
  messageId: string,
  message?: RoomMessage,
  options?: { primeCache?: boolean; skipCache?: boolean; isCurrent?: () => boolean },
): Promise<{ uri: string; headers: Record<string, string> }> {
  if (message && !options?.skipCache) {
    const saved = roomMediaCachedUriSync(roomId, message);
    if (saved) return { uri: saved, headers: {} };
    const playbackBytes = message.previewBytes || message.bytes || 0;
    if (options?.primeCache !== false && playbackBytes > 0 && playbackBytes <= 50 * 1024 * 1024) {
      // First open streams at once and saves the stored file in background.
      // Later opens play from the phone with no download.
      void roomVideoFileUri(roomId, message).catch(() => undefined);
    }
  }
  const source = await fetchRoomVideoSource(roomId, messageId, options?.isCurrent);
  return { uri: source.uri, headers: source.headers };
}

// Raw binary upload keeps every original photo byte intact.
// Progress comes from the same request that carries the file.
export async function uploadRoomImage(
  roomId: string,
  fileUri: string,
  mimeType: string,
  caption: string,
  replyTo: string | undefined,
  onProgress: (fraction: number) => void,
  options?: { filter?: RoomMediaFilter; filterIntensity?: number; lensSpec?: FaceLensSpec; lensOverlayBase64?: string; clientMessageId?: string; width?: number; height?: number; original?: boolean; albumId?: string; albumIndex?: number; albumCount?: number; fileName?: string },
  knownToken?: string,
): Promise<RoomMessage> {
  if (options?.lensSpec && options.lensOverlayBase64) {
    const { File } = await import('expo-file-system');
    const file = new File(fileUri);
    let head = new Uint8Array();
    try {
      const handle = file.open();
      try { head = handle.readBytes(4096); } finally { handle.close(); }
    } catch { /* mime falls back to the label below */ }
    const dataBase64 = await file.base64();
    onProgress(0.5);
    const detectedMimeType = resolveRoomImageMimeType({ bytes: head, mimeType, fileName: options.fileName, uri: fileUri }) || mimeType;
    const message = await sendRoomMessage(roomId, { kind: 'image', mimeType: detectedMimeType, dataBase64, text: caption || undefined, replyTo, filter: options.filter, filterIntensity: options.filterIntensity, lensSpec: options.lensSpec, lensOverlayBase64: options.lensOverlayBase64, clientMessageId: options.clientMessageId, width: options.width, height: options.height, original: options.original, fileName: options.fileName }, knownToken);
    onProgress(1);
    return message;
  }
  const token = knownToken ?? await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const { File } = await import('expo-file-system');
  let head = new Uint8Array();
  try {
    const handle = new File(fileUri).open();
    try { head = handle.readBytes(4096); } finally { handle.close(); }
  } catch { /* mime falls back to the label below */ }
  const detectedMimeType = resolveRoomImageMimeType({
    bytes: head,
    mimeType,
    fileName: options?.fileName,
    uri: fileUri,
  }) || mimeType;
  const params = new URLSearchParams({ caption });
  if (options?.fileName) {
    params.set('name', options.fileName);
    params.set('fileName', options.fileName);
  }
  if (replyTo) params.set('replyTo', replyTo);
  if (options?.filter) params.set('filter', options.filter);
  if (options?.filterIntensity !== undefined) params.set('filterIntensity', String(options.filterIntensity));
  if (options?.clientMessageId) params.set('clientMessageId', options.clientMessageId);
  if (options?.width) params.set('width', String(Math.round(options.width)));
  if (options?.height) params.set('height', String(Math.round(options.height)));
  if (options?.original) params.set('original', '1');
  if (options?.albumId && options.albumIndex !== undefined && options.albumCount !== undefined) {
    params.set('albumId', options.albumId);
    params.set('albumIndex', String(options.albumIndex));
    params.set('albumCount', String(options.albumCount));
  }
  const body = await uploadRoomFile({
    url: `${CALORIE_API_URL}/rooms/${roomId}/messages/image?${params.toString()}`,
    fileUri,
    headers: {
      'Content-Type': detectedMimeType,
      Authorization: `Bearer ${token}`,
    },
    timeoutMs: 120000,
    messages: {
      failed: 'Photo could not be uploaded.',
      unreachable: 'Your photo could not reach the Oakawol server. Check your internet connection.',
      cancelled: 'Photo upload was cancelled.',
      timedOut: 'Photo upload timed out. Please try again.',
    },
    onProgress,
  });
  return requireRoomSendMessage(body.message, roomId);
}

/**
 * Raw binary upload so big videos do not bloat through base64.
 * Small H264 MP4 videos stay as they are. Bigger videos up to 500 MB are
 * compressed fast toward 100 MB with visually lossless settings.
 */
export async function uploadRoomVideo(
  roomId: string,
  fileUri: string,
  mimeType: string,
  caption: string,
  durationMs: number,
  replyTo: string | undefined,
  onProgress: (fraction: number) => void,
  options?: { filter?: RoomMediaFilter; filterIntensity?: number; lensTrack?: FaceLensTrack; lensOverlayBase64?: string; fileName?: string; clientMessageId?: string },
  knownToken?: string,
): Promise<RoomMessage> {
  const token = knownToken ?? await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const params = new URLSearchParams({ caption, durationMs: String(Math.round(durationMs)) });
  if (options?.fileName) params.set('name', options.fileName);
  if (options?.clientMessageId) params.set('clientMessageId', options.clientMessageId);
  if (replyTo) params.set('replyTo', replyTo);
  if (options?.filter) params.set('filter', options.filter);
  if (options?.filterIntensity !== undefined) params.set('filterIntensity', String(options.filterIntensity));
  // Lens track plus overlay PNG are far too big for headers or a query
  // string, so they are stashed first and referenced by id on upload.
  if (options?.lensTrack && options?.lensOverlayBase64) {
    try {
      const stash = await post(`/rooms/${roomId}/lens-stash`, {
        track: options.lensTrack,
        overlayBase64: options.lensOverlayBase64,
      }, 0, token);
      if (typeof stash.stashId === 'string') params.set('lensStash', stash.stashId);
    } catch {
      // Lens bake is best effort. The video itself must still send.
    }
  }
  const body = await uploadRoomFile({
    url: `${CALORIE_API_URL}/rooms/${roomId}/messages/video?${params.toString()}`,
    fileUri,
    headers: {
      'Content-Type': mimeType,
      Authorization: `Bearer ${token}`,
    },
    timeoutMs: 300000,
    messages: {
      failed: 'Video could not be uploaded.',
      unreachable: 'Your video could not reach the Oakawol server. Check your internet connection.',
      cancelled: 'Video upload was cancelled.',
      timedOut: 'Video upload timed out. Please try again.',
    },
    onProgress,
  });
  return requireRoomSendMessage(body.message, roomId);
}

export async function roomMessagesAround(roomId: string, messageId: string, options?: { compact?: boolean; signal?: AbortSignal }): Promise<{ messages: RoomMessage[]; hasMore: boolean; hasMoreAfter: boolean; pinnedMessageIds: string[] }> {
  const path = `/rooms/${roomId}/messages?around=${encodeURIComponent(messageId)}${options?.compact ? '&aroundLimit=15' : ''}`;
  const body = await call(path, { signal: options?.signal });
  return {
    messages: (body.messages as RoomMessage[]) ?? [],
    hasMore: body.hasMore === true,
    // True when newer rows exist past this window. The caller uses
    // it to detect a history gap before merging and caching.
    hasMoreAfter: body.hasMoreAfter === true,
    pinnedMessageIds: (body.pinnedMessageIds as string[]) ?? [],
  };
}

// Headless offline queue flush for the notification bridge. The chat
// screen owns the queue UI, error copy and file cleanup, but it only
// mounts when Social opens. A message queued offline then sat unsent
// through a cold start on Home until the person visited Social. The
// bridge now flushes on cold start, sign in, socket live and
// foreground through this path.
//
// Safety with the screen flush running at the same time: the server
// dedupes by client message id and this path never deletes queued
// files, because the screen owns file cleanup. Retryable failures
// back off in the shared registry. A poison client error burns a
// persisted attempt and drops after two, like the screen flush,
// so it cannot block its room head through every cold start.
//
// Cancelled and parked state is shared with the screen flush
// through the roomOfflineQueue registry. This path rechecks it
// before every send and again after: a cancelled album never
// sends from here, a parked album keeps its park, and a cancel
// that lands mid upload unsends the landed message instead of
// letting it appear.
const offlineFlushInFlight = new Map<string, { job: Promise<number>; startedAt: number }>();
const offlineFlushRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Parked entries and failed pending unsends need a wake up
// of their own. The screen interval only runs while Social
// is mounted with a non empty queue, so a headless flush
// that parked an entry or failed an unsend on Home left
// both sitting until the next foreground or socket live.
function scheduleOfflineFlushRetry(ownerId: string, token: string, retryAt: number): void {
  const existing = offlineFlushRetryTimers.get(ownerId);
  if (existing) clearTimeout(existing);
  const generation = roomQueueAccountGeneration(ownerId);
  const timer = setTimeout(() => {
    if (offlineFlushRetryTimers.get(ownerId) === timer) {
      offlineFlushRetryTimers.delete(ownerId);
    }
    void (async () => {
      // The timer belongs to the session that parked the
      // work. After an account switch it must never flush
      // the old owner queue under the new account session:
      // the owner return flush from the bridge covers it.
      if (roomQueueAccountGeneration(ownerId) !== generation
        || await oracleSessionToken().catch(() => null) !== token
        || roomQueueAccountGeneration(ownerId) !== generation) return;
      await flushRoomOfflineQueue(ownerId).catch(() => undefined);
    })();
  }, headlessQueueRetryDelayMs(retryAt, Date.now()));
  (timer as unknown as { unref?: () => void }).unref?.();
  offlineFlushRetryTimers.set(ownerId, timer);
}

async function sendQueuedEntryHeadless(entry: QueuedRoomEntry, token: string): Promise<string> {
  const noopProgress = () => undefined;
  if (entry.kind === 'text') {
    const message = await sendRoomMessage(entry.roomId, {
      kind: 'text', text: entry.text, replyTo: entry.replyTo, clientMessageId: entry.clientId,
    }, token);
    return message.id;
  }
  if (entry.kind === 'steps') {
    if (!entry.steps) throw new Error('Steps could not be read. Please try again.');
    const message = await sendRoomMessage(entry.roomId, {
      kind: 'steps', text: entry.text, steps: entry.steps,
      replyTo: entry.replyTo, clientMessageId: entry.clientId,
    }, token);
    return message.id;
  }
  if (!entry.fileUri) throw new Error('Media file not found.');
  if (entry.kind === 'document') {
    const message = await uploadRoomDocument(
      entry.roomId, entry.fileUri, entry.mimeType || 'application/octet-stream',
      entry.fileName || 'document.bin', entry.text, entry.replyTo, entry.clientId, noopProgress, token,
    );
    return message.id;
  }
  if (entry.kind === 'image') {
    const message = await uploadRoomImage(
      entry.roomId, entry.fileUri, entry.mimeType || 'image/jpeg',
      entry.text, entry.replyTo, noopProgress,
      {
        filter: entry.filter as RoomMediaFilter | undefined,
        filterIntensity: entry.filterIntensity,
        lensSpec: entry.lensSpec,
        lensOverlayBase64: entry.lensOverlayUri ? await queuedFileBase64(entry.lensOverlayUri) : undefined,
        clientMessageId: entry.clientId,
        width: entry.width,
        height: entry.height,
        original: entry.original,
        albumId: entry.albumId,
        albumIndex: entry.albumIndex,
        albumCount: entry.albumCount,
        fileName: entry.fileName,
      }, token,
    );
    return message.id;
  }
  if (entry.kind === 'voice' && entry.audioFile) {
    const message = await uploadRoomAudio(
      entry.roomId, entry.fileUri, entry.mimeType || 'application/octet-stream',
      entry.fileName || 'audio.bin', entry.text, entry.replyTo, entry.clientId, noopProgress, undefined, token,
    );
    return message.id;
  }
  if (entry.kind === 'video') {
    const message = await uploadRoomVideo(
      entry.roomId, entry.fileUri, entry.mimeType || 'video/mp4',
      entry.text, entry.durationMs || 0, entry.replyTo, noopProgress,
      { fileName: entry.fileName || 'video.mp4', clientMessageId: entry.clientId }, token,
    );
    return message.id;
  }
  if (entry.kind === 'voice') {
    const message = await uploadRoomAudio(
      entry.roomId, entry.fileUri, entry.mimeType || 'audio/mp4',
      entry.fileName || 'voice.m4a', entry.text, entry.replyTo, entry.clientId, noopProgress,
      { voiceNote: true, waveform: entry.waveform, durationMs: entry.durationMs }, token,
    );
    return message.id;
  }
  const dataBase64 = await queuedFileBase64(entry.fileUri);
  const message = await sendRoomMessage(entry.roomId, {
    kind: entry.kind,
    text: entry.text || undefined,
    replyTo: entry.replyTo,
    mimeType: entry.mimeType,
    dataBase64,
    durationMs: entry.durationMs,
    waveform: entry.waveform,
    width: entry.width,
    height: entry.height,
    original: entry.original,
    filter: entry.filter as RoomMediaFilter | undefined,
    filterIntensity: entry.filterIntensity,
    clientMessageId: entry.clientId,
    fileName: entry.fileName,
  }, token);
  return message.id;
}

// Every terminal headless path sweeps the entry files, exactly
// like the screen flush. Sent, dropped and pre send cancelled
// entries used to leave their durable photo, document and lens
// files in the queue folder forever: only the cancelled in
// flight paths deleted anything, and only the deferred list.
function removeHeadlessQueueFiles(entry: QueuedRoomEntry): void {
  void removeQueuedFile(entry.fileUri);
  void removeQueuedFile(entry.lensOverlayUri);
  takeDeferredQueueFileCleanup(entry.clientId)
    .forEach(uri => void removeQueuedFile(uri));
}

export function flushRoomOfflineQueue(ownerId: string): Promise<number> {
  if (!ownerId) return Promise.resolve(0);
  const queueGeneration = roomQueueAccountGeneration(ownerId);
  const queueCurrent = () => roomQueueAccountGeneration(ownerId) === queueGeneration;
  const existing = offlineFlushInFlight.get(ownerId);
  // A hung send orphaned this claim and every later cold start,
  // socket live and foreground flush returned the dead job, so
  // the queue never sent again. Past the orphan window the
  // claim is dropped and a fresh flush starts. The old job
  // finally only removes its own claim, and server dedupe by
  // client id covers a send that was only slow.
  if (existing && Date.now() - existing.startedAt < QUEUE_CLAIM_ORPHAN_MS) return existing.job;
  if (existing) offlineFlushInFlight.delete(ownerId);
  pruneOrphanQueueClaims();
  let retryAt = 0;
  let flushToken = '';
  const noteRetry = (at: number) => {
    if (at > 0) retryAt = retryAt ? Math.min(retryAt, at) : at;
  };
  const job = (async (): Promise<number> => {
    const token = await oracleSessionTokenForOwner(ownerId).catch(() => null);
    if (!token || !queueCurrent()) return 0;
    flushToken = token;
    // The owner token this flush started under. An account
    // switch mid send stops the flush before it drops or
    // removes anything: entries stay saved under the old
    // account and server dedupe covers a send that landed.
    // The one record a switch must not stop is a cancelled
    // landed message pending unsend, scoped to the old owner.
    const ownerTokenCurrent = async () => (
      queueCurrent() && await oracleSessionToken().catch(() => null) === token && queueCurrent()
    );
    // Persisted unsends from a cancelled landed album retry
    // here too, so a cold start finishes what an offline
    // cancel could not. A switch stops the deletes: they must
    // never run under the next account session.
    for (const pending of await loadPendingMessageUnsends(ownerId)) {
      if (!await ownerTokenCurrent()) break;
      try {
        await deleteRoomMessage(pending.roomId, pending.messageId, token);
        if (!queueCurrent()) break;
        await clearPendingMessageUnsends(ownerId, [pending]);
      } catch (error) {
        if (!queueCurrent()) break;
        if (isPermanentPendingUnsendFailure(error)) {
          await clearPendingMessageUnsends(ownerId, [pending]);
        } else {
          // Stays persisted and the retry timer below wakes
          // the flush again instead of waiting for a
          // foreground or socket event that may not come.
          noteRetry(Date.now() + HEADLESS_QUEUE_RETRY_MS);
        }
      }
    }
    let sent = 0;
    for (;;) {
      if (!await ownerTokenCurrent()) break;
      const entries = await loadRoomQueue(ownerId);
      if (!queueCurrent() || !entries.length) break;
      // Shared park registry: an album the screen parked after
      // repeated failures keeps its retry time here too, so a
      // foreground or socket flush cannot hammer it early.
      const retryAtByClientId = new Map(
        entries.map(entry => [
          entry.clientId,
          queueEntryRetry(entry.clientId)?.retryAt ?? 0,
        ]),
      );
      const { entry, retryAt: nextWake } = planQueuedSend(entries, retryAtByClientId, Date.now());
      if (!entry) {
        noteRetry(nextWake);
        break;
      }
      // Recheck the shared cancelled registry right before the
      // send. Load already filters it, but a cancel can land
      // between the load and this pick.
      if (isQueueEntryCancelled(entry)) {
        clearQueueEntryRetry(entry.clientId);
        await removeRoomQueueEntries(ownerId, [entry.clientId], 'cancelled');
        removeHeadlessQueueFiles(entry);
        continue;
      }
      // Claim the entry so the screen flush does not upload the
      // same file at the same time. A live claim owns only that
      // room head: the pick skips claimed heads and other rooms
      // keep sending, and an orphan claim is pruned past its
      // window. Only this claim owner token releases the claim
      // in the finally.
      const claimToken = claimQueueEntryWithToken(entry.clientId, ownerId);
      if (!claimToken) {
        // Claim race lost to the screen flush. That room head
        // uploads there; park this pick briefly so the loop
        // moves to other rooms instead of stopping or spinning.
        noteRetry(recordQueueClaimRacePark(entry.clientId));
        continue;
      }
      try {
      if (!await ownerTokenCurrent()) break;
      // Cancellation can land while the token check is awaiting native
      // storage. A cancelled request not yet issued must not be sent.
      if (isQueueEntryCancelled(entry)) {
        await removeRoomQueueEntries(ownerId, [entry.clientId], 'cancelled');
        removeHeadlessQueueFiles(entry);
        continue;
      }
      let landedId: string;
      try {
        landedId = await sendQueuedEntryHeadless(entry, token);
      } catch (error) {
        if (!await ownerTokenCurrent()) break;
        if (isQueueEntryCancelled(entry)) {
          // Cancelled in flight, then failed: the cancel
          // settling, not a send failure. Deferred file
          // cleanup the cancel held back runs now.
          clearQueueEntryRetry(entry.clientId);
          await removeRoomQueueEntries(ownerId, [entry.clientId], 'cancelled');
          removeHeadlessQueueFiles(entry);
          continue;
        }
        // Poison entries burn a persisted attempt and drop
        // after two, exactly like the screen flush. Retryable
        // failures keep the entry and only back off.
        const status = (error as { status?: number } | null)?.status;
        const failure = queueSendFailure(
          entry,
          status,
          error instanceof Error ? error.message : '',
        );
        if (failure.drop) {
          clearQueueEntryRetry(entry.clientId);
          await removeRoomQueueEntries(ownerId, [entry.clientId], 'dropped');
          removeHeadlessQueueFiles(entry);
          continue;
        }
        if (failure.attempts !== entry.attempts) {
          await saveRoomQueue(ownerId, [{ ...entry, attempts: failure.attempts }]);
        }
        const failures = (queueEntryRetry(entry.clientId)?.failures ?? 0) + 1;
        const delay = status === 429 ? 60000 : queueRetryDelayMs(failures);
        recordQueueEntryFailure(entry.clientId, failures, Date.now() + delay);
        if (status === 429) {
          noteRetry(Date.now() + delay);
          break;
        }
        continue;
      }
      // A server acknowledgement after account deletion must not
      // recreate the queue or its pending unsends. This differs from
      // an ordinary switch, which intentionally preserves unsends.
      if (!queueCurrent()) {
        removeHeadlessQueueFiles(entry);
        break;
      }
      clearQueueEntryRetry(entry.clientId);
      if (isQueueEntryCancelled(entry)) {
        // Cancelled while this upload was in flight. The upload
        // cannot be recalled, so unsend the landed message
        // instead of letting a cancelled album photo appear.
        // The unsend persists until confirmed, and deferred
        // file cleanup runs at this settle. An account switch
        // during the upload must not skip the record: it lands
        // under the old owner and retries when that account
        // returns, and the delete itself only runs while the
        // owner session is still current.
        const unsend = { roomId: entry.roomId, messageId: landedId };
        await recordPendingMessageUnsends(ownerId, [unsend]);
        if (!queueCurrent()) {
          removeHeadlessQueueFiles(entry);
          break;
        }
        if (await ownerTokenCurrent()) {
          try {
            await deleteRoomMessage(entry.roomId, landedId, token);
            if (queueCurrent()) await clearPendingMessageUnsends(ownerId, [unsend]);
          } catch (error) {
            if (!queueCurrent()) {
              removeHeadlessQueueFiles(entry);
              break;
            }
            if (isPermanentPendingUnsendFailure(error)) {
              await clearPendingMessageUnsends(ownerId, [unsend]);
            } else {
              // Persisted unsend retries on the timer below
              // and not only on the next foreground flush.
              noteRetry(Date.now() + HEADLESS_QUEUE_RETRY_MS);
            }
          }
        }
        if (queueCurrent()) await removeRoomQueueEntries(ownerId, [entry.clientId], 'cancelled');
        removeHeadlessQueueFiles(entry);
        if (!await ownerTokenCurrent()) break;
        continue;
      }
      if (!await ownerTokenCurrent()) break;
      sent += 1;
      // Serialized removal merges around entries the screen
      // added while this send ran, and the done stamp stops a
      // stale screen snapshot writing this entry back.
      await removeRoomQueueEntries(ownerId, [entry.clientId], 'done');
      removeHeadlessQueueFiles(entry);
      } finally {
        releaseQueueEntryClaim(entry.clientId, claimToken);
      }
    }
    return sent;
  })().finally(() => {
    if (offlineFlushInFlight.get(ownerId)?.job === job) offlineFlushInFlight.delete(ownerId);
    if (retryAt && flushToken && queueCurrent()) scheduleOfflineFlushRetry(ownerId, flushToken, retryAt);
  });
  offlineFlushInFlight.set(ownerId, { job, startedAt: Date.now() });
  return job;
}
