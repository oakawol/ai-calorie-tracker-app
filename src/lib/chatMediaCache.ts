import { Directory, File, Paths } from 'expo-file-system';
import { bytesToBase64 } from '../../shared/base64';
import { Platform } from 'react-native';
import {
  chatMediaCacheAccountFolder,
  chatMediaCacheBaseMessageId,
  chatMediaCacheRoleMatcher,
  chatMediaCacheLookup,
  chatMediaCacheFileName,
  chatMediaCacheParsedFilesToPrune,
  chatMediaCacheIdentities,
  chatMediaCacheIdentity,
  chatMediaCacheIdentityGroup,
  chatMediaCacheRole,
  chatMediaCacheRoomFolder,
  parseChatMediaCacheFileName,
  type ChatMediaCacheKind,
  type ParsedChatMediaCacheFile,
} from '../../shared/chatMediaCacheLogic';
import { clearPhotoBubbleCache } from '../../shared/photoBubbleCache';

// Private phone storage for chat photos and videos.
// Per chat and media kind: up to 30 original groups and 200 thumbnails.
// Saved files render from the first frame and keep working offline.

export type { ChatMediaCacheKind };

export interface ChatMediaDownload {
  bytes?: Uint8Array;
  fileUri?: string;
  byteLength?: number;
  header?: Uint8Array;
  mimeType?: string | null;
  temporary?: boolean;
}

export interface ChatMediaCacheFormat {
  extension: string;
  mimeType?: string | null;
}

export interface ChatMediaCacheStats {
  photos: number;
  videos: number;
  bytes: number;
  chats: number;
}

let activeAccountId: string | null = null;
let mediaSessionGeneration = 0;
const memory = new Map<string, string>();
// Keys whose file was already confirmed on disk this session. Render
// lookups used to stat the file on every row. Now a file is verified
// once when it is listed, touched or written, then served from
// memory. Prune, remove and clear drop the mark with the entry, so
// a deleted file is never served from a stale mark.
const verified = new Map<string, string>();
const lastAccessByKey = new Map<string, number>();
const misses = new Set<string>();
const pending = new Map<string, { promise: Promise<string>; expectedBytes?: number }>();
const accountGenerations = new Map<string, number>();
const roomGenerations = new Map<string, number>();
const pendingRemoval = new Map<string, { cancelled: boolean }>();
const chatMemoryRoomCacheClears = new Set<(roomId: string) => void>();
const MEMORY_MAX = 400;
const MEMORY_DATA_MAX = 8_000_000;
let memoryDataSize = 0;
// Byte length of retained web data URIs only; removed with the bounded URI entry.
const webByteLengths = new Map<string, number>();
const MISSES_MAX = 1000;
const LAST_ACCESS_MAX = 1000;

function setLastAccess(key: string, at: number): void {
  lastAccessByKey.delete(key);
  lastAccessByKey.set(key, at);
  while (lastAccessByKey.size > LAST_ACCESS_MAX) {
    const oldest = lastAccessByKey.keys().next().value;
    if (oldest === undefined) break;
    lastAccessByKey.delete(oldest);
  }
}

// memory/misses were unbounded: every message ever viewed (and, on web,
// whole originals as data URIs) stayed for the life of the process.
function setMemory(key: string, uri: string, webBytes?: number): void {
  forgetMemory(key);
  // A web data URI is the whole file. Never retain a large one.
  if (uri.startsWith('data:') && uri.length > 1_500_000) return;
  memory.set(key, uri);
  if (uri.startsWith('data:')) {
    memoryDataSize += uri.length;
    if (webBytes !== undefined) webByteLengths.set(key, webBytes);
  }
  // Callers set memory only from a folder listing, a touch or a
  // finished write, so the file is verified at this moment.
  if (uri.startsWith('file://')) verified.set(key, uri);
  while (memory.size > MEMORY_MAX || memoryDataSize > MEMORY_DATA_MAX) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    forgetMemory(oldest);
  }
}

function forgetMemory(key: string): void {
  const uri = memory.get(key);
  if (uri?.startsWith('data:')) memoryDataSize -= uri.length;
  memory.delete(key);
  webByteLengths.delete(key);
  verified.delete(key);
}
function addMiss(key: string): void {
  misses.delete(key);
  misses.add(key);
  while (misses.size > MISSES_MAX) {
    const oldest = misses.values().next().value;
    if (oldest === undefined) break;
    misses.delete(oldest);
  }
}

export function setActiveChatMediaCacheAccount(accountId: string | null): void {
  const next = accountId || null;
  if (activeAccountId !== next) {
    burstIndexes.clear();
    parsedLookupNames.clear();
    mediaSessionGeneration += 1;
  }
  activeAccountId = next;
}

// Captured once at a user-initiated transfer. A → B → A is still a new session.
export function captureChatMediaSession(): () => boolean {
  const generation = mediaSessionGeneration;
  return () => generation === mediaSessionGeneration;
}

export function activeChatMediaCacheAccount(): string | null {
  return activeAccountId;
}

function accountDirectory(accountId: string): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    return new Directory(Paths.document, 'chat-media-cache', chatMediaCacheAccountFolder(accountId));
  } catch {
    return null;
  }
}

