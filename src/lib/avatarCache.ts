import { Directory, File, Paths } from 'expo-file-system';
import { bytesToBase64 } from '../../shared/base64';
import { Platform } from 'react-native';
import {
  AVATAR_CACHE_EXTENSIONS,
  avatarCacheAccountFolder,
  avatarCacheExtensionForMime,
  avatarCacheFileName,
  avatarCacheIdentity,
  avatarCacheMemoryKey,
  newestAvatarCacheFile,
  type AvatarCacheKind,
} from '../../shared/avatarCacheLogic';

// Persistent private avatar cache.
// Group icons and profile photos download once, live in the app document
// folder under the signed in account, and render from the first frame on
// every later open. Offline and app restart keep showing the stored file.
// A changed icon downloads in the background and swaps in only when ready.

export type { AvatarCacheKind };

export interface AvatarDownload {
  bytes: Uint8Array;
  mimeType?: string | null;
}

const MEMORY_LIMIT = 150;
let activeAccountId: string | null = null;
const memory = new Map<string, string>();
const fallbackMemory = new Map<string, string | null>();
const pending = new Map<string, Promise<string>>();
const accountGeneration = new Map<string, number>();

function setBounded<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MEMORY_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}
/**
 * One directory listing per account, reused by every avatar lookup.
 * Chat lists render many avatars. Listing the folder for each one blocked
 * the render thread. Writes and clears invalidate the index.
 */
const directoryIndex = new Map<string, File[]>();
const DIRECTORY_INDEX_ACCOUNT_LIMIT = 4;

export function setActiveAvatarCacheAccount(accountId: string | null): void {
  activeAccountId = accountId || null;
}

export function activeAvatarCacheAccount(): string | null {
  return activeAccountId;
}

function accountDirectory(accountId: string): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    return new Directory(Paths.document, 'avatar-cache', avatarCacheAccountFolder(accountId));
  } catch {
    return null;
  }
}

function ensureDirectory(directory: Directory): void {
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
}

function indexedFiles(accountId: string): File[] {
  const cached = directoryIndex.get(accountId);
  if (cached) {
    directoryIndex.delete(accountId);
    directoryIndex.set(accountId, cached);
    return cached;
  }
  const directory = accountDirectory(accountId);
  let files: File[] = [];
  try {
    if (directory?.exists) {
      files = directory.list().filter((item): item is File => item instanceof File && (item.size ?? 0) > 0);
    }
  } catch {
    files = [];
  }
  directoryIndex.set(accountId, files);
  while (directoryIndex.size > DIRECTORY_INDEX_ACCOUNT_LIMIT) {
    const oldest = directoryIndex.keys().next().value;
    if (oldest === undefined) break;
    directoryIndex.delete(oldest);
  }
  return files;
}

function exactFile(accountId: string, kind: AvatarCacheKind, id: string, version: number): File | null {
  const files = indexedFiles(accountId);
  for (const extension of AVATAR_CACHE_EXTENSIONS) {
    const name = avatarCacheFileName(kind, id, version, extension);
    const file = files.find(item => item.name === name);
    if (file) return file;
  }
  return null;
}

function newestStoredFile(accountId: string, kind: AvatarCacheKind, id: string): File | null {
  return newestAvatarCacheFile(indexedFiles(accountId), kind, id);
}

function storedVersion(file: File, kind: AvatarCacheKind, id: string): number {
  return Number.parseInt(file.name.slice(avatarCacheIdentity(kind, id).length + 1).split('.')[0] || '', 10);
}

// Historical message references must not fetch/replace a newer profile
// photo already available for this same identity.
function currentStoredFile(accountId: string, kind: AvatarCacheKind, id: string, version: number): File | null {
  const newest = newestStoredFile(accountId, kind, id);
  return newest && storedVersion(newest, kind, id) >= version ? newest : null;
}

function forgetIdentity(accountId: string, kind: AvatarCacheKind, id: string): void {
  const prefix = `${accountId}|${kind}|${id}|`;
  for (const key of memory.keys()) if (key.startsWith(prefix)) memory.delete(key);
  for (const key of fallbackMemory.keys()) if (key.startsWith(prefix)) fallbackMemory.delete(key);
}

// Synchronous first frame lookup. Returns the exact version when stored,
// otherwise the newest older version so a changed icon never flashes blank.
export function cachedAvatarUriSync(
  kind: AvatarCacheKind,
  id: string | null | undefined,
  version: number | null | undefined,
  accountId: string | null | undefined = activeAccountId,
): string | null {
  if (!accountId || !id || !version) return null;
  const key = avatarCacheMemoryKey(accountId, kind, id, version);
  const remembered = memory.get(key);
  if (remembered) { setBounded(memory, key, remembered); return remembered; }
  if (fallbackMemory.has(key)) {
    const fallback = fallbackMemory.get(key) ?? null;
    setBounded(fallbackMemory, key, fallback);
    return fallback;
  }
  const file = currentStoredFile(accountId, kind, id, version) ?? exactFile(accountId, kind, id, version) ?? newestStoredFile(accountId, kind, id);
  if (!file) {
    setBounded(fallbackMemory, key, null);
    return null;
  }
  if (file.name === avatarCacheFileName(kind, id, version, file.name.split('.').pop() || 'jpg')) {
    setBounded(memory, key, file.uri);
  } else {
    setBounded(fallbackMemory, key, file.uri);
  }
  return file.uri;
}

