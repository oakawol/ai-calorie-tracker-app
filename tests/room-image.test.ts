import { describe, expect, it } from 'vitest';
import { ROOM_IMAGE_MAX_BYTES, roomImageExtension, roomImageMimeType, roomImageSizeLabel } from '../shared/roomImage';

describe('room image originals', () => {
  it('keeps a 25 MB limit for original chat photos', () => {
    expect(ROOM_IMAGE_MAX_BYTES).toBe(25 * 1024 * 1024);
  });

  it('reads the real format from the file when the picker type is missing', () => {
    expect(roomImageMimeType(null, 'file:///photo.HEIC')).toBe('image/heic');
    expect(roomImageMimeType('image/jpeg', 'file:///photo.jpg')).toBe('image/jpeg');
    expect(roomImageMimeType('image/tiff', 'file:///photo.tiff')).toBeNull();
  });

  it('names saved originals with their real extension', () => {
    expect(roomImageExtension('image/heic')).toBe('heic');
    expect(roomImageExtension('image/png')).toBe('png');
    expect(roomImageSizeLabel(4 * 1024 * 1024)).toBe('HD · 4.0 MB');
  });
});
