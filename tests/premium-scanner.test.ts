import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFoodCameraSession, jpegPreviewDimensions } from '../client/foodCameraSession';

const camera = readFileSync('client/FoodCamera.tsx', 'utf8');

describe('food camera operation coordinator', () => {
  it('prevents duplicate shutter, gallery and analyze operations until completion', () => {
    const session = createFoodCameraSession(true);
    const capture = session.begin();
    expect(capture).not.toBeNull();
    expect(session.busy()).toBe(true);
    expect(session.begin()).toBeNull();
    expect(session.isCurrent(capture!)).toBe(true);
    expect(session.finish(capture!)).toBe(true);
    expect(session.busy()).toBe(false);
    const next = session.begin();
    expect(next).not.toBe(capture);
    expect(session.finish(capture!)).toBe(false);
    expect(session.isCurrent(next!)).toBe(true);
  });

  it('ignores native gallery or compression results from a previous presentation', () => {
    const session = createFoodCameraSession(true);
    const gallery = session.begin()!;
    session.close();
    expect(session.isOpen()).toBe(false);
    expect(session.isCurrent(gallery)).toBe(false);
    expect(session.begin()).toBeNull();
    session.open();
    const newCapture = session.begin()!;
    expect(session.isCurrent(gallery)).toBe(false);
    expect(session.finish(gallery)).toBe(false);
    expect(session.isCurrent(newCapture)).toBe(true);
    expect(session.finish(newCapture)).toBe(true);
  });

  it('permits retries after cancellation or failure but never unlocks a newer operation', () => {
    const session = createFoodCameraSession(false);
    expect(session.begin()).toBeNull();
    session.open();
    const token = session.begin()!;
    expect(session.finish(token)).toBe(true);
    const retry = session.begin()!;
    expect(session.finish(token)).toBe(false);
    expect(session.busy()).toBe(true);
    expect(session.finish(retry)).toBe(true);
  });
});

describe('scanner preview dimensions', () => {
  function jpeg(width: number, height: number, marker = 0xc0) {
    return Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0, 4, 0x11, 0x22, // sample APP segment
      0xff, marker, 0, 11, 8,
      height >> 8, height & 255, width >> 8, width & 255,
      1, 1, 0x11, 0,
      0xff, 0xd9,
    ]).toString('base64');
  }

  it('reads the oriented output aspect instead of the unrotated source aspect', () => {
    expect(jpegPreviewDimensions(jpeg(720, 1280))).toEqual({ width: 720, height: 1280 });
    expect(jpegPreviewDimensions(jpeg(1280, 720, 0xc2))).toEqual({ width: 1280, height: 720 });
  });

  it('rejects invalid, truncated and zero-size data without breaking preview', () => {
    expect(jpegPreviewDimensions('not-a-jpeg')).toBeNull();
    expect(jpegPreviewDimensions(Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 22, 8]).toString('base64'))).toBeNull();
    expect(jpegPreviewDimensions(jpeg(0, 1280))).toBeNull();
  });
});

describe('scanner presentation wiring', () => {
  it('waits for native CameraView readiness, blocks repeat actions and never mounts while backgrounded', () => {
    expect(camera).toContain('cameraActive && <CameraView');
    expect(camera).toContain('onCameraReady={() =>');
    expect(camera).toContain('onMountError={() =>');
    expect(camera).toContain('if (!cameraReadyRef.current || !cameraRef.current || !cameraActive) return;');
    expect(camera).toContain('disabled={busy || !cameraReady}');
    expect(camera).toContain("session.begin('capture')");
    expect(camera).toContain("session.begin('gallery')");
    expect(camera).toContain("session.begin('analyze')");
    expect(camera).toContain('if (!session.isCurrent(token)) return;');
    expect(camera).toContain('session.close()');
  });

  it('opens the native gallery once presentation is ready, never prompts camera on a selected photo', () => {
    expect(camera).toContain('onShow={() =>');
    expect(camera).not.toContain('void pickGallery(); }, 350');
    expect(camera).toContain('!captured && !galleryFirst && !busy');
    expect(camera).toContain('permissionRequested.current = true');
    expect(camera).toContain('if (!file) { finish(); return; }');
    expect(camera).toContain('input.oncancel = finish');
  });

  it('keeps photo controls compact, whole-image inspection and the exact scanner payload', () => {
    expect(camera).toContain('maxHeight: 84');
    expect(camera).toContain('resizeMode="contain" resizeMethod="scale"');
    expect(camera).not.toContain('blurRadius={28}');
    expect(camera.match(/source=\{\{ uri: captured\.uri \}\}/g)).toHaveLength(1);
    expect(camera).toContain("animationType={reducedMotion ? 'none' : 'slide'}");
    expect(camera).toContain('onAnalyze(captured.base64, captured.dataUri)');
    expect(camera).toContain('preparePhotoBase64(asset.uri, asset.width, asset.height, undefined, asset.exif)');
    expect(camera).toContain('preparePhotoBase64(photo.uri, photo.width, photo.height, undefined, photo.exif)');
  });
});
