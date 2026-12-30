import { declaredRoomDownloadSize } from './roomFileDownload';
import { Platform } from 'react-native';
import { captureChatMediaSession } from './chatMediaCache';
import { roomImageExtension } from '../../shared/roomImage';
import { roomMediaCachedUriSync, roomOriginalSource, type RoomMessage } from './roomChat';
import { withSystemPicker } from '../../shared/systemPicker';
import { shareRoomImage } from './roomImageActions';

export type RoomPhotoSaveResult = 'saved' | 'shared' | 'permission' | 'cancelled';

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

let photoSaveSequence = 0;

export async function saveRoomPhotoWithProgress(
  roomId: string,
  message: RoomMessage,
  onProgress: (next: RoomPhotoSaveProgress) => void,
  viewerCurrent: () => boolean = () => true,
  signal?: AbortSignal,
): Promise<RoomPhotoSaveResult> {
  const ownerCurrent = captureChatMediaSession();
  const isCurrent = () => !signal?.aborted && viewerCurrent() && ownerCurrent();
  if (!isCurrent()) return 'cancelled';
  const expectedBytes = message.originalBytes || message.bytes || 0;
  onProgress(progress(0, expectedBytes));
  const mediaLibrary = hasNativeModule(['ExpoMediaLibrary', 'ExpoMediaLibraryNext'])
    ? await import('expo-media-library').catch(() => null)
    : null;
  if (!isCurrent()) return 'cancelled';
  const canSaveToGallery = Boolean(mediaLibrary?.requestPermissionsAsync && mediaLibrary.saveToLibraryAsync);

  const needsPermission = Platform.OS !== 'android' || !(Number(Platform.Version) >= 33);
  if (canSaveToGallery && mediaLibrary && needsPermission) {
    let permission;
    try {
      permission = await withSystemPicker(() => mediaLibrary.requestPermissionsAsync(true, ['photo']));
    } catch {
      return isCurrent() ? 'permission' : 'cancelled';
    }
    if (!isCurrent()) return 'cancelled';
    if (!permission.granted) return 'permission';
  }

  const fileSystem = await import('expo-file-system/legacy').catch(() => null);
  if (!isCurrent()) return 'cancelled';
  if (!fileSystem?.getInfoAsync) throw new Error('Photo could not be downloaded. Please try again.');
  const complete = async (uri: string, transferSize: number | null = null): Promise<number> => {
    const info = await fileSystem.getInfoAsync(uri).catch(() => null);
    const size = info?.exists && !info.isDirectory ? info.size || 0 : 0;
    return size > 0 && (expectedBytes <= 0 || size === expectedBytes)
      && (transferSize === null || size === transferSize) ? size : 0;
  };

  let fileUri = message.localUri || '';
  let size = fileUri ? await complete(fileUri) : 0;
  if (!isCurrent()) return 'cancelled';
  if (!size) {
    const cachedUri = roomMediaCachedUriSync(roomId, message);
    size = cachedUri ? await complete(cachedUri) : 0;
    if (!isCurrent()) return 'cancelled';
    fileUri = size && cachedUri ? cachedUri : '';
  }

  let temporaryUri = '';
  let handedOff = false;
  try {
    if (!size) {
      if (!fileSystem.cacheDirectory || !fileSystem.createDownloadResumable) {
        throw new Error('Photo could not be downloaded. Please try again.');
      }
      const extension = roomImageExtension(message.originalMimeType || message.mimeType, message.fileName);
      // Each save owns its own temporary file; stale/failing operations
      // cannot delete or overwrite another save or the shared media cache.
      temporaryUri = `${fileSystem.cacheDirectory}room-photo-save-${Date.now()}-${++photoSaveSequence}.${extension}`;
      fileUri = temporaryUri;
      const source = await roomOriginalSource(roomId, message.id);
      if (!isCurrent()) return 'cancelled';
      let reportProgress = true;
      const download = fileSystem.createDownloadResumable(
        source.uri,
        fileUri,
        { headers: source.headers },
        data => {
          if (!reportProgress || !isCurrent()) return;
          onProgress(progress(
            data.totalBytesWritten,
            data.totalBytesExpectedToWrite > 0 ? data.totalBytesExpectedToWrite : expectedBytes,
          ));
        },
      );
      const ownedUri = temporaryUri;
      const nativeJob = download.downloadAsync();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stopDownload = () => {
        reportProgress = false;
        try { void download.cancelAsync().catch(() => undefined); } catch { /* native task may have stopped */ }
      };
      let onCancel: (() => void) | undefined;
      void nativeJob.then(() => { settled = true; }, () => { settled = true; });
      const result = await Promise.race([
        nativeJob,
        new Promise<null>(resolve => {
          onCancel = () => {
            stopDownload();
            resolve(null);
          };
          if (signal?.aborted) onCancel();
          else signal?.addEventListener('abort', onCancel, { once: true });
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            stopDownload();
            reject(new Error('Photo download timed out. Please try again.'));
          }, 600000);
        }),
      ]).finally(() => {
        reportProgress = false;
        if (timer) clearTimeout(timer);
        if (onCancel) signal?.removeEventListener('abort', onCancel);
        if (!settled) {
          // Native cancellation can finish long after the viewer closes.
          // Remove only this attempt's private file after settlement too.
          const cleanup = async () => { try { await fileSystem.deleteAsync(ownedUri, { idempotent: true }); } catch { /* cleanup only */ } };
          void nativeJob.then(cleanup, cleanup);
        }
      });
      if (!isCurrent()) return 'cancelled';
      if (!result || result.status !== 200) {
        throw new Error('Photo could not be downloaded. Check your internet connection and try again.');
      }
      size = await complete(fileUri, declaredRoomDownloadSize(result.headers));
      if (!isCurrent()) return 'cancelled';
      if (!size) throw new Error('Photo download was incomplete. Please try again.');
    }

    if (!isCurrent()) return 'cancelled';
    onProgress(progress(size, size));

    if (!canSaveToGallery || !mediaLibrary) {
      // The native chooser promise can settle before the receiving app
      // finishes opening its content URI. Leave a handed-off cache file
      // to OS eviction instead of deleting it under that app.
      await shareRoomImage(fileUri, message.originalMimeType || message.mimeType || 'image/jpeg', isCurrent, () => { handedOff = true; });
      return isCurrent() ? 'shared' : 'cancelled';
    }

    if (!isCurrent()) return 'cancelled';
    try {
      await mediaLibrary.saveToLibraryAsync(fileUri);
    } catch {
      if (!isCurrent()) return 'cancelled';
      if (needsPermission) {
        const current = await mediaLibrary.getPermissionsAsync(true, ['photo']).catch(() => null);
        if (!isCurrent()) return 'cancelled';
        if (current && !current.granted) return 'permission';
      }
      throw new Error('Photo could not be saved to your gallery. Please try again.');
    }
    return isCurrent() ? 'saved' : 'cancelled';
  } finally {
    if (temporaryUri && !handedOff) await fileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => undefined);
  }
}
