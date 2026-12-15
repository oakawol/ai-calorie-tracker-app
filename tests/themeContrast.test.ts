import { describe, expect, it } from 'vitest';
import { SYSTEM_THEMES, themeForSystemScheme } from '../src/theme/ThemeContext';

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

describe('pure black and white themes stay readable', () => {
  it('has two distinct themes', () => {
    expect(SYSTEM_THEMES).toHaveLength(2);
    expect(new Set(SYSTEM_THEMES.map(t => t.colors.bg)).size).toBe(2);
    expect(new Set(SYSTEM_THEMES.map(t => t.label)).size).toBe(2);
  });
  it('text and muted text contrast on inner cards', () => {
    for (const theme of SYSTEM_THEMES) {
      expect(ratio(theme.colors.text, theme.colors.cardInner), theme.id + ' text').toBeGreaterThan(4.5);
      expect(ratio(theme.colors.muted, theme.colors.cardInner), theme.id + ' muted').toBeGreaterThan(3.2);
      expect(ratio(theme.colors.onAccent, theme.colors.coral), theme.id + ' accent').toBeGreaterThan(3);
    }
  });
});


describe('system theme selection', () => {
  it('follows phone light and dark mode with black as safe fallback', () => {
    expect(themeForSystemScheme('dark')).toBe('pure_dark');
    expect(themeForSystemScheme('light')).toBe('light');
    expect(themeForSystemScheme(null)).toBe('pure_dark');
  });
});

describe('Profile danger controls stay readable', () => {
  it('danger text and button text contrast in both themes', () => {
    for (const theme of SYSTEM_THEMES) {
      expect(ratio(theme.colors.danger, theme.colors.dangerSurface), theme.id + ' danger label').toBeGreaterThan(4.5);
      expect(ratio(theme.colors.text, theme.colors.dangerSurfaceInner), theme.id + ' danger input').toBeGreaterThan(7);
      expect(ratio(theme.colors.onDanger, theme.colors.danger), theme.id + ' danger button').toBeGreaterThan(4.5);
      expect(ratio(theme.colors.muted, theme.colors.dangerSurfaceInner), theme.id + ' danger disabled').toBeGreaterThan(3.2);
    }
  });
});
