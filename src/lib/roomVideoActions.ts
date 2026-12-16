import { Platform } from 'react-native';
import { roomVideoExtension, roomVideoSaveProgress, type RoomVideoSaveProgress } from '../../shared/roomVideoSave';
import { cacheRoomMediaFile, roomMediaCachedUriSync, roomVideoSource, type RoomMessage } from './roomChat';

export type RoomVideoSaveResult = 'saved' | 'cancelled' | 'permission';

export interface RoomVideoSaveTask {
  promise: Promise<RoomVideoSaveResult>;
  cancel: () => Promise<void>;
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

export function startRoomVideoSave(
  roomId: string,
  message: RoomMessage,
  onProgress: (progress: RoomVideoSaveProgress) => void,
): RoomVideoSaveTask {
  let cancelled = false;
  let cancelDownload: (() => Promise<void>) | null = null;

  const promise = (async (): Promise<RoomVideoSaveResult> => {
    if (!hasNativeModule(['ExpoMediaLibrary', 'ExpoMediaLibraryNext'])) {
      throw new Error('You need the latest app update to save videos to your gallery.');
    }
    const mediaLibrary = await import('expo-media-library').catch(() => null) as typeof import('expo-media-library') | null;
    if (!mediaLibrary?.requestPermissionsAsync || !mediaLibrary.saveToLibraryAsync) {
      throw new Error('You need the latest app update to save videos to your gallery.');
    }

    let permission;
    try {
      permission = await mediaLibrary.requestPermissionsAsync(true, ['video']);
    } catch {
      return 'permission';
    }
    if (!permission.granted) return 'permission';
    if (cancelled) return 'cancelled';

    let fileUri = message.localUri ?? roomMediaCachedUriSync(roomId, message) ?? '';
    if (fileUri) {
      onProgress(roomVideoSaveProgress(message.bytes, message.bytes, message.bytes));
    } else {
      const fileSystem = await import('expo-file-system/legacy').catch(() => null);
      if (!fileSystem?.cacheDirectory || !fileSystem.createDownloadResumable) {
        throw new Error('You need the latest app update to save videos to your gallery.');
      }
      const extension = roomVideoExtension(message.mimeType, message.fileName);
      fileUri = `${fileSystem.cacheDirectory}room-video-${message.id}.${extension}`;
      const existing = await fileSystem.getInfoAsync(fileUri).catch(() => null);
      if (!existing?.exists || message.bytes <= 0 || existing.size !== message.bytes) {
        const source = await roomVideoSource(roomId, message.id, message, { primeCache: false });
        if (cancelled) return 'cancelled';
        const download = fileSystem.createDownloadResumable(
          source.uri,
          fileUri,
          { headers: source.headers },
          data => {
            onProgress(roomVideoSaveProgress(
              data.totalBytesWritten,
              data.totalBytesExpectedToWrite,
              message.bytes,
            ));
          },
        );
        cancelDownload = async () => {
          await download.cancelAsync().catch(() => undefined);
        };
        const result = await download.downloadAsync();
        cancelDownload = null;
        if (cancelled || !result) {
          await fileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
          return 'cancelled';
        }
        if (result.status < 200 || result.status >= 300) {
          await fileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
          throw new Error('Video could not be downloaded. Check your internet connection and try again.');
        }
      }
      onProgress(roomVideoSaveProgress(message.bytes, message.bytes, message.bytes));
      const downloadedUri = fileUri;
      fileUri = await cacheRoomMediaFile(roomId, message, downloadedUri).catch(() => downloadedUri);
      if (fileUri !== downloadedUri) {
        await fileSystem.deleteAsync(downloadedUri, { idempotent: true }).catch(() => undefined);
      }
    }

    if (cancelled) return 'cancelled';
    try {
      await mediaLibrary.saveToLibraryAsync(fileUri);
    } catch {
      const current = await mediaLibrary.getPermissionsAsync(true, ['video']).catch(() => null);
      if (current && !current.granted) return 'permission';
      throw new Error('Video could not be saved to your gallery. Please try again.');
    }
    return cancelled ? 'cancelled' : 'saved';
  })();

  return {
    promise,
    cancel: async () => {
      cancelled = true;
      await cancelDownload?.();
    },
  };
}
