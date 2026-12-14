import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyAppUpdate, checkForAppUpdateOnLaunch, downloadAppUpdate, getAppUpdateInfo } from '../src/services/appUpdates';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';

export default function UpdatePill() {
  const insets = useSafeAreaInsets();
  const supported = getAppUpdateInfo().supported;
  const { isChecking, isDownloading, isUpdateAvailable, isUpdatePending, downloadProgress, downloadedUpdate, availableUpdate } = Updates.useUpdates();
  const [dismissedKey, setDismissedKey] = useState('');
  const [dots, setDots] = useState(1);
  const started = useRef(false);
  const updateKey = downloadedUpdate?.updateId ?? availableUpdate?.updateId ?? 'update';
  const state = isUpdatePending ? 'ready' : isDownloading ? 'downloading' : isChecking ? 'checking' : isUpdateAvailable ? 'available' : 'idle';

  useEffect(() => {
    if (!supported || started.current) return;
    started.current = true;
    void checkForAppUpdateOnLaunch();
  }, [supported]);

  useEffect(() => {
    if (state !== 'available') return;
    void downloadAppUpdate().catch(() => undefined);
  }, [state]);

  useEffect(() => {
    if (state !== 'checking' && state !== 'downloading' && state !== 'available') return;
    const timer = setInterval(() => setDots(value => (value % 3) + 1), 420);
    return () => clearInterval(timer);
  }, [state]);

  if (!supported || state === 'idle' || dismissedKey === `${updateKey}:${state}`) return null;

  const percent = typeof downloadProgress === 'number' && downloadProgress > 0
    ? Math.min(100, Math.max(1, Math.round(downloadProgress * 100)))
    : null;
  const label = state === 'ready'
    ? 'Update ready · tap to restart'
    : state === 'downloading'
      ? `Update downloading${percent ? ` ${percent}%` : '.'.repeat(dots)}`
      : `Checking for update${'.'.repeat(dots)}`;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, zIndex: 90, elevation: 90, alignItems: 'center', paddingHorizontal: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 360, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 999, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.3, shadowRadius: 10 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: state === 'ready' ? '#2E7D32' : '#F5B841', transform: [{ rotate: '45deg' }] }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={state !== 'ready'}
          onPress={() => {
            void hapticGoalCelebration();
            void applyAppUpdate().catch(() => undefined);
          }}
          style={{ flexShrink: 1, paddingVertical: 4 }}
        >
          <Text numberOfLines={1} style={{ color: '#4A2E18', fontSize: 13, fontWeight: '900' }}>{label}</Text>
          {state === 'downloading' && (
            <View style={{ height: 4, borderRadius: 999, backgroundColor: '#E8C98A', marginTop: 4, overflow: 'hidden' }}>
              <View style={{ width: `${percent ?? 35}%`, height: 4, borderRadius: 999, backgroundColor: '#2E7D32' }} />
            </View>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide update pill"
          onPress={() => {
            void hapticTabSelect();
            setDismissedKey(`${updateKey}:${state}`);
          }}
          style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#8A5A2B', alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#FFF8EC', fontSize: 15, fontWeight: '900', lineHeight: 17 }}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}
