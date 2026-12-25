import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  roomVideoExtension,
  roomVideoChatBadgeLabel,
  roomVideoChatSizeLabel,
  roomVideoFullLabel,
  roomVideoSaveProgress,
} from '../shared/roomVideoSave';
import {
  formatRoomVideoTime,
  nextRoomVideoSpeed,
  roomVideoSeekTime,
} from '../shared/roomVideoPlayback';

const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomProfile = readFileSync('client/RoomProfile.tsx', 'utf8');
const modal = readFileSync('client/RoomVideoModal.tsx', 'utf8');
const actions = readFileSync('src/lib/roomVideoActions.ts', 'utf8');

describe('chat video save', () => {
  it('labels the original stored video exactly', () => {
    expect(roomVideoFullLabel({ width: 1920, height: 1080, bytes: 18.4 * 1024 * 1024, durationMs: 42000 }))
      .toBe('1080p · 18.4 MB · 0:42');
    expect(roomVideoExtension('video/quicktime')).toBe('mov');
    expect(roomVideoSaveProgress(50, 100)).toEqual({ writtenBytes: 50, totalBytes: 100, fraction: 0.5 });
  });

  it('shows one top-right duration and whole original-size badge with no codec', () => {
    const MB = 1024 * 1024;
    expect(roomVideoChatBadgeLabel({ durationMs: 8000, originalBytes: 8.4 * MB, bytes: MB })).toBe('0:08 · 8 MB');
    expect(roomVideoChatBadgeLabel({ durationMs: 8000, originalBytes: 0, bytes: 512 * 1024 })).toBe('0:08 · 512 KB');
    expect(roomVideoChatBadgeLabel({ durationMs: 8000, originalBytes: NaN, bytes: 1.6 * MB })).toBe('0:08 · 2 MB');
    expect(roomVideoChatBadgeLabel({ durationMs: 8000, originalBytes: -1, bytes: 0 })).toBe('0:08');
    expect(roomVideoChatSizeLabel({ bytes: 300 })).toBe('300 B');
    expect(roomVideoChatSizeLabel({ bytes: Infinity })).toBe('');
    const bubble = roomChat.slice(roomChat.indexOf('function VideoBubble('), roomChat.indexOf('function SheetModal('));
    expect(bubble).toContain('{roomVideoChatBadgeLabel(message)}');
    expect(bubble).toContain("right: 8, top: 8");
    expect(bubble).not.toContain('message.formatLabel');
    expect(bubble).not.toContain('left: 8, bottom: 8');
  });

  it('puts orange Save video first for own and other ready videos', () => {
    expect(overlay).toContain("message.kind === 'video'");
    expect(overlay).toContain("message.mediaStatus !== 'processing'");
    expect(overlay).toContain('>Save video</Text>');
    expect(overlay.indexOf('>Save video</Text>')).toBeLessThan(overlay.indexOf('>Reply</Text>'));
    expect(roomChat).toContain('openFullVideo(latest, true)');
    expect(roomChat).toContain("message.kind === 'video') void hapticStrongSelection()");
  });

  it('opens edge to edge full screen with one speed button and saving overlay states', () => {
    expect(roomChat).toContain('onOpen={openFullVideoRef.current}');
    expect(roomProfile).toContain('<RoomVideoModal');
    expect(modal).not.toContain('Original stored video');
    expect(modal).not.toContain('>Save to Gallery</Text>');
    expect(modal).toContain('contentFit="contain"');
    expect(modal).not.toContain('contentFit="cover"');
    expect(modal).toContain('nativeControls={false}');
    expect(modal).toContain('accessibilityLabel={`Video speed ${speed}x`}');
    expect(modal).toContain('nextRoomVideoSpeed(speedRef.current)');
    expect(modal).toContain('player.playbackRate = nextSpeed');
    expect(modal).toContain('preservesPitch = true');
    expect(modal).toContain('timeUpdateEventInterval = 0.1');
    expect(modal).toContain('accessibilityLabel="Video seek bar"');
    expect(modal).toContain('onTouchMove');
    expect(modal).toContain('Saving video');
    expect(modal).toContain('Cancel saving video');
    expect(modal).toContain('Saved to Gallery');
    expect(modal).toContain('Gallery permission is off');
    expect(modal).toContain('Open Settings');
    expect(modal).toContain("dark ? '#000000' : '#FFFFFF'");
    expect(modal).toContain('hapticStrongSelection');
  });

  it('cycles one speed button through 1x 2x 3x and formats seek time', () => {
    expect(nextRoomVideoSpeed(1)).toBe(2);
    expect(nextRoomVideoSpeed(2)).toBe(3);
    expect(nextRoomVideoSpeed(3)).toBe(1);
    expect(formatRoomVideoTime(5)).toBe('0:05');
    expect(formatRoomVideoTime(65)).toBe('1:05');
    expect(formatRoomVideoTime(3661)).toBe('1:01:01');
    expect(roomVideoSeekTime(0.5, 42)).toBe(21);
    expect(roomVideoSeekTime(2, 42)).toBe(42);
    expect(roomVideoSeekTime(-1, 42)).toBe(0);
  });

  it('downloads the stored original with real progress and cancellation', () => {
    expect(actions).toContain("requestPermissionsAsync(true, ['video'])");
    expect(actions).toContain('createDownloadResumable');
    expect(actions).toContain('data.totalBytesWritten');
    expect(actions).toContain('download.cancelAsync()');
    expect(actions).toContain('saveToLibraryAsync(fileUri)');
    expect(actions).toContain("return 'permission'");
    expect(actions).toContain("return 'cancelled'");
  });
});
