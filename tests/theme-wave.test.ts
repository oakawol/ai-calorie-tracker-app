import { describe, expect, it } from 'vitest';
import { THEME_WAVE_ANIMATIONS, nextThemeWaveAnimation, themeWaveDelay } from '../shared/themeWave';

describe('theme wave animations', () => {
  it('has ten different premium animations in rotation', () => {
    expect(THEME_WAVE_ANIMATIONS).toHaveLength(10);
    expect(new Set(THEME_WAVE_ANIMATIONS).size).toBe(10);
    let current = nextThemeWaveAnimation(null);
    const seen = [current];
    for (let i = 0; i < 9; i += 1) { current = nextThemeWaveAnimation(current); seen.push(current); }
    expect(new Set(seen).size).toBe(10);
  });

  it('reveals section by section with bounded delays', () => {
    for (const animation of THEME_WAVE_ANIMATIONS) {
      const delays = [];
      for (let row = 0; row < 8; row += 1) for (let col = 0; col < 5; col += 1) delays.push(themeWaveDelay(animation, row, col, 8, 5));
      expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...delays)).toBeLessThanOrEqual(0.72);
      expect(new Set(delays.map(d => d.toFixed(3))).size).toBeGreaterThan(5);
    }
    expect(themeWaveDelay('top-down', 0, 2, 8, 5)).toBeLessThan(themeWaveDelay('top-down', 7, 2, 8, 5));
    expect(themeWaveDelay('left-right', 4, 0, 8, 5)).toBeLessThan(themeWaveDelay('left-right', 4, 4, 8, 5));
  });
});
