import { describe, expect, it } from 'vitest';
import { isRoomStickerImage, ROOM_IMAGE_MAX_BYTES, roomImageExtension, roomImageFullLabel, roomImageMimeType, roomImageSizeLabel } from '../shared/roomImage';

describe('room image originals', () => {
  it('keeps a 25 MB limit for original chat photos', () => {
    expect(ROOM_IMAGE_MAX_BYTES).toBe(25 * 1024 * 1024);
  });

  it('reads the real format from the file when the picker type is missing', () => {
    expect(roomImageMimeType(null, 'file:///photo.HEIC')).toBe('image/heic');
    expect(roomImageMimeType('image/jpeg', 'file:///photo.jpg')).toBe('image/jpeg');
    expect(roomImageMimeType('image/tiff', 'file:///photo.tiff')).toBe('image/tiff');
    expect(roomImageMimeType(null, 'file:///photo.bmp')).toBe('image/bmp');
    expect(roomImageMimeType(null, 'file:///photo.svg')).toBe('image/svg+xml');
  });

  it('names saved originals with their real extension', () => {
    expect(roomImageExtension('image/heic')).toBe('heic');
    expect(roomImageExtension('image/png')).toBe('png');
    expect(roomImageSizeLabel(4 * 1024 * 1024)).toBe('HD · 4.0 MB');
  });

  it('shows size and dimensions only in the full photo label', () => {
    expect(roomImageFullLabel({ bytes: Math.round(4.4 * 1024 * 1024), width: 3024, height: 4032 })).toBe('HD · 4.4 MB · 3024 × 4032');
    expect(roomImageFullLabel({ bytes: 0 })).toBe('HD');
  });

  it('treats small transparent style images as stickers', () => {
    expect(isRoomStickerImage({ mimeType: 'image/png', width: 512, height: 512 })).toBe(true);
    expect(isRoomStickerImage({ mimeType: 'image/webp', width: 640, height: 480 })).toBe(true);
    expect(isRoomStickerImage({ mimeType: 'image/jpeg', width: 512, height: 512 })).toBe(false);
    expect(isRoomStickerImage({ mimeType: 'image/png', width: 3024, height: 4032 })).toBe(false);
  });
});
