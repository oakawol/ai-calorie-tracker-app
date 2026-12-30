import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import {
  parsePrivatePhotoCacheFileName,
  privatePhotoCacheAccountFolder,
  privatePhotoCacheExtensionForMime,
  privatePhotoCacheFileName,
  privatePhotoCacheParsedFilesToPrune,
  type ParsedPrivatePhotoCacheFile,
  privatePhotoCacheIdentity,
  privatePhotoCacheMemoryKey,
} from '../../shared/privatePhotoCacheLogic';

// Persistent private cache for meal and progress photos.
// A photo downloads once, lives in the app document folder under the
// signed in account, and renders from the first frame on every later
// open, offline and after restart included. The newest 200 photos stay
// on the phone. Logout, account switch, account deletion and orphan
// cleanup remove the files again.
//
// Privacy rule: only the active account can read this cache. A stale
// screen still holding the previous account id gets nothing, even if a
// folder delete failed, so the previous account photos never show.

export interface PrivatePhotoDownload {
  bytes: Uint8Array;
  mimeType?: string | null;
}

const MEMORY_LIMIT = 200;
const MISSES_LIMIT = 400;
// A web data uri is the whole photo in memory. Never retain a large one.
const WEB_MEMORY_MAX_CHARS = 1_500_000;
const MEMORY_DATA_LIMIT = 8_000_000;
let memoryDataSize = 0;

let activeAccountId: string | null = null;
// Session identity (not just the account ID) also changes on logout + relogin.
let ownerSnapshot = { account: activeAccountId as string | null, generation: 0 };
const ownerListeners = new Set<() => void>();
export function privatePhotoOwnerSnapshot() { return ownerSnapshot; }
export function subscribePrivatePhotoOwner(listener: () => void): () => void {
  ownerListeners.add(listener);
  return () => { ownerListeners.delete(listener); };
}

const memory = new Map<string, string>();
// Keys whose file was already confirmed on disk this session. Diary
// rows used to stat the file on every render. Now a file is verified
// once when it is listed or written, then served from memory. Prune,
// remove and clear drop the mark with the entry, so a deleted file
// is never served from a stale mark.
const verified = new Map<string, string>();
const misses = new Set<string>();
const pending = new Map<string, Promise<string>>();
const accountGenerations = new Map<string, number>();
const pendingRemovals = new Map<string, { cancelled: boolean }>();

/**
 * One directory listing per account, reused by every photo lookup.
 * Diary lists render many meal photos. Listing the folder for each one
 * blocked the render thread. Writes, prunes and clears refresh it.
 */
type IndexedPhoto = { file: File; storedAt: number };
type PhotoIndex = Map<string, IndexedPhoto>;
const directoryIndex = new Map<string, PhotoIndex>();

function indexFiles(files: File[]): PhotoIndex {
  const index: PhotoIndex = new Map();
  for (const file of files) {
    const parsed = parsePrivatePhotoCacheFileName(file.name);
    if (!parsed) continue;
    const previous = index.get(parsed.identity);
    if (!previous || parsed.storedAt > previous.storedAt) {
      index.set(parsed.identity, { file, storedAt: parsed.storedAt });
    }
  }
  return index;
}

function setMemory(key: string, uri: string): void {
  misses.delete(key);
  forgetMemory(key);
  if (uri.startsWith('data:') && uri.length > WEB_MEMORY_MAX_CHARS) return;
  memory.set(key, uri);
  if (uri.startsWith('data:')) memoryDataSize += uri.length;
  // Callers set memory only from a folder listing or a finished
  // write, so the file is verified at this moment.
  if (uri.startsWith('file://')) verified.set(key, uri);
  while (memory.size > MEMORY_LIMIT || memoryDataSize > MEMORY_DATA_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    forgetMemory(oldest);
  }
}

function forgetMemory(key: string): void {
  const uri = memory.get(key);
  if (uri?.startsWith('data:')) memoryDataSize -= uri.length;
  memory.delete(key);
  verified.delete(key);
}

function addMiss(key: string): void {
  misses.delete(key);
  misses.add(key);
  while (misses.size > MISSES_LIMIT) {
    const oldest = misses.values().next().value;
    if (oldest === undefined) break;
    misses.delete(oldest);
  }
}

