import { Platform } from 'react-native';
import { roomImageExtension } from '../../shared/roomImage';
import { roomMediaCachedUriSync, roomOriginalSource, type RoomMessage } from './roomChat';
import { shareRoomImage } from './roomImageActions';

export type RoomPhotoSaveResult = 'saved' | 'shared' | 'permission';

export interface RoomPhotoSaveProgress {
  writtenBytes: number;
  totalBytes: number;
  fraction: number;
}

function hasNativeModule(names: string[]): boolean {
  if (Platform.OS === 'web') return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (moduleName: string) => unknown;
    };
    return names.some(name => Boolean(core.requireOptionalNativeModule?.(name)));
  } catch {
    return false;
  }
}

function progress(writtenBytes: number, totalBytes: number): RoomPhotoSaveProgress {
  const total = Math.max(0, totalBytes);
  const written = Math.max(0, Math.min(writtenBytes, total || writtenBytes));
  return {
    writtenBytes: written,
    totalBytes: total,
    fraction: total > 0 ? Math.min(1, written / total) : 0,
  };
}

export async function saveRoomPhotoWithProgress(
  roomId: string,
  message: RoomMessage,
  onProgress: (next: RoomPhotoSaveProgress) => void,
): Promise<RoomPhotoSaveResult> {
  const expectedBytes = message.originalBytes || message.bytes || 0;
  onProgress(progress(0, expectedBytes));

  const mediaLibrary = hasNativeModule(['ExpoMediaLibrary', 'ExpoMediaLibraryNext'])
    ? await import('expo-media-library').catch(() => null)
    : null;
  const canSaveToGallery = Boolean(mediaLibrary?.requestPermissionsAsync && mediaLibrary.saveToLibraryAsync);

  if (canSaveToGallery && mediaLibrary) {
    let permission;
    try {
      permission = await mediaLibrary.requestPermissionsAsync(true, ['photo']);
    } catch {
      return 'permission';
    }
    if (!permission.granted) return 'permission';
  }

  let fileUri = message.localUri || '';
  if (!fileUri) {
    const cachedUri = roomMediaCachedUriSync(roomId, message);
    if (cachedUri) {
      const fileSystem = await import('expo-file-system/legacy').catch(() => null);
      const info = fileSystem?.getInfoAsync
        ? await fileSystem.getInfoAsync(cachedUri).catch(() => null)
        : null;
      if (info?.exists && (expectedBytes <= 0 || info.size === expectedBytes)) fileUri = cachedUri;
    }
  }

  if (!fileUri) {
    const fileSystem = await import('expo-file-system/legacy').catch(() => null);
    if (!fileSystem?.cacheDirectory || !fileSystem.createDownloadResumable) {
      throw new Error('Photo could not be downloaded. Please try again.');
    }
    const extension = roomImageExtension(message.originalMimeType || message.mimeType, message.fileName);
    fileUri = `${fileSystem.cacheDirectory}room-photo-${message.id}.${extension}`;
    const existing = await fileSystem.getInfoAsync(fileUri).catch(() => null);
    if (!existing?.exists || expectedBytes <= 0 || existing.size !== expectedBytes) {
      if (existing?.exists) await fileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
      const source = await roomOriginalSource(roomId, message.id);
      const download = fileSystem.createDownloadResumable(
        source.uri,
        fileUri,
        { headers: source.headers },
        data => {
          onProgress(progress(
            data.totalBytesWritten,
            data.totalBytesExpectedToWrite > 0 ? data.totalBytesExpectedToWrite : expectedBytes,
          ));
        },
      );
      const result = await download.downloadAsync();
      if (!result || result.status < 200 || result.status >= 300) {
        await fileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
        throw new Error('Photo could not be downloaded. Check your internet connection and try again.');
      }
    }
  }

  onProgress(progress(expectedBytes, expectedBytes));

  if (!canSaveToGallery || !mediaLibrary) {
    await shareRoomImage(fileUri, message.originalMimeType || message.mimeType || 'image/jpeg');
    return 'shared';
  }

  try {
    await mediaLibrary.saveToLibraryAsync(fileUri);
  } catch {
    const current = await mediaLibrary.getPermissionsAsync(true, ['photo']).catch(() => null);
    if (current && !current.granted) return 'permission';
    throw new Error('Photo could not be saved to your gallery. Please try again.');
  }
  return 'saved';
}
