import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { usePathname } from 'expo-router';
import BellRing from 'lucide-react-native/icons/bell-ring';
import Coffee from 'lucide-react-native/icons/coffee';
import Droplets from 'lucide-react-native/icons/droplets';
import Moon from 'lucide-react-native/icons/moon';
import Sun from 'lucide-react-native/icons/sun';
import X from 'lucide-react-native/icons/x';
import PixelAvatar from './PixelAvatar';
import { useNutritionPick } from '../src/store';
import { useAppTheme } from '../src/theme/ThemeContext';
import GuardedBlurView from './GuardedBlurView';
import { glassTokens } from './ui';
import {
  getReminderPromptState,
  getReminderSettings,
  saveReminderPromptState,
  setRemindersEnabled,
} from '../src/services/notifications';
import {
  acceptReminderPrompt,
  declineReminderPrompt,
  shouldShowReminderPrompt,
  type ReminderPromptState,
} from '../shared/reminderPrompt';
import { hapticGoalCelebration, hapticStrongSelection } from '../src/utils/haptics';
import { reminderPlan } from '../shared/appSettingsLogic';
import { FeedbackPressable } from './Motion';
import { useForegroundMotionAllowed } from './motionEnvironment';
import { canPresentAppOverlay, useAppOverlayPresentation } from './useAppOverlayPresentation';

const APP_LAUNCHED_AT = Date.now();
const promptRoutes = new Set(['/', '/log', '/chat', '/progress', '/profile']);
const promptRoute = (path: string) => promptRoutes.has(path.replace(/\/+$/, '') || '/');