export function setActivePrivatePhotoCacheAccount(accountId: string | null): void {
  const next = accountId || null;
  if (activeAccountId === next) return;
  if (activeAccountId) cancelAccountDownloads(activeAccountId);
  activeAccountId = next;
  ownerSnapshot = { account: next, generation: ownerSnapshot.generation + 1 };
  for (const notify of ownerListeners) notify();
}

export function activePrivatePhotoCacheAccount(): string | null {
  return activeAccountId;
}

// The one account allowed to read or write right now. An explicit id
// that is not the active account is refused, never served.
function readableAccount(accountId: string | null | undefined): string | null {
  if (!activeAccountId) return null;
  if (accountId !== undefined && accountId !== null && accountId !== activeAccountId) return null;
  return activeAccountId;
}

function accountDirectory(accountId: string): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    return new Directory(Paths.document, 'private-photo-cache', privatePhotoCacheAccountFolder(accountId));
  } catch {
    return null;
  }
}

function ensureDirectory(directory: Directory): void {
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
}

function tryListRawFiles(directory: Directory | null): File[] | null {
  if (!directory) return Platform.OS === 'web' ? [] : null;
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

function indexedFiles(accountId: string): PhotoIndex | null {
  const cached = directoryIndex.get(accountId);
  if (cached) return cached;
  const files = tryListRawFiles(accountDirectory(accountId));
  if (!files) return null;
  // A transient native listing/stat failure is not a confirmed cache miss.
  // Only memoize a complete, valid listing.
  try {
    const index = indexFiles(files.filter(file => (file.size ?? 0) > 0));
    directoryIndex.set(accountId, index);
    return index;
  } catch {
    return null;
  }
}

function deleteFile(file: File): void {
  try { if (file.exists) file.delete(); } catch { /* Best effort cleanup. */ }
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
  directoryIndex.clear();
  return null;
}

// Synchronous first frame lookup. A stored photo renders in the same
// frame as the diary row, with no placeholder flash and no network.
export function cachedPrivatePhotoUriSync(
  photoId: string | null | undefined,
  accountId?: string | null,
): string | null {
  const account = readableAccount(accountId);
  if (!account || !photoId) return null;
  const key = privatePhotoCacheMemoryKey(account, photoId);
  const remembered = rememberedUri(key);
  if (remembered) return remembered;
  if (misses.has(key)) return null;
  const index = indexedFiles(account);
  if (!index) return null;
  const file = index.get(privatePhotoCacheIdentity(photoId))?.file;
  if (!file) {
    addMiss(key);
    return null;
  }
  setMemory(key, file.uri);
  return file.uri;
}

// Keep the newest 200 photos. Also sweeps partial temp files and empty
// files a crash mid write can leave behind. Returns the survivors and
// refreshes the directory index from the same single listing.
function pruneAccount(accountId: string): PhotoIndex | null {
  const rawFiles = tryListRawFiles(accountDirectory(accountId));
  if (!rawFiles) {
    directoryIndex.delete(accountId);
    return null;
  }
  const prunedIdentities = new Set<string>();
  const files: { file: File; meta: ParsedPrivatePhotoCacheFile }[] = [];
  const leftovers: { file: File; identity?: string }[] = [];
  // Gather a complete snapshot before cleanup. A failed native stat is
  // not proof that the rest of the directory vanished.
  try {
    for (const file of rawFiles) {
      const name = file.name;
      const tmp = name.match(/^\.tmp-[a-f0-9]+-(\d+)-/i);
      if (tmp && Date.now() - Number(tmp[1]) > 60 * 60 * 1000) {
        leftovers.push({ file });
        continue;
      }
      const size = file.size;
      const meta = parsePrivatePhotoCacheFileName(name);
      if (!meta) continue;
      if (size === 0) leftovers.push({ file, identity: meta.identity });
      else if ((size ?? 0) > 0) files.push({ file, meta });
    }
  } catch {
    directoryIndex.delete(accountId);
    return null;
  }
  for (const entry of leftovers) {
    deleteFile(entry.file);
    if (entry.identity) prunedIdentities.add(entry.identity);
  }
  const deleted = new Set(privatePhotoCacheParsedFilesToPrune(files));
  const index: PhotoIndex = new Map();
  for (const entry of files) {
    const { meta } = entry;
    if (deleted.has(entry.file)) {
      deleteFile(entry.file);
      prunedIdentities.add(meta.identity);
    } else {
      index.set(meta.identity, { file: entry.file, storedAt: meta.storedAt });
    }
  }
  if (prunedIdentities.size) {
    const prefix = `${privatePhotoCacheAccountFolder(accountId)}|`;
    for (const key of [...memory.keys()]) {
      if (key.startsWith(prefix) && prunedIdentities.has(key.slice(prefix.length))) {
        const kept = index.get(key.slice(prefix.length));
        if (kept) setMemory(key, kept.file.uri);
        else {
          forgetMemory(key);
          addMiss(key);
        }
      }
    }
  }
  directoryIndex.set(accountId, index);
  return index;
}

function bytesToDataUri(bytes: Uint8Array, mimeType: string | null | undefined): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return `data:${mimeType || 'image/jpeg'};base64,${btoa(binary)}`;
}

