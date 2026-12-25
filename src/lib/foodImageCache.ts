import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

// Durable phone cache for shared generated food images.
// The server copy stays the source of truth and the phone copy only makes
// repeat diary opens instant and offline friendly.

const EXTENSIONS = ['webp', 'png', 'jpg', 'jpeg'] as const;
const memory = new Map<string, string>();
const missing = new Set<string>();
const MEMORY_LIMIT = 160;
function remember(key: string, uri: string): void {
  missing.delete(key);
  memory.delete(key);
  memory.set(key, uri);
  while (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

function cacheDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const directory = new Directory(Paths.cache, 'food-images');
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
    return directory;
  } catch {
    return null;
  }
}

function safeKey(key: string): string | null {
  return /^[a-f0-9]{64}$/.test(key) ? key : null;
}

export function cachedFoodImageUri(key: string): string | null {
  const safe = safeKey(key);
  if (!safe) return null;
  const remembered = memory.get(safe);
  if (remembered) return remembered;
  if (missing.has(safe)) return null;
  const directory = cacheDirectory();
  if (!directory) return null;
  try {
    for (const extension of EXTENSIONS) {
      const file = new File(directory, safe + '.' + extension);
      if (file.exists && (file.size ?? 0) > 0) {
        remember(safe, file.uri);
        return file.uri;
      }
    }
  } catch {
    return null;
  }
  if (missing.size > 400) missing.clear();
  missing.add(safe);
  return null;
}

function base64DecodedLength(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function normalizeBase64(raw: string): string | null {
  const normalized = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  if (normalized.length % 4 === 1) return null;
  if (normalized.includes('=') && normalized.length % 4 !== 0) return null;
  const padded = normalized.length % 4 === 0
    ? normalized
    : normalized + '='.repeat(4 - (normalized.length % 4));
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(padded)) {
    return null;
  }
  return padded;
}

export function storeFoodImageDataUri(key: string, dataUri: string): string {
  const safe = safeKey(key);
  const match = /^data:image\/(webp|png|jpeg|jpg);base64,([\s\S]+)$/.exec(dataUri);
  if (!safe || !match) return dataUri;
  const base64 = normalizeBase64(match[2]!);
  if (!base64) return dataUri;
  const directory = cacheDirectory();
  if (!directory) return dataUri;
  try {
    const extension = match[1] === 'jpeg' ? 'jpg' : match[1];
    const targetName = safe + '.' + extension;
    const file = new File(directory, targetName);
    if (!file.exists || (file.size ?? 0) === 0) {
      const expectedLength = base64DecodedLength(base64);
      const temp = new File(directory, `.tmp-${targetName}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      try {
        temp.write(base64, { encoding: 'base64' });
        if (expectedLength <= 0 || (temp.size ?? 0) !== expectedLength) {
          throw new Error('Food image write was incomplete.');
        }
        if (file.exists) file.delete();
        temp.rename(targetName);
      } catch (error) {
        try { if (temp.exists) temp.delete(); } catch { /* cleanup only */ }
        throw error;
      }
    }
    if (file.exists && (file.size ?? 0) > 0) {
      remember(safe, file.uri);
      return file.uri;
    }
  } catch {
    return dataUri;
  }
  return dataUri;
}
