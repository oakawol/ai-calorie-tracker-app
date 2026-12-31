import { Platform } from 'react-native';
import { FlipType, manipulateAsync, SaveFormat, type Action } from 'expo-image-manipulator';
import {
  base64ToBytes,
  MEAL_PHOTO_JPEG_QUALITY,
  mealPhotoResize,
  stripJpegMetadataBase64,
} from '../../shared/mealPhoto';
import {
  photoOrientationActions,
  photoOrientationFromBytes,
  photoOrientationFromExifRecord,
} from '../../shared/photoOrientation';

export const PHOTO_FORMAT_ERROR =
  'That photo could not be opened. Try another photo, or take a fresh camera photo.';

async function readPhotoOrientation(uri: string, exif?: unknown): Promise<number | null> {
  const fromRecord = photoOrientationFromExifRecord(exif);
  if (fromRecord) return fromRecord;
  try {
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      if (comma < 0) return null;
      const encoded = uri.slice(comma + 1, comma + 1 + 350000);
      return photoOrientationFromBytes(base64ToBytes(encoded.slice(0, encoded.length - (encoded.length % 4))));
    }
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    if (!file.exists || !(file.size ?? 0)) return null;
    const handle = file.open();
    try {
      return photoOrientationFromBytes(handle.readBytes(262144));
    } finally {
      handle.close();
    }
  } catch {
    return null;
  }
}

function orientationActions(orientation: number | null): Action[] {
  return photoOrientationActions(orientation, Platform.OS).map(action => (
    'flip' in action
      ? { flip: action.flip === 'horizontal' ? FlipType.Horizontal : FlipType.Vertical }
      : action
  ));
}

export async function prepareOrientedPhoto(
  uri: string,
  options: { exif?: unknown; quality?: number; maxSide?: number; width?: number; height?: number } = {},
) {
  const orientation = await readPhotoOrientation(uri, options.exif);
  const actions = orientationActions(orientation);
  if (options.maxSide && options.width && options.height) {
    const dims = orientedDimensions(options.width, options.height, orientation);
    const scale = Math.min(1, options.maxSide / Math.max(dims.width, dims.height));
    if (scale < 1) actions.push({ resize: { width: Math.round(dims.width * scale), height: Math.round(dims.height * scale) } });
  }
  return manipulateAsync(uri, actions, {
    compress: options.quality ?? 1,
    format: SaveFormat.JPEG,
  });
}

function orientedDimensions(width: number, height: number, orientation: number | null | undefined): { width: number; height: number } {
  if (orientation && orientation >= 5 && orientation <= 8) return { width: height, height: width };
  return { width, height };
}

// Manipulator writes a new cache JPEG even when callers only request base64.
// Only remove a distinct output we created, never the user's source or the
// URI that is handed to a display component.
export async function discardManipulatedPhoto(uri: string, source: string, keep?: string) {
  if (Platform.OS === 'web' || !uri.startsWith('file://') || uri === source || uri === keep) return;
  try {
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch { /* clean up is best effort; a valid encoded result still wins */ }
}

export async function orientedPhotoDisplayUri(
  uri: string,
  options: { exif?: unknown; maxSide?: number; quality?: number; width?: number; height?: number } = {},
): Promise<string> {
  const orientation = await readPhotoOrientation(uri, options.exif);
  const actions = orientationActions(orientation);
  const maxSide = options.maxSide;
  const compress = options.quality ?? 0.92;
  if (maxSide && options.width && options.height && options.width > 0 && options.height > 0) {
    const dim = orientedDimensions(options.width, options.height, orientation);
    const resize = mealPhotoResize(dim.width, dim.height, maxSide);
    const result = await manipulateAsync(uri, resize ? [...actions, { resize }] : actions, {
      compress,
      format: SaveFormat.JPEG,
    });
    return result.uri;
  }
  const normalized = await manipulateAsync(uri, actions, {
    compress,
    format: SaveFormat.JPEG,
  });
  if (!maxSide) return normalized.uri;
  const resize = mealPhotoResize(normalized.width, normalized.height, maxSide);
  if (!resize) return normalized.uri;
  let keptUri: string | undefined;
  try {
    const resized = await manipulateAsync(normalized.uri, [{ resize }], {
      compress,
      format: SaveFormat.JPEG,
    });
    keptUri = resized.uri;
    return keptUri;
  } finally {
    await discardManipulatedPhoto(normalized.uri, uri, keptUri);
  }
}

/**
 * Converts any picked or captured photo (including iPhone HEIC) to a
 * bounded JPEG with location metadata stripped, ready for scan or upload.
 * EXIF orientation is baked into pixels before resize and compression.
 * Longest side is capped so portrait photos never exceed server limits.
 */
export async function preparePhotoBase64(
  uri: string,
  width?: number,
  height?: number,
  maxSide?: number,
  exif?: unknown,
): Promise<string> {
  const generatedUris = new Set<string>();
  try {
    const orientation = await readPhotoOrientation(uri, exif);
    const actions = orientationActions(orientation);
    if (width && height && width > 0 && height > 0) {
      const dim = orientedDimensions(width, height, orientation);
      const resize = mealPhotoResize(dim.width, dim.height, maxSide);
      const compressed = await manipulateAsync(uri, resize ? [...actions, { resize }] : actions, {
        compress: MEAL_PHOTO_JPEG_QUALITY,
        format: SaveFormat.JPEG,
        base64: true,
      });
      generatedUris.add(compressed.uri);
      if (!compressed.base64) throw new Error(PHOTO_FORMAT_ERROR);
      return stripJpegMetadataBase64(compressed.base64);
    }
    // Orientation was already read above. Unknown dimensions still
    // require a normalization pass, but not another EXIF/file read.
    const normalized = await manipulateAsync(uri, actions, { compress: 1, format: SaveFormat.JPEG });
    generatedUris.add(normalized.uri);
    const resize = normalized.width > 0 && normalized.height > 0
      ? mealPhotoResize(normalized.width, normalized.height, maxSide)
      : { width: 1024 };
    const compressed = await manipulateAsync(normalized.uri, resize ? [{ resize }] : [], {
      compress: MEAL_PHOTO_JPEG_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    });
    generatedUris.add(compressed.uri);
    if (!compressed.base64) throw new Error(PHOTO_FORMAT_ERROR);
    return stripJpegMetadataBase64(compressed.base64);
  } catch (error) {
    if (error instanceof Error && error.message === PHOTO_FORMAT_ERROR) throw error;
    throw new Error(PHOTO_FORMAT_ERROR);
  } finally {
    for (const generated of generatedUris) await discardManipulatedPhoto(generated, uri);
  }
}
