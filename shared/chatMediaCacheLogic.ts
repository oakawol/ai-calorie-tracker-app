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
  return matchCacheRole(role, current, oldOriginal, oldPreview);
}

function matchCacheRole(
  role: ChatMediaCacheRole, current: string, oldOriginal: string, oldPreview: string | null,
): (parsed: ParsedChatMediaCacheFile) => boolean {
  return parsed => (
    ((parsed.identity === current || parsed.identity === oldOriginal)
      && (parsed.role === role || (parsed.role === null && role === 'original')))
    || (oldPreview !== null && parsed.role === null && parsed.identity === oldPreview)
  );
}

// A directory lookup needs both the identity buckets and the role matcher.
// Share the expensive wider hash rather than calculating it twice.
export function chatMediaCacheLookup(messageId: string): {
  identities: string[];
  matches: (parsed: ParsedChatMediaCacheFile) => boolean;
} {
  const role = chatMediaCacheRole(messageId);
  const base = chatMediaCacheBaseMessageId(messageId);
  const current = chatMediaCacheIdentity(messageId);
  const oldOriginal = legacyChatMediaCacheIdentity(base);
  const oldPreview = legacyChatMediaCacheIdentity(`${base}${CHAT_MEDIA_PREVIEW_SUFFIX}`);
  return {
    identities: [...new Set([current, oldOriginal, oldPreview])],
    matches: matchCacheRole(role, current, oldOriginal, role === 'preview' ? oldPreview : null),
  };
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
  return chatMediaCacheParsedFilesToPrune(parsed, limit);
}

// A native cache maintenance pass already read the filename and its
// effective in-memory access stamp. Reuse that metadata rather than
// rebuilding artificial names or repeatedly scanning a group's entries
// from the sort comparator.
export function chatMediaCacheParsedFilesToPrune<T>(
  parsed: readonly { file: T; meta: ParsedChatMediaCacheFile }[],
  limit = CHAT_MEDIA_CACHE_LIMIT,
): T[] {
  type Group = { entries: { file: T; meta: ParsedChatMediaCacheFile }[]; newest: number; created: number };
  const groups = new Map<string, Group>();
  for (const entry of parsed) {
    const groupKey = chatMediaCacheIdentityGroup(entry.meta.identity);
    const group = groups.get(groupKey);
    if (group) {
      group.entries.push(entry);
      group.newest = Math.max(group.newest, entry.meta.lastAccessAt);
      group.created = Math.max(group.created, entry.meta.createdAt);
    } else {
      groups.set(groupKey, { entries: [entry], newest: entry.meta.lastAccessAt, created: entry.meta.createdAt });
    }
  }
  // Common case: one thumbnail per message and the folder is still within
  // budget. Nothing can be removed, so don't sort or allocate per-role sets.
  if (groups.size === parsed.length && groups.size <= limit) return [];
  const ranked = [...groups.values()].sort((a, b) => b.newest - a.newest || b.created - a.created);
  const prune: T[] = [];
  ranked.forEach(({ entries }, index) => {
    if (index >= Math.max(0, limit)) {
      entries.forEach(entry => prune.push(entry.file));
      return;
    }
    const seenRoles = new Set<string>();
    entries.sort((a, b) => b.meta.lastAccessAt - a.meta.lastAccessAt
      || b.meta.createdAt - a.meta.createdAt).forEach(entry => {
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
  // Strict 3-tier total order matching compareMessageOrder. Snapshot
  // each candidate's ordering fields once, rather than rereading them
  // throughout three sorts on a large retained conversation.
  type Ranked = { message: T; rank: 0 | 1 | 2; seq: number; time?: number };
  const timeOf = (entry: Ranked) => {
    if (entry.time === undefined) {
      const value = entry.message.createdAt;
      entry.time = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    }
    return entry.time;
  };
  const newestFirst = (a: Ranked, b: Ranked) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.rank === 0 && a.seq !== b.seq) return a.seq > b.seq ? -1 : 1;
    const aTime = timeOf(a);
    const bTime = timeOf(b);
    return aTime === bTime ? 0 : aTime > bTime ? -1 : 1;
  };
  // Warming normally asks for ten of each kind. Keep only those ten in
  // each sorted bucket, inserting after equal keys to preserve the old
  // stable tie order. Fall back to a normal sort for unusually large caps.
  const photos: Ranked[] = [];
  const videos: Ranked[] = [];
  const bounded = cap <= 32;
  const add = (bucket: Ranked[], entry: Ranked) => {
    if (!bounded) { bucket.push(entry); return; }
    if (bucket.length === cap && newestFirst(entry, bucket[cap - 1]!) >= 0) return;
    let start = 0;
    let end = bucket.length;
    while (start < end) {
      const middle = (start + end) >>> 1;
      if (newestFirst(entry, bucket[middle]!) < 0) end = middle;
      else start = middle + 1;
    }
    bucket.splice(start, 0, entry);
    if (bucket.length > cap) bucket.pop();
  };
  if (cap === 0) return [];
  for (const message of available.values()) {
    const seq = message.seq;
    const hasSeq = typeof seq === 'number' && Number.isFinite(seq);
    add(message.kind === 'image' ? photos : videos, {
      message,
      rank: message.queued ? 2 : hasSeq ? 0 : 1,
      seq: hasSeq ? seq : 0,
    });
  }
  if (!bounded) {
    photos.sort(newestFirst);
    videos.sort(newestFirst);
  }
  return [...photos.slice(0, cap), ...videos.slice(0, cap)].sort(newestFirst).map(entry => entry.message);
}

export function chatMediaCacheSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
