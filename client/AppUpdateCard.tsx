import React, { useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import * as Updates from 'expo-updates';
import {
  applyAppUpdate,
  checkForAppUpdate,
  downloadAppUpdate,
  downloadPercent,
  getAppUpdateInfo,
  type AppUpdateState,
} from '../src/services/appUpdates';
import { getInstalledAppVersion, getUpdateTargetVersion } from '../src/services/appVersion';
import { appUpdateCardState, updateTarget } from '../shared/appVersion';
import { Button, Card, s } from './ui';

const STATE_TEXT: Record<AppUpdateState, string> = {
  unsupported: 'This install was built before over the air updates were switched on. Install the newest app build once, then future fixes can arrive here without a reinstall.',
  idle: 'Check your private server for a newer version of the app. Updates download in the background and only restart when you tap Apply.',
  checking: 'Checking your private server for an update...',
  upToDate: 'You are on the newest version.',
  available: 'A new update is ready to download.',
  downloading: 'Downloading the update...',
  ready: 'Update downloaded. Apply it now, or close and reopen the app later.',
  applying: 'Restarting with the new update...',
  error: 'Something went wrong. Try again in a moment.',
};

export function AppUpdateCard() {
  const info = useMemo(getAppUpdateInfo, []);
  const version = useMemo(getInstalledAppVersion, []);
  const updates = Updates.useUpdates();
  const target = updateTarget(updates);
  // Expo can recreate the update wrapper even when its manifest is unchanged.
  const manifest = target?.manifest;
  const targetVersion = useMemo(() => getUpdateTargetVersion({ manifest }), [manifest]);
  const [localState, setState] = useState<AppUpdateState>(info.supported ? 'idle' : 'unsupported');
  const [message, setMessage] = useState('');
  const runningRef = useRef(false);
  // The card follows the live native update state.
  // A background check or download must show here at once.
  const state = appUpdateCardState(localState, updates);
  // A failed apply can leave the native downloaded-update flag set.
  // Keep the actionable error alongside the ready/retry button until
  // a fresh explicit attempt clears it.
  const percent = downloadPercent(updates.downloadProgress);
  const busy = state === 'checking' || state === 'downloading' || state === 'applying';
  const stateText = state === 'downloading' && percent !== null
    ? `Downloading the update. ${percent}% done.${targetVersion ? ` Version ${targetVersion}.` : ''}`
    : targetVersion && (state === 'available' || state === 'downloading' || state === 'ready')
      ? `${STATE_TEXT[state]} Version ${targetVersion}.`
      : STATE_TEXT[state];

  const run = async (action: () => Promise<void>) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setMessage('');
    try {
      await action();
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : 'Please try again.');
    } finally {
      runningRef.current = false;
    }
  };

  return (
    <Card>
      <Text style={s.label}>App updates</Text>
      <Text style={s.sub}>
        {version.versionLabel} · Native {version.nativeLabel} · OTA version {version.otaVersion}
        {info.isEmbeddedLaunch ? ' · running the built in version' : ' · running a downloaded update'}
      </Text>
      <Text style={s.sub}>{stateText}</Text>
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
      {info.supported && state !== 'available' && state !== 'ready' && (
        <Button
          title={state === 'checking' ? 'Checking...' : state === 'downloading' ? 'Downloading...' : state === 'applying' ? 'Restarting...' : 'Check for updates'}
          disabled={busy}
          onPress={() => void run(async () => {
            setState('checking');
            const result = await checkForAppUpdate();
            setState(result === 'available' ? 'available' : result === 'upToDate' ? 'upToDate' : 'unsupported');
          })}
        />
      )}
      {info.supported && state === 'available' && (
        <Button
          title={targetVersion ? `Download version ${targetVersion}` : 'Download update'}
          disabled={busy}
          onPress={() => void run(async () => {
            setState('downloading');
            const result = await downloadAppUpdate();
            setState(result === 'ready' ? 'ready' : result === 'upToDate' ? 'upToDate' : 'unsupported');
          })}
        />
      )}
      {info.supported && state === 'ready' && (
        <Button
          title={targetVersion ? `Apply version ${targetVersion} and restart` : 'Apply update and restart'}
          disabled={busy}
          onPress={() => void run(async () => {
            setState('applying');
            await applyAppUpdate();
          })}
        />
      )}
    </Card>
  );
}
