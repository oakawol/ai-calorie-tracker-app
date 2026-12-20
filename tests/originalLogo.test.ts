import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('primary app icon logo', () => {
  it('uses the outside primary icon inside every phone mode', () => {
    const source = readFileSync('client/ThemeLogo.tsx', 'utf8');
    expect(source).toContain('app-icons/thumbs/default.webp');
    expect(source).not.toContain('logo-original');
    expect(source).toContain('width: size, height: size');
    expect(source).toContain('flexShrink: 0');
    expect(source).toContain('resizeMethod="resize"');
    expect(source).toContain('defaultSource={source}');
    expect(source).toContain('onError');
    expect(source).not.toContain('tintColor');
    const publish = readFileSync('scripts/publish-ota.mjs', 'utf8');
    expect(publish).toContain('REQUIRED_ASSET_KEY');
    expect(publish).toContain('app-icons/thumbs/default.webp');
    expect(publish).toContain('MIN_ASSETS_PER_PLATFORM = 55');
    expect(existsSync('assets/icon.png')).toBe(true);
    expect(existsSync('assets/app-icons/thumbs/default.webp')).toBe(true);
  });

  it('shows the primary logo on header splash onboarding profile and settings', () => {
    expect(readFileSync('app/_layout.tsx', 'utf8')).toContain('<ThemeLogo size={116} iconSlug={iconSlug} />');
    const tabs = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(tabs).toContain('width: 34, height: 34, marginRight: 8, flexShrink: 0');
    expect(tabs).toContain('<ThemeLogo size={34} iconSlug={iconSlug} />');
    expect(tabs).toContain('useState<AppIconSlug>(DEFAULT_APP_ICON_SLUG)');
    expect(tabs).toContain('getAppIconState()');
    expect(readFileSync('app/onboarding.tsx', 'utf8')).toContain('<ThemeLogo size={34} />');
    expect(readFileSync('client/screens/ProfileScreen.tsx', 'utf8')).toContain('<ThemeLogo size={52} />');
    expect(readFileSync('client/screens/SettingsScreen.tsx', 'utf8')).toContain('<AppVersionCard />');
    expect(readFileSync('client/AppVersionCard.tsx', 'utf8')).toContain('<ThemeLogo size={64} />');
  });

  it('keeps future native splash pure black and white with the primary logo', () => {
    const config = JSON.parse(readFileSync('app.json', 'utf8')).expo;
    for (const platform of ['ios', 'android']) {
      expect(config[platform].splash.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.backgroundColor).toBe('#FFFFFF');
      expect(config[platform].splash.dark.image).toBe('./assets/splash-icon.png');
      expect(config[platform].splash.dark.backgroundColor).toBe('#000000');
    }
    const splashPlugin = config.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen');
    expect(splashPlugin[1].image).toBe('./assets/splash-icon.png');
    expect(splashPlugin[1].backgroundColor).toBe('#FFFFFF');
    expect(splashPlugin[1].dark.backgroundColor).toBe('#000000');
    expect(config.web.favicon).toBe('./assets/favicon.png');
    expect(existsSync('plugins/widget/ios/OakawolLogo.png')).toBe(true);
    expect(existsSync('plugins/widget/android/oakawol_logo.png')).toBe(true);
    expect(readFileSync('plugins/widget/ios/OakawolWidget.swift', 'utf8')).toContain('Image("OakawolLogo")');
    expect(readFileSync('plugins/widget/android/oakawol_widget.xml', 'utf8')).toContain('@drawable/oakawol_logo');
    expect(readFileSync('plugins/withOakawolWidget.js', 'utf8')).toContain("addResourceFile('OakawolLogo.png'");
  });

  it('keeps Home cards full width with equal margins', () => {
    const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
    const ui = readFileSync('client/ui.tsx', 'utf8');
    const floatingAdd = readFileSync('client/FloatingAdd.tsx', 'utf8');
    expect(today).toContain('refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}');
    expect(today).not.toContain('rightGutter');
    expect(ui).not.toContain('rightGutter');
    expect(ui).toContain("paddingHorizontal: width < 350 ? 14 : width < 400 ? 16 : 18");
    expect(ui).toMatch(/width: '100%',\s+maxWidth: '100%',\s+minWidth: 0,\s+alignSelf: 'stretch',/);
    expect(ui).toContain('paddingBottom: safeArea ? Math.max(156, insets.bottom + 132) : footer ? 140 : 132');
    expect(floatingAdd).toContain('right: tabletLandscape ? 24 : compact ? 14 : 18, bottom: Math.max(112, insets.bottom + 102)');
    expect(readFileSync('app/(tabs)/_layout.tsx', 'utf8')).toContain('paddingBottom: !desktop && !immersive && !fullBleed ? (navLayout.classic ? 78 + insets.bottom : Math.max(104, insets.bottom + 92)) : 0');
  });
});
