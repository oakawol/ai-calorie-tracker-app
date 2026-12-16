import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('primary app icon logo', () => {
  it('uses the outside primary icon inside every phone mode', () => {
    const source = readFileSync('client/ThemeLogo.tsx', 'utf8');
    expect(source).toContain('logo-primary-256.png');
    expect(source).not.toContain('logo-original-256.png');
    expect(source).toContain('width: size, height: size');
    expect(source).toContain('flexShrink: 0');
    expect(source).toContain('resizeMethod="resize"');
    expect(source).not.toContain('tintColor');
    expect(existsSync('assets/logos/logo-primary.png')).toBe(true);
    expect(existsSync('assets/logos/logo-primary-256.png')).toBe(true);
    expect(readFileSync('assets/logos/logo-primary.png').equals(readFileSync('assets/icon.png'))).toBe(true);
  });

  it('shows the primary logo on header splash onboarding profile and settings', () => {
    expect(readFileSync('app/_layout.tsx', 'utf8')).toContain('<ThemeLogo size={116} />');
    expect(readFileSync('app/(tabs)/_layout.tsx', 'utf8')).toContain('width: 34, height: 34, marginRight: 8, flexShrink: 0');
    expect(readFileSync('app/onboarding.tsx', 'utf8')).toContain('<ThemeLogo size={34} />');
    expect(readFileSync('client/screens/ProfileScreen.tsx', 'utf8')).toContain('<ThemeLogo size={52} />');
    expect(readFileSync('client/screens/SettingsScreen.tsx', 'utf8')).toContain('<ThemeLogo size={64} />');
  });

  it('keeps future native splash pure black and white with the primary logo', () => {
    const config = JSON.parse(readFileSync('app.json', 'utf8')).expo;
    for (const platform of ['ios', 'android']) {
      expect(config[platform].splash.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.backgroundColor).toBe('#FFFFFF');
      expect(config[platform].splash.dark.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.dark.backgroundColor).toBe('#000000');
    }
    expect(config.web.favicon).toBe('./assets/favicon.png');
    expect(existsSync('plugins/widget/ios/OakawolLogo.png')).toBe(true);
    expect(existsSync('plugins/widget/android/oakawol_logo.png')).toBe(true);
    expect(readFileSync('plugins/widget/ios/OakawolWidget.swift', 'utf8')).toContain('Image("OakawolLogo")');
    expect(readFileSync('plugins/widget/android/oakawol_widget.xml', 'utf8')).toContain('@drawable/oakawol_logo');
    expect(readFileSync('plugins/withOakawolWidget.js', 'utf8')).toContain("addResourceFile('OakawolLogo.png'");
  });

  it('keeps the Home plus button and navbar clear of content', () => {
    expect(readFileSync('client/screens/TodayScreen.tsx', 'utf8')).toContain('<Page rightGutter={compact ? 64 : 76}>');
    expect(readFileSync('client/ui.tsx', 'utf8')).toContain('rightGutter = 0');
    expect(readFileSync('app/(tabs)/_layout.tsx', 'utf8')).toContain('paddingBottom: !desktop && !immersive && !fullBleed ? Math.max(104, insets.bottom + 92) : 0');
  });
});
