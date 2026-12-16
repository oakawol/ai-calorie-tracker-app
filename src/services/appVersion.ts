import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  BUNDLED_APP_VERSION,
  appVersionFromManifest,
  isAppVersion,
  nativeVersionForBuild,
  validAppVersionData,
  type AppVersionData,
} from '../../shared/appVersion';

export interface InstalledAppVersion extends AppVersionData {
  appVersion: string;
  nativeLabel: string;
  versionLabel: string;
}

function configuredVersion(): AppVersionData {
  const extra = Constants.expoConfig?.extra as { appVersion?: unknown } | undefined;
  return validAppVersionData(extra?.appVersion) ?? BUNDLED_APP_VERSION;
}

function installedNativeBuild(): number | null {
  const platform = Constants.platform as {
    ios?: { buildNumber?: string | null };
    android?: { versionCode?: number | null };
  } | null | undefined;
  const raw = Platform.OS === 'ios'
    ? platform?.ios?.buildNumber
    : Platform.OS === 'android'
      ? platform?.android?.versionCode
      : null;
  const value = typeof raw === 'string' ? Number(raw) : raw;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function hasBackgroundVideoUploadNative(): boolean {
  const nativeBuild = installedNativeBuild();
  return Platform.OS !== 'web' && nativeBuild !== null && nativeBuild >= 2;
}

export function hasRiveNativeBuild(): boolean {
  const nativeBuild = installedNativeBuild();
  return Platform.OS !== 'web' && nativeBuild !== null && nativeBuild >= 4;
}

export function getInstalledAppVersion(): InstalledAppVersion {
  const configured = configuredVersion();
  const nativeBuild = installedNativeBuild() ?? configured.nativeBuild;
  const nativeVersion = nativeVersionForBuild(nativeBuild) ?? configured.nativeVersion;
  const otaVersion = isAppVersion(configured.otaVersion) ? configured.otaVersion : BUNDLED_APP_VERSION.otaVersion;
  return {
    nativeVersion,
    nativeBuild,
    otaVersion,
    appVersion: otaVersion,
    nativeLabel: `${nativeVersion} · Build ${nativeBuild}`,
    versionLabel: `Version ${otaVersion}`,
  };
}

export function getUpdateTargetVersion(update: { manifest?: unknown } | undefined): string | null {
  return appVersionFromManifest(update?.manifest);
}