// Write downloaded or just uploaded bytes to the account folder. The
// final name appears only after the whole file is on the phone, so a
// row can never open a partly written photo.
function storePhotoBytes(
  accountId: string,
  photoId: string,
  download: PrivatePhotoDownload,
  stillCurrent: () => boolean,
): string {
  const key = privatePhotoCacheMemoryKey(accountId, photoId);
  const directory = accountDirectory(accountId);
  if (!directory) {
    if (Platform.OS !== 'web') throw new Error('This photo could not be saved on this phone. Please try again.');
    // Web has no private document folder. Keep the bytes in memory only.
    const uri = bytesToDataUri(download.bytes, download.mimeType);
    setMemory(key, uri);
    return uri;
  }
  ensureDirectory(directory);
  const identity = privatePhotoCacheIdentity(photoId);
  // Always publish to a fresh sibling before the existing prune pass. Failed
  // publication (including same-tick refreshes) must leave the offline copy intact.
  const prior = tryListRawFiles(directory);
  if (!prior) throw new Error('This photo could not be saved on this phone. Please try again.');
  let stamp = Date.now();
  for (const candidate of prior) {
    const name = candidate.name;
    if (name.startsWith(`.tmp-${identity}-`)) { deleteFile(candidate); continue; }
    const parsed = parsePrivatePhotoCacheFileName(name);
    // The cap is ordered across all photo IDs. If the device clock moved
    // back (or several writes share a tick), the newest real write must not
    // sort behind 200 earlier files and be discarded on its own save.
    if (parsed && (Number.isSafeInteger(parsed.storedAt) || parsed.identity === identity)) {
      stamp = Math.max(stamp, parsed.storedAt + 1);
    }
  }
  if (!Number.isSafeInteger(stamp)) throw new Error('This photo could not be saved on this phone. Please try again.');
  const extension = privatePhotoCacheExtensionForMime(download.mimeType);
  const finalName = privatePhotoCacheFileName(photoId, stamp, extension);
  const tempFile = new File(directory, `.tmp-${identity}-${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`);
  try {
    tempFile.create();
    tempFile.write(download.bytes);
    if ((tempFile.size ?? 0) !== download.bytes.length) {
      throw new Error('This photo could not be saved on this phone. Please try again.');
    }
    // Recheck right before rename. A logout, switch or orphan delete
    // during the write must not resurrect the file at the final name.
    if (!stillCurrent()) throw new Error('Account changed.');
    tempFile.rename(finalName);
  } catch (error) {
    deleteFile(tempFile);
    throw error;
  }
  // Memory is set only after prune confirms the file survived.
  const survivors = pruneAccount(accountId);
  // Maintenance can fail after a completely verified publication. Confirm
  // that exact file instead of rejecting the completed download. An actual
  // eviction (successful maintenance with no matching survivor) still fails.
  const ready = survivors === null
    ? (tempFile.exists && tempFile.size === download.bytes.length ? tempFile : null)
    : survivors.get(identity)?.file;
  if (!ready || !stillCurrent()) throw new Error('This photo could not be saved on this phone. Please try again.');
  const uri = ready.uri;
  setMemory(key, uri);
  return uri;
}

