import { Platform } from 'react-native';
import { roomVideoExtension, roomVideoSaveProgress, type RoomVideoSaveProgress } from '../../shared/roomVideoSave';
import { roomOriginalSource, type RoomMessage } from './roomChat';
import { withSystemPicker } from '../../shared/systemPicker';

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

let videoSaveSequence = 0;

export function startRoomVideoSave(
  roomId: string,
  message: RoomMessage,
  onProgress: (progress: RoomVideoSaveProgress) => void,
): RoomVideoSaveTask {
  let cancelled = false;
  let cancelDownload: (() => Promise<void>) | null = null;
  let temporaryUri: string | null = null;
  let fileSystem: typeof import('expo-file-system/legacy') | null = null;
  const emitProgress = (progress: RoomVideoSaveProgress) => { if (!cancelled) onProgress(progress); };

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
      permission = await withSystemPicker(() => mediaLibrary.requestPermissionsAsync(true, ['video']));
    } catch {
      return cancelled ? 'cancelled' : 'permission';
    }
    if (cancelled) return 'cancelled';
    if (!permission.granted) return 'permission';

    let fileUri = message.localUri ?? '';
    let cacheUri: string | null = null;
    if (fileUri) {
      const localBytes = message.originalBytes || message.bytes;
      emitProgress(roomVideoSaveProgress(localBytes, localBytes, localBytes));
    } else {
      fileSystem = await import('expo-file-system/legacy').catch(() => null);
      if (!fileSystem?.cacheDirectory || !fileSystem.createDownloadResumable) {
        throw new Error('You need the latest app update to save videos to your gallery.');
      }
      const extension = roomVideoExtension(message.originalMimeType || message.mimeType, message.fileName);
      cacheUri = `${fileSystem.cacheDirectory}room-video-${message.id}.${extension}`;
      fileUri = cacheUri;
      const existing = await fileSystem.getInfoAsync(fileUri).catch(() => null);
      const expectedBytes = message.originalBytes || message.bytes;
      if (!existing?.exists || expectedBytes <= 0 || existing.size !== expectedBytes) {
        // Never write/delete the shared completed cache path from a live
        // save. An old cancelled modal and a newly reopened one can overlap.
        temporaryUri = `${fileSystem.cacheDirectory}room-video-${message.id}-${Date.now()}-${++videoSaveSequence}.${extension}`;
        fileUri = temporaryUri;
        const source = await roomOriginalSource(roomId, message.id);
        if (cancelled) return 'cancelled';
        const download = fileSystem.createDownloadResumable(
          source.uri,
          fileUri,
          { headers: source.headers },
          data => {
            emitProgress(roomVideoSaveProgress(
              data.totalBytesWritten,
              data.totalBytesExpectedToWrite,
              expectedBytes,
            ));
          },
        );
        cancelDownload = async () => {
          await download.cancelAsync().catch(() => undefined);
        };
        const result = await download.downloadAsync();
        cancelDownload = null;
        if (cancelled || !result) return 'cancelled';
        if (result.status < 200 || result.status >= 300) {
          throw new Error('Video could not be downloaded. Check your internet connection and try again.');
        }
        const downloaded = await fileSystem.getInfoAsync(fileUri).catch(() => null);
        if (!downloaded?.exists || (expectedBytes > 0 && downloaded.size !== expectedBytes)) {
          throw new Error('The downloaded video is incomplete. Please try again.');
        }
      }
      emitProgress(roomVideoSaveProgress(expectedBytes, expectedBytes, expectedBytes));
    }

    if (cancelled) return 'cancelled';
    try {
      await mediaLibrary.saveToLibraryAsync(fileUri);
    } catch {
      const current = await mediaLibrary.getPermissionsAsync(true, ['video']).catch(() => null);
      if (current && !current.granted) return 'permission';
      throw new Error('Video could not be saved to your gallery. Please try again.');
    }
    if (cancelled) return 'cancelled';
    // Retain a verified completed copy when no other attempt already owns
    // the canonical cache. A cancelled/failed attempt only deletes its own file.
    if (temporaryUri && cacheUri && fileSystem) {
      const target = await fileSystem.getInfoAsync(cacheUri).catch(() => null);
      if (!target?.exists && !cancelled) {
        try {
          await fileSystem.moveAsync({ from: temporaryUri, to: cacheUri });
          temporaryUri = null;
        } catch { /* another save may have populated the cache */ }
      }
    }
    return cancelled ? 'cancelled' : 'saved';
  })().catch(error => {
    if (cancelled) return 'cancelled' as const;
    throw error;
  }).finally(async () => {
    cancelDownload = null;
    if (temporaryUri && fileSystem) await fileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => undefined);
  });

  return {
    promise,
    cancel: async () => {
      cancelled = true;
      await cancelDownload?.();
    },
  };
}