function mediaDirectory(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  thumb = false,
): Directory | null {
  const account = accountDirectory(accountId);
  if (!account) return null;
  try {
    return new Directory(account, chatMediaCacheRoomFolder(roomId), thumb ? `${kind}-thumb-v4` : kind);
  } catch {
    return null;
  }
}

function ensureDirectory(directory: Directory): void {
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
}

function listFiles(directory: Directory | null): File[] {
  if (!directory) return [];
  try {
    if (!directory.exists) return [];
    return directory.list().filter((item): item is File => item instanceof File && (item.size ?? 0) > 0);
  } catch {
    return [];
  }
}

function memoryKey(accountId: string, roomId: string, kind: ChatMediaCacheKind, messageId: string, thumb: boolean): string {
  return `${accountId}|${roomId}|${kind}|${thumb ? 'thumb' : 'media'}|${messageId}`;
}

// Chat rows ask synchronously for different thumbnails from the same folder.
// Share filename metadata only for this JS turn. Never retain media bytes or a
// persistent filesystem snapshot. Bound both directories and entries on a burst.
type LookupEntry = { file: File; parsed: ParsedChatMediaCacheFile; order: number };
const burstIndexes = new Map<string, Map<string, LookupEntry[]>>();
let burstClearScheduled = false;

// Native code can replace a file between turns, so paths, sizes and the
// winner among duplicate versions must always come from a fresh listing.
// Only the interpretation of an immutable filename can safely be reused.
const parsedLookupNames = new Map<string, ParsedChatMediaCacheFile>();
function lookupFileName(name: string): ParsedChatMediaCacheFile | null {
  const hit = parsedLookupNames.get(name);
  if (hit) return hit;
  const parsed = parseChatMediaCacheFileName(name);
  if (parsed) {
    if (parsedLookupNames.size >= 400) {
      const oldest = parsedLookupNames.keys().next().value;
      if (oldest !== undefined) parsedLookupNames.delete(oldest);
    }
    parsedLookupNames.set(name, parsed);
  }
  return parsed;
}

function storedFile(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  messageId: string,
  thumb = false,
): { file: File; size: number } | null | undefined {
  if (Platform.OS === 'web') return null;
  const key = JSON.stringify([accountId, roomId, kind, thumb]);
  const { identities, matches } = chatMediaCacheLookup(messageId);
  let index = burstIndexes.get(key);
  if (!index) {
    const files = tryListRawFiles(mediaDirectory(accountId, roomId, kind, thumb));
    if (!files) return undefined; // Native I/O failed: not a confirmed miss.
    index = new Map();
    try {
      for (const [order, file] of files.entries()) {
        const parsed = lookupFileName(file.name);
        if (!parsed || (files.length > 256 && !identities.includes(parsed.identity))) continue;
        const entry = { file, parsed, order };
        const group = index.get(parsed.identity);
        if (group) group.push(entry);
        else index.set(parsed.identity, [entry]);
      }
    } catch { return undefined; }
    if (files.length <= 256 && burstIndexes.size < 4) {
      burstIndexes.set(key, index);
      if (!burstClearScheduled) {
        burstClearScheduled = true;
        queueMicrotask(() => { burstIndexes.clear(); burstClearScheduled = false; });
      }
    }
  }
  let best: LookupEntry | null = null;
  let bestSize = 0;
  let failedStat = false;
  for (const identity of identities) {
    for (const entry of index.get(identity) ?? []) {
      if (!matches(entry.parsed)) continue;
      if (best && (entry.parsed.lastAccessAt < best.parsed.lastAccessAt
        || (entry.parsed.lastAccessAt === best.parsed.lastAccessAt && entry.order >= best.order))) continue;
      let size: number;
      try {
        size = entry.file.size;
        if (!Number.isSafeInteger(size) || size < 0) { failedStat = true; continue; }
        if (size === 0) continue;
      } catch { failedStat = true; continue; }
      best = entry;
      bestSize = size;
    }
  }
  return best ? { file: best.file, size: bestSize } : (failedStat ? undefined : null);
}

function tryListRawFiles(directory: Directory | null): File[] | null {
  if (!directory) return null;
  try {
    if (!directory.exists) return [];
    return directory.list().filter((item): item is File => item instanceof File);
  } catch {
    return null;
  }
}

function listRawFiles(directory: Directory | null): File[] {
  return tryListRawFiles(directory) ?? [];
}

function deleteFile(file: File): boolean {
  try { if (file.exists) file.delete(); return true; } catch { return false; }
}

function rememberedUri(key: string): string | null {
  const remembered = memory.get(key);
  if (!remembered) return null;
  if (!remembered.startsWith('file://')) return remembered;
  if (verified.get(key) === remembered) return remembered;
  try {
    const file = new File(remembered);
    if (file.exists && (file.size ?? 0) > 0) {
      verified.set(key, remembered);
      return remembered;
    }
  } catch {
    // A stale remembered path falls through to a fresh folder check.
  }
  forgetMemory(key);
  return null;
}

function readFileHeader(file: File): Uint8Array {
  const handle = file.open();
  try {
    return handle.readBytes(64);
  } finally {
    handle.close();
  }
}

