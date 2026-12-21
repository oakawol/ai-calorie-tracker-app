// Pure helpers for the private phone chat media cache.
// Every chat keeps its last ten photos and last ten videos on the phone.
// Opening an older item downloads it once and makes it recently used.

export type ChatMediaCacheKind = 'photo' | 'video';

export const CHAT_MEDIA_CACHE_LIMIT = 10;

export interface ChatMediaCacheCandidate {
  id: string;
  kind: string;
  createdAt: number;
  deleted?: boolean;
  queued?: boolean;
  mediaStatus?: string;
}

export interface ChatMediaCacheFileLike {
  name: string;
  uri: string;
  size?: number | null;
}

export type ChatMediaCacheRole = 'original' | 'preview';

export interface ParsedChatMediaCacheFile {
  lastAccessAt: number;
  createdAt: number;
  identity: string;
  extension: string;
  // Null on a file saved before pair naming. A legacy
  // original shares the pair identity, a legacy preview
  // carries its own identity and migrates on next touch.
  role: ChatMediaCacheRole | null;
}

function hashText(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function chatMediaCacheAccountFolder(accountId: string): string {
  return `account-${hashText(accountId)}`;
}

export function chatMediaCacheRoomFolder(roomId: string): string {
  return `room-${hashText(roomId)}`;
}

// A photo pair is the original plus its 2048px preview,
// saved under the plain id and the preview id. Both halves
// share one pair identity in the file name and carry their
// role, so prune keeps or drops the pair together instead
// of splitting it at the limit boundary.
const CHAT_MEDIA_PREVIEW_SUFFIX = '-preview-v4';

export function chatMediaCacheBaseMessageId(messageId: string): string {
  return messageId.endsWith(CHAT_MEDIA_PREVIEW_SUFFIX)
    ? messageId.slice(0, -CHAT_MEDIA_PREVIEW_SUFFIX.length)
    : messageId;
}

export function chatMediaCacheRole(messageId: string): ChatMediaCacheRole {
  return messageId.endsWith(CHAT_MEDIA_PREVIEW_SUFFIX) ? 'preview' : 'original';
}

export function chatMediaCacheIdentity(messageId: string): string {
  return hashText(chatMediaCacheBaseMessageId(messageId));
}

function legacyChatMediaCacheIdentity(messageId: string): string {
  return hashText(messageId);
}

export function chatMediaCacheKind(messageKind: string): ChatMediaCacheKind | null {
  if (messageKind === 'image') return 'photo';
  if (messageKind === 'video') return 'video';
  return null;
}

function cleanExtension(extension: string, fallback: string): string {
  return extension.toLowerCase().replace(/^\./, '').replace(/[^a-z0-9]/g, '') || fallback;
}

export function chatMediaCacheFileName(
  messageId: string,
  createdAt: number,
  lastAccessAt: number,
  extension: string,
): string {
  const created = Math.max(0, Math.floor(createdAt || 0));
  const accessed = Math.max(created, Math.floor(lastAccessAt || created));
  return `${accessed}-${created}-${chatMediaCacheIdentity(messageId)}-${chatMediaCacheRole(messageId)}.${cleanExtension(extension, 'bin')}`;
}

export function parseChatMediaCacheFileName(name: string): ParsedChatMediaCacheFile | null {
  const match = name.match(/^(\d+)-(\d+)-([a-z0-9]+)(?:-(original|preview))?\.([a-z0-9]+)$/i);
  if (!match) return null;
  return {
    lastAccessAt: Number(match[1]),
    createdAt: Number(match[2]),
    identity: match[3]!.toLowerCase(),
    role: match[4] ? match[4].toLowerCase() as ChatMediaCacheRole : null,
    extension: match[5]!.toLowerCase(),
  };
}

// One half of the pair: the pair identity with this role,
// or the legacy preview file under its own identity.
export function chatMediaCacheFileIsRole(
  parsed: ParsedChatMediaCacheFile,
  messageId: string,
): boolean {
  const role = chatMediaCacheRole(messageId);
  const pairMatch = parsed.identity === chatMediaCacheIdentity(messageId)
    && (parsed.role === role || (parsed.role === null && role === 'original'));
  const legacyPreviewMatch = role === 'preview'
    && parsed.role === null
    && parsed.identity === legacyChatMediaCacheIdentity(messageId);
  return pairMatch || legacyPreviewMatch;
}

// Either half of the pair, legacy preview included. Message
// removal deletes the whole pair through this, whichever
// id form the caller named.
export function chatMediaCacheFileIsPair(
  parsed: ParsedChatMediaCacheFile,
  messageId: string,
): boolean {
  const base = chatMediaCacheBaseMessageId(messageId);
  return parsed.identity === chatMediaCacheIdentity(messageId)
    || parsed.identity === legacyChatMediaCacheIdentity(`${base}${CHAT_MEDIA_PREVIEW_SUFFIX}`);
}

export function findChatMediaCacheFile<T extends ChatMediaCacheFileLike>(
  files: T[],
  messageId: string,
): T | null {
  let best: T | null = null;
  let bestAccess = -1;
  for (const file of files) {
    const parsed = parseChatMediaCacheFileName(file.name);
    if (!parsed || !chatMediaCacheFileIsRole(parsed, messageId)) continue;
    if (parsed.lastAccessAt > bestAccess) {
      best = file;
      bestAccess = parsed.lastAccessAt;
    }
  }
  return best;
}

// Prune by pair identity, never by file. The limit counts
// photos, and a photo is its original plus preview pair:
// ranking files alone kept one half at the boundary and
// dropped the other, so the next view downloaded the
// missing half and pruned its sibling in turn. A pair
// ranks by its newest half, both halves stay or go
// together, and duplicate files of one role keep newest.
export function chatMediaCacheFilesToPrune<T extends ChatMediaCacheFileLike>(
  files: T[],
  limit = CHAT_MEDIA_CACHE_LIMIT,
): T[] {
  const parsed = files
    .map(file => ({ file, meta: parseChatMediaCacheFileName(file.name) }))
    .filter((entry): entry is { file: T; meta: ParsedChatMediaCacheFile } => Boolean(entry.meta));
  const groups = new Map<string, typeof parsed>();
  for (const entry of parsed) {
    const group = groups.get(entry.meta.identity) ?? [];
    group.push(entry);
    groups.set(entry.meta.identity, group);
  }
  const ranked = [...groups.values()].sort((a, b) => {
    const newest = (group: typeof parsed) => Math.max(...group.map(entry => entry.meta.lastAccessAt));
    const created = (group: typeof parsed) => Math.max(...group.map(entry => entry.meta.createdAt));
    return newest(b) - newest(a) || created(b) - created(a);
  });
  const prune: T[] = [];
  ranked.forEach((group, index) => {
    if (index >= Math.max(0, limit)) {
      group.forEach(entry => prune.push(entry.file));
      return;
    }
    const seenRoles = new Set<string>();
    [...group]
      .sort((a, b) => b.meta.lastAccessAt - a.meta.lastAccessAt
        || b.meta.createdAt - a.meta.createdAt)
      .forEach(entry => {
        const role = entry.meta.role ?? 'original';
        if (seenRoles.has(role)) prune.push(entry.file);
        else seenRoles.add(role);
      });
  });
  return prune;
}

export function selectChatMediaCacheWindow<T extends ChatMediaCacheCandidate>(
  messages: T[],
  limit = CHAT_MEDIA_CACHE_LIMIT,
): T[] {
  const cap = Math.max(0, Math.floor(limit) || 0);
  // Duplicate ids (socket echo plus fetched page) must not waste window slots.
  const seen = new Set<string>();
  const unique = messages.filter(message => {
    if (seen.has(message.id)) return false;
    seen.add(message.id);
    return true;
  });
  const photos = unique
    .filter(message => chatMediaCacheKind(message.kind) === 'photo' && !message.deleted && !message.queued)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, cap);
  const videos = unique
    .filter(message => chatMediaCacheKind(message.kind) === 'video' && !message.deleted && !message.queued && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, cap);
  return [...photos, ...videos].sort((a, b) => b.createdAt - a.createdAt);
}

export function chatMediaCacheSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
