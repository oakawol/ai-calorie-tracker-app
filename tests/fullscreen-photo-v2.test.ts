import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const screen = read('client/screens/RoomChatScreen.tsx');
const viewer = screen.slice(screen.indexOf('<Modal visible={!!fullImage}'));
const gestures = read('client/photoViewerGestures.ts');
const photoActions = read('src/lib/roomPhotoActions.ts');

describe('fullscreen photo v2', () => {
  it('fits the whole photo with transparent glass controls', () => {
    expect(viewer).toContain('presentationStyle="fullScreen"');
    expect(viewer).toContain("position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden'");
    expect(viewer.match(/resizeMode="contain"/g)).toHaveLength(3);
    expect(viewer).not.toContain('resizeMode="cover"');
    expect(viewer).toContain("backgroundColor: 'rgba(255,255,255,0.16)'");
    expect(viewer).toContain("borderColor: 'rgba(255,255,255,0.42)'");
    expect(viewer).toContain('of ${fullImage.album.length}');
    expect(viewer).toContain("'1 of 1'");
    expect(viewer).toContain('Reply to this photo');
    expect(viewer).toContain('accessibilityLabel="Save photo to Gallery"');
    expect(viewer).toContain('right: 16, top: insets.top + 12');
  });

  it('removes only the technical viewer badges', () => {
    expect(viewer).not.toContain('detected</Text>');
    expect(viewer).not.toContain('Preview · loading original');
    expect(viewer).not.toContain('Original quality');
    expect(viewer).not.toContain('Save original to Gallery');
    expect(viewer).toContain('Previous photo');
    expect(viewer).toContain('Next photo');
    expect(screen).toContain('detectedMimeType: info.mimeType');
    expect(screen).toContain('roomImageUsesSafePreview(message)');
  });

  it('keeps swipe pinch pan double tap and tap to hide controls', () => {
    expect(gestures).toContain('viewerSwipeDirection(x, y)');
    expect(screen).toContain('navigateFullImageRef.current(direction)');
    expect(screen).toContain('buildViewerAlbum(message, album, messagesRef.current)');
    expect(screen).toContain('viewerCanPrev(fullImage.album, fullImage.message.id)');
    expect(screen).toContain('viewerCanNext(fullImage.album, fullImage.message.id)');
    expect(gestures).toContain('updatePinch(s, touches)');
    expect(gestures).toContain('updateOne(s, touch)');
    expect(viewer).toContain('onStartShouldSetResponder={() => true}');
    expect(viewer).toContain('onTouchMove={event => fullImageGestures.move(renderedFullImageRequest, event)}');
    expect(screen).toContain('fullImageViewportRef.current ?? fullImageWindowRef.current');
    expect(screen).toContain('now - fullImageLastTapRef.current < 300');
    expect(screen).toContain('fullImageScaleValueRef.current = 2.5');
    expect(screen).toContain('setFullImageControls(!fullImageControlsVisibleRef.current)');
    expect(viewer).toContain("pointerEvents={fullImageControlsVisible ? 'box-none' : 'none'}");
    expect(viewer).toContain('opacity: fullImageControlsOpacity');
  });

  it('saves the original with real progress and permission state', () => {
    expect(viewer).toContain('Saving · {Math.round(fullImageSaveProgress.fraction * 100)}%');
    expect(viewer).toContain('Saved to Gallery');
    expect(viewer).toContain('Gallery permission is off');
    expect(viewer).toContain('Open Settings');
    expect(photoActions).toContain('createDownloadResumable');
    expect(photoActions).toContain('roomOriginalSource(roomId, message.id)');
    expect(photoActions).toContain("requestPermissionsAsync(true, ['photo'])");
    expect(photoActions).toContain('saveToLibraryAsync(fileUri)');
    expect(photoActions).toContain("return 'permission'");
  });
});
