import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  os: 'ios',
  isEnabled: true,
  check: vi.fn(),
  fetchUpdate: vi.fn(),
  reload: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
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
  checkForAppUpdate,
  checkForAppUpdateOnLaunch,
  downloadAppUpdate,
  downloadPercent,
  getAppUpdateInfo,
} from '../src/services/appUpdates';

beforeEach(() => {
  vi.clearAllMocks();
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
    await expect(applyAppUpdate()).resolves.toBeUndefined();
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
