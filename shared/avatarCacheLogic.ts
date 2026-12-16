// Pure helpers for the persistent phone avatar cache.
// Group icons and profile photos are stored once on the phone and then
// shown from the first frame. A newer version replaces the old file only
// after its download has finished.

export type AvatarCacheKind = 'group' | 'profile';

export const AVATAR_CACHE_EXTENSIONS = ['jpg', 'png', 'webp', 'gif', 'heic'] as const;

function hashText(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function avatarCacheAccountFolder(accountId: string): string {
  return `account-${hashText(accountId)}`;
}

export function avatarCacheIdentity(kind: AvatarCacheKind, id: string): string {
  return `${kind}-${hashText(id)}`;
}

export function avatarCacheFileName(
  kind: AvatarCacheKind,
  id: string,
  version: number,
  extension: string,
): string {
  const cleanExtension = extension.toLowerCase().replace(/^\./, '').replace(/[^a-z0-9]/g, '') || 'jpg';
  return `${avatarCacheIdentity(kind, id)}-${Math.max(0, Math.floor(version || 0))}.${cleanExtension}`;
}

export function avatarCacheExtensionForMime(mimeType: string | null | undefined): string {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('heic') || mime.includes('heif')) return 'heic';
  return 'jpg';
}

export interface AvatarCacheFileLike {
  name: string;
  uri: string;
}

// Pick the newest stored file for one identity. When the wanted version is
// not stored yet this returns the older file so the icon never goes blank
// while the new version downloads in the background.
export function newestAvatarCacheFile<T extends AvatarCacheFileLike>(
  files: T[],
  kind: AvatarCacheKind,
  id: string,
): T | null {
  const prefix = `${avatarCacheIdentity(kind, id)}-`;
  let best: T | null = null;
  let bestVersion = -1;
  for (const file of files) {
    if (!file.name.startsWith(prefix)) continue;
    const rest = file.name.slice(prefix.length);
    const version = Number.parseInt(rest.split('.')[0] || '', 10);
    if (!Number.isFinite(version)) continue;
    if (version > bestVersion) {
      best = file;
      bestVersion = version;
    }
  }
  return best;
}

export function avatarCacheMemoryKey(
  accountId: string,
  kind: AvatarCacheKind,
  id: string,
  version: number,
): string {
  return `${accountId}|${kind}|${id}|${Math.max(0, Math.floor(version || 0))}`;
}