export function hasExactCachedAvatar(
  kind: AvatarCacheKind,
  id: string | null | undefined,
  version: number | null | undefined,
  accountId: string | null | undefined = activeAccountId,
): boolean {
  if (!accountId || !id || !version) return false;
  if (memory.has(avatarCacheMemoryKey(accountId, kind, id, version))) return true;
  return Boolean(currentStoredFile(accountId, kind, id, version) ?? exactFile(accountId, kind, id, version));
}

function pruneOlderVersions(directory: Directory, kind: AvatarCacheKind, id: string, keepName: string, version: number): void {
  try {
    const prefix = `${avatarCacheIdentity(kind, id)}-`;
    for (const item of directory.list()) {
      if (item instanceof File && item.name.startsWith(prefix) && item.name !== keepName && storedVersion(item, kind, id) <= version) {
        try { item.delete(); } catch { /* a stale copy is harmless */ }
      }
    }
  } catch {
    // Pruning is best effort. The newest file already won.
  }
}

// Download once and store on the phone. Repeat calls for the same version
// share one download and later opens read the file with no network at all.
export async function loadCachedAvatarUri(
  kind: AvatarCacheKind,
  id: string,
  version: number,
  download: () => Promise<AvatarDownload>,
  accountId: string | null | undefined = activeAccountId,
): Promise<string> {
  if (!accountId) throw new Error('Sign in again.');
  const key = avatarCacheMemoryKey(accountId, kind, id, version);
  const remembered = memory.get(key);
  if (remembered) { setBounded(memory, key, remembered); return remembered; }
  const stored = currentStoredFile(accountId, kind, id, version) ?? exactFile(accountId, kind, id, version);
  if (stored) {
    setBounded(memory, key, stored.uri);
    fallbackMemory.delete(key);
    return stored.uri;
  }
  const running = pending.get(key);
  if (running) return running;
  const generation = accountGeneration.get(accountId) ?? 0;
  const job = (async () => {
    const { bytes, mimeType } = await download();
    if ((accountGeneration.get(accountId) ?? 0) !== generation) throw new Error('Account changed.');
    // A newer download may have completed while this older request waited.
    const current = currentStoredFile(accountId, kind, id, version);
    if (current) return current.uri;
    if (!bytes.length) throw new Error('This photo is not available.');
    const directory = accountDirectory(accountId);
    if (!directory) {
      // Web has no private document folder. Keep the bytes in memory only.
      const uri = `data:${mimeType || 'image/jpeg'};base64,${bytesToBase64(bytes)}`;
      setBounded(memory, key, uri);
      fallbackMemory.delete(key);
      return uri;
    }
    ensureDirectory(directory);
    const fileName = avatarCacheFileName(kind, id, version, avatarCacheExtensionForMime(mimeType));
    const file = new File(directory, fileName);
    const temp = new File(directory, `.tmp-${fileName}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    try {
      temp.create();
      temp.write(bytes);
      if ((temp.size ?? 0) !== bytes.length) {
        throw new Error('This photo could not be saved on this phone.');
      }
      if (file.exists) file.delete();
      temp.rename(fileName);
    } catch (error) {
      try { if (temp.exists) temp.delete(); } catch { /* cleanup only */ }
      throw error;
    }
    forgetIdentity(accountId, kind, id);
    setBounded(memory, key, file.uri);
    pruneOlderVersions(directory, kind, id, fileName, version);
    directoryIndex.delete(accountId);
    return file.uri;
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    if (pending.get(key) === job) pending.delete(key);
  }
}

// Logout, account switch and account deletion remove that account folder.
export function clearAvatarCache(accountId: string | null | undefined): void {
  if (!accountId) return;
  accountGeneration.set(accountId, (accountGeneration.get(accountId) ?? 0) + 1);
  for (const key of [...memory.keys()]) {
    if (key.startsWith(`${accountId}|`)) memory.delete(key);
  }
  for (const key of [...fallbackMemory.keys()]) {
    if (key.startsWith(`${accountId}|`)) fallbackMemory.delete(key);
  }
  for (const key of [...pending.keys()]) {
    if (key.startsWith(`${accountId}|`)) pending.delete(key);
  }
  directoryIndex.delete(accountId);
  const directory = accountDirectory(accountId);
  try {
    if (directory?.exists) directory.delete();
  } catch {
    // Best effort. The folder is private to this app either way.
  }
  if (activeAccountId === accountId) activeAccountId = null;
}
