import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  os: 'ios',
  isEnabled: true,
  check: vi.fn(),
  fetchUpdate: vi.fn(),
  reload: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { setItem: state.setItem, removeItem: state.removeItem } }));
vi.mock('expo-updates', () => ({
  get isEnabled() { return state.isEnabled; },
  runtimeVersion: '1.0.0',
  channel: 'production',
  updateId: null,
  isEmbeddedLaunch: true,
  createdAt: null,
  checkForUpdateAsync: state.check,
  fetchUpdateAsync: state.fetchUpdate,
  reloadAsync: state.reload,
}));

import {
  applyAppUpdate,
  BACKGROUND_CHECK_INTERVAL_MS,
  checkForAppUpdate,
  checkForAppUpdateInBackground,
  checkForAppUpdateOnLaunch,
  downloadAppUpdate,
  downloadPercent,
  getAppUpdateInfo,
  shouldRunBackgroundCheck,
} from '../src/services/appUpdates';

beforeEach(() => {
  vi.resetAllMocks();
  state.os = 'ios';
  state.isEnabled = true;
});

describe('app updates service', () => {
  it('reports runtime and channel and maps check, download and apply states', async () => {
    expect(getAppUpdateInfo()).toMatchObject({ supported: true, runtimeVersion: '1.0.0', channel: 'production' });
    state.check.mockResolvedValue({ isAvailable: true, isRollBackToEmbedded: false });
    await expect(checkForAppUpdate()).resolves.toBe('available');
    state.fetchUpdate.mockResolvedValue({ isNew: true, isRollBackToEmbedded: false });
    await expect(downloadAppUpdate()).resolves.toBe('ready');
    state.reload.mockResolvedValue(undefined);
    state.setItem.mockResolvedValue(undefined);
    await expect(applyAppUpdate()).resolves.toBeUndefined();
    expect(state.setItem).toHaveBeenCalledWith('@oakawol/app-open-haptic-suppress/v1', expect.any(String));
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  it('reports up to date and stays silent on launch failures', async () => {
    state.check.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: false });
    await expect(checkForAppUpdate()).resolves.toBe('upToDate');
    state.check.mockRejectedValue(new Error('Network request failed'));
    await expect(checkForAppUpdateOnLaunch()).resolves.toBeUndefined();
    await expect(checkForAppUpdate()).rejects.toThrow('update server');
  });

  it('is unsupported on web and in builds without OTA enabled', async () => {
    state.os = 'web';
    await expect(checkForAppUpdate()).resolves.toBe('unsupported');
    state.os = 'android';
    state.isEnabled = false;
    await expect(downloadAppUpdate()).resolves.toBe('unsupported');
    await expect(applyAppUpdate()).rejects.toThrow('fresh app install');
    expect(state.check).not.toHaveBeenCalled();
  });
});

describe('background recheck', () => {
  it('throttles foreground returns and allows the periodic recheck', () => {
    expect(BACKGROUND_CHECK_INTERVAL_MS).toBe(120_000);
    expect(shouldRunBackgroundCheck(1_000, null)).toBe(true);
    expect(shouldRunBackgroundCheck(20_000, 1_000)).toBe(false);
    // Android manual clock correction must not suppress the next check until
    // the wall clock catches up with its old (future) value.
    expect(shouldRunBackgroundCheck(1_000, 20_000)).toBe(true);
    expect(shouldRunBackgroundCheck(31_000, 1_000)).toBe(true);
    expect(shouldRunBackgroundCheck(121_000, 1_000)).toBe(true);
  });

  it('shares one in flight check and downloads an update published while the app stayed open', async () => {
    let resolveCheck: (value: { isAvailable: boolean; isRollBackToEmbedded: boolean }) => void = () => undefined;
    state.check.mockImplementation(() => new Promise(resolve => { resolveCheck = resolve; }));
    state.fetchUpdate.mockResolvedValue({ isNew: true, isRollBackToEmbedded: false });
    const base = Date.now() + 60_000;
    const first = checkForAppUpdateInBackground(base);
    const second = checkForAppUpdateInBackground(base + 1_000);
    expect(state.check).toHaveBeenCalledTimes(1);
    resolveCheck({ isAvailable: true, isRollBackToEmbedded: false });
    await Promise.all([first, second]);
    expect(state.fetchUpdate).toHaveBeenCalledTimes(1);
    await checkForAppUpdateInBackground(base + 10_000);
    expect(state.check).toHaveBeenCalledTimes(1);
    state.check.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: false });
    await checkForAppUpdateInBackground(base + 120_000);
    expect(state.check).toHaveBeenCalledTimes(2);
  });
});

