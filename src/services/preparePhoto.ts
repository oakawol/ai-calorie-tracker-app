import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { MEAL_PHOTO_JPEG_QUALITY, mealPhotoResize, stripJpegMetadataBase64 } from '../../shared/mealPhoto';

export const PHOTO_FORMAT_ERROR =
  'That photo could not be opened. Try another photo, or take a fresh camera photo.';

/**
 * Converts any picked or captured photo (including iPhone HEIC) to a
 * bounded JPEG with location metadata stripped, ready for scan or upload.
 * Longest side is capped so portrait photos never exceed server limits.
 */
export async function preparePhotoBase64(
  uri: string,
  width?: number,
  height?: number,
  maxSide?: number,
): Promise<string> {
  try {
    const resize = width && height ? mealPhotoResize(width, height, maxSide) : { width: 1024 };
    const compressed = await manipulateAsync(uri, resize ? [{ resize }] : [], {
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