function deleteIdentityFiles(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  messageId: string,
  thumb: boolean,
  keepUri?: string,
): void {
  burstIndexes.clear();
  const matches = chatMediaCacheRoleMatcher(messageId);
  // One role only: replacing the preview must never delete
  // the original half of the pair beside it, and the
  // other way round.
  for (const file of listRawFiles(mediaDirectory(accountId, roomId, kind, thumb))) {
    // A sibling may disappear or become unreadable after enumeration.
    // Superseded-sibling cleanup must never reject a fully published file.
    try {
      const parsed = lookupFileName(file.name);
      if (parsed && matches(parsed) && file.uri !== keepUri) deleteFile(file);
    } catch { /* Retry unreadable siblings on a later maintenance pass. */ }
  }
}

function repairExistingFile(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  messageId: string,
  thumb: boolean,
  file: File,
  repairFormat?: (header: Uint8Array) => ChatMediaCacheFormat | null,
): File {
  if (!repairFormat) return file;
  const parsed = parseChatMediaCacheFileName(file.name);
  if (!parsed) return file;
  try {
    const format = repairFormat(readFileHeader(file));
    const extension = String(format?.extension || '').trim().toLowerCase().replace(/^\./, '');
    if (!extension || extension === parsed.extension) return file;
    deleteIdentityFiles(accountId, roomId, kind, messageId, thumb, file.uri);
    file.rename(chatMediaCacheFileName(messageId, parsed.createdAt, parsed.lastAccessAt, extension));
    // rename moves this File object to the new name, so relisting the
    // folder to find it again only repeated the same directory scan.
    return file;
  } catch {
    return file;
  }
}

type PruneFile = { file: File; parsed: ParsedChatMediaCacheFile | null; uri: string };

function pruneDirectory(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  thumb = false,
): PruneFile[] | null {
  const directory = mediaDirectory(accountId, roomId, kind, thumb);
  burstIndexes.clear();
  // A failed/incomplete listing is not proof that every cached file vanished.
  // Read all native metadata before deleting ready files, and skip maintenance
  // rather than invalidating cache entries using a partial snapshot.
  const rawFiles = tryListRawFiles(directory);
  if (!rawFiles?.length) return null;
  const deleted = new Set<PruneFile>();
  const files: PruneFile[] = [];
  const leftovers: File[] = [];
  try {
    for (const file of rawFiles) {
      const name = file.name;
      const tmp = name.match(/^\.tmp-[a-z0-9]+(?:-(?:original|preview))?-(\d+)-/i);
      if (tmp && Date.now() - Number(tmp[1]) > 60 * 60 * 1000) { leftovers.push(file); continue; }
      const size = file.size;
      if (!Number.isSafeInteger(size) || size < 0) return null;
      const parsed = lookupFileName(name);
      if (size === 0 && parsed) leftovers.push(file);
      else if (size > 0) files.push({ file, parsed, uri: file.uri });
    }
  } catch { return null; }
  for (const file of leftovers) deleteFile(file);

  // Consult in-memory access times for LRU ranking without renaming files
  // underneath mounted image views or the open viewer. Reuse the identity
  // metadata in the ranking and memory reconciliation passes below.
  const prefix = `${accountId}|${roomId}|${kind}|`;
  const activePrefix = `${prefix}${thumb ? 'thumb' : 'media'}|`;
  const accessByRole = new Map<string, number>();
  const identitiesByKey = new Map<string, string[]>();
  const identitiesForKey = (key: string) => {
    let ids = identitiesByKey.get(key);
    if (!ids) {
      ids = chatMediaCacheIdentities(key.slice(key.lastIndexOf('|') + 1));
      identitiesByKey.set(key, ids);
    }
    return ids;
  };
  for (const [k, at] of lastAccessByKey) {
    if (!k.startsWith(activePrefix)) continue;
    const msgId = k.slice(activePrefix.length);
    const role = chatMediaCacheRole(msgId);
    for (const id of identitiesForKey(k)) {
      const rk = `${chatMediaCacheIdentityGroup(id)}:${role}`;
      const prev = accessByRole.get(rk) ?? 0;
      if (at > prev) accessByRole.set(rk, at);
    }
  }
  const candidates: { file: PruneFile; meta: ParsedChatMediaCacheFile }[] = [];
  for (const entry of files) {
    const parsed = entry.parsed;
    if (!parsed) continue;
    const group = chatMediaCacheIdentityGroup(parsed.identity);
    const memAccess = Math.max(
      accessByRole.get(`${group}:${parsed.role ?? 'original'}`) ?? 0,
      parsed.role === null ? (accessByRole.get(`${group}:preview`) ?? 0) : 0,
    );
    const effectiveAccess = Math.max(parsed.lastAccessAt, memAccess);
    candidates.push({ file: entry, meta: effectiveAccess === parsed.lastAccessAt ? parsed : { ...parsed, lastAccessAt: Math.floor(effectiveAccess) } });
  }
  // Original/preview pairs keep thirty groups, thumbnails keep two hundred.
  // Keep their whole pair together and drop only superseded roles within it.
  const limit = thumb ? 200 : 30;
  const prunedGroups = new Set<string>();
  for (const entry of chatMediaCacheParsedFilesToPrune(candidates, limit)) {
    if (!deleteFile(entry.file)) continue;
    deleted.add(entry);
    const identity = entry.parsed?.identity;
    if (!thumb && identity) prunedGroups.add(chatMediaCacheIdentityGroup(identity));
  }
  const survivors = files.filter(entry => !deleted.has(entry));
  const remainingIdentities = new Set<string>();
  const remainingUris = new Set<string>();
  for (const entry of survivors) {
    remainingUris.add(entry.uri);
    const identity = entry.parsed?.identity;
    if (!identity) continue;
    remainingIdentities.add(identity);
    // Removing an old duplicate role is not eviction of the photo. Its
    // independent thumbnail still belongs to the surviving original/preview.
    prunedGroups.delete(chatMediaCacheIdentityGroup(identity));
  }
  if (prunedGroups.size) {
    for (const candidate of listFiles(mediaDirectory(accountId, roomId, kind, true))) {
      const identity = lookupFileName(candidate.name)?.identity;
      if (identity && prunedGroups.has(chatMediaCacheIdentityGroup(identity))) deleteFile(candidate);
    }
  }
  for (const key of memory.keys()) {
    if (!key.startsWith(prefix)) continue;
    const otherBucket = !key.startsWith(activePrefix);
    if (otherBucket && !prunedGroups.size) continue;
    const identities = identitiesForKey(key);
    if (otherBucket) {
      // Pruning originals also deleted their thumbnails above. Drop
      // those marks too, or verify once would serve a deleted thumb.
      if (prunedGroups.size && identities.some(identity => prunedGroups.has(chatMediaCacheIdentityGroup(identity)))) {
        forgetMemory(key);
        lastAccessByKey.delete(key);
        // Thumbnail cleanup is best effort: let the next read verify it.
        misses.delete(key);
      }
      continue;
    }
    if (!identities.some(identity => remainingIdentities.has(identity))) {
      forgetMemory(key);
      lastAccessByKey.delete(key);
      addMiss(key);
    } else {
      const uri = memory.get(key);
      if (uri?.startsWith('file://') && !remainingUris.has(uri)) {
        // A sibling survived, but the cached path itself was a pruned duplicate.
        forgetMemory(key);
        misses.delete(key);
      }
    }
  }
  for (const key of lastAccessByKey.keys()) {
    if (!key.startsWith(prefix)) continue;
    const otherBucket = !key.startsWith(activePrefix);
    if (otherBucket && !prunedGroups.size) continue;
    const identities = identitiesForKey(key);
    if (otherBucket) {
      if (prunedGroups.size && identities.some(identity => prunedGroups.has(chatMediaCacheIdentityGroup(identity)))) {
        lastAccessByKey.delete(key);
      }
      continue;
    }
    if (!identities.some(identity => remainingIdentities.has(identity))) lastAccessByKey.delete(key);
  }
  return survivors;
}

