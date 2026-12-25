import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  photoOrientationActions,
  photoOrientationFromBytes,
  photoOrientationFromExifRecord,
  photoOrientationSwapsDimensions,
} from '../shared/photoOrientation';
import { roomImageNeedsSafePreview, roomImageUsesOrientedPreview } from '../shared/roomImage';

const read = (path: string) => readFileSync(path, 'utf8');

function tiff(orientation: number): number[] {
  return [
    0x49, 0x49, 42, 0, 8, 0, 0, 0,
    1, 0,
    0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0,
    0, 0, 0, 0,
  ];
}

function jpeg(orientation: number): number[] {
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff(orientation)];
  const length = exif.length + 2;
  return [0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, ...exif, 0xff, 0xd9];
}

function png(orientation: number): number[] {
  const data = tiff(orientation);
  const length = data.length;
  return [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    length >> 24, length >> 16, length >> 8, length,
    0x65, 0x58, 0x49, 0x66,
    ...data,
    0, 0, 0, 0,
  ];
}

function webp(orientation: number): number[] {
  const data = tiff(orientation);
  const chunk = [0x45, 0x58, 0x49, 0x46, data.length, 0, 0, 0, ...data];
  const riffLength = 4 + chunk.length;
  return [
    0x52, 0x49, 0x46, 0x46,
    riffLength & 0xff, riffLength >> 8, 0, 0,
    0x57, 0x45, 0x42, 0x50,
    ...chunk,
  ];
}

