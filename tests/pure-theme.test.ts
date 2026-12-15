import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DM_CHAT_DARK, DM_CHAT_LIGHT, contrastRatio } from '../shared/chatContrast';

const themeSource = readFileSync('src/theme/ThemeContext.tsx', 'utf8');
const tabsSource = readFileSync('app/(tabs)/_layout.tsx', 'utf8');

describe('pure black and pure white surfaces', () => {
  it('uses solid theme surfaces with no overlay wash', () => {
    expect(themeSource).toContain("bg: '#000000'");
    expect(themeSource).toContain("card: '#111111'");
    expect(themeSource).toContain("cardInner: '#1B1B1B'");
    expect(themeSource).toContain("bg: '#FFFFFF'");
    expect(themeSource).toContain("card: '#FFFFFF'");
    expect(themeSource).not.toContain('ThemeWaveOverlay');
    expect(themeSource).not.toContain('rgba(');
    expect(tabsSource).not.toContain('backdropFilter');
    expect(tabsSource).not.toContain('rgba(20, 20, 28');
    expect(themeSource).toContain("orange: '#FF8A3D'");
    expect(themeSource).toContain("purple: '#B79CFF'");
    expect(themeSource).toContain("peach: '#F2C49B'");
    expect(themeSource).toContain("lavender: '#CDB4FF'");
  });

  it('keeps chat text strongly readable', () => {
    expect(DM_CHAT_DARK.bg).toBe('#000000');
    expect(DM_CHAT_DARK.surface).toBe('#0A0A0A');
    expect(DM_CHAT_DARK.other).toBe('#111111');
    expect(DM_CHAT_LIGHT.bg).toBe('#FFFFFF');
    expect(contrastRatio(DM_CHAT_DARK.text, DM_CHAT_DARK.bg)).toBeGreaterThan(15);
    expect(contrastRatio(DM_CHAT_DARK.muted, DM_CHAT_DARK.bg)).toBeGreaterThan(7);
    expect(contrastRatio(DM_CHAT_LIGHT.text, DM_CHAT_LIGHT.bg)).toBeGreaterThan(15);
    expect(contrastRatio(DM_CHAT_LIGHT.muted, DM_CHAT_LIGHT.bg)).toBeGreaterThan(4.5);
  });
});