function touchFile(
  accountId: string,
  roomId: string,
  kind: ChatMediaCacheKind,
  messageId: string,
  file: File,
  thumb = false,
): File | null {
  // Never rename on touch. The file name carries the access stamp
  // and mounted bubbles plus the open viewer keep the old path in
  // state. Renaming under them made photos blank and change while
  // scrolling. Track access time in memory so prime cooldown and
  // LRU pruning still work without moving files.
  const key = memoryKey(accountId, roomId, kind, messageId, thumb);
  setLastAccess(key, Date.now());
  setMemory(key, file.uri);
  return file;
}

export function cachedChatMediaUriSync(
  roomId: string,
  messageId: string,
  kind: ChatMediaCacheKind,
  accountId: string | null | undefined = activeAccountId,
): string | null {
  if (!accountId || !roomId || !messageId) return null;
  const key = memoryKey(accountId, roomId, kind, messageId, false);
  const remembered = rememberedUri(key);
  if (remembered) return remembered;
  if (misses.has(key)) return null;
  const hit = storedFile(accountId, roomId, kind, messageId);
  if (!hit) {
    if (hit === null) addMiss(key);
    return null;
  }
  setMemory(key, hit.file.uri);
  return hit.file.uri;
}

export function cachedChatMediaThumbUriSync(
  roomId: string,
  messageId: string,
  kind: ChatMediaCacheKind,
  accountId: string | null | undefined = activeAccountId,
): string | null {
  if (!accountId || !roomId || !messageId) return null;
  const key = memoryKey(accountId, roomId, kind, messageId, true);
  const remembered = rememberedUri(key);
  if (remembered) return remembered;
  if (misses.has(key)) return null;
  const hit = storedFile(accountId, roomId, kind, messageId, true);
  if (!hit) {
    if (hit === null) addMiss(key);
    return null;
  }
  setMemory(key, hit.file.uri);
  return hit.file.uri;
}

