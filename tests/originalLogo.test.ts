import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('original coloured logo', () => {
  it('uses one original logo in every phone mode', () => {
    const source = readFileSync('client/ThemeLogo.tsx', 'utf8');
    expect(source).toContain("logo-original-256.png");
    expect(source).toContain("width: size, height: size");
    expect(source).toContain("flexShrink: 0");
    expect(source).toContain("resizeMethod=\"resize\"");
    expect(source).not.toContain('logo-black.png');
    expect(source).not.toContain('logo-white.png');
    expect(source).not.toContain('tintColor');
    expect(existsSync('assets/logos/logo-original.png')).toBe(true);
    expect(existsSync('assets/logos/logo-original-256.png')).toBe(true);
    expect(existsSync('assets/logos/logo-black.png')).toBe(false);
    expect(existsSync('assets/logos/logo-white.png')).toBe(false);
  });

  it('shows the logo on splash and header surfaces', () => {
    expect(readFileSync('app/_layout.tsx', 'utf8')).toContain('<ThemeLogo size={116} />');
    expect(readFileSync('app/(tabs)/_layout.tsx', 'utf8')).toContain('width: 34, height: 34, marginRight: 8, flexShrink: 0');
    expect(readFileSync('app/onboarding.tsx', 'utf8')).toContain('<ThemeLogo size={34} />');
  });

  it('keeps future native splash backgrounds pure with the coloured logo', () => {
    const config = JSON.parse(readFileSync('app.json', 'utf8')).expo;
    for (const platform of ['ios', 'android']) {
      expect(config[platform].splash.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.backgroundColor).toBe('#FFFFFF');
      expect(config[platform].splash.dark.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.dark.backgroundColor).toBe('#000000');
    }
  });
});
