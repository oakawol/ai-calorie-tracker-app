import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appUpdatePillState, appVersionStatusLabel } from '../shared/appVersion';

const available = { isChecking: false, isDownloading: false, isUpdatePending: false, isUpdateAvailable: true };
const offlineError = new Error('Network timeout');

describe('Android native Expo update state transitions', () => {
  it('does not retry automatically from a stale available flag after DownloadError', () => {
    // SDK 55 DownloadError retains isUpdateAvailable, recording downloadError.
    expect(appUpdatePillState(available)).toBe('available');
    expect(appUpdatePillState({ ...available, isDownloading: true, downloadProgress: 0 })).toBe('downloading');
    expect(appUpdatePillState({ ...available, downloadError: offlineError })).toBe('idle');
    // A later quiet/manual fetch is still visible while downloading, and
    // a successful download supersedes the error.
    expect(appUpdatePillState({ ...available, isDownloading: true, downloadError: offlineError })).toBe('downloading');
    expect(appUpdatePillState({ ...available, isUpdatePending: true, downloadError: offlineError })).toBe('ready');
  });

  it('does not restart a no-new-update download after DownloadComplete', () => {
    expect(appUpdatePillState({ ...available, downloadProgress: 1 })).toBe('idle');
    expect(appUpdatePillState({ ...available, downloadProgress: 1, isUpdatePending: true })).toBe('ready');
  });

  it('displays a failed download honestly instead of claiming Updating in Settings', () => {
    expect(appVersionStatusLabel({ ...available, supported: true, targetVersion: '1.6.177', downloadError: offlineError })).toBe('Update download failed');
  });

  it('wires the guarded state to the real pill and passes the native error to the version label', () => {
    expect(readFileSync('client/UpdatePill.tsx', 'utf8')).toContain('const state = appUpdatePillState(updates);');
    expect(readFileSync('client/AppVersionCard.tsx', 'utf8')).toContain('downloadError: updates.downloadError');
  });
});