// The saved access stamp for one cached file. Prime uses it to
// touch an old saved window file before a missing window file
// downloads and prunes it. A fresh stamp needs no touch job.
export function cachedChatMediaLastAccessSync(
  roomId: string,
  messageId: string,
  kind: ChatMediaCacheKind,
  thumb = false,
  accountId: string | null | undefined = activeAccountId,
): number | null {
  if (!accountId || !roomId || !messageId) return null;
  const key = memoryKey(accountId, roomId, kind, messageId, thumb);
  const inMemoryAccess = lastAccessByKey.get(key) ?? 0;
  const remembered = memory.get(key);
  // A data URI is not a path: slash-heavy base64 can have a delimiter per byte.
  if (remembered?.startsWith('data:')) return inMemoryAccess || null;
  const rememberedName = remembered?.slice(remembered.lastIndexOf('/') + 1) || '';
  const rememberedAccess = lookupFileName(rememberedName)?.lastAccessAt;
  if (rememberedAccess) return Math.max(inMemoryAccess, rememberedAccess);
  const hit = storedFile(accountId, roomId, kind, messageId, thumb);
  if (!hit) return inMemoryAccess || null;
  const fileAccess = lookupFileName(hit.file.name)?.lastAccessAt ?? null;
  if (fileAccess === null) return inMemoryAccess || null;
  return Math.max(inMemoryAccess, fileAccess);
}

