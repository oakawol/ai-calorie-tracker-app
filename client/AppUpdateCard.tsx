import React, { useState } from 'react';
import { Text } from 'react-native';
import {
  applyAppUpdate,
  checkForAppUpdate,
  downloadAppUpdate,
  getAppUpdateInfo,
  type AppUpdateState,
} from '../src/services/appUpdates';
import { Button, Card, s } from './ui';

const STATE_TEXT: Record<AppUpdateState, string> = {
  unsupported: 'This install was built before over the air updates were switched on. Install the newest app build once, then future fixes can arrive here without a reinstall.',
  idle: 'Check the Oakawol server for a newer version of the app. Updates download in the background and only restart when you tap Apply.',
  checking: 'Checking the Oakawol server for an update...',
  upToDate: 'You are on the newest version.',
  available: 'A new update is ready to download.',
  downloading: 'Downloading the update...',
  ready: 'Update downloaded. Apply it now, or close and reopen the app later.',
  applying: 'Restarting with the new update...',
  error: 'Something went wrong. Try again in a moment.',
};

export function AppUpdateCard() {
  const info = getAppUpdateInfo();
  const [state, setState] = useState<AppUpdateState>(info.supported ? 'idle' : 'unsupported');
  const [message, setMessage] = useState('');
  const busy = state === 'checking' || state === 'downloading' || state === 'applying';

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
        Runtime {info.runtimeVersion ?? 'not set'}
        {info.channel ? ` · ${info.channel} channel` : ''}
        {info.isEmbeddedLaunch ? ' · running the built in version' : ' · running a downloaded update'}
      </Text>
      <Text style={s.sub}>{STATE_TEXT[state]}</Text>
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
      {info.supported && state !== 'available' && state !== 'ready' && (
        <Button
          title={state === 'checking' ? 'Checking...' : 'Check for updates'}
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
          title="Download update"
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
          title="Apply update and restart"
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
