import { describe, expect, it } from 'vitest';
import {
  COMPANION_FOREGROUND_GAP_MS,
  COMPANION_INTRO_MS,
  COMPANION_INTRO_REDUCED_MS,
  COMPANION_INTRO_SCENES,
  COMPANION_RETURN_LINES,
  companionIntroDurationMs,
  companionReturnLinePeriod,
  formatCompanionReturnLine,
  isCompanionIntroScene,
  isCompanionReturnLine,
  pickCompanionIntroScene,
  pickCompanionReturnLine,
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
      'drinking',
      'brushing',
      'bathing',
      'yoga',
      'running',
      'cycling',
      'dumbbell',
      'painting',
      'singing',
      'dancing',
      'football',
      'basketball',
      'skateboarding',
      'knitting',
      'baking',
      'dishes',
      'sweeping',
      'guitar',
      'photography',
    ]);
    expect(COMPANION_INTRO_SCENES).toHaveLength(30);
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
    expect(pickCompanionIntroScene(null, () => 1)).toBe('photography');
    expect(pickCompanionIntroScene(null, () => -2)).toBe('sleepWake');
  });

  it('offers thirty strong return lines', () => {
    expect(COMPANION_RETURN_LINES).toHaveLength(30);
    expect(new Set(COMPANION_RETURN_LINES.map(line => line.text)).size).toBe(30);
    for (const line of COMPANION_RETURN_LINES) {
      expect(line.text.endsWith('!!!!')).toBe(true);
      expect(isCompanionReturnLine(line.text)).toBe(true);
    }
    expect(formatCompanionReturnLine('Oh {name} you are back!!!!', 'Aviral')).toBe('Oh Aviral you are back!!!!');
    expect(formatCompanionReturnLine('Oh {name} you are back!!!!', '')).toBe('Oh dost you are back!!!!');
  });

  it('picks time aware return lines without immediate repeats', () => {
    expect(companionReturnLinePeriod(8)).toBe('morning');
    expect(companionReturnLinePeriod(14)).toBe('afternoon');
    expect(companionReturnLinePeriod(19)).toBe('evening');
    expect(companionReturnLinePeriod(1)).toBe('night');
    for (const hour of [8, 14, 19, 1]) {
      const period = companionReturnLinePeriod(hour);
      const allowed = new Set(COMPANION_RETURN_LINES
        .filter(line => line.period === 'any' || line.period === period)
        .map(line => line.text));
      for (const previous of COMPANION_RETURN_LINES) {
        for (let step = 0; step <= 40; step += 1) {
          const picked = pickCompanionReturnLine(previous.text, hour, () => step / 40);
          expect(picked).not.toBe(previous.text);
          expect(allowed.has(picked)).toBe(true);
        }
      }
    }
  });

  it('plays for five seconds with or without reduced motion', () => {
    expect(COMPANION_INTRO_MS).toBe(5000);
    expect(companionIntroDurationMs(false)).toBe(COMPANION_INTRO_MS);
    expect(companionIntroDurationMs(true)).toBe(COMPANION_INTRO_REDUCED_MS);
    expect(COMPANION_INTRO_REDUCED_MS).toBe(5000);
  });

  it('replays only after a long foreground gap', () => {
    const away = 1000000;
    expect(shouldReplayCompanionIntro(null, away)).toBe(false);
    expect(shouldReplayCompanionIntro(away, away + COMPANION_FOREGROUND_GAP_MS - 1)).toBe(false);
    expect(shouldReplayCompanionIntro(away, away + COMPANION_FOREGROUND_GAP_MS)).toBe(true);
  });
});
