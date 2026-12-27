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
 * the render thread. Successful writes update only their identity; clears invalidate.
 */
type AvatarRecord = { file: File; name: string; version: number };
type AvatarDirectoryIndex = {
  byName: Map<string, File>;
  newest: Map<string, AvatarRecord>;
  // Normally empty: only partial files or historical duplicates need a list.
  superseded: Map<string, AvatarRecord[]>;
};
const directoryIndex = new Map<string, AvatarDirectoryIndex>();
const DIRECTORY_INDEX_ACCOUNT_LIMIT = 4;

export function setActiveAvatarCacheAccount(accountId: string | null): void {
  const next = accountId || null;
  if (activeAccountId === next) return;
  if (activeAccountId) invalidateAvatarDownloads(activeAccountId);
  activeAccountId = next;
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

function indexedFiles(accountId: string): AvatarDirectoryIndex | null {
  const cached = directoryIndex.get(accountId);
  if (cached) {
    directoryIndex.delete(accountId);
    directoryIndex.set(accountId, cached);
    return cached;
  }
  const directory = accountDirectory(accountId);
  if (!directory && Platform.OS !== 'web') return null;
  const index: AvatarDirectoryIndex = { byName: new Map(), newest: new Map(), superseded: new Map() };
  try {
    if (directory?.exists) {
      for (const item of directory.list()) {
        if (!(item instanceof File)) continue;
        const name = item.name;
        const match = /^((?:profile|group)-[a-z0-9]+)-(.+)$/.exec(name);
        if (!match) continue;
        const version = Number.parseInt(match[2]!.split('.')[0] || '', 10);
        if (!Number.isFinite(version) || version < 0) continue;
        const identity = match[1]!;
        const record = { file: item, name, version };
        let old: AvatarRecord | undefined = record;
        if ((item.size ?? 0) > 0) {
          index.byName.set(name, item);
          const previous = index.newest.get(identity);
          if (!previous || previous.version < version) {
            index.newest.set(identity, record);
            old = previous;
          }
        }
        if (old) {
          const others = index.superseded.get(identity);
          if (others) others.push(old);
          else index.superseded.set(identity, [old]);
        }
      }
    }
  } catch {
    // A transient native listing/stat failure is not an empty cache.
    return null;
  }
  directoryIndex.set(accountId, index);
  while (directoryIndex.size > DIRECTORY_INDEX_ACCOUNT_LIMIT) {
    const oldest = directoryIndex.keys().next().value;
    if (oldest === undefined) break;
    directoryIndex.delete(oldest);
  }
  return index;
}

function exactFile(index: AvatarDirectoryIndex | null, kind: AvatarCacheKind, id: string, version: number): File | null {
  if (!index) return null;
  for (const extension of AVATAR_CACHE_EXTENSIONS) {
    const name = avatarCacheFileName(kind, id, version, extension);
    const file = index.byName.get(name);
    if (file) return file;
  }
  return null;
}

function newestStoredFile(index: AvatarDirectoryIndex | null, kind: AvatarCacheKind, id: string) {
  return index?.newest.get(avatarCacheIdentity(kind, id)) ?? null;
}

// Historical message references must not fetch/replace a newer profile
// photo already available for this same identity.
function currentStoredFile(index: AvatarDirectoryIndex | null, kind: AvatarCacheKind, id: string, version: number): File | null {
  const newest = newestStoredFile(index, kind, id);
  return newest && newest.version >= version ? newest.file : null;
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
  if (!accountId || activeAccountId !== accountId || !id || !version) return null;
  const key = avatarCacheMemoryKey(accountId, kind, id, version);
  const remembered = memory.get(key);
  if (remembered) { setBounded(memory, key, remembered); return remembered; }
  if (fallbackMemory.has(key)) {
    const fallback = fallbackMemory.get(key) ?? null;
    setBounded(fallbackMemory, key, fallback);
    return fallback;
  }
  const index = indexedFiles(accountId);
  if (!index) return null;
  const file = currentStoredFile(index, kind, id, version) ?? exactFile(index, kind, id, version)
    ?? newestStoredFile(index, kind, id)?.file;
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
  if (!accountId || activeAccountId !== accountId || !id || !version) return false;
  if (memory.has(avatarCacheMemoryKey(accountId, kind, id, version))) return true;
  const index = indexedFiles(accountId);
  return Boolean(currentStoredFile(index, kind, id, version) ?? exactFile(index, kind, id, version));
}

// Publish the new version into the existing folder index. Pruning an avatar
// only needs that identity's files, not all the other profiles in the inbox.
function pruneOlderVersions(index: AvatarDirectoryIndex, identity: string, name: string, file: File, version: number): void {
  const previous = index.newest.get(identity);
  const others = index.superseded.get(identity);
  if (previous || others) {
    const keep: AvatarRecord[] = [];
    const prune = (old: AvatarRecord) => {
      if (old.name === name) return;
      if (old.version > version) { keep.push(old); return; }
      try { old.file.delete(); }
      catch { keep.push(old); return; } // Retry a failed deletion on the next update.
      index.byName.delete(old.name);
    };
    if (previous) prune(previous);
    others?.forEach(prune);
    if (keep.length) index.superseded.set(identity, keep);
    else index.superseded.delete(identity);
  }
  index.newest.set(identity, { file, name, version });
  index.byName.set(name, file);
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
  if (!accountId || activeAccountId !== accountId) throw new Error('Sign in again.');
  const key = avatarCacheMemoryKey(accountId, kind, id, version);
  const remembered = memory.get(key);
  if (remembered) { setBounded(memory, key, remembered); return remembered; }
  const index = indexedFiles(accountId);
  const stored = currentStoredFile(index, kind, id, version) ?? exactFile(index, kind, id, version);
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
    if (activeAccountId !== accountId || (accountGeneration.get(accountId) ?? 0) !== generation) throw new Error('Account changed.');
    // A newer download may have completed while this older request waited.
    const currentIndex = indexedFiles(accountId);
    const current = currentStoredFile(currentIndex, kind, id, version);
    if (current) return current.uri;
    if (!bytes.length) throw new Error('This photo is not available.');
    const directory = accountDirectory(accountId);
    if (!directory) {
      if (Platform.OS !== 'web') throw new Error('This photo could not be saved on this phone.');
      // Web has no private document folder. Keep the bytes in memory only.
      const uri = `data:${mimeType || 'image/jpeg'};base64,${bytesToBase64(bytes)}`;
      setBounded(memory, key, uri);
      fallbackMemory.delete(key);
      return uri;
    }
    // Never assume a directory that failed to list was empty. In particular,
    // an older request must not overwrite a newer stored profile.
    if (!currentIndex) throw new Error('This photo could not be saved on this phone.');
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
    pruneOlderVersions(currentIndex, avatarCacheIdentity(kind, id), fileName, file, version);
    return file.uri;
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    if (pending.get(key) === job) pending.delete(key);
  }
}

function invalidateAvatarDownloads(accountId: string): void {
  accountGeneration.set(accountId, (accountGeneration.get(accountId) ?? 0) + 1);
  for (const key of pending.keys()) {
    if (key.startsWith(`${accountId}|`)) pending.delete(key);
  }
}

// Logout, account switch and account deletion remove that account folder.
export function clearAvatarCache(accountId: string | null | undefined): void {
  if (!accountId) return;
  invalidateAvatarDownloads(accountId);
  for (const key of [...memory.keys()]) {
    if (key.startsWith(`${accountId}|`)) memory.delete(key);
  }
  for (const key of [...fallbackMemory.keys()]) {
    if (key.startsWith(`${accountId}|`)) fallbackMemory.delete(key);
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
