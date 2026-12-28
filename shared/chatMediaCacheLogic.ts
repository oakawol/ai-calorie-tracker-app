// Pure helpers for the private phone chat media cache.
// Every chat keeps its last ten photos and last ten videos on the phone.
// Opening an older item downloads it once and makes it recently used.

export type ChatMediaCacheKind = 'photo' | 'video';

export const CHAT_MEDIA_CACHE_LIMIT = 10;

export interface ChatMediaCacheCandidate {
  id: string;
  kind: string;
  createdAt: number;
  seq?: number;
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

// The old identity was one 32 bit hash. Two photos in one
// room could share it and serve each other from cache.
// The new identity is a 64 bit hash plus the last plain
// characters of the message id itself. Old files still
// match through the legacy forms below and rename to the
// new identity on their next touch or rewrite.
function hashText64(value: string): string {
  let hash = 14695981039346656037n;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return hash.toString(36).padStart(13, '0');
}

function chatMediaCacheIdSuffix(messageId: string): string {
  const plain = chatMediaCacheBaseMessageId(messageId)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return plain.slice(-8) || 'media';
}

export function chatMediaCacheIdentity(messageId: string): string {
  const base = chatMediaCacheBaseMessageId(messageId);
  // The padded legacy hash leads so prune can group a
  // legacy half with its renamed sibling half below.
  const legacyLead = hashText(base).padStart(7, '0');
  return `${legacyLead}${hashText64(base)}${chatMediaCacheIdSuffix(messageId)}`;
}

// One prune group per photo across identity generations.
// A legacy identity is the short hash alone. A new
// identity leads with that same hash padded to seven
// characters so both forms land in one group and prune
// never splits a pair only because one half renamed.
export function chatMediaCacheIdentityGroup(identity: string): string {
  if (identity.length <= 7) return identity;
  return identity.slice(0, 7).replace(/^0+(?=.)/, '');
}

function legacyChatMediaCacheIdentity(messageId: string): string {
  return hashText(messageId);
}

// Every identity form one message may already sit under
// on the phone. Prune memory checks use the whole set so
// a legacy file that survived prune is never marked gone
// only because its name predates the wider identity.
export function chatMediaCacheIdentities(messageId: string): string[] {
  const base = chatMediaCacheBaseMessageId(messageId);
  return [...new Set([
    chatMediaCacheIdentity(messageId),
    legacyChatMediaCacheIdentity(base),
    legacyChatMediaCacheIdentity(`${base}${CHAT_MEDIA_PREVIEW_SUFFIX}`),
  ])];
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
// A directory scan tests many filenames against the same message. Build the
// current and legacy identities once, without sharing them across sessions.
export function chatMediaCacheRoleMatcher(messageId: string): (parsed: ParsedChatMediaCacheFile) => boolean {
  const role = chatMediaCacheRole(messageId);
  const base = chatMediaCacheBaseMessageId(messageId);
  const current = chatMediaCacheIdentity(messageId);
  const oldOriginal = legacyChatMediaCacheIdentity(base);
  const oldPreview = role === 'preview' ? legacyChatMediaCacheIdentity(messageId) : null;
  return parsed => (
    ((parsed.identity === current || parsed.identity === oldOriginal)
      && (parsed.role === role || (parsed.role === null && role === 'original')))
    || (oldPreview !== null && parsed.role === null && parsed.identity === oldPreview)
  );
}

export function chatMediaCacheFileIsRole(parsed: ParsedChatMediaCacheFile, messageId: string): boolean {
  return chatMediaCacheRoleMatcher(messageId)(parsed);
}

// Either half of the pair, legacy preview included. Message
// removal deletes the whole pair through this, whichever
// id form the caller named.
export function chatMediaCacheFileIsPair(
  parsed: ParsedChatMediaCacheFile,
  messageId: string,
): boolean {
  return chatMediaCacheIdentities(messageId).includes(parsed.identity);
}

export function findChatMediaCacheFile<T extends ChatMediaCacheFileLike>(
  files: T[],
  messageId: string,
): T | null {
  if (!files.length) return null;
  const matches = chatMediaCacheRoleMatcher(messageId);
  let best: T | null = null;
  let bestAccess = -1;
  for (const file of files) {
    const parsed = parseChatMediaCacheFileName(file.name);
    if (!parsed || !matches(parsed)) continue;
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
    const groupKey = chatMediaCacheIdentityGroup(entry.meta.identity);
    const group = groups.get(groupKey) ?? [];
    group.push(entry);
    groups.set(groupKey, group);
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
  // A socket echo and a fetched page can overlap in either order. Deletion
  // wins over any stale copy, and only downloadable copies claim a slot.
  const deleted = new Set<string>();
  const available = new Map<string, T>();
  for (const message of messages) {
    if (message.deleted) {
      deleted.add(message.id);
      available.delete(message.id);
      continue;
    }
    if (deleted.has(message.id) || message.queued || available.has(message.id)) continue;
    if (!chatMediaCacheKind(message.kind)) continue;
    if (message.kind === 'video' && (message.mediaStatus === 'processing' || message.mediaStatus === 'failed')) continue;
    available.set(message.id, message);
  }
  const unique = [...available.values()];
  // Strict 3-tier total order matching compareMessageOrder:
  // rank 0 (!queued && finite seq), rank 1 (!queued && no finite seq), rank 2 (queued).
  // Keep rank order 0, 1, 2 while inverting finite seq/createdAt for newest first.
  const rankOf = (message: T): 0 | 1 | 2 => {
    if (message.queued) return 2;
    return typeof message.seq === 'number' && Number.isFinite(message.seq) ? 0 : 1;
  };
  const finiteTime = (value: number): number => (
    typeof value === 'number' && Number.isFinite(value) ? value : 0
  );
  const newestFirst = (a: T, b: T) => {
    const rankA = rankOf(a);
    const rankB = rankOf(b);
    if (rankA !== rankB) return rankA - rankB;
    if (rankA === 0) {
      const seqA = a.seq as number;
      const seqB = b.seq as number;
      if (seqA !== seqB) return seqA > seqB ? -1 : 1;
    }
    const timeA = finiteTime(a.createdAt);
    const timeB = finiteTime(b.createdAt);
    if (timeA !== timeB) return timeA > timeB ? -1 : 1;
    return 0;
  };
  const photos = unique
    .filter(message => message.kind === 'image')
    .sort(newestFirst)
    .slice(0, cap);
  const videos = unique
    .filter(message => message.kind === 'video')
    .sort(newestFirst)
    .slice(0, cap);
  return [...photos, ...videos].sort(newestFirst);
}

export function chatMediaCacheSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
