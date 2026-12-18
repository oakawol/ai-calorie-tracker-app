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

export interface ParsedChatMediaCacheFile {
  lastAccessAt: number;
  createdAt: number;
  identity: string;
  extension: string;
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

export function chatMediaCacheIdentity(messageId: string): string {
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
  return `${accessed}-${created}-${chatMediaCacheIdentity(messageId)}.${cleanExtension(extension, 'bin')}`;
}

export function parseChatMediaCacheFileName(name: string): ParsedChatMediaCacheFile | null {
  const match = name.match(/^(\d+)-(\d+)-([a-z0-9]+)\.([a-z0-9]+)$/i);
  if (!match) return null;
  return {
    lastAccessAt: Number(match[1]),
    createdAt: Number(match[2]),
    identity: match[3]!.toLowerCase(),
    extension: match[4]!.toLowerCase(),
  };
}

export function findChatMediaCacheFile<T extends ChatMediaCacheFileLike>(
  files: T[],
  messageId: string,
): T | null {
  const identity = chatMediaCacheIdentity(messageId);
  let best: T | null = null;
  let bestAccess = -1;
  for (const file of files) {
    const parsed = parseChatMediaCacheFileName(file.name);
    if (!parsed || parsed.identity !== identity) continue;
    if (parsed.lastAccessAt > bestAccess) {
      best = file;
      bestAccess = parsed.lastAccessAt;
    }
  }
  return best;
}

export function chatMediaCacheFilesToPrune<T extends ChatMediaCacheFileLike>(
  files: T[],
  limit = CHAT_MEDIA_CACHE_LIMIT,
): T[] {
  const parsed = files
    .map(file => ({ file, meta: parseChatMediaCacheFileName(file.name) }))
    .filter((entry): entry is { file: T; meta: ParsedChatMediaCacheFile } => Boolean(entry.meta))
    .sort((a, b) => b.meta.lastAccessAt - a.meta.lastAccessAt || b.meta.createdAt - a.meta.createdAt);
  const keepIdentities = new Set<string>();
  const prune: T[] = [];
  for (const entry of parsed) {
    if (keepIdentities.has(entry.meta.identity)) {
      prune.push(entry.file);
      continue;
    }
    if (keepIdentities.size >= Math.max(0, limit)) {
      prune.push(entry.file);
      continue;
    }
    keepIdentities.add(entry.meta.identity);
  }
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