async function loadCachedFile(options: {
  roomId: string;
  messageId: string;
  kind: ChatMediaCacheKind;
  createdAt: number;
  extension: string;
  expectedBytes?: number;
  thumb?: boolean;
  touch?: boolean;
  refresh?: boolean;
  resolveFormat?: (download: ChatMediaDownload) => ChatMediaCacheFormat | null;
  repairFormat?: (header: Uint8Array) => ChatMediaCacheFormat | null;
  download: () => Promise<ChatMediaDownload>;
  accountId?: string | null;
}): Promise<string> {
  const accountId = options.accountId ?? activeAccountId;
  if (!accountId) throw new Error('Sign in again.');
  const thumb = options.thumb === true;
  const key = memoryKey(accountId, options.roomId, options.kind, options.messageId, thumb);
  // A force refresh does not consume an existing file at all. For regular
  // opens, reuse the positive stat from the canonical, role-aware lookup.
  const hit = options.refresh ? null : storedFile(accountId, options.roomId, options.kind, options.messageId, thumb);
  if (hit && (!options.expectedBytes || options.expectedBytes <= 0 || hit.size === options.expectedBytes)) {
    const existing = hit.file;
    const repaired = repairExistingFile(
      accountId,
      options.roomId,
      options.kind,
      options.messageId,
      thumb,
      existing,
      options.repairFormat,
    );
    const ready = options.touch || thumb
      ? touchFile(accountId, options.roomId, options.kind, options.messageId, repaired, thumb)
      : repaired;
    if (ready) {
      if (!options.touch && !thumb) setMemory(key, ready.uri); // touchFile remembers it already.
      misses.delete(key);
      return ready.uri;
    }
    // The touch was pruned so the download below runs once and
    // lands with a fresh access stamp that survives the prune.
  }
  const running = pending.get(key);
  if (running) {
    // The same file key can be requested again after video metadata is
    // corrected, or first with unknown size and then a trusted byte count.
    // Do not hand the second caller a file validated only for an older size.
    // Let the first complete, then recheck the saved file before downloading.
    const expected = options.expectedBytes && options.expectedBytes > 0 ? options.expectedBytes : 0;
    if (!options.refresh && (expected <= 0 || expected === running.expectedBytes)) return running.promise;
    const accountGeneration = accountGenerations.get(accountId) ?? 0;
    const roomGeneration = roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0;
    const removal = pendingRemoval.get(key);
    return running.promise.catch(() => undefined).then(() => {
      if (removal?.cancelled || (accountGenerations.get(accountId) ?? 0) !== accountGeneration
        || (roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0) !== roomGeneration) {
        throw new Error('Chat media cache was cleared.');
      }
      if (pending.get(key) === running) pending.delete(key);
      return loadCachedFile(options);
    });
  }
  if (!options.refresh && Platform.OS === 'web') {
    // The web cache has no directory to reopen. Reuse a complete, bounded hit;
    // pending refreshes take precedence above and mismatched known sizes refetch.
    const retained = memory.get(key);
    if (retained?.startsWith('data:') && (!options.expectedBytes || options.expectedBytes <= 0
      || webByteLengths.get(key) === options.expectedBytes)) {
      if (options.touch || thumb) setLastAccess(key, Date.now());
      return retained;
    }
  }
  const accountGeneration = accountGenerations.get(accountId) ?? 0;
  const roomGeneration = roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0;
  const removal = { cancelled: false };
  pendingRemoval.set(key, removal);
  const persistDownload = async (download: ChatMediaDownload) => {
    const bytes = download.bytes ?? download.header ?? new Uint8Array();
    const byteLength = download.byteLength ?? download.bytes?.length ?? 0;
    if ((accountGenerations.get(accountId) ?? 0) !== accountGeneration
      || (roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0) !== roomGeneration
      || removal.cancelled) {
      throw new Error('Chat media cache was cleared.');
    }
    if (!byteLength) throw new Error('This media is no longer available.');
    if (options.expectedBytes && options.expectedBytes > 0 && byteLength !== options.expectedBytes) {
      throw new Error('This media could not be saved on this phone. Please try again.');
    }
    const format = options.resolveFormat?.(download) ?? null;
    const extension = String(format?.extension || options.extension).trim().toLowerCase().replace(/^\./, '') || options.extension;
    const mimeType = format?.mimeType || download.mimeType;
    const directory = mediaDirectory(accountId, options.roomId, options.kind, thumb);
    if (!directory) {
      // A transient native directory error is not a web build. In particular,
      // do not read a whole staged movie into JS or claim it persisted to disk.
      if (Platform.OS !== 'web') throw new Error('This media could not be saved on this phone. Please try again.');
      const whole = download.bytes ?? (download.fileUri
        ? new Uint8Array(await new File(download.fileUri).arrayBuffer())
        : null);
      if (!whole || whole.byteLength !== byteLength) throw new Error('Incomplete media download. Please try again.');
      if (removal.cancelled || (accountGenerations.get(accountId) ?? 0) !== accountGeneration
        || (roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0) !== roomGeneration) {
        throw new Error('Chat media cache was cleared.');
      }
      const uri = `data:${mimeType || 'application/octet-stream'};base64,${bytesToBase64(whole)}`;
      setMemory(key, uri, whole.byteLength);
      if ((options.touch || thumb) && memory.has(key)) setLastAccess(key, Date.now());
      misses.delete(key);
      return uri;
    }
    ensureDirectory(directory);
    const identity = chatMediaCacheIdentity(options.messageId);
    const role = chatMediaCacheRole(options.messageId);
    const tempPrefix = `.tmp-${identity}-${role}-`;
    // Thumbnails are least recently used by view time, not message time.
    // With message time an old album photo thumbnail was pruned in the
    // same save that downloaded it, so every viewer visit refetched it.
    const lastAccessAt = options.touch || thumb ? Date.now() : options.createdAt;
    let finalName = chatMediaCacheFileName(options.messageId, options.createdAt, lastAccessAt, extension);
    let collides = false;
    for (const candidate of listRawFiles(directory)) {
      const name = candidate.name;
      if (name.startsWith(tempPrefix)) deleteFile(candidate);
      else if (name === finalName) collides = true;
    }
    if (collides) {
      // A same-stamp refresh must not unlink the good destination first.
      // Publish at a free sibling, or fail without touching the old file.
      const nextStamp = Math.max(lastAccessAt, options.createdAt, Date.now()) + 1;
      if (!Number.isSafeInteger(nextStamp)) throw new Error('This media could not be saved on this phone. Please try again.');
      finalName = chatMediaCacheFileName(options.messageId, options.createdAt, nextStamp, extension);
      if (new File(directory, finalName).exists) throw new Error('This media could not be saved on this phone. Please try again.');
    }
    const tempFile = new File(directory, `${tempPrefix}${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`);
    try {
      if (download.fileUri) {
        new File(download.fileUri).copy(tempFile);
      } else {
        tempFile.create();
        tempFile.write(download.bytes ?? bytes);
      }
      if ((tempFile.size ?? 0) !== byteLength) {
        throw new Error('This media could not be saved on this phone. Please try again.');
      }
      // Recheck generations right before rename. A delete or clear
      // during the write must not resurrect the file at the final name.
      if ((accountGenerations.get(accountId) ?? 0) !== accountGeneration
        || (roomGenerations.get(`${accountId}|${options.roomId}`) ?? 0) !== roomGeneration
        || removal.cancelled) {
        throw new Error('Chat media cache was cleared.');
      }
      // The final name appears only after the whole file is on the phone.
      // A viewer can never open a partly written original from the cache.
      tempFile.rename(finalName);
    } catch (error) {
      deleteFile(tempFile);
      throw error;
    }
    // Publish succeeded. Only now may we retire superseded copies of this
    // same role. A failed rename must leave the viewer's old URI usable.
    deleteIdentityFiles(accountId, options.roomId, options.kind, options.messageId, thumb, tempFile.uri);
    // Memory is set only after prune confirms the file survived.
    // A stale temp uri in memory served a broken image after prune.
    const survivors = pruneDirectory(accountId, options.roomId, options.kind, thumb);
    let readyUri: string | null = null;
    if (survivors === null) {
      // A maintenance stat/list failure must not reject a complete, already
      // committed file. Confirm the exact published file, not a sibling from
      // an incomplete listing. A real eviction still fails normally below.
      if (tempFile.exists && tempFile.size === byteLength) readyUri = tempFile.uri;
    } else {
      const matches = chatMediaCacheRoleMatcher(options.messageId);
      let newest = -1;
      for (const entry of survivors) {
        const parsed = entry.parsed;
        if (parsed && matches(parsed) && parsed.lastAccessAt > newest) {
          newest = parsed.lastAccessAt;
          readyUri = entry.uri;
        }
      }
    }
    if (!readyUri) throw new Error('This media could not be saved on this phone. Please try again.');
    if (options.touch || thumb) setLastAccess(key, lastAccessAt);
    setMemory(key, readyUri);
    misses.delete(key);
    return readyUri;
  };
  const job = (async () => {
    const download = await options.download();
    try {
      return await persistDownload(download);
    } finally {
      // Also release staging files when format detection, directory creation,
      // file construction or a fallback read throws before the final write.
      if (download.temporary && download.fileUri) {
        try { new File(download.fileUri).delete(); } catch { /* temp cleanup only */ }
      }
    }
  })();
  const flight = { promise: job, expectedBytes: options.expectedBytes };
  pending.set(key, flight);
  try {
    return await job;
  } finally {
    if (pending.get(key) === flight) pending.delete(key);
    if (pendingRemoval.get(key) === removal) pendingRemoval.delete(key);
  }
}

