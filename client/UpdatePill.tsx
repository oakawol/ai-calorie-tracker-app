import React, { useEffect, useState } from 'react';
import { AppState, Text, useWindowDimensions, View } from 'react-native';
import * as Updates from 'expo-updates';
import { usePathname } from 'expo-router';
import Download from 'lucide-react-native/icons/download';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { updatePillLabel } from '../shared/appVersion';
import { applyAppUpdate, BACKGROUND_CHECK_INTERVAL_MS, checkForAppUpdateInBackground, downloadAppUpdate, downloadPercent, getAppUpdateInfo } from '../src/services/appUpdates';
import { getUpdateTargetVersion } from '../src/services/appVersion';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { C } from './ui';
import { FeedbackPressable } from './Motion';

export default function UpdatePill() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const { isDark } = useAppTheme();
  const onboarding = pathname === '/onboarding';
  const supported = getAppUpdateInfo().supported;
  const { isChecking, isDownloading, isUpdateAvailable, isUpdatePending, downloadProgress, downloadedUpdate, availableUpdate } = Updates.useUpdates();
  const [dismissedKey, setDismissedKey] = useState('');
  const [dots, setDots] = useState(1);
  const updateKey = downloadedUpdate?.updateId ?? availableUpdate?.updateId ?? 'update';
  const targetVersion = getUpdateTargetVersion(downloadedUpdate) ?? getUpdateTargetVersion(availableUpdate);
  const state = isUpdatePending ? 'ready' : isDownloading ? 'downloading' : isChecking ? 'checking' : isUpdateAvailable ? 'available' : 'idle';

  useEffect(() => {
    if (!supported) return;
    void checkForAppUpdateInBackground();
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') void checkForAppUpdateInBackground();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void checkForAppUpdateInBackground();
    }, BACKGROUND_CHECK_INTERVAL_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [supported]);

  useEffect(() => {
    if (state !== 'available') return;
    void downloadAppUpdate().catch(() => undefined);
  }, [state]);

  useEffect(() => {
    if (!supported || (state !== 'downloading' && state !== 'available') || dismissedKey === `${updateKey}:${state}`) return;
    const timer = setInterval(() => setDots(value => (value % 3) + 1), 420);
    return () => clearInterval(timer);
  }, [dismissedKey, state, supported, updateKey]);

  // Background checks run every 2 minutes. Showing Checking each time
  // flashes the pill over the header for no reason.
  if (!supported || state === 'idle' || state === 'checking' || dismissedKey === `${updateKey}:${state}`) return null;

  const percent = downloadPercent(downloadProgress);
  const label = updatePillLabel(state, targetVersion, percent, dots);
  const pillWidth = Math.min(onboarding ? 300 : 340, Math.max(0, width - (onboarding ? 96 : 32)));

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + (onboarding ? 104 : 68), left: 0, right: 0, zIndex: 90, elevation: 90, alignItems: onboarding ? 'flex-end' : 'center', paddingHorizontal: 16 }}>
      <View style={{ width: pillWidth, maxWidth: onboarding ? 300 : 340, gap: 7 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: isDark ? '#1C1D24' : '#FFF4EB',
            borderColor: isDark ? '#4A3423' : '#FFCDA9',
            borderWidth: 1,
            borderRadius: 999,
            paddingLeft: 8,
            paddingRight: 6,
            paddingVertical: 6,
            shadowOpacity: 0,
            elevation: 0,
          }}
        >
          <View style={{ width: 30, height: 30, borderRadius: 999, backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Download color={C.onAccent} size={16} strokeWidth={2.6} />
          </View>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel={state === 'ready' ? `${label}. Tap to restart.` : label}
            disabled={state !== 'ready'}
            onPress={() => {
              void hapticGoalCelebration();
              void applyAppUpdate().catch(() => undefined);
            }}
            style={{ flex: 1, minWidth: 0, paddingVertical: 4 }}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={{ color: C.text, fontSize: 13, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{label}</Text>
          </FeedbackPressable>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Hide update pill"
            onPress={() => {
              void hapticTabSelect();
              setDismissedKey(`${updateKey}:${state}`);
            }}
            style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 16, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '900', lineHeight: 17 }}>×</Text>
          </FeedbackPressable>
        </View>
        {(state === 'downloading' || state === 'available' || state === 'ready') && percent !== null && (
          <View style={{ height: 5, borderRadius: 999, backgroundColor: isDark ? '#343641' : '#EDF0F4', marginHorizontal: 18, overflow: 'hidden' }}>
            <View style={{ width: `${state === 'ready' ? 100 : percent}%`, height: 5, borderRadius: 999, backgroundColor: C.coral }} />
          </View>
        )}
      </View>
    </View>
  );
}
