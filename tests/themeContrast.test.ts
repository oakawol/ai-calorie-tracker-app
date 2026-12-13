import { describe, expect, it } from 'vitest';
import { THEME_OPTIONS } from '../src/theme/ThemeContext';

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const parts = [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * parts[0]! + 0.7152 * parts[1]! + 0.0722 * parts[2]!;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('four Stardew themes stay readable', () => {
  it('has four distinct themes', () => {
    expect(THEME_OPTIONS).toHaveLength(4);
    expect(new Set(THEME_OPTIONS.map(t => t.colors.bg)).size).toBe(4);
    expect(new Set(THEME_OPTIONS.map(t => t.label)).size).toBe(4);
  });
  it('text and muted text contrast on inner cards', () => {
    for (const theme of THEME_OPTIONS) {
      expect(ratio(theme.colors.text, theme.colors.cardInner), theme.id + ' text').toBeGreaterThan(4.5);
      expect(ratio(theme.colors.muted, theme.colors.cardInner), theme.id + ' muted').toBeGreaterThan(3.2);
      expect(ratio(theme.colors.onAccent, theme.colors.coral), theme.id + ' accent').toBeGreaterThan(3);
    }
  });
});