describe('photo orientation', () => {
  it('reads every EXIF orientation from JPEG and TIFF', () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      expect(photoOrientationFromBytes(jpeg(orientation))).toBe(orientation);
      expect(photoOrientationFromBytes(tiff(orientation))).toBe(orientation);
    }
  });

  it('reads PNG and WebP EXIF orientation', () => {
    expect(photoOrientationFromBytes(png(6))).toBe(6);
    expect(photoOrientationFromBytes(webp(8))).toBe(8);
  });

  it('reads picker and camera EXIF records', () => {
    expect(photoOrientationFromExifRecord({ Orientation: 6 })).toBe(6);
    expect(photoOrientationFromExifRecord({ orientation: '8' })).toBe(8);
    expect(photoOrientationFromExifRecord({ '{TIFF}': { Orientation: 3 } })).toBe(3);
    expect(photoOrientationFromExifRecord({ Orientation: 9 })).toBeNull();
  });

  it('maps Android pixel actions and leaves iOS native fix alone', () => {
    expect(photoOrientationActions(2, 'android')).toEqual([{ flip: 'horizontal' }]);
    expect(photoOrientationActions(3, 'android')).toEqual([{ rotate: 180 }]);
    expect(photoOrientationActions(4, 'android')).toEqual([{ flip: 'vertical' }]);
    expect(photoOrientationActions(5, 'android')).toEqual([{ rotate: 90 }, { flip: 'horizontal' }]);
    expect(photoOrientationActions(6, 'android')).toEqual([{ rotate: 90 }]);
    expect(photoOrientationActions(7, 'android')).toEqual([{ rotate: 90 }, { flip: 'vertical' }]);
    expect(photoOrientationActions(8, 'android')).toEqual([{ rotate: -90 }]);
    expect(photoOrientationActions(6, 'ios')).toEqual([]);
    expect(photoOrientationSwapsDimensions(6)).toBe(true);
    expect(photoOrientationSwapsDimensions(3)).toBe(false);
  });

  it('uses oriented preview for camera formats and keeps original download', () => {
    expect(roomImageUsesOrientedPreview('image/jpeg')).toBe(true);
    expect(roomImageUsesOrientedPreview('image/heic')).toBe(true);
    expect(roomImageUsesOrientedPreview('image/heif')).toBe(true);
    expect(roomImageUsesOrientedPreview('image/png')).toBe(false);
    expect(roomImageUsesOrientedPreview('image/gif')).toBe(false);
    expect(roomImageNeedsSafePreview('image/jpeg')).toBe(false);
    const actions = read('src/lib/roomPhotoActions.ts');
    expect(actions).toContain('roomOriginalSource(roomId, message.id)');
    expect(actions).toContain('size === expectedBytes');
    expect(actions).toContain('size = await complete(fileUri);');
  });

  it('covers food profile AI wallpaper album and chat camera paths', () => {
    const food = read('client/FoodCamera.tsx');
    expect(food).toContain('preparePhotoBase64(asset.uri, asset.width, asset.height, undefined, asset.exif)');
    expect(food).toContain('preparePhotoBase64(photo.uri, photo.width, photo.height, undefined, photo.exif)');
    expect(food).toContain("const uri = 'data:image/jpeg;base64,' + base64;");
    expect(food).toContain('jpegPreviewDimensions(base64)');
    const profile = read('client/ProfilePhotoEditor.tsx');
    expect(profile).toContain('prepareOrientedPhoto(asset.uri, { exif: asset.exif, quality: 0.92, maxSide: 1024, width: asset.width, height: asset.height })');
    expect(profile.indexOf('prepareOrientedPhoto')).toBeLessThan(profile.indexOf('{ crop:'));
    const aiChat = read('client/screens/AiChatScreen.tsx');
    expect(aiChat).toContain('preparePhotoBase64(asset.uri, asset.width, asset.height, 1024, asset.exif)');
    const coach = read('client/AiCoachVoiceModal.tsx');
    expect(coach).toContain('preparePhotoBase64(asset.uri, asset.width, asset.height, 1024, asset.exif)');
    const room = read('client/screens/RoomChatScreen.tsx');
    expect(room).toContain('preparePhotoBase64(asset.uri, asset.width, asset.height, 1600, asset.exif)');
    expect(room).not.toContain('const pickRoomIconPhoto');
    expect(room).toContain('photo.displayUri ?? photo.uri');
    expect(room).toContain('orientedPhotoDisplayUri(info.uri, { maxSide: 4096, quality: 0.94 })');
    const camera = read('client/ChatCamera.tsx');
    expect(camera).toContain('preview.displayUri ?? preview.uri');
    expect(camera).toContain('photo.displayUri ?? photo.uri');
  });

  it('keeps fullscreen fill glass controls zoom swipe and download', () => {
    const room = read('client/screens/RoomChatScreen.tsx');
    expect(room).toContain('presentationStyle="fullScreen"');
    expect(room).toContain('resizeMode="cover"');
    expect(room).toContain('of ${fullImage.album.length}');
    expect(room).toContain('Save photo to Gallery');
    expect(room).toContain('createPhotoViewerGestures');
    expect(room).toContain('navigateFullImageRef.current(direction)');
  });

  it('bakes server preview thumbnail wallpaper icon profile and meal orientation', () => {
    const server = read('server/calorie-api/server.mjs');
    expect(server).toContain("'-y', '-autorotate', '1', '-i', sourcePath, '-frames:v', '1'");
    expect(server).toContain("min(2048,iw)");
    expect(server).toContain('normalizeOrientedImageBuffer(rawBuffer, mimeType, 1600)');
    expect(server).toContain('normalizeOrientedImageBuffer(rawBuffer, mimeType, 512)');
    expect(server).toContain('async function normalizeProfilePhotoBuffer(buffer, mimeType, maxSide = 1024, jpegQuality = 3)');
    expect(server).toContain("for (const [side, quality] of [[1024, 3], [1024, 5], [768, 7], [512, 9]])");
    expect(server).toContain('normalizeProfilePhotoBuffer(source, mimeType, side, quality)');
    expect(server).toContain("for (const [side, quality] of [[1280, 2], [1280, 5], [1024, 7], [800, 10], [640, 12]])");
    expect(server).toContain("normalizeOrientedImageBuffer(buffer, 'image/jpeg', side, quality)");
    expect(server).toContain('ensureOrientedRoomAsset');
  });
});