describe('iOS OTA bridge concurrency', () => {
  it('shares the native check between foreground and Settings and shares the pending download', async () => {
    let releaseCheck!: (result: { isAvailable: boolean }) => void;
    let releaseDownload!: (result: { isNew: boolean }) => void;
    const nativeCheck = new Promise<{ isAvailable: boolean }>(resolve => { releaseCheck = resolve; });
    const nativeDownload = new Promise<{ isNew: boolean }>(resolve => { releaseDownload = resolve; });
    state.check.mockReturnValue(nativeCheck);
    state.fetchUpdate.mockReturnValue(nativeDownload);
    const foreground = checkForAppUpdateInBackground(Date.now() + 600_000);
    const settings = checkForAppUpdate();
    releaseCheck({ isAvailable: true });
    await expect(settings).resolves.toBe('available');
    await vi.waitFor(() => expect(state.fetchUpdate).toHaveBeenCalledTimes(1));
    const pill = downloadAppUpdate();
    const downloadButton = downloadAppUpdate();
    releaseDownload({ isNew: true });
    await expect(Promise.all([pill, downloadButton, foreground])).resolves.toEqual(['ready', 'ready', undefined]);
    expect(state.check).toHaveBeenCalledTimes(1);
    expect(state.fetchUpdate).toHaveBeenCalledTimes(1);
  });

  it('clears a failed shared download so the user can retry', async () => {
    state.fetchUpdate.mockRejectedValueOnce(new Error('Network timeout')).mockResolvedValueOnce({ isNew: true });
    const first = downloadAppUpdate();
    const second = downloadAppUpdate();
    const result = await Promise.allSettled([first, second]);
    expect(result.every(item => item.status === 'rejected')).toBe(true);
    expect(state.fetchUpdate).toHaveBeenCalledTimes(1);
    await expect(downloadAppUpdate()).resolves.toBe('ready');
    expect(state.fetchUpdate).toHaveBeenCalledTimes(2);
  });

  it('shares reload across surfaces and removes the cold-open marker after a failed restart', async () => {
    const key = '@oakawol/app-open-haptic-suppress/v1';
    let rejectReload!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, reject) => { rejectReload = reject; });
    state.setItem.mockResolvedValue(undefined);
    state.removeItem.mockResolvedValue(undefined);
    state.reload.mockReturnValue(pending);
    const fromPill = applyAppUpdate();
    const fromSettings = applyAppUpdate();
    await vi.waitFor(() => expect(state.reload).toHaveBeenCalled());
    rejectReload(new Error('reload unavailable'));
    const attempts = await Promise.allSettled([fromPill, fromSettings]);
    expect(attempts.every(item => item.status === 'rejected')).toBe(true);
    expect(state.reload).toHaveBeenCalledTimes(1);
    expect(state.removeItem).toHaveBeenCalledExactlyOnceWith(key);
    state.reload.mockResolvedValue(undefined);
    await expect(applyAppUpdate()).resolves.toBeUndefined();
    expect(state.reload).toHaveBeenCalledTimes(2);
    expect(state.removeItem).toHaveBeenCalledTimes(1);
  });

  it('retries background checks after a synchronous bridge throw', async () => {
    const t = Date.now() + 900_000;
    state.check.mockImplementationOnce(() => { throw new Error('bridge unavailable'); });
    await expect(checkForAppUpdateInBackground(t)).resolves.toBeUndefined();
    state.check.mockResolvedValueOnce({ isAvailable: false });
    await expect(checkForAppUpdateInBackground(t + 31_000)).resolves.toBeUndefined();
    expect(state.check).toHaveBeenCalledTimes(2);
  });
});

describe('real download percent', () => {
  it('shows only reported progress and never invents a number', () => {
    expect(downloadPercent(undefined)).toBeNull();
    expect(downloadPercent(null)).toBeNull();
    expect(downloadPercent(Number.NaN)).toBeNull();
    expect(downloadPercent(0)).toBe(0);
    expect(downloadPercent(0.426)).toBe(43);
    expect(downloadPercent(1)).toBe(100);
    expect(downloadPercent(1.4)).toBe(100);
  });
});
