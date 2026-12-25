import { Platform } from 'react-native';
import { roomVideoExtension, roomVideoSaveProgress, type RoomVideoSaveProgress } from '../../shared/roomVideoSave';
import { roomOriginalSource, roomVideoSource, type RoomMessage } from './roomChat';
import { withSystemPicker } from '../../shared/systemPicker';

export type RoomVideoSaveResult = 'saved' | 'saved-preview' | 'cancelled' | 'permission';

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
  let signalCancel!: () => void;
  const cancellation = new Promise<null>(resolve => { signalCancel = () => resolve(null); });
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

    // Android 13+ saves an app-owned MediaStore item without read
    // access to the user's videos. The installed binary intentionally
    // requests photo access only. Older Android and iOS use write-only.
    const needsPermission = Platform.OS !== 'android' || Number(Platform.Version) < 33;
    if (needsPermission) {
      let permission;
      try {
        permission = await withSystemPicker(() => mediaLibrary.requestPermissionsAsync(true, ['video']));
      } catch {
        return cancelled ? 'cancelled' : 'permission';
      }
      if (cancelled) return 'cancelled';
      if (!permission.granted) return 'permission';
    }

    fileSystem = await import('expo-file-system/legacy').catch(() => null);
    if (!fileSystem?.getInfoAsync || !fileSystem.cacheDirectory || !fileSystem.createDownloadResumable) {
      throw new Error('You need the latest app update to save videos to your gallery.');
    }
    const fs = fileSystem;
    if (cancelled) return 'cancelled';
    const expectedBytes = message.originalBytes || message.bytes || 0;
    const previewBytes = message.previewBytes || message.bytes || 0;
    const extension = roomVideoExtension(message.originalMimeType || message.mimeType, message.fileName);
    let cacheUri: string | null = `${fs.cacheDirectory}room-video-${message.id}.${extension}`;
    const verifiedSize = async (uri: string, expected: number): Promise<number> => {
      if (!uri.startsWith('file://')) return 0;
      const info = await fs.getInfoAsync(uri).catch(() => null);
      const size = info?.exists && !info.isDirectory ? info.size || 0 : 0;
      return size > 0 && (expected <= 0 || size === expected) ? size : 0;
    };
    let fileUri = message.localUri || '';
    let actualBytes = fileUri ? await verifiedSize(fileUri, expectedBytes) : 0;
    if (cancelled) return 'cancelled';
    if (!actualBytes) {
      fileUri = cacheUri;
      actualBytes = await verifiedSize(fileUri, expectedBytes);
    }
    let playbackCopy = false;
    const discardTemp = async () => {
      const uri = temporaryUri;
      temporaryUri = null;
      if (uri) await fs.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    };
    const downloadFile = async (
      source: { uri: string; headers: Record<string, string> },
      suffix: string,
      expected: number,
    ) => {
      temporaryUri = `${fs.cacheDirectory}room-video-${message.id}-${Date.now()}-${++videoSaveSequence}.${suffix}`;
      fileUri = temporaryUri;
      const download = fs.createDownloadResumable(source.uri, fileUri, { headers: source.headers }, data => {
        emitProgress(roomVideoSaveProgress(data.totalBytesWritten, data.totalBytesExpectedToWrite, expected));
      });
      cancelDownload = async () => { await download.cancelAsync().catch(() => undefined); };
      const ownedUri = fileUri;
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const nativeJob = download.downloadAsync();
      void nativeJob.then(() => { settled = true; }, () => { settled = true; });
      try {
        const result = await Promise.race([
          nativeJob,
          cancellation,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              void cancelDownload?.().catch(() => undefined);
              reject(new Error('Video download timed out. Please try again.'));
            }, 600000);
          }),
        ]);
        if (cancelled) return { status: 0, size: 0 };
        if (!result) throw new Error('Video download stopped. Please try again.');
        const size = result.status === 200 ? await verifiedSize(fileUri, expected) : 0;
        return { status: result.status, size };
      } finally {
        if (timer) clearTimeout(timer);
        cancelDownload = null;
        // Some native tasks do not settle on cancel. A retry must
        // be allowed immediately, and any abandoned late file must
        // be removed after its actual native settlement as well.
        if (!settled) {
          const cleanup = () => fs.deleteAsync(ownedUri, { idempotent: true }).catch(() => undefined);
          void nativeJob.then(cleanup, cleanup);
        }
      }
    };
    if (!actualBytes) {
      const source = await roomOriginalSource(roomId, message.id);
      if (cancelled) return 'cancelled';
      const original = await downloadFile(source, extension, expectedBytes);
      if (cancelled) return 'cancelled';
      actualBytes = original.size;
      // Some migrated videos retain only a playable, metadata-safe
      // server/cloud derivative. Save it only if the original no longer
      // exists (or has stale size metadata), and label the result honestly.
      if (!actualBytes && ([404, 410].includes(original.status) || original.status === 200)) {
        await discardTemp();
        if (cancelled) return 'cancelled';
        const preview = await roomVideoSource(roomId, message.id);
        if (cancelled) return 'cancelled';
        const saved = await downloadFile(preview, 'mp4', previewBytes);
        if (cancelled) return 'cancelled';
        actualBytes = saved.size;
        playbackCopy = true;
        cacheUri = null;
      }
      if (!actualBytes) throw new Error('Video could not be downloaded completely. Please try again.');
    }
    emitProgress(roomVideoSaveProgress(actualBytes, actualBytes, actualBytes));

    if (cancelled) return 'cancelled';
    try {
      await mediaLibrary.saveToLibraryAsync(fileUri);
    } catch {
      if (needsPermission) {
        const current = await mediaLibrary.getPermissionsAsync(true, ['video']).catch(() => null);
        if (current && !current.granted) return 'permission';
      }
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
    return cancelled ? 'cancelled' : playbackCopy ? 'saved-preview' : 'saved';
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
      signalCancel();
      void cancelDownload?.().catch(() => undefined);
    },
  };
}
