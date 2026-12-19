import { existsSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { APP_ICON_SLUGS, DEFAULT_APP_ICON_SLUG, appIconNeedsSync, festivalForDate, resolveSplashAppIcon } from '../src/data/appIcons';
describe('festival app icons', () => {
  it('has 28 icons and no birthday', () => {
    expect(APP_ICON_SLUGS).toHaveLength(28);
    expect(APP_ICON_SLUGS).not.toContain('birthday');
  });
  it('uses the selected or festival icon on the JS splash', () => {
    expect(resolveSplashAppIcon(false, 'winter', '2026-11-08')).toBe('winter');
    expect(resolveSplashAppIcon(true, 'winter', '2026-11-08')).toBe('diwali');
    expect(resolveSplashAppIcon(true, 'winter', '2026-06-15')).toBe('winter');
    const sources = readFileSync('client/appIconSources.ts', 'utf8');
    for (const slug of APP_ICON_SLUGS) expect(sources).toContain(`assets/app-icons/thumbs/${slug}.webp`);
  });
  it('turns Winter on once for every existing user', () => {
    expect(DEFAULT_APP_ICON_SLUG).toBe('winter');
    const service = readFileSync('src/services/appIcon.ts', 'utf8');
    expect(service).toContain("APP_ICON_WINTER_DEFAULT_KEY = '@oakawol/app-icon-winter-default/v1'");
    expect(service).toContain('[APP_ICON_BASE_KEY, DEFAULT_APP_ICON_SLUG]');
    expect(service).toContain('[APP_ICON_CURRENT_KEY, DEFAULT_APP_ICON_SLUG]');
    expect(service).toContain("[APP_ICON_AUTO_KEY, '1']");
    expect(readFileSync('client/AppIconPicker.tsx', 'utf8')).toContain("useState<AppIconSlug>('winter')");
    expect(readFileSync('app/_layout.tsx', 'utf8')).toContain("useState<AppIconSlug>('winter')");
  });
  it('syncs native icon state on both platforms', () => {
    expect(appIconNeedsSync('default', 'default', 'theme-stardew-night', 'ios')).toBe(true);
    expect(appIconNeedsSync('default', 'default', 'diwali', 'android')).toBe(true);
    expect(appIconNeedsSync('default', 'default', 'default', 'ios')).toBe(false);
    expect(appIconNeedsSync('default', 'default', null, 'ios')).toBe(true);
    expect(appIconNeedsSync('default', 'default', null, 'android')).toBe(false);
  });
  it('ships matching Android and iOS icon assets', () => {
    for (const slug of APP_ICON_SLUGS) {
      const android = `plugins/app-icons-res/mipmap-xxxhdpi/ic_launcher_${slug.replaceAll('-', '_')}.png`;
      const ios = `assets/app-icons/source512/${slug}.webp`;
      expect(existsSync(android), android).toBe(true);
      expect(existsSync(ios), ios).toBe(true);
      const androidPng = readFileSync(android);
      const iosPng = readFileSync(ios);
      expect(androidPng.readUInt32BE(16)).toBe(192);
      expect(androidPng.readUInt32BE(20)).toBe(192);
      expect(iosPng.subarray(0, 4).toString()).toBe('RIFF');
      expect(iosPng.subarray(8, 12).toString()).toBe('WEBP');
    }
  });
  it('rotates the January harvest cluster', () => {
    expect(festivalForDate('2026-01-13')?.slug).toBe('lohri');
    expect(festivalForDate('2026-01-14')?.slug).toBe('makar-sankranti');
    expect(festivalForDate('2026-01-15')?.slug).toBe('pongal');
  });
  it('lets exact festivals interrupt Ramadan and Navratri', () => {
    expect(festivalForDate('2026-03-04')?.slug).toBe('holi');
    expect(festivalForDate('2026-10-20')?.slug).toBe('dussehra');
  });
  it('returns null outside festival windows', () => {
    expect(festivalForDate('2026-06-15')).toBeNull();
    // Owner duration rule
    expect(festivalForDate('2026-12-29')).toBeNull();
    expect(festivalForDate('2026-12-30')?.slug).toBe('new-year');
    expect(festivalForDate('2027-01-02')?.slug).toBe('new-year');
    expect(festivalForDate('2027-01-03')).toBeNull();
    expect(festivalForDate('2026-09-14')?.slug).toBe('ganesh-chaturthi');
    expect(festivalForDate('2026-09-26')?.slug).toBe('ganesh-chaturthi');
    expect(festivalForDate('2026-09-27')).toBeNull();
    expect(festivalForDate('2026-10-11')?.slug).toBe('navratri');
    expect(festivalForDate('2026-10-19')?.slug).toBe('durga-puja');
    expect(festivalForDate('2026-02-19')?.slug).toBe('ramadan');
    expect(festivalForDate('2026-02-13')).toBeNull();
    expect(festivalForDate('2026-01-25')).toBeNull();
    expect(festivalForDate('2026-01-26')?.slug).toBe('republic-day');
  });
});
