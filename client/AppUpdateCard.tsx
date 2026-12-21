import React, { useEffect, useState } from 'react';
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
import { appUpdateCardState } from '../shared/appVersion';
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
  const info = getAppUpdateInfo();
  const version = getInstalledAppVersion();
  const updates = Updates.useUpdates();
  const targetVersion = getUpdateTargetVersion(updates.downloadedUpdate) ?? getUpdateTargetVersion(updates.availableUpdate);
  const [localState, setState] = useState<AppUpdateState>(info.supported ? 'idle' : 'unsupported');
  const [message, setMessage] = useState('');
  // The card follows the live native update state.
  // A background check or download must show here at once.
  const state = appUpdateCardState(localState, updates);
  useEffect(() => {
    if (localState === 'error' && state !== 'error') {
      setState('idle');
      setMessage('');
    }
  }, [localState, state]);
  const percent = downloadPercent(updates.downloadProgress);
  const busy = state === 'checking' || state === 'downloading' || state === 'applying';
  const stateText = state === 'downloading' && percent !== null
    ? `Downloading the update. ${percent}% done.${targetVersion ? ` Version ${targetVersion}.` : ''}`
    : targetVersion && (state === 'available' || state === 'downloading' || state === 'ready')
      ? `${STATE_TEXT[state]} Version ${targetVersion}.`
      : STATE_TEXT[state];

  const run = async (action: () => Promise<void>) => {
    setMessage('');
    try {
      await action();
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : 'Please try again.');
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
