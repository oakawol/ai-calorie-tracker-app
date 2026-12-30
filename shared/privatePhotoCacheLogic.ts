// Pure helpers for the private meal and progress photo disk cache.
// Meal photos and progress photos share one server photo namespace, so
// they share one phone cache. Files live under the signed in account and
// the newest 200 stay on the phone. Older photos download again on open.

import { sha256 } from './sha256';

export const PRIVATE_PHOTO_CACHE_LIMIT = 200;

export interface PrivatePhotoCacheFileLike {
  name: string;
  uri: string;
  size?: number | null;
}

export interface ParsedPrivatePhotoCacheFile {
  storedAt: number;
  identity: string;
  extension: string;
}

// Account and photo ids are hashed before they touch a path. A raw id in
// a folder or file name would leak who the photos belong to and could
// carry characters a filesystem rejects. 32 hex chars is 128 bits, so two
// accounts or two photos sharing a folder or file is not a real risk.
export function privatePhotoCacheAccountFolder(accountId: string): string {
  return `account-${sha256(accountId).slice(0, 32)}`;
}

export function privatePhotoCacheIdentity(photoId: string): string {
  return sha256(photoId).slice(0, 32);
}

export function privatePhotoCacheExtensionForMime(mimeType: string | null | undefined): string {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('heic') || mime.includes('heif')) return 'heic';
  return 'jpg';
}

export function privatePhotoCacheFileName(photoId: string, storedAt: number, extension: string): string {
  const cleanExtension = extension.toLowerCase().replace(/^\./, '').replace(/[^a-z0-9]/g, '') || 'jpg';
  const stored = Math.max(0, Math.floor(storedAt || 0));
  return `${stored}-${privatePhotoCacheIdentity(photoId)}.${cleanExtension}`;
}

export function parsePrivatePhotoCacheFileName(name: string): ParsedPrivatePhotoCacheFile | null {
  const match = name.match(/^(\d+)-([a-f0-9]{32})\.([a-z0-9]+)$/i);
  if (!match) return null;
  return {
    storedAt: Number(match[1]),
    identity: match[2]!.toLowerCase(),
    extension: match[3]!.toLowerCase(),
  };
}

export function findPrivatePhotoCacheFile<T extends PrivatePhotoCacheFileLike>(
  files: T[],
  photoId: string,
): T | null {
  const identity = privatePhotoCacheIdentity(photoId);
  let best: T | null = null;
  let bestStoredAt = -1;
  for (const file of files) {
    const parsed = parsePrivatePhotoCacheFileName(file.name);
    if (!parsed || parsed.identity !== identity) continue;
    if (parsed.storedAt > bestStoredAt) {
      best = file;
      bestStoredAt = parsed.storedAt;
    }
  }
  return best;
}

// Keep the newest stored file per photo, up to the limit. Duplicate files
// for one photo and every file past the limit are returned for deletion.
export function privatePhotoCacheFilesToPrune<T extends Pick<PrivatePhotoCacheFileLike, 'name'>>(
  files: T[],
  limit = PRIVATE_PHOTO_CACHE_LIMIT,
): T[] {
  const parsed = files
    .map(file => ({ file, meta: parsePrivatePhotoCacheFileName(file.name) }))
    .filter((entry): entry is { file: T; meta: ParsedPrivatePhotoCacheFile } => Boolean(entry.meta));
  return privatePhotoCacheParsedFilesToPrune(parsed, limit);
}

// Reuse the metadata collected during native directory maintenance.
export function privatePhotoCacheParsedFilesToPrune<T>(
  files: { file: T; meta: ParsedPrivatePhotoCacheFile }[],
  limit = PRIVATE_PHOTO_CACHE_LIMIT,
): T[] {
  const parsed = [...files].sort((a, b) => b.meta.storedAt - a.meta.storedAt);
  const keepIdentities = new Set<string>();
  const prune: T[] = [];
  for (const entry of parsed) {
    if (keepIdentities.has(entry.meta.identity) || keepIdentities.size >= Math.max(0, limit)) {
      prune.push(entry.file);
      continue;
    }
    keepIdentities.add(entry.meta.identity);
  }
  return prune;
}

// Memory keys start with the hashed account folder so clearing one
// account can never match another account by a shared id prefix.
export function privatePhotoCacheMemoryKey(accountId: string, photoId: string): string {
  return `${privatePhotoCacheAccountFolder(accountId)}|${privatePhotoCacheIdentity(photoId)}`;
}
