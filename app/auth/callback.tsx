import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text } from 'react-native';
import { router } from 'expo-router';
import { finishGoogleSignIn } from '../../src/lib/oauth';
import { Button, Card, Page, s } from '../../client/ui';

export default function AuthCallback() {
  const started = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (Platform.OS !== 'web') { router.replace('/profile'); return; }
    void finishGoogleSignIn(window.location.href).then(() => {
      window.history.replaceState({}, '', '/auth/callback');
      router.replace('/profile');
    }).catch(reason => {
      window.history.replaceState({}, '', '/auth/callback');
      setError(reason instanceof Error ? reason.message : 'Sign-in could not finish.');
    });
  }, []);
  return <Page><Card><Text style={s.label}>{error || 'Completing your sign-in…'}</Text>{!!error && <Button title="Return to Profile" onPress={() => router.replace('/profile')} />}</Card></Page>;
}
