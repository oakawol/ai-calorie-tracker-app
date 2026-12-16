import { describe, expect, it } from 'vitest';
import {
  classifyRoomMediaFile,
  roomMediaFormatsForKind,
  ROOM_MEDIA_LIMITS,
} from '../shared/roomMediaFormats';
import { roomImageNeedsSafePreview } from '../shared/roomImage';
import { parseQueuedRoomEntries } from '../shared/roomChatLogic';

describe('all room media formats', () => {
  it('includes every approved photo format', () => {
    expect(roomMediaFormatsForKind('image').map(format => format.label)).toEqual([
      'JPEG', 'PNG', 'WebP', 'HEIC', 'HEIF', 'AVIF', 'GIF', 'TIFF', 'BMP', 'SVG',
    ]);
  });

  it('includes every approved video container', () => {
    expect(roomMediaFormatsForKind('video').map(format => format.label)).toEqual([
      'MP4', 'MOV', 'M4V', 'WebM', 'MKV', 'AVI', '3GP', 'MPEG', 'TS',
    ]);
  });

  it('includes every approved audio format', () => {
    expect(roomMediaFormatsForKind('audio').map(format => format.label)).toEqual([
      'MP3', 'M4A', 'AAC', 'WAV', 'OGG', 'Opus', 'FLAC', 'AMR', 'AIFF', 'WebM audio',
    ]);
  });

  it('includes every approved document format', () => {
    const labels = roomMediaFormatsForKind('document').map(format => format.label);
    for (const label of ['PDF', 'DOC', 'DOCX', 'XLS', 'XLSX', 'PPT', 'PPTX', 'TXT', 'ZIP']) {
      expect(labels).toContain(label);
    }
  });

  it('classifies by name and mime with safe aliases', () => {
    expect(classifyRoomMediaFile('application/octet-stream', 'scan.TIF')?.mimeType).toBe('image/tiff');
    expect(classifyRoomMediaFile('video/x-matroska', 'clip.bin')?.extension).toBe('mkv');
    expect(classifyRoomMediaFile('audio/x-flac', 'song.bin')?.mimeType).toBe('audio/flac');
    expect(classifyRoomMediaFile('audio/webm', 'voice.webm')?.kind).toBe('audio');
    expect(classifyRoomMediaFile('video/webm', 'clip.webm')?.kind).toBe('video');
    expect(classifyRoomMediaFile('application/x-zip-compressed', 'files.zip')?.mimeType).toBe('application/zip');
  });

  it('marks phone unsafe photo formats for safe preview', () => {
    expect(roomImageNeedsSafePreview('image/tiff')).toBe(true);
    expect(roomImageNeedsSafePreview('image/bmp')).toBe(true);
    expect(roomImageNeedsSafePreview('image/svg+xml')).toBe(true);
    expect(roomImageNeedsSafePreview('image/avif')).toBe(true);
    expect(roomImageNeedsSafePreview('image/jpeg')).toBe(false);
  });

  it('keeps clear size limits', () => {
    expect(ROOM_MEDIA_LIMITS.image).toBe(25 * 1024 * 1024);
    expect(ROOM_MEDIA_LIMITS.video).toBe(500 * 1024 * 1024);
    expect(ROOM_MEDIA_LIMITS.audio).toBe(50 * 1024 * 1024);
    expect(ROOM_MEDIA_LIMITS.document).toBe(25 * 1024 * 1024);
  });

  it('keeps picked audio queue entries after restart', () => {
    const entries = parseQueuedRoomEntries(JSON.stringify([{
      clientId: 'audio-1',
      roomId: 'room-1',
      kind: 'voice',
      text: '',
      mimeType: 'audio/flac',
      fileUri: 'file:///song.flac',
      fileName: 'song.flac',
      audioFile: true,
      createdAt: 1,
      attempts: 0,
    }]));
    expect(entries[0]?.audioFile).toBe(true);
    expect(entries[0]?.fileName).toBe('song.flac');
  });
});
