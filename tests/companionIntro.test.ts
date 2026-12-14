import { describe, expect, it } from 'vitest';
import {
  COMPANION_FOREGROUND_GAP_MS,
  COMPANION_INTRO_MS,
  COMPANION_INTRO_REDUCED_MS,
  COMPANION_INTRO_SCENES,
  companionIntroDurationMs,
  isCompanionIntroScene,
  pickCompanionIntroScene,
  shouldReplayCompanionIntro,
} from '../shared/companionIntro';

describe('companion intro scenes', () => {
  it('offers every requested activity', () => {
    expect([...COMPANION_INTRO_SCENES]).toEqual([
      'sleepWake',
      'sleepStay',
      'laptop',
      'gaming',
      'eating',
      'stretching',
      'waving',
      'reading',
      'watering',
      'fishing',
      'cooking',
    ]);
  });

  it('never repeats the previous scene right away', () => {
    for (const previous of COMPANION_INTRO_SCENES) {
      for (let step = 0; step <= 40; step += 1) {
        const picked = pickCompanionIntroScene(previous, () => step / 40);
        expect(picked).not.toBe(previous);
        expect(isCompanionIntroScene(picked)).toBe(true);
      }
    }
  });

  it('reaches different scenes across the random range', () => {
    const picked = new Set(
      Array.from({ length: 101 }, (_, step) => pickCompanionIntroScene(null, () => step / 100)),
    );
    expect(picked.size).toBe(COMPANION_INTRO_SCENES.length);
  });

  it('handles missing saved scenes and odd random values', () => {
    expect(isCompanionIntroScene(null)).toBe(false);
    expect(isCompanionIntroScene('unknown')).toBe(false);
    expect(isCompanionIntroScene('fishing')).toBe(true);
    expect(pickCompanionIntroScene(null, () => 1)).toBe('cooking');
    expect(pickCompanionIntroScene(null, () => -2)).toBe('sleepWake');
  });

  it('plays for about two seconds and stays brief with reduced motion', () => {
    expect(COMPANION_INTRO_MS).toBe(2200);
    expect(companionIntroDurationMs(false)).toBe(COMPANION_INTRO_MS);
    expect(companionIntroDurationMs(true)).toBe(COMPANION_INTRO_REDUCED_MS);
    expect(COMPANION_INTRO_REDUCED_MS).toBeLessThan(COMPANION_INTRO_MS);
  });

  it('replays only after a long foreground gap', () => {
    const away = 1000000;
    expect(shouldReplayCompanionIntro(null, away)).toBe(false);
    expect(shouldReplayCompanionIntro(away, away + COMPANION_FOREGROUND_GAP_MS - 1)).toBe(false);
    expect(shouldReplayCompanionIntro(away, away + COMPANION_FOREGROUND_GAP_MS)).toBe(true);
  });
});
