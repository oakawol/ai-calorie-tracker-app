import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bytesToBase64 } from '../shared/base64';
import { normalizeWaveform } from '../shared/roomChatLogic';
import { roomMusicRenderEqual, type SanitizedRoomMusicState } from '../shared/roomMusic';
import {
  addVoiceWaveformSample,
  createVoiceWaveformSummary,
  voiceWaveformSummaryBars,
  VOICE_WAVEFORM_SUMMARY_MAX_GROUPS,
} from '../shared/voiceWaveform';
import { uploadRoomFile } from '../src/lib/roomFileUpload';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const queue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');

describe('round45 chunked base64', () => {
  it('matches native encoding for empty and padded inputs', () => {
    expect(bytesToBase64(new Uint8Array())).toBe('');
    expect(bytesToBase64(new Uint8Array([255]))).toBe('/w==');
    expect(bytesToBase64(new Uint8Array([255, 254]))).toBe('//4=');
    expect(bytesToBase64(new Uint8Array([255, 254, 253]))).toBe('//79');
    const all = new Uint8Array(256).map((_value, index) => index);
    expect(bytesToBase64(all)).toBe(Buffer.from(all).toString('base64'));
  });

  it('matches native encoding across chunk edges and on large input', () => {
    for (const size of [24574, 24575, 24576, 24577, 24578, 49152, 49153]) {
      const bytes = new Uint8Array(size).map((_value, index) => (index * 31 + 7) % 256);
      expect(bytesToBase64(bytes), String(size)).toBe(Buffer.from(bytes).toString('base64'));
    }
    const large = new Uint8Array(1024 * 1024 + 1).map((_value, index) => (index * 17 + 3) % 256);
    expect(bytesToBase64(large)).toBe(Buffer.from(large).toString('base64'));
  });

  it('uses native file encoding for chat files', () => {
    expect(queue).toContain('return new File(uri).base64();');
    expect(roomChat).toContain('return new File(fileUri).base64();');
    expect(roomChat).toContain('return new File(uri).base64();');
    expect(roomChat).toContain('const dataBase64 = await file.base64();');
    expect(roomChat).not.toContain('BASE64_CHARS');
    expect(queue).not.toContain("const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  });
});

describe('round45 whole recording waveform', () => {
  it('matches the old bars for a short recording', () => {
    const samples = [0.1, 0.9, 0.3, 0.5, 0.2, 1, 0.4, 0.6];
    const summary = createVoiceWaveformSummary();
    samples.forEach(sample => addVoiceWaveformSample(summary, sample));
    expect(voiceWaveformSummaryBars(summary, 32)).toEqual(normalizeWaveform(samples, 32));
    expect(voiceWaveformSummaryBars(createVoiceWaveformSummary(), 32))
      .toEqual(Array.from({ length: 32 }, () => 0.18));
  });

  it('keeps early sound in a five minute recording with bounded groups', () => {
    const summary = createVoiceWaveformSummary();
    for (let index = 0; index < 3750; index += 1) {
      addVoiceWaveformSample(summary, index < 12 ? 1 : index >= 3738 ? 0.8 : 0.05);
      expect(summary.peaks.length).toBeLessThanOrEqual(VOICE_WAVEFORM_SUMMARY_MAX_GROUPS);
    }
    const bars = voiceWaveformSummaryBars(summary, 32);
    expect(bars).toHaveLength(32);
    expect(bars[0]).toBe(1);
    expect(bars[31]).toBe(0.8);
    expect(bars[16]).toBeLessThan(0.2);
    expect(summary.sampleCount).toBe(3750);
  });

  it('leaves live bars on the newest samples only', () => {
    expect(screen).toContain('samplesRef.current.slice(-119)');
    expect(screen).toContain('addVoiceWaveformSample(dataRef.current.summary, level);');
    expect(screen).toContain('voiceWaveformSummaryBars(recordDataRef.current.summary, 32)');
    expect(screen).not.toContain('normalizeWaveform(recordDataRef.current.samples, 32)');
  });
});

function musicState(): SanitizedRoomMusicState {
  return {
    roomId: 'room1',
    queue: [{
      id: 'q1', songId: 'song1', videoId: 'song1', title: 'Song',
      thumbnailUrl: null, authorName: 'Singer', streamUrl: 'https://example.com/song',
      durationMs: 180000, addedBy: 'user1', addedByName: 'One', createdAt: 1000,
      reactions: [{ userId: 'user2', emoji: 'heart' }],
    }],
    currentQueueId: 'q1',
    status: 'playing',
    positionMs: 5000,
    effectivePositionMs: 6000,
    updatedAt: 2000,
    serverNow: 3000,
    hostUserId: 'user1',
    hostName: 'One',
    hostOnline: true,
    durationMs: 180000,
    ownerId: 'user1',
    version: 4,
    searchConfigured: true,
    durationReportConfigured: true,
    recipientCount: 2,
    notice: null,
    invite: {
      id: 'invite1', queueId: 'q1', hostUserId: 'user1', hostName: 'One',
      createdAt: 1500, title: 'Song', thumbnailUrl: null, songId: 'song1',
      accepted: [{ userId: 'user2', displayName: 'Two' }],
      declined: [],
      waiting: [{ userId: 'user3', displayName: 'Three' }],
    },
  };
}

describe('round45 music render identity', () => {
  it('treats a clock only change as equal', () => {
    const first = musicState();
    const second = musicState();
    second.serverNow += 10000;
    second.effectivePositionMs += 10000;
    expect(roomMusicRenderEqual(first, second)).toBe(true);
  });

  it('sees every field the old compare missed', () => {
    const changes: ((state: SanitizedRoomMusicState) => void)[] = [
      state => { state.hostName = 'Renamed'; },
      state => { state.ownerId = 'user9'; },
      state => { state.searchConfigured = false; },
      state => { state.durationReportConfigured = false; },
      state => { state.recipientCount = 3; },
    ];
    for (const change of changes) {
      const second = musicState();
      change(second);
      expect(roomMusicRenderEqual(musicState(), second)).toBe(false);
    }
  });

  it('sees queue and invite changes without string building', () => {
    const songChanged = musicState();
    songChanged.queue[0]!.title = 'Other song';
    expect(roomMusicRenderEqual(musicState(), songChanged)).toBe(false);
    const reactionChanged = musicState();
    reactionChanged.queue[0]!.reactions[0]!.emoji = 'fire';
    expect(roomMusicRenderEqual(musicState(), reactionChanged)).toBe(false);
    const inviteChanged = musicState();
    inviteChanged.invite!.waiting[0]!.displayName = 'Renamed';
    expect(roomMusicRenderEqual(musicState(), inviteChanged)).toBe(false);
    const applyMusic = screen.slice(screen.indexOf('const applyMusic'), screen.indexOf('const listRef'));
    expect(applyMusic).toContain('roomMusicRenderEqual(current, next)');
    expect(applyMusic).not.toContain('JSON.stringify(current.queue)');
    expect(applyMusic).not.toContain('JSON.stringify(current.invite)');
  });
});

const messages = {
  failed: 'Upload failed.',
  unreachable: 'Upload unreachable.',
  cancelled: 'Upload cancelled.',
  timedOut: 'Upload timed out.',
};

describe('round45 streaming file upload', () => {
  it('streams a local file through the native task with progress', async () => {
    const readFileBytes = vi.fn(async () => new ArrayBuffer(4));
    const onProgress = vi.fn();
    let seenOptions: Record<string, unknown> | undefined;
    const body = await uploadRoomFile({
      url: 'https://example.com/rooms/room1/messages/document?name=a.pdf',
      fileUri: 'file:///queue/a.pdf',
      headers: { 'Content-Type': 'application/pdf', Authorization: 'Bearer token' },
      timeoutMs: 120000,
      messages,
      onProgress,
    }, {
      readFileBytes,
      fileSize: async () => 200,
      loadLegacy: async () => ({
        FileSystemUploadType: { BINARY_CONTENT: 0 },
        FileSystemSessionType: { FOREGROUND: 1 },
        createUploadTask: (_url, _fileUri, options, callback) => {
          seenOptions = options;
          return {
            cancelAsync: async () => undefined,
            uploadAsync: async () => {
              callback({ totalBytesSent: 50, totalBytesExpectedToSend: 200 });
              callback({ totalBytesSent: 200, totalBytesExpectedToSend: -1 });
              return { status: 201, body: JSON.stringify({ message: { id: 'm1' } }) };
            },
          };
        },
      }),
    });
    expect(body.message).toEqual({ id: 'm1' });
    expect(readFileBytes).not.toHaveBeenCalled();
    expect(seenOptions).toMatchObject({ httpMethod: 'POST', uploadType: 0, sessionType: 1 });
    expect(onProgress.mock.calls).toEqual([[0.25], [1]]);
  });

  it('keeps the server error and status from a streamed upload', async () => {
    await expect(uploadRoomFile({
      url: 'https://example.com/upload',
      fileUri: 'file:///queue/a.mp4',
      headers: { 'Content-Type': 'video/mp4' },
      timeoutMs: 300000,
      messages,
      onProgress: () => undefined,
    }, {
      fileSize: async () => 10,
      loadLegacy: async () => ({
        FileSystemUploadType: { BINARY_CONTENT: 0 },
        FileSystemSessionType: { FOREGROUND: 1 },
        createUploadTask: () => ({
          cancelAsync: async () => undefined,
          uploadAsync: async () => ({ status: 413, body: JSON.stringify({ error: 'Too large.' }) }),
        }),
      }),
    })).rejects.toMatchObject({ message: 'Too large.', status: 413 });
  });

  it('cancels the native task at the old timeout', async () => {
    vi.useFakeTimers();
    try {
      const cancelAsync = vi.fn(async () => undefined);
      const job = uploadRoomFile({
        url: 'https://example.com/upload',
        fileUri: 'file:///queue/a.mp3',
        headers: { 'Content-Type': 'audio/mpeg' },
        timeoutMs: 120000,
        messages,
        onProgress: () => undefined,
      }, {
        fileSize: async () => 10,
        loadLegacy: async () => ({
          FileSystemUploadType: { BINARY_CONTENT: 0 },
          FileSystemSessionType: { FOREGROUND: 1 },
          createUploadTask: () => ({
            cancelAsync,
            uploadAsync: () => new Promise(() => undefined),
          }),
        }),
      });
      const assertion = expect(job).rejects.toThrow('Upload timed out.');
      await vi.advanceTimersByTimeAsync(120000);
      await assertion;
      expect(cancelAsync).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to the old request without a local native file task', async () => {
    const sent: unknown[] = [];
    class FakeRequest {
      upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      onabort?: () => void;
      ontimeout?: () => void;
      status = 201;
      responseText = JSON.stringify({ message: { id: 'm2' } });
      timeout = 0;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = (bytes: unknown) => {
        sent.push(bytes);
        this.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 4 });
        this.onload?.();
      };
    }
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    try {
      const onProgress = vi.fn();
      const body = await uploadRoomFile({
        url: 'https://example.com/upload',
        fileUri: 'content://picked/a.pdf',
        headers: { 'Content-Type': 'application/pdf' },
        timeoutMs: 120000,
        messages,
        onProgress,
      }, {
        readFileBytes: async () => new ArrayBuffer(4),
        loadLegacy: async () => null,
      });
      expect(body.message).toEqual({ id: 'm2' });
      expect(sent).toHaveLength(1);
      expect(onProgress).toHaveBeenCalledWith(0.5);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back when the native upload task is unavailable', async () => {
    class FakeRequest {
      upload: Record<string, unknown> = {};
      onload?: () => void;
      status = 201;
      responseText = JSON.stringify({ message: { id: 'm3' } });
      timeout = 0;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = () => { this.onload?.(); };
    }
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    try {
      const body = await uploadRoomFile({
        url: 'https://example.com/upload',
        fileUri: 'file:///queue/a.pdf',
        headers: { 'Content-Type': 'application/pdf' },
        timeoutMs: 120000,
        messages,
        onProgress: () => undefined,
      }, {
        readFileBytes: async () => new ArrayBuffer(4),
        fileSize: async () => 4,
        loadLegacy: async () => ({
          FileSystemUploadType: { BINARY_CONTENT: 0 },
          FileSystemSessionType: { FOREGROUND: 1 },
          createUploadTask: () => ({
            cancelAsync: async () => undefined,
            uploadAsync: async () => { throw new Error('uploadTaskStartAsync is not available'); },
          }),
        }),
      });
      expect(body.message).toEqual({ id: 'm3' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('routes document audio and queued video through the streamer', () => {
    for (const name of ['uploadRoomDocument', 'uploadRoomAudio', 'uploadRoomVideo']) {
      const start = roomChat.indexOf(`export async function ${name}`);
      const slice = roomChat.slice(start, start + 1800);
      expect(slice, name).toContain('uploadRoomFile({');
      expect(slice, name).not.toContain('arrayBuffer()');
    }
  });
});