export default function ReminderPrompt() {
  const n = useNutritionPick(['appSettings', 'profile', 'ready', 'updateAppSettings', 'user']);
  const pathname = usePathname();
  const overlayAllowed = useAppOverlayPresentation(pathname);
  const canPresent = overlayAllowed && promptRoute(pathname);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const tablet = width >= 768;
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [promptState, setPromptState] = useState<ReminderPromptState | null>(null);
  const checkedFor = useRef('');
  const checkingFor = useRef('');
  const motionAllowed = useForegroundMotionAllowed();
  const entranceShown = useRef(false);
  const scale = useStableAnimatedValue(1);
  const bellSwing = useStableAnimatedValue(0);
  const accountId = n.user?.id;
  // Account identity changes synchronously with the rendered owner, before
  // effects clean up old permission and storage callbacks.
  const promptScopeRef = useRef({ accountId });
  if (promptScopeRef.current.accountId !== accountId) promptScopeRef.current = { accountId };
  const promptScope = promptScopeRef.current;
  const busyScopeRef = useRef<typeof promptScope | null>(null);
  const checkKey = `${accountId ?? 'guest'}:${n.profile.onboardingCompleted ? 'ready' : 'onboarding'}`;
  const promptAccountRef = useRef(accountId);
  useEffect(() => {
    if (promptAccountRef.current === accountId) return;
    promptAccountRef.current = accountId;
    setVisible(false);
    setBusy(false);
    setError('');
    setPromptState(null);
  }, [accountId]);

  useEffect(() => {
    if (!n.ready || !n.profile.onboardingCompleted || !canPresent || checkedFor.current === checkKey || checkingFor.current === checkKey) return;
    checkingFor.current = checkKey;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Only a shown prompt or a definite suppression counts as checked.
    // A cancelled timer, an unsafe route or a failed read must be
    // retried on the next route or settings change instead of losing
    // the prompt for the whole session.
    const markChecked = () => {
      checkedFor.current = checkKey;
      if (checkingFor.current === checkKey) checkingFor.current = '';
    };

    const check = async () => {
      try {
        const [settings, state] = await Promise.all([
          getReminderSettings(accountId, n.appSettings),
          getReminderPromptState(accountId),
        ]);
        if (cancelled || promptScopeRef.current !== promptScope) return;
        setPromptState(state);
        if (!settings.supported) { markChecked(); return; }
        if (n.appSettings.automaticReminders !== settings.enabled) {
          await n.updateAppSettings({ automaticReminders: settings.enabled }).catch(() => undefined);
          if (cancelled || promptScopeRef.current !== promptScope) return;
        }
        if (settings.enabled) {
          if (state?.status !== 'accepted') {
            const accepted = acceptReminderPrompt(state);
            setPromptState(accepted);
            await saveReminderPromptState(accepted, accountId).catch(() => undefined);
          }
          if (!cancelled && promptScopeRef.current === promptScope) markChecked();
          return;
        }
        if (!shouldShowReminderPrompt(state, settings.enabled)) { markChecked(); return; }
        // No time fits in this day, so there is nothing honest to
        // offer. Stay unchecked so a waking time change can offer
        // the prompt later in this session.
        if (reminderPlan(n.appSettings.wakingTime, n.appSettings.reminderFrequency, n.appSettings.sleepingTime).length === 0) return;
        const delay = Math.max(220, 1750 - (Date.now() - APP_LAUNCHED_AT));
        if (!canPresentAppOverlay(pathnameRef.current)) return;
        timer = setTimeout(() => {
          if (cancelled || promptScopeRef.current !== promptScope) return;
          if (!canPresentAppOverlay(pathnameRef.current) || !promptRoute(pathnameRef.current)) {
            if (checkingFor.current === checkKey) checkingFor.current = '';
            return;
          }
          markChecked();
          setVisible(true);
        }, delay);
      } catch {
        // A storage or notification read failure must never block Home.
        // It is not a suppression, so a later change may retry the read.
      } finally {
        // The scheduled show keeps the in-flight guard until it fires
        // or cleanup resets it. Every other outcome releases it here.
        if (!cancelled && !timer && checkingFor.current === checkKey) checkingFor.current = '';
      }
    };

    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (checkingFor.current === checkKey) checkingFor.current = '';
    };
  }, [accountId, checkKey, canPresent, n.appSettings, n.profile.onboardingCompleted, n.ready, n.updateAppSettings, pathname, promptScope]);

  useLayoutEffect(() => {
    if (!visible) { entranceShown.current = false; return; }
    if (!canPresent) return;
    if (entranceShown.current) return;
    entranceShown.current = true;
    // A mid-prompt preference change or return from background must not
    // restart the entrance. Unknown preference is displayed at rest too.
    if (!motionAllowed) return;
    scale.setValue(0.86);
    const entrance = Animated.spring(scale, { toValue: 1, damping: 9, stiffness: 180, mass: 0.8, useNativeDriver: true });
    const swing = Animated.loop(Animated.sequence([
      Animated.timing(bellSwing, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(bellSwing, { toValue: -1, duration: 420, useNativeDriver: true }),
      Animated.timing(bellSwing, { toValue: 0, duration: 260, useNativeDriver: true }),
      Animated.delay(900),
    ]), { iterations: 4 });
    entrance.start(); swing.start();
    return () => {
      entrance.stop(); swing.stop();
      scale.setValue(1); bellSwing.setValue(0);
    };
  }, [bellSwing, canPresent, motionAllowed, scale, visible]);

  // A notification can navigate into a chat while the prompt is on
  // screen. Suspend presentation without recording an answer; the
  // same prompt resumes on the next eligible nonimmersive route.
  if (promptAccountRef.current !== accountId) return null;
  if (!visible || !canPresent) return null;

  const close = async () => {
    if (promptScopeRef.current !== promptScope || busyScopeRef.current === promptScope) return;
    busyScopeRef.current = promptScope;
    try {
      void hapticStrongSelection();
      const next = declineReminderPrompt(promptState);
      setPromptState(next);
      setVisible(false);
      await saveReminderPromptState(next, accountId).catch(() => undefined);
    } finally {
      if (busyScopeRef.current === promptScope) busyScopeRef.current = null;
    }
  };

  const accept = async () => {
    if (promptScopeRef.current !== promptScope || busyScopeRef.current === promptScope) return;
    busyScopeRef.current = promptScope;
    const current = () => promptScopeRef.current === promptScope;
    void hapticStrongSelection();
    setBusy(true);
    setError('');
    try {
      const settings = await setRemindersEnabled(true, accountId, n.appSettings);
      if (!settings.enabled) throw new Error('Reminders could not be turned on. You can try again in Settings.');
      const next = acceptReminderPrompt(promptState);
      await saveReminderPromptState(next, accountId).catch(() => undefined);
      if (!current()) return;
      await n.updateAppSettings({ automaticReminders: true });
      if (!current()) return;
      setPromptState(next);
      void hapticGoalCelebration();
      setVisible(false);
    } catch (reason) {
      if (current()) setError(reason instanceof Error ? reason.message : 'Reminders could not be turned on. You can try again in Settings.');
    } finally {
      if (busyScopeRef.current === promptScope) busyScopeRef.current = null;
      if (current()) setBusy(false);
    }
  };

  const bellRotate = bellSwing.interpolate({ inputRange: [-1, 0, 1], outputRange: ['-14deg', '0deg', '14deg'] });
  const plan = reminderPlan(n.appSettings.wakingTime, n.appSettings.reminderFrequency, n.appSettings.sleepingTime);
  const formatTime = (hour: number, minute: number) => {
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${String(minute).padStart(2, '0')} ${suffix}`;
  };
  const rows = plan.map(item => ({
    group: item.key.startsWith('water') ? 'Water' as const : 'Food' as const,
    label: item.key === 'breakfast' ? 'Breakfast' : item.key === 'lunch' ? 'Lunch' : item.key === 'dinner' ? 'Dinner' : 'Water',
    time: formatTime(item.hour, item.minute),
    key: item.key,
  }));

  return (
    <Modal transparent visible statusBarTranslucent animationType={motionAllowed ? 'fade' : 'none'} onRequestClose={() => { void close(); }}>
      <View
        accessibilityViewIsModal
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.46)',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 16,
          paddingVertical: 24,
        }}
      >
        <Animated.View
          style={{
            width: '100%',
            maxWidth: tablet ? 440 : 390,
            maxHeight: '96%',
            overflow: 'hidden',
            borderRadius: 28,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: glassTokens(colors).border,
            backgroundColor: glassTokens(colors).surfaceStrong,
            paddingHorizontal: 18,
            paddingTop: 16,
            paddingBottom: 16,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 14 },
            shadowOpacity: 0.34,
            shadowRadius: 24,
            elevation: 14,
            transform: [{ scale }],
          }}
        >
          <GuardedBlurView androidParentSurface intensity={65} tint={glassTokens(colors).dark ? 'dark' : 'light'} fallbackColor={glassTokens(colors).surfaceStrong} />
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Close reminders"
            disabled={busy}
            onPress={() => { void close(); }}
            style={{
              position: 'absolute',
              right: 12,
              top: 12,
              zIndex: 2,
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: colors.cardInner,
              borderWidth: 1.5,
              borderColor: colors.line,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.45 : 1,
            }}
          >
            <X color={colors.muted} size={18} strokeWidth={3} />
          </FeedbackPressable>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', gap: 12, width: '100%' }}>
          <View style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
            <PixelAvatar spriteId={n.profile.avatarId} size={102} pose="idle" selected bare interactive={false} />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                bottom: 1,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' }}>
                <View style={{ width: 34, height: 17, borderRadius: 999, backgroundColor: '#F2C49B', borderWidth: 2, borderColor: '#737373', transform: [{ rotate: '24deg' }, { translateX: 7 }] }} />
                <View style={{ width: 34, height: 17, borderRadius: 999, backgroundColor: '#F2C49B', borderWidth: 2, borderColor: '#737373', transform: [{ rotate: '-24deg' }, { translateX: -7 }] }} />
              </View>
              <Animated.View
                style={{
                  position: 'absolute',
                  bottom: 8,
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  backgroundColor: '#F5F5F5',
                  borderWidth: 3,
                  borderColor: '#737373',
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.28,
                  shadowRadius: 7,
                  elevation: 7,
                  transform: [{ rotate: bellRotate }],
                }}
              >
                <BellRing color="#737373" size={27} strokeWidth={2.7} />
              </Animated.View>
            </View>
          </View>

          <Text style={{ color: colors.text, fontSize: 29, lineHeight: 34, fontWeight: '900', textAlign: 'center', letterSpacing: -0.7 }}>
            Turn on reminders?
          </Text>
          <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 330 }}>
            {rows.length ? `${rows.length} gentle ${rows.length === 1 ? 'reminder' : 'reminders'} a day.` : 'No reminder time fits in your day. Change your waking time in Settings first.'}
          </Text>

          {(['Food', 'Water'] as const).map(group => (
            <View key={group} style={{ width: '100%', gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>
                {group}
              </Text>
              {rows.map((row) => {
                if (row.group !== group) return null;
                const Icon = row.label === 'Breakfast' ? Coffee : row.label === 'Lunch' ? Sun : row.label === 'Dinner' ? Moon : Droplets;
                return (
                  <View
                    key={row.key}
                    style={{
                      width: '100%',
                      minHeight: 44,
                      borderRadius: 14,
                      borderWidth: 1.5,
                      borderColor: colors.line,
                      backgroundColor: colors.cardInner,
                      paddingHorizontal: 14,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Icon color={group === 'Food' ? colors.coral : colors.blue} size={20} strokeWidth={2.4} />
                    <Text style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' }}>{row.label}</Text>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '900' }}>{row.time}</Text>
                  </View>
                );
              })}
            </View>
          ))}

          {!!error && (
            <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
              {error}
            </Text>
          )}

          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Yes, turn on reminders"
            disabled={busy || rows.length === 0}
            onPress={() => { void accept(); }}
            style={{
              width: '100%',
              minHeight: 62,
              borderRadius: 18,
              borderWidth: 2.5,
              borderColor: '#262626',
              backgroundColor: colors.coral,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 10,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 5 },
              shadowOpacity: 0.3,
              shadowRadius: 8,
              elevation: 7,
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? <ActivityIndicator color={colors.onAccent} /> : <BellRing color={colors.onAccent} size={23} strokeWidth={2.8} />}
            <Text style={{ color: colors.onAccent, fontSize: 19, fontWeight: '900' }}>
              {busy ? 'Turning them on…' : 'Yes, remind me'}
            </Text>
          </FeedbackPressable>

          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Not now"
            disabled={busy}
            onPress={() => { void close(); }}
            style={{
              width: '100%',
              minHeight: 50,
              borderRadius: 16,
              borderWidth: 1.5,
              borderColor: colors.line,
              backgroundColor: colors.cardInner,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.45 : 1,
            }}
          >
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>Not now</Text>
          </FeedbackPressable>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}