// Download once and store on the phone. Repeat calls for the same photo
// share one download and later opens read the file with no network.
export async function loadCachedPrivatePhotoUri(
  photoId: string,
  download: () => Promise<PrivatePhotoDownload>,
  accountId?: string | null,
): Promise<string> {
  const account = readableAccount(accountId);
  if (!account) throw new Error('Sign in again.');
  const key = privatePhotoCacheMemoryKey(account, photoId);
  const remembered = rememberedUri(key);
  if (remembered) return remembered;
  const stored = indexedFiles(account)?.get(privatePhotoCacheIdentity(photoId))?.file;
  if (stored) {
    setMemory(key, stored.uri);
    return stored.uri;
  }
  const running = pending.get(key);
  if (running) return running;
  const accountGeneration = accountGenerations.get(account) ?? 0;
  const removal = { cancelled: false };
  pendingRemovals.set(key, removal);
  const stillCurrent = () => (accountGenerations.get(account) ?? 0) === accountGeneration
    && !removal.cancelled
    && activeAccountId === account;
  const job = (async () => {
    const result = await download();
    if (!stillCurrent()) throw new Error('Account changed.');
    if (!result.bytes.length) throw new Error('This photo is not available.');
    return storePhotoBytes(account, photoId, result, stillCurrent);
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    if (pending.get(key) === job) pending.delete(key);
    if (pendingRemovals.get(key) === removal) pendingRemovals.delete(key);
  }
}

// Seed the cache with bytes the phone already has, right after upload,
// so a just taken meal or progress photo never downloads back. Best
// effort only: a cache write must never fail the upload itself.
export function seedCachedPrivatePhoto(
  photoId: string,
  download: PrivatePhotoDownload,
  accountId?: string | null,
): string | null {
  const account = readableAccount(accountId);
  if (!account || !photoId || !download.bytes.length) return null;
  try {
    return storePhotoBytes(account, photoId, download, () => activeAccountId === account);
  } catch {
    return null;
  }
}

// Orphan cleanup: the diary no longer references this photo, so its
// phone copy goes too. A download still in flight cannot write it back.
export function removeCachedPrivatePhoto(
  photoId: string,
  accountId?: string | null,
): void {
  const account = readableAccount(accountId);
  if (!account || !photoId) return;
  const key = privatePhotoCacheMemoryKey(account, photoId);
  const removal = pendingRemovals.get(key);
  if (removal) {
    removal.cancelled = true;
    // A restored reference can fetch immediately, not join this cancelled job.
    pending.delete(key);
    pendingRemovals.delete(key);
  }
  forgetMemory(key);
  addMiss(key);
  const identity = privatePhotoCacheIdentity(photoId);
  let removed = false;
  for (const file of listRawFiles(accountDirectory(account))) {
    if (parsePrivatePhotoCacheFileName(file.name)?.identity === identity
      || file.name.startsWith(`.tmp-${identity}-`)) {
      deleteFile(file);
      removed = true;
    }
  }
  if (removed) directoryIndex.delete(account);
}

// Invalidate the request itself before dropping its dedupe entry.
// Returning to the same owner must not join the abandoned request.
function cancelAccountDownloads(accountId: string): void {
  const prefix = `${privatePhotoCacheAccountFolder(accountId)}|`;
  for (const [key, removal] of pendingRemovals) {
    if (key.startsWith(prefix)) {
      removal.cancelled = true;
      pendingRemovals.delete(key);
      pending.delete(key);
    }
  }
}

// Logout, account switch and account deletion remove that account
// folder, its memory entries and any download still in flight.
export function clearPrivatePhotoCache(accountId: string | null | undefined): void {
  if (!accountId) return;
  accountGenerations.set(accountId, (accountGenerations.get(accountId) ?? 0) + 1);
  cancelAccountDownloads(accountId);
  const prefix = `${privatePhotoCacheAccountFolder(accountId)}|`;
  for (const key of [...memory.keys()]) {
    if (key.startsWith(prefix)) forgetMemory(key);
  }
  for (const key of [...misses]) {
    if (key.startsWith(prefix)) misses.delete(key);
  }
  directoryIndex.delete(accountId);
  const directory = accountDirectory(accountId);
  try {
    if (directory?.exists) directory.delete();
  } catch {
    // Best effort. The active account rule still blocks every read.
  }
  if (activeAccountId === accountId) setActivePrivatePhotoCacheAccount(null);
}
