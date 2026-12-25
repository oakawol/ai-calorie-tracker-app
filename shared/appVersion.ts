import versionData from './appVersion.json';

export interface AppVersionData {
  nativeVersion: string;
  nativeBuild: number;
  otaVersion: string;
}

export interface ParsedAppVersion {
  major: number;
  minor: number;
  patch: number;
}

export const BUNDLED_APP_VERSION: AppVersionData = {
  nativeVersion: versionData.nativeVersion,
  nativeBuild: versionData.nativeBuild,
  otaVersion: versionData.otaVersion,
};

export function parseAppVersion(value: unknown): ParsedAppVersion | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch };
}

export function isAppVersion(value: unknown): value is string {
  return parseAppVersion(value) !== null;
}

export function formatAppVersion(version: ParsedAppVersion): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

export function compareAppVersions(left: string, right: string): number {
  const a = parseAppVersion(left);
  const b = parseAppVersion(right);
  if (!a || !b) return 0;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export function nextOtaVersion(current: string): string {
  const parsed = parseAppVersion(current);
  if (!parsed) throw new Error('App version is invalid.');
  return formatAppVersion({ ...parsed, patch: parsed.patch + 1 });
}

export function nextNativeVersion(current: AppVersionData): AppVersionData {
  const native = parseAppVersion(current.nativeVersion);
  const ota = parseAppVersion(current.otaVersion);
  if (!native || !ota || native.patch !== 0) throw new Error('Native app version is invalid.');
  const minor = Math.max(native.minor, ota.minor) + 1;
  const nativeVersion = formatAppVersion({ major: native.major, minor, patch: 0 });
  return {
    nativeVersion,
    nativeBuild: minor + 1,
    otaVersion: nativeVersion,
  };
}

export function bumpOtaVersion(current: AppVersionData): AppVersionData {
  return { ...current, otaVersion: nextOtaVersion(current.otaVersion) };
}

export function nativeVersionForBuild(build: unknown): string | null {
  const value = typeof build === 'string' ? Number(build) : build;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return null;
  return formatAppVersion({ major: 1, minor: value - 1, patch: 0 });
}

export function validAppVersionData(value: unknown): AppVersionData | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<AppVersionData>;
  const native = parseAppVersion(raw.nativeVersion);
  const ota = parseAppVersion(raw.otaVersion);
  if (!native || !ota || native.patch !== 0) return null;
  if (typeof raw.nativeBuild !== 'number' || !Number.isSafeInteger(raw.nativeBuild) || raw.nativeBuild < 1) return null;
  if (native.major !== ota.major || native.minor !== ota.minor) return null;
  if (raw.nativeBuild !== native.minor + 1) return null;
  return {
    nativeVersion: raw.nativeVersion as string,
    nativeBuild: raw.nativeBuild,
    otaVersion: raw.otaVersion as string,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

export function appVersionFromManifest(manifest: unknown): string | null {
  const root = record(manifest);
  if (!root) return null;
  const metadata = record(root.metadata);
  if (isAppVersion(metadata?.appVersion)) return metadata.appVersion;
  const extra = record(root.extra);
  const extraVersion = record(extra?.appVersion);
  if (isAppVersion(extraVersion?.otaVersion)) return extraVersion.otaVersion;
  const expoClient = record(extra?.expoClient);
  const clientExtra = record(expoClient?.extra);
  const clientVersion = record(clientExtra?.appVersion);
  if (isAppVersion(clientVersion?.otaVersion)) return clientVersion.otaVersion;
  if (isAppVersion(expoClient?.version)) return expoClient.version;
  return null;
}

/** Expo's Android DownloadError and DownloadComplete(no new update) can
 * retain isUpdateAvailable. Do not turn their stale flag back into another
 * immediate automatic download. The quiet foreground/timer check and Settings
 * can still explicitly retry. A genuinely running download remains visible.
 */
export function appUpdatePillState(nativeState: {
  isChecking: boolean;
  isDownloading: boolean;
  isUpdateAvailable: boolean;
  isUpdatePending: boolean;
  downloadError?: unknown;
  downloadProgress?: number;
}): 'ready' | 'downloading' | 'checking' | 'available' | 'idle' {
  // Expo preserves isUpdatePending/downloadedManifest while another
  // download is running. Do not offer a restart over an active download.
  if (nativeState.isDownloading) return 'downloading';
  if (nativeState.isUpdatePending) return 'ready';
  if (nativeState.isChecking) return 'checking';
  if (nativeState.downloadError || nativeState.downloadProgress === 1) return 'idle';
  return nativeState.isUpdateAvailable ? 'available' : 'idle';
}

export function updatePillLabel(
  state: 'checking' | 'available' | 'downloading' | 'ready',
  targetVersion: string | null,
  percent: number | null,
  dots: number,
): string {
  if (state === 'checking') return `Checking for update${'.'.repeat(dots)}`;
  if (state === 'ready') return targetVersion ? `Update ready · ${targetVersion}` : 'Update ready · tap to restart';
  const base = targetVersion ? `Updating · ${targetVersion}` : 'Updating';
  return percent === null ? `${base}${'.'.repeat(dots)}` : `${base} · ${percent}%`;
}

export function appVersionStatusLabel(input: {
  supported: boolean;
  isChecking: boolean;
  isDownloading: boolean;
  isUpdateAvailable: boolean;
  isUpdatePending: boolean;
  targetVersion: string | null;
  downloadError?: unknown;
}): string {
  if (!input.supported) return 'Built in version';
  if (input.isDownloading) return input.targetVersion ? `Updating · ${input.targetVersion}` : 'Updating';
  if (input.isUpdatePending) return input.targetVersion ? `Update ready · ${input.targetVersion}` : 'Update ready';
  if (input.isChecking) return 'Checking';
  if (input.isUpdateAvailable && input.downloadError) return 'Update download failed';
  if (input.isUpdateAvailable) return input.targetVersion ? `Updating · ${input.targetVersion}` : 'Updating';
  return 'Up to date';
}

export type AppUpdateCardState =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'applying'
  | 'error';

export function appUpdateCardState(
  localState: AppUpdateCardState,
  nativeState: {
    isChecking: boolean;
    isDownloading: boolean;
    isUpdateAvailable: boolean;
    isUpdatePending: boolean;
  },
): AppUpdateCardState {
  if (localState === 'unsupported' || localState === 'applying') return localState;
  // Expo preserves isUpdatePending/downloadedManifest while another
  // download is running. Do not offer a restart over an active download.
  if (nativeState.isDownloading) return 'downloading';
  if (nativeState.isUpdatePending) return 'ready';
  if (nativeState.isChecking) return 'checking';
  if (nativeState.isUpdateAvailable) return 'available';
  if (localState === 'available' || localState === 'ready') return 'idle';
  return localState;
}

/** A downloaded manifest can belong to a prior pending OTA. During an
 * active download report its available target, not the stale pending one.
 * Only a genuinely ready update is described using downloadedUpdate. */
export function updateTarget<T>(state: {
  isDownloading: boolean;
  isUpdatePending: boolean;
  availableUpdate?: T;
  downloadedUpdate?: T;
}): T | undefined {
  if (state.isDownloading) return state.availableUpdate;
  if (state.isUpdatePending) return state.downloadedUpdate;
  return state.availableUpdate;
}
