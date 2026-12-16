import { describe, expect, it } from 'vitest';
import { detectRoomImageMimeType, isRoomStickerImage, normalizeRoomImageMimeType, resolveRoomImageMimeType, ROOM_IMAGE_MAX_BYTES, roomImageExtension, roomImageFormatLabel, roomImageFullLabel, roomImageMimeType, roomImageSizeLabel } from '../shared/roomImage';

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
    expect(roomImageMimeType('image/tiff', 'file:///photo.tiff')).toBe('image/tiff');
    expect(roomImageMimeType('IMAGE/JPG; charset=binary', 'file:///photo.heic')).toBe('image/jpeg');
    expect(roomImageMimeType('application/octet-stream', 'file:///My%20Photo.JPEG?download=1')).toBe('image/jpeg');
    expect(normalizeRoomImageMimeType('image/pjpeg')).toBe('image/jpeg');
    expect(normalizeRoomImageMimeType('image/x-png')).toBe('image/png');
  });

  it('detects JPEG PNG WebP GIF HEIC HEIF and AVIF from signatures', () => {
    const ascii = (value: string) => [...value].map(char => char.charCodeAt(0));
    expect(detectRoomImageMimeType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectRoomImageMimeType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(detectRoomImageMimeType(Uint8Array.from([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]))).toBe('image/webp');
    expect(detectRoomImageMimeType(Uint8Array.from(ascii('GIF89a')))).toBe('image/gif');
    expect(detectRoomImageMimeType(Uint8Array.from([0, 0, 0, 24, ...ascii('ftypheic')]))).toBe('image/heic');
    expect(detectRoomImageMimeType(Uint8Array.from([0, 0, 0, 24, ...ascii('ftypmif1')]))).toBe('image/heif');
    expect(detectRoomImageMimeType(Uint8Array.from([0, 0, 0, 24, ...ascii('ftypavif')]))).toBe('image/avif');
    expect(detectRoomImageMimeType(Uint8Array.from([0, 0, 0, 32, ...ascii('ftypisom'), 0, 0, 0, 0, ...ascii('heic')]))).toBe('image/heic');
    expect(detectRoomImageMimeType(Uint8Array.from(ascii('not an image')))).toBeNull();
  });

  it('uses signature before MIME and extension', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1]);
    expect(resolveRoomImageMimeType({ bytes: jpeg, mimeType: 'image/heic', fileName: 'photo.HEIC' })).toBe('image/jpeg');
    expect(resolveRoomImageMimeType({ mimeType: 'image/jpg', fileName: 'photo.png' })).toBe('image/jpeg');
    expect(resolveRoomImageMimeType({ mimeType: 'application/octet-stream', fileName: 'photo.WEBP' })).toBe('image/webp');
    expect(resolveRoomImageMimeType({ mimeType: 'application/octet-stream', uri: 'file:///photo.AVIF' })).toBe('image/avif');
    expect(roomImageFormatLabel('image/jpg')).toBe('JPEG');
    expect(roomImageFormatLabel('image/heic')).toBe('HEIC');
  });

  it('names saved originals with their real extension', () => {
    expect(roomImageExtension('image/heic')).toBe('heic');
    expect(roomImageExtension('image/png')).toBe('png');
    expect(roomImageExtension('image/jpg')).toBe('jpg');
    expect(roomImageExtension('application/octet-stream', 'photo.JPEG')).toBe('jpg');
    expect(roomImageExtension(null, 'photo.HEIC')).toBe('heic');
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
