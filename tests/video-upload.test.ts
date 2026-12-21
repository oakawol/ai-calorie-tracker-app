import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  VIDEO_STORED_TARGET_BYTES,
  VIDEO_UPLOAD_PART_BYTES,
  VIDEO_UPLOAD_SOURCE_MAX_BYTES,
  parseVideoUploadRecords,
  videoUploadPartCount,
  videoUploadProgress,
} from '../shared/videoUpload';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('large foreground video upload', () => {
  it('uses 500 MB source parts of 8 MB and a 100 MB stored target', () => {
    expect(VIDEO_UPLOAD_SOURCE_MAX_BYTES).toBe(500 * 1024 * 1024);
    expect(VIDEO_UPLOAD_PART_BYTES).toBe(8 * 1024 * 1024);
    expect(VIDEO_STORED_TARGET_BYTES).toBe(100 * 1024 * 1024);
    expect(videoUploadPartCount(VIDEO_UPLOAD_SOURCE_MAX_BYTES)).toBe(63);
  });

  it('restores durable upload records with best quality default', () => {
    const records = parseVideoUploadRecords(JSON.stringify([{
      accountId: 'user one',
      clientMessageId: 'video one',
      roomId: 'room one',
      sourceUri: 'file:///documents/room-queue/video.mp4',
      sourceBytes: 1000,
      mimeType: 'video/mp4',
      fileName: 'video.mp4',
      state: 'paused',
      pausedByUser: true,
      bytesUploaded: 250,
    }]));
    expect(records).toHaveLength(1);
    expect(records[0]?.quality).toBe('best');
    expect(videoUploadProgress(records[0]!)).toBe(0.25);
  });

  it('uploads parts in foreground and reconciles on app open', () => {
    const queue = read('src/lib/videoUploadQueue.ts');
    const bridge = read('client/VideoUploadBridge.tsx');
    const chat = read('client/screens/RoomChatScreen.tsx');
    expect(queue).not.toContain('hasBackgroundVideoUploadNative');
    expect(queue).not.toContain('react-native-background-downloader');
    expect(queue).toContain('runForegroundUpload');
    expect(queue).toContain('session.partUrls[partNumber - 1]');
    expect(queue).toContain('VIDEO_UPLOAD_PART_BYTES');
    // Regression: Expo File.slice builds a Blob from bytes and
    // React Native rejects that on Android, so no part was sent.
    expect(queue).not.toContain('.slice(start, end, record.mimeType).arrayBuffer()');
    expect(queue).toContain('handle.offset = start');
    expect(queue).toContain('handle.readBytes(length)');
    expect(queue).toContain('bytes.byteLength !== length');
    expect(queue).toContain('reconcileVideoUploads');
    expect(bridge).toContain("state === 'active'");
    expect(chat).toContain('Pause video upload');
    expect(chat).toContain('Cancel video upload');
    expect(chat).toContain('Keep the app open while this video uploads.');
    expect(chat).not.toContain('continue in the background');
  });
});
