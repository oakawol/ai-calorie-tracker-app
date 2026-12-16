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
  options: { exif?: unknown; quality?: number } = {},
) {
  const orientation = await readPhotoOrientation(uri, options.exif);
  return manipulateAsync(uri, orientationActions(orientation), {
    compress: options.quality ?? 1,
    format: SaveFormat.JPEG,
  });
}

export async function orientedPhotoDisplayUri(
  uri: string,
  options: { exif?: unknown; maxSide?: number; quality?: number } = {},
): Promise<string> {
  const normalized = await prepareOrientedPhoto(uri, {
    exif: options.exif,
    quality: options.quality ?? 0.92,
  });
  const maxSide = options.maxSide;
  if (!maxSide) return normalized.uri;
  const resize = mealPhotoResize(normalized.width, normalized.height, maxSide);
  if (!resize) return normalized.uri;
  const resized = await manipulateAsync(normalized.uri, [{ resize }], {
    compress: options.quality ?? 0.92,
    format: SaveFormat.JPEG,
  });
  return resized.uri;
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
  try {
    const normalized = await prepareOrientedPhoto(uri, { exif, quality: 1 });
    const resize = normalized.width > 0 && normalized.height > 0
      ? mealPhotoResize(normalized.width, normalized.height, maxSide)
      : (width && height ? mealPhotoResize(width, height, maxSide) : { width: 1024 });
    const compressed = await manipulateAsync(normalized.uri, resize ? [{ resize }] : [], {
      compress: MEAL_PHOTO_JPEG_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    });
    if (!compressed.base64) throw new Error(PHOTO_FORMAT_ERROR);
    return stripJpegMetadataBase64(compressed.base64);
  } catch (error) {
    if (error instanceof Error && error.message === PHOTO_FORMAT_ERROR) throw error;
    throw new Error(PHOTO_FORMAT_ERROR);
  }
}
