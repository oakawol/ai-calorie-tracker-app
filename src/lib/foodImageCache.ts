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

export function storeFoodImageDataUri(key: string, dataUri: string): string {
  const safe = safeKey(key);
  const match = /^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
  if (!safe || !match) return dataUri;
  const directory = cacheDirectory();
  if (!directory) return dataUri;
  try {
    const extension = match[1] === 'jpeg' ? 'jpg' : match[1];
    const file = new File(directory, safe + '.' + extension);
    if (!file.exists || (file.size ?? 0) === 0) file.write(match[2]!, { encoding: 'base64' });
    if (file.exists && (file.size ?? 0) > 0) {
      remember(safe, file.uri);
      return file.uri;
    }
  } catch {
    return dataUri;
  }
  return dataUri;
}
