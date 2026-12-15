import { describe, expect, it } from 'vitest';
import {
  expectedMusicPositionMs, formatMusicTime, musicClockOffsetMs,
  musicDriftDecision, parseYouTubeVideoId, shouldApplyMusicCorrection, shouldApplyMusicSync,
} from '../shared/roomMusic';

describe('room music client sync', () => {
  it('parses official youtube links and rejects other hosts', () => {
    expect(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('late join position uses the server clock offset', () => {
    const state = { status: 'playing' as const, positionMs: 10000, updatedAt: 100000, serverNow: 130000 };
    const offset = musicClockOffsetMs(130000, 125000);
    expect(offset).toBe(5000);
    expect(expectedMusicPositionMs(state, 125000, offset)).toBe(40000);
    const paused = { ...state, status: 'paused' as const };
    expect(expectedMusicPositionMs(paused, 999000, offset)).toBe(10000);
  });

  it('drift correction ignores small drift and fixes big drift', () => {
    const state = { status: 'playing' as const, positionMs: 0, updatedAt: 100000, serverNow: 160000 };
    const base = { state, deviceNow: 160000, clockOffsetMs: 0, joined: true };
    expect(musicDriftDecision({ ...base, playerPositionMs: 56500, playerState: 1 })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 3 })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 40000, playerState: 1 })).toEqual({ kind: 'seek', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 2 })).toEqual({ kind: 'play', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, joined: false, playerPositionMs: 0, playerState: 2 })).toEqual({ kind: 'none' });
    const paused = { ...state, status: 'paused' as const, positionMs: 60000 };
    expect(musicDriftDecision({ ...base, state: paused, playerPositionMs: 60000, playerState: 1 })).toEqual({ kind: 'pause' });
  });

  it('throttles sync and correction commands', () => {
    expect(shouldApplyMusicSync(1000, 2000)).toBe(false);
    expect(shouldApplyMusicSync(1000, 4500)).toBe(true);
    expect(shouldApplyMusicSync(1000, 2000, true)).toBe(true);
    expect(shouldApplyMusicCorrection(1000, 5000)).toBe(false);
    expect(shouldApplyMusicCorrection(1000, 9000)).toBe(true);
  });

  it('formats song time', () => {
    expect(formatMusicTime(0)).toBe('0:00');
    expect(formatMusicTime(65000)).toBe('1:05');
    expect(formatMusicTime(3661000)).toBe('1:01:01');
  });
});
