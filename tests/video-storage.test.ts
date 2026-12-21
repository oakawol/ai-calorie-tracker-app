import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseVideoStorageStatus,
  trustedVideoSourceUrl,
  videoStorageDetail,
  videoStorageFraction,
  videoStorageSizeLabel,
} from '../shared/videoStorage';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('private cloud video storage', () => {
  it('parses aggregate storage status and alert copy', () => {
    const status = parseVideoStorageStatus({
      configured: true,
      usedBytes: 8_600_000_000,
      reservedBytes: 20_000_000,
      freeBytes: 10_000_000_000,
      stopBytes: 9_500_000_000,
      alertLevel: 'high',
      alertLabel: '8.5 GB',
      cloudVideos: 430,
      serverVideos: 12,
    });
    expect(status?.configured).toBe(true);
    expect(status && videoStorageFraction(status)).toBeCloseTo(0.86);
    expect(videoStorageSizeLabel(8_600_000_000)).toBe('8.60 GB');
    expect(videoStorageDetail(status)).toContain('getting full');
    expect(videoStorageDetail({ ...status!, configured: false })).toContain('private server');
  });

  it('trusts only the app server and private R2 host for signed video links', () => {
    const api = 'https://oakawol.online/calorie-api';
    expect(trustedVideoSourceUrl('https://oakawol.online/calorie-api/rooms/one/messages/two/media', api)).toContain('oakawol.online');
    expect(trustedVideoSourceUrl('https://account.r2.cloudflarestorage.com/bucket/videos/file.mp4?signature=one', api)).toContain('r2.cloudflarestorage.com');
    expect(trustedVideoSourceUrl('https://example.com/video.mp4', api)).toBeNull();
    expect(trustedVideoSourceUrl('http://account.r2.cloudflarestorage.com/video.mp4', api)).toBeNull();
  });

  it('keeps phone cache first and asks the server for a fresh signed link on retry', () => {
    const roomChat = read('src/lib/roomChat.ts');
    const modal = read('client/RoomVideoModal.tsx');
    const actions = read('src/lib/roomVideoActions.ts');
    expect(roomChat).toContain('/video-url');
    expect(roomChat).toContain('roomMediaCachedUriSync(roomId, message)');
    expect(roomChat).toContain('roomVideoDownload(next.roomId, next.message)');
    expect(roomChat).toContain("headers: {}");
    expect(modal).toContain('onRetrySource');
    expect(modal).toContain('primeCache: false');
    expect(actions).toContain('roomOriginalSource(roomId, message.id)');
    expect(actions).toContain('message.originalBytes || message.bytes');
    expect(actions).not.toContain('fetchRoomVideoSource');
  });

  it('shows the storage gauge and truthful privacy copy in Settings', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('Cloud video storage');
    expect(settings).toContain('videoStorageFraction(cloudVideoStorage)');
    expect(settings).toContain('Chat photos stay on the private server.');
    expect(settings).toContain('short signed video link');
    expect(settings).toContain('Recent chat photos and videos');
  });

  it('server keeps photos local and stops cloud uploads before the free limit', () => {
    const server = read('server/calorie-api/server.mjs');
    const storage = read('server/calorie-api/video-storage.mjs');
    const compression = read('server/calorie-api/video-compression.mjs');
    expect(server).toContain('storeVideoInR2');
    expect(server).toContain("action === 'video-url'");
    expect(server).toContain('signedVideoUrl(row)');
    expect(server).toContain('runVideoStorageJobs');
    expect(server).toContain('runR2OrphanCleanup');
    expect(storage).toContain('R2_STOP_BYTES = 9_500_000_000');
    expect(storage).toContain('7_000_000_000');
    expect(storage).toContain('8_500_000_000');
    expect(compression).toContain("preset: 'veryfast'");
    expect(compression).toContain('crf: retryScale < 0.85 ? 25 : retryScale < 1 ? 24 : 23');
    expect(compression).toContain("['-c:a', 'copy']");
  });
});
