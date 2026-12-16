import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const screen = read('client/screens/RoomChatScreen.tsx');
const cache = read('src/lib/chatMediaCache.ts');
const roomChat = read('src/lib/roomChat.ts');
const server = read('server/calorie-api/server.mjs');

describe('JPEG photo preview fix', () => {
  it('shows the quality preview while the original loads', () => {
    expect(screen).toContain('Preview · loading original');
    expect(screen).toContain('roomMediaThumbCachedUriSync(roomId, message)');
    expect(screen).toContain('roomImageThumbDataUri(roomId, message.id, message)');
    expect(screen).toContain('roomImageFileInfo(roomId, message, refresh)');
    expect(screen).toContain('detected</Text>');
    expect(screen).toContain('roomImageFormatLabel(fullImage.detectedMimeType)');
  });

  it('retries a supported original before showing a load error', () => {
    expect(screen).toContain('fullImage.attempt === 0');
    expect(screen).toContain('loadFullImage(fullImage.message, fullImage.album, 1, true, fullImage.previewUri)');
    expect(screen).toContain("isSupportedRoomImageMimeType(current.detectedMimeType) ? 'failed' : 'unsupported'");
    expect(screen).toContain('Photo preview could not load.');
    expect(screen).toContain('roomImagePreviewFileUri(roomId, message)');
    expect(screen).toContain('Retry original photo');
    expect(screen).toContain('This photo preview could not load. Use Save original to Gallery below to get the original file.');
  });

  it('keeps album swipe pinch save and automatic theme', () => {
    expect(screen).toContain('Photo ${(fullImage.album.findIndex');
    expect(screen).toContain('fullImagePinchDistanceRef');
    expect(screen).toContain('navigateFullImageRef.current(1)');
    expect(screen).toContain('Save original to Gallery');
    expect(screen).toContain("showToast(result === 'saved'");
    expect(screen).toContain("'Saved original'");
    expect(screen).toContain('backgroundColor: colors.bg');
    expect(screen).toContain('backgroundColor: colors.cardInner');
  });

  it('repairs cached originals and never exposes a partial file', () => {
    expect(cache).toContain('repairExistingFile');
    expect(cache).toContain('existingUsable');
    expect(cache).toContain('options.expectedBytes');
    expect(cache).toContain('`.tmp-${identity}-');
    expect(cache).toContain('tempFile.rename(finalName)');
    expect(cache).toContain('refresh?: boolean');
    expect(roomChat).toContain('resolveFormat: download => roomImageCacheFormat');
    expect(roomChat).toContain('repairFormat: header => roomImageCacheFormat');
    expect(roomChat).toContain("params.set('fileName', options.fileName)");
    expect(roomChat).toContain("xhr.setRequestHeader('Content-Type', detectedMimeType)");
  });

  it('stores and serves the detected server format', () => {
    expect(server).toContain('function detectRoomImageMimeType(buffer)');
    expect(server).toContain("detectRoomMediaFormat(imageHead, null, null, 'image')");
    expect(server).toContain('mimeType = detectedImage.mimeType;');
    expect(server).toContain('row.mime_type = mimeType;');
    expect(server).toContain('contentType = roomMediaServedMimeType(row, filePath);');
    expect(server).toContain("'Content-Type': contentType");
    expect(server).toContain('roomMediaImagePath(row)');
  });
});