export function loadCachedChatMedia(options: {
  roomId: string;
  messageId: string;
  kind: ChatMediaCacheKind;
  createdAt: number;
  extension: string;
  expectedBytes?: number;
  touch?: boolean;
  refresh?: boolean;
  resolveFormat?: (download: ChatMediaDownload) => ChatMediaCacheFormat | null;
  repairFormat?: (header: Uint8Array) => ChatMediaCacheFormat | null;
  download: () => Promise<ChatMediaDownload>;
  accountId?: string | null;
}): Promise<string> {
  return loadCachedFile(options);
}

export function loadCachedChatMediaThumb(options: {
  roomId: string;
  messageId: string;
  kind: ChatMediaCacheKind;
  createdAt: number;
  resolveFormat?: (download: ChatMediaDownload) => ChatMediaCacheFormat | null;
  repairFormat?: (header: Uint8Array) => ChatMediaCacheFormat | null;
  download: () => Promise<ChatMediaDownload>;
  accountId?: string | null;
}): Promise<string> {
  return loadCachedFile({ ...options, extension: 'jpg', thumb: true });
}

// Keep the old job invalidated, but allow a newly mounted bubble to fetch
// right away. Its retry must not join the rejected job that it just evicted.
function cancelPendingFile(key: string): void {
  const removal = pendingRemoval.get(key);
  if (!removal) return;
  removal.cancelled = true;
  pendingRemoval.delete(key);
  pending.delete(key);
}

export function removeCachedChatMedia(
  roomId: string,
  messageId: string,
  kind: ChatMediaCacheKind,
  accountId: string | null | undefined = activeAccountId,
): void {
  if (!accountId) return;
  burstIndexes.clear();
  const baseId = chatMediaCacheBaseMessageId(messageId);
  const pairIds = [baseId, `${baseId}-preview-v4`];
  // Deleting a message while its download is in flight used to let the
  // job write the file back afterwards, resurrecting deleted media.
  for (const id of pairIds) {
    for (const thumb of [false, true]) {
      const key = memoryKey(accountId, roomId, kind, id, thumb);
      cancelPendingFile(key);
      forgetMemory(key);
      lastAccessByKey.delete(key);
      addMiss(key);
    }
  }
  const identities = chatMediaCacheIdentities(messageId);
  // Whole pair goes, original and preview, legacy preview
  // naming included, whichever id form named the message.
  for (const thumb of [false, true]) {
    for (const file of listRawFiles(mediaDirectory(accountId, roomId, kind, thumb))) {
      const parsed = parseChatMediaCacheFileName(file.name);
      if (parsed && identities.includes(parsed.identity)) deleteFile(file);
    }
  }
}

// Only the thumbnail copy goes. A shown thumbnail file that was
// pruned or corrupted must refetch without dropping the saved
// original and preview beside it.
export function removeCachedChatMediaThumb(
  roomId: string,
  messageId: string,
  kind: ChatMediaCacheKind,
  accountId: string | null | undefined = activeAccountId,
): void {
  if (!accountId) return;
  burstIndexes.clear();
  const baseId = chatMediaCacheBaseMessageId(messageId);
  const pairIds = [baseId, `${baseId}-preview-v4`];
  for (const id of pairIds) {
    const key = memoryKey(accountId, roomId, kind, id, true);
    cancelPendingFile(key);
    forgetMemory(key);
    lastAccessByKey.delete(key);
    addMiss(key);
  }
  const identities = chatMediaCacheIdentities(messageId);
  for (const file of listRawFiles(mediaDirectory(accountId, roomId, kind, true))) {
    const parsed = parseChatMediaCacheFileName(file.name);
    if (parsed && identities.includes(parsed.identity)) deleteFile(file);
  }
}

export function clearChatMediaRoomCache(
  roomId: string,
  accountId: string | null | undefined = activeAccountId,
): void {
  if (!roomId) return;
  burstIndexes.clear();
  for (const clear of chatMemoryRoomCacheClears) {
    try { clear(roomId); } catch { /* best effort */ }
  }
  if (!accountId) return;
  roomGenerations.set(`${accountId}|${roomId}`, (roomGenerations.get(`${accountId}|${roomId}`) ?? 0) + 1);
  for (const key of [...memory.keys()]) {
    if (key.startsWith(`${accountId}|${roomId}|`)) forgetMemory(key);
  }
  for (const key of [...lastAccessByKey.keys()]) {
    if (key.startsWith(`${accountId}|${roomId}|`)) lastAccessByKey.delete(key);
  }
  for (const key of [...misses]) {
    if (key.startsWith(`${accountId}|${roomId}|`)) misses.delete(key);
  }
  for (const key of [...pending.keys()]) {
    if (key.startsWith(`${accountId}|${roomId}|`)) pending.delete(key);
  }
  const account = accountDirectory(accountId);
  if (!account) return;
  const room = new Directory(account, chatMediaCacheRoomFolder(roomId));
  try {
    if (room.exists) room.delete();
  } catch {
    // Best effort. The folder stays private to this app either way.
  }
}

