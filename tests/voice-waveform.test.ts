import { describe, expect, it } from 'vitest';
import { smoothVoiceAmplitude, smoothVoiceProgress } from '../shared/voiceWaveform';

describe('voice waveform smoothing', () => {
  it('moves progress in small frame steps', () => {
    const first = smoothVoiceProgress(0.2, 0.3, 16);
    const second = smoothVoiceProgress(first, 0.3, 16);
    expect(first).toBeGreaterThan(0.2);
    expect(first).toBeLessThan(0.3);
    expect(second).toBeGreaterThan(first);
    expect(second).toBeLessThan(0.3);
  });

  it('snaps after a seek or finish reset', () => {
    expect(smoothVoiceProgress(0.9, 0, 16)).toBe(0);
    expect(smoothVoiceProgress(0.1, 0.8, 16)).toBe(0.8);
  });

  it('fades bar motion in and out', () => {
    expect(smoothVoiceAmplitude(0, true, 16)).toBeGreaterThan(0);
    expect(smoothVoiceAmplitude(0, true, 16)).toBeLessThan(1);
    expect(smoothVoiceAmplitude(1, false, 16)).toBeLessThan(1);
    expect(smoothVoiceAmplitude(1, false, 16)).toBeGreaterThan(0);
  });
});
