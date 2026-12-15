import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import * as Updates from 'expo-updates';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyAppUpdate, checkForAppUpdateOnLaunch, downloadAppUpdate, downloadPercent, getAppUpdateInfo } from '../src/services/appUpdates';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';

export default function UpdatePill() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const onboarding = pathname === '/onboarding';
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

  const percent = downloadPercent(downloadProgress);
  const label = state === 'ready'
    ? 'Update ready · tap to restart'
    : state === 'downloading' || state === 'available'
      ? `Update downloading${percent !== null ? ` ${percent}%` : '.'.repeat(dots)}`
      : `Checking for update${'.'.repeat(dots)}`;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + (onboarding ? 104 : 68), left: 0, right: 0, zIndex: 90, elevation: 90, alignItems: onboarding ? 'flex-end' : 'center', paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: Math.min(onboarding ? 300 : 340, Math.max(0, width - (onboarding ? 96 : 32))), maxWidth: onboarding ? 300 : 340, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 999, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.3, shadowRadius: 10 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: state === 'ready' ? '#2E7D32' : '#F5B841', transform: [{ rotate: '45deg' }] }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={state !== 'ready'}
          onPress={() => {
            void hapticGoalCelebration();
            void applyAppUpdate().catch(() => undefined);
          }}
          style={{ flex: 1, minWidth: 0, paddingVertical: 4 }}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={{ color: '#4A2E18', fontSize: 13, lineHeight: 18, fontWeight: '900' }}>{label}</Text>
          {(state === 'downloading' || state === 'available') && percent !== null && (
            <View style={{ height: 4, borderRadius: 999, backgroundColor: '#E8C98A', marginTop: 4, overflow: 'hidden' }}>
              <View style={{ width: `${percent}%`, height: 4, borderRadius: 999, backgroundColor: '#2E7D32' }} />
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
          style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 16, backgroundColor: '#8A5A2B', alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#FFF8EC', fontSize: 15, fontWeight: '900', lineHeight: 17 }}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}