// Storage totals are optional Settings UI, not startup or render work. Native
// folder enumeration is synchronous, so split the walk between folders/files.
export async function chatMediaCacheStats(
  accountId: string | null | undefined = activeAccountId,
  isCurrent: () => boolean = () => true,
): Promise<ChatMediaCacheStats | null> {
  const totals: ChatMediaCacheStats = { photos: 0, videos: 0, bytes: 0, chats: 0 };
  if (!accountId || Platform.OS === 'web') return totals;
  const session = captureChatMediaSession();
  const generation = accountGenerations.get(accountId);
  const current = () => activeAccountId === accountId && session()
    && accountGenerations.get(accountId) === generation && isCurrent();
  const yieldTurn = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  await yieldTurn(); // Let the open section paint before crossing into native FS.
  if (!current()) return null;
  let visits = 0;
  let sliceStart = Date.now();
  const shouldYield = () => ++visits >= 32 || Date.now() - sliceStart >= 6;
  const resume = () => { visits = 0; sliceStart = Date.now(); return current(); };
  try {
    const account = accountDirectory(accountId);
    if (!account) return null;
    if (!account.exists) return totals;
    for (const room of account.list()) {
      if (!(room instanceof Directory)) continue;
      let roomHasMedia = false;
      for (const kind of ['photo', 'video'] as const) {
        const readyGroups = new Set<string>();
        for (const thumb of [false, true]) {
          if (shouldYield()) { await yieldTurn(); if (!resume()) return null; }
          const folder = new Directory(room, thumb ? `${kind}-thumb-v4` : kind);
          for (const file of folder.exists ? folder.list() : []) {
            if (shouldYield()) { await yieldTurn(); if (!resume()) return null; }
            if (!(file instanceof File)) continue;
            const size = file.size;
            if (!Number.isSafeInteger(size) || size < 0) return null;
            if (size === 0) continue;
            // Staging files count toward bytes; only ready originals/previews
            // count toward media groups, matching existing storage semantics.
            totals.bytes += size;
            roomHasMedia = true;
            if (!thumb) {
              const parsed = parseChatMediaCacheFileName(file.name);
              if (parsed) readyGroups.add(chatMediaCacheIdentityGroup(parsed.identity));
            }
          }
        }
        if (kind === 'photo') totals.photos += readyGroups.size;
        else totals.videos += readyGroups.size;
      }
      if (roomHasMedia) totals.chats += 1;
    }
    return totals;
  } catch {
    // An unreadable folder is not proof that storage usage is zero.
    return null;
  }
}

// In memory chat image caches that live outside this file: the
// photo bubble size and shown uri cache, and the thumbnail data
// uri fallback cache in roomChat. The thumbnail cache registers
// its clear here so every central clear below drops it too.
// Settings clear, sign out, delete account and account switch
// all route through clearChatMediaCache, so none of them can
// leave the old account photo or thumbnail data uri behind for
// the next account or past a manual clear.
const chatMemoryCacheClears = new Set<() => void>();

export function registerChatMemoryCacheClear(clear: () => void): void {
  chatMemoryCacheClears.add(clear);
}

export function registerChatMemoryRoomCacheClear(clear: (roomId: string) => void): void {
  chatMemoryRoomCacheClears.add(clear);
}

export function clearChatMemoryCaches(): void {
  parsedLookupNames.clear();
  clearPhotoBubbleCache();
  for (const clear of chatMemoryCacheClears) {
    try { clear(); } catch { /* best effort */ }
  }
}

export function clearChatMediaCache(accountId: string | null | undefined = activeAccountId): boolean {
  clearChatMemoryCaches();
  burstIndexes.clear();
  if (!accountId) return true;
  accountGenerations.set(accountId, (accountGenerations.get(accountId) ?? 0) + 1);
  for (const key of [...memory.keys()]) {
    if (key.startsWith(`${accountId}|`)) forgetMemory(key);
  }
  for (const key of [...lastAccessByKey.keys()]) {
    if (key.startsWith(`${accountId}|`)) lastAccessByKey.delete(key);
  }
  for (const key of [...misses]) {
    if (key.startsWith(`${accountId}|`)) misses.delete(key);
  }
  for (const key of [...pending.keys()]) {
    if (key.startsWith(`${accountId}|`)) pending.delete(key);
  }
  const directory = accountDirectory(accountId);
  if (!directory) return Platform.OS === 'web';
  try {
    if (directory.exists) directory.delete();
    return !directory.exists;
  } catch {
    // Cache is account-private, but callers must not claim disk cleanup succeeded.
    return false;
  }
}
