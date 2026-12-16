import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  roomVideoExtension,
  roomVideoFullLabel,
  roomVideoSaveProgress,
} from '../shared/roomVideoSave';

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

  it('puts orange Save video first for own and other ready videos', () => {
    expect(overlay).toContain("message.kind === 'video'");
    expect(overlay).toContain("message.mediaStatus !== 'processing'");
    expect(overlay).toContain('>Save video</Text>');
    expect(overlay.indexOf('>Save video</Text>')).toBeLessThan(overlay.indexOf('>Reply</Text>'));
    expect(roomChat).toContain('openFullVideo(actionFor, true)');
    expect(roomChat).toContain("message.kind === 'video') void hapticStrongSelection()");
  });

  it('opens full screen with download progress cancel permission and saved states', () => {
    expect(roomChat).toContain('onOpen={openFullVideo}');
    expect(roomProfile).toContain('<RoomVideoModal');
    expect(modal).toContain('Original stored video');
    expect(modal).toContain('Save to Gallery');
    expect(modal).toContain('Saving video…');
    expect(modal).toContain('Cancel saving video');
    expect(modal).toContain('Saved to Gallery');
    expect(modal).toContain('Original quality saved');
    expect(modal).toContain('Gallery permission is off');
    expect(modal).toContain('Open Settings');
    expect(modal).toContain("dark ? '#000000' : '#FFFFFF'");
    expect(modal).toContain('hapticStrongSelection');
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
