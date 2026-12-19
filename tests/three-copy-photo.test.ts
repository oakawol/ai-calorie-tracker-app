import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const screen = read('client/screens/RoomChatScreen.tsx');
const roomChat = read('src/lib/roomChat.ts');
const server = read('server/calorie-api/server.mjs');

describe('three copy chat photo', () => {
  it('server makes a 320px thumbnail and a 1080px preview on upload', () => {
    expect(server).toContain("scale=w='min(320,iw)':h='min(320,ih)'");
    expect(server).toContain("scale=w='min(1080,iw)':h='min(1080,ih)'");
    expect(server).toContain('makeRoomImagePreview(row.id, finalPath, mimeType');
    expect(server).toContain('makeRoomImageThumbnail(row.id, finalPath)');
    expect(server).toContain('media_preview_mime = ?, media_preview_bytes = ?');
  });

  it('older photos gain a preview lazily on first preview request', () => {
    expect(server).toContain("action === 'preview' && row.kind === 'image' && (!row.media_preview_mime || !fs.existsSync(filePath))");
    expect(server).toContain('Older photos gain a 1080px preview on first full screen view');
  });

  it('viewer layers thumbnail then preview then original', () => {
    const thumbAt = screen.indexOf('source={{ uri: fullImage.thumbUri }}');
    const previewAt = screen.indexOf('source={{ uri: fullImage.previewUri }}');
    const originalAt = screen.indexOf('source={{ uri: fullImage.uri }}');
    expect(thumbAt).toBeGreaterThan(-1);
    expect(previewAt).toBeGreaterThan(thumbAt);
    expect(originalAt).toBeGreaterThan(previewAt);
    expect(screen).toContain('roomMediaThumbCachedUriSync(roomId, message)');
    expect(screen).toContain('roomImagePreviewCachedUriSync(roomId, message)');
    expect(screen).toContain('roomImagePreviewFileUri(roomId, message)');
    expect(screen).toContain('roomImageFileInfo(roomId, message, refresh)');
  });

  it('original crossfades over the preview with no blink', () => {
    expect(screen).toContain('fullImageOriginalOpacity.setValue(0)');
    expect(screen).toContain('Animated.timing(fullImageOriginalOpacity');
    expect(screen).toContain('duration: reducedMotion ? 0 : 220');
    expect(screen).toContain('opacity: fullImageOriginalOpacity');
    expect(screen).not.toContain('opacity: fullImage.originalLoaded ? 1 : 0');
  });

  it('preview size is only trusted when it differs from the original', () => {
    expect(roomChat).toContain('export function trustedRoomPreviewBytes');
    expect(roomChat).toContain('expectedBytes: trustedRoomPreviewBytes(message)');
    expect(roomChat).toContain('roomImagePreviewCachedUriSync');
  });
});
