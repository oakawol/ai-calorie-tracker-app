import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '../shared/chatContrast';

vi.mock('react-native', () => ({
  Appearance: { setColorScheme: () => undefined },
  useColorScheme: () => 'light',
}));
import { PURE_BLACK_PALETTE, PURE_WHITE_PALETTE, SYSTEM_THEMES, themeForSystemScheme } from '../src/theme/ThemeContext';

const read = (file: string) => readFileSync(file, 'utf8');

describe('monochrome premium shared design', () => {
  it('retains both system themes, semantic color accents and high contrast', () => {
    expect(SYSTEM_THEMES.map(theme => theme.id)).toEqual(['pure_dark', 'light']);
    expect(themeForSystemScheme('light')).toBe('light');
    expect(themeForSystemScheme('dark')).toBe('pure_dark');
    for (const palette of [PURE_BLACK_PALETTE, PURE_WHITE_PALETTE]) {
      expect(contrastRatio(palette.text, palette.bg)).toBeGreaterThan(15);
      expect(contrastRatio(palette.text, palette.cardInner)).toBeGreaterThan(12);
      expect(contrastRatio(palette.muted, palette.cardInner)).toBeGreaterThan(4.5);
      expect(new Set([palette.orange, palette.green, palette.blue, palette.danger]).size).toBe(4);
    }
  });

  it('body surfaces are flat and opaque while custom backdrops remain supported', () => {
    const ui = read('client/ui.tsx');
    expect(ui.match(/surface: '#111111'/g)).toHaveLength(2);
    expect(ui.match(/surface: '#FFFFFF'/g)).toHaveLength(2);
    expect(ui).not.toContain("surface: 'rgba(");
    expect(ui).not.toContain('AmbientGlowBackdrop');
    expect(ui).toContain('{backdrop}');
    const card = ui.slice(ui.indexOf('export function Card'), ui.indexOf('export function Button'));
    expect(card).not.toContain('GuardedBlurView');
    expect(ui).toContain('shadowOpacity: 0');
    expect(ui).toContain('elevation: 0');
  });

  it('ordinary actions use inverse text/background, not the semantic calorie color', () => {
    const ui = read('client/ui.tsx');
    expect(ui).toContain('secondary ? colors.cardInner : colors.text');
    expect(ui).toContain('secondary ? colors.text : colors.bg');
    expect(ui).toContain('minHeight: 50');
    expect(ui).toContain('color: colors.danger');
    expect(read('client/screens/SettingsScreen.tsx')).toContain('value === option && { backgroundColor: C.text, borderColor: C.text }');
    expect(read('client/screens/ProfileScreen.tsx')).toContain('p.goal === goal && { backgroundColor: C.text, borderColor: C.text }');
  });

  it('uses a memoized theme provider snapshot and neutral Profile section accents', () => {
    const theme = read('src/theme/ThemeContext.tsx');
    expect(theme).toContain('const themeValue = useMemo');
    expect(theme).toContain('<ThemeContext.Provider value={themeValue}>');
    expect(read('client/ProfileSection.tsx')).toContain('const accent = danger ? colors.danger : colors.text');
  });
});
