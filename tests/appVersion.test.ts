import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_APP_VERSION,
  appVersionFromManifest,
  appVersionStatusLabel,
  bumpOtaVersion,
  compareAppVersions,
  nativeVersionForBuild,
  nextNativeVersion,
  updatePillLabel,
  validAppVersionData,
} from '../shared/appVersion';

const read = (path: string) => readFileSync(path, 'utf8');

describe('app version scheme', () => {
  it('keeps native 1.6.0 build 7 with a 1.6.x OTA', () => {
    expect(BUNDLED_APP_VERSION.nativeVersion).toBe('1.6.0');
    expect(BUNDLED_APP_VERSION.nativeBuild).toBe(7);
    expect(BUNDLED_APP_VERSION.otaVersion).toMatch(/^1\.6\.\d+$/);
    expect(validAppVersionData(BUNDLED_APP_VERSION)).toEqual(BUNDLED_APP_VERSION);
  });

  it('increments only the patch for every OTA', () => {
    expect(compareAppVersions(bumpOtaVersion(BUNDLED_APP_VERSION).otaVersion, BUNDLED_APP_VERSION.otaVersion)).toBeGreaterThan(0);
    expect(bumpOtaVersion({ nativeVersion: '1.1.0', nativeBuild: 2, otaVersion: '1.1.2' }).otaVersion).toBe('1.1.3');
    expect(compareAppVersions('1.0.2', '1.0.1')).toBeGreaterThan(0);
    expect(compareAppVersions('1.1.0', '1.0.15')).toBeGreaterThan(0);
  });

  it('increments minor and build for a fresh native build and resets patch', () => {
    expect(nextNativeVersion({ nativeVersion: '1.0.0', nativeBuild: 1, otaVersion: '1.0.15' }))
      .toEqual({ nativeVersion: '1.1.0', nativeBuild: 2, otaVersion: '1.1.0' });
    expect(nextNativeVersion({ nativeVersion: '1.1.0', nativeBuild: 2, otaVersion: '1.1.4' }))
      .toEqual({ nativeVersion: '1.2.0', nativeBuild: 3, otaVersion: '1.2.0' });
    expect(nativeVersionForBuild(1)).toBe('1.0.0');
    expect(nativeVersionForBuild('2')).toBe('1.1.0');
    expect(nativeVersionForBuild(0)).toBeNull();
  });

  it('reads the target version from OTA manifest metadata and config', () => {
    expect(appVersionFromManifest({ metadata: { appVersion: '1.0.2' } })).toBe('1.0.2');
    expect(appVersionFromManifest({ extra: { appVersion: { otaVersion: '1.0.7' } } })).toBe('1.0.7');
    expect(appVersionFromManifest({ extra: { expoClient: { version: '1.0.7' } } })).toBe('1.0.7');
    expect(appVersionFromManifest({ metadata: { appVersion: 'latest' } })).toBeNull();
  });

  it('uses the approved update pill and status words', () => {
    expect(updatePillLabel('downloading', '1.0.2', 43, 1)).toBe('Updating · 1.0.2 · 43%');
    expect(updatePillLabel('ready', '1.0.2', 100, 1)).toBe('Update ready · 1.0.2');
    expect(appVersionStatusLabel({
      supported: true,
      isChecking: false,
      isDownloading: false,
      isUpdateAvailable: false,
      isUpdatePending: false,
      targetVersion: null,
    })).toBe('Up to date');
  });
});

describe('app version surfaces', () => {
  it('shows the tiny version at the splash bottom from the same source as Settings', () => {
    const layout = read('app/_layout.tsx');
    const settings = read('client/screens/SettingsScreen.tsx');
    const card = read('client/AppVersionCard.tsx');
    expect(layout).toContain('getInstalledAppVersion()');
    expect(layout).toContain('appVersion.versionLabel');
    expect(layout).toContain('bottom: Math.max(18, insets.bottom + 10)');
    expect(settings).toContain('<AppVersionCard />');
    expect(card).toContain('getInstalledAppVersion()');
    expect(card).toContain("label: 'App version'");
    expect(card).toContain("label: 'Native'");
    expect(card).toContain("label: 'OTA version'");
    expect(card).toContain("label: 'Status'");
    expect(card).toContain('Splash and Settings');
    expect(card).toContain('always show the same version.');
  });

  it('keeps native metadata ready for the next fresh build', () => {
    const config = read('app.config.js');
    const app = JSON.parse(read('app.json')).expo;
    const packageJson = JSON.parse(read('package.json'));
    expect(config).toContain("require('./shared/appVersion.json')");
    expect(config).toContain('expo.version = appVersion.otaVersion');
    expect(config).toContain('versionCode: appVersion.nativeBuild');
    expect(config).toContain('buildNumber: String(appVersion.nativeBuild)');
    expect(app.version).toBe(BUNDLED_APP_VERSION.otaVersion);
    expect(app.ios.buildNumber).toBe('7');
    expect(app.android.versionCode).toBe(7);
    expect(packageJson.version).toBe(BUNDLED_APP_VERSION.otaVersion);
    expect(read('.github/workflows/android-apk.yml')).toContain('npm run version:check-native');
    expect(read('.github/workflows/ios-unsigned-ipa.yml')).toContain('npm run version:check-native');
  });

  it('embeds and guards the version in OTA publishing and health', () => {
    const publish = read('scripts/publish-ota.mjs');
    const server = read('server/calorie-api/server.mjs');
    expect(publish).toContain('appVersion: appVersion.otaVersion');
    expect(publish).toContain('assertVersionIsNewerThanLive');
    expect(publish).toContain('Run npm run version:ota');
    expect(publish).toContain('MIN_ASSETS_PER_PLATFORM = 80');
    expect(publish).toContain('REQUIRED_ASSET_KEY');
    expect(server).toContain('appVersion: manifest.metadata?.appVersion');
    expect(server).toContain('nativeBuild: manifest.metadata?.nativeBuild');
  });
});
