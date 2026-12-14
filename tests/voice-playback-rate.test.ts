import { describe, expect, it, vi } from 'vitest';
import {
  applyVoicePlaybackRate,
  loadVoicePlaybackRate,
  nextVoicePlaybackRate,
  normalizeVoicePlaybackRate,
  saveVoicePlaybackRate,
  voicePlaybackProgress,
  VOICE_PLAYBACK_RATE_STORAGE_KEY,
} from '../shared/voicePlaybackRate';

describe('voice playback rate', () => {
  it('cycles through 1 and 1.5 and 2 then back to 1', () => {
    expect(nextVoicePlaybackRate(1)).toBe(1.5);
    expect(nextVoicePlaybackRate(1.5)).toBe(2);
    expect(nextVoicePlaybackRate(2)).toBe(1);
    expect(nextVoicePlaybackRate('bad')).toBe(1.5);
  });

  it('normalizes stored values and rejects unsupported rates', () => {
    expect(normalizeVoicePlaybackRate('1.5')).toBe(1.5);
    expect(normalizeVoicePlaybackRate(2)).toBe(2);
    expect(normalizeVoicePlaybackRate(3)).toBe(1);
    expect(normalizeVoicePlaybackRate(null)).toBe(1);
  });

  it('persists the chosen rate through storage', async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => { values.set(key, value); },
    };
    await saveVoicePlaybackRate(storage, 2);
    expect(values.get(VOICE_PLAYBACK_RATE_STORAGE_KEY)).toBe('2');
    await expect(loadVoicePlaybackRate(storage)).resolves.toBe(2);
    values.set(VOICE_PLAYBACK_RATE_STORAGE_KEY, '9');
    await expect(loadVoicePlaybackRate(storage)).resolves.toBe(1);
  });

  it('survives storage failures', async () => {
    const storage = {
      getItem: async () => { throw new Error('nope'); },
      setItem: async () => { throw new Error('nope'); },
    };
    await expect(loadVoicePlaybackRate(storage)).resolves.toBe(1);
    await expect(saveVoicePlaybackRate(storage, 1.5)).resolves.toBeUndefined();
  });

  it('prefers setPlaybackRate with high pitch correction', () => {
    const setPlaybackRate = vi.fn();
    const player = { playbackRate: 1, shouldCorrectPitch: false, setPlaybackRate };
    expect(applyVoicePlaybackRate(player, 2)).toBe(true);
    expect(setPlaybackRate).toHaveBeenCalledWith(2, 'high');
    expect(player.shouldCorrectPitch).toBe(true);
  });

  it('falls back to the playbackRate property on old builds', () => {
    const player: { playbackRate: number; shouldCorrectPitch: boolean } = { playbackRate: 1, shouldCorrectPitch: false };
    expect(applyVoicePlaybackRate(player, 1.5)).toBe(true);
    expect(player.playbackRate).toBe(1.5);
    expect(player.shouldCorrectPitch).toBe(true);
    const throwing = { playbackRate: 1, setPlaybackRate: () => { throw new Error('missing'); } };
    expect(applyVoicePlaybackRate(throwing, 2)).toBe(true);
    expect(throwing.playbackRate).toBe(2);
    expect(applyVoicePlaybackRate(null, 2)).toBe(false);
  });

  it('syncs progress from the real position with a duration fallback', () => {
    expect(voicePlaybackProgress(5, 10, 0)).toBe(0.5);
    expect(voicePlaybackProgress(5, 0, 20000)).toBe(0.25);
    expect(voicePlaybackProgress(30, 10, 0)).toBe(1);
    expect(voicePlaybackProgress(-1, 10, 0)).toBe(0);
    expect(voicePlaybackProgress(5, 0, 0)).toBe(0);
  });
});
