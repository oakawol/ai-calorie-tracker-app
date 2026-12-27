import { useStableAnimatedValue } from '../client/useStableAnimatedValue';
// Side effect first: defines and registers the closed app delivered
// receipt task synchronously for headless Android notification wakes.
import '../src/services/chatDeliveredTask';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Animated, AppState, Easing, Platform, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { enableFreeze } from 'react-native-screens';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NutritionProvider, useNutritionPick } from '../src/store';
import { enqueueIdleWork, scheduleAfterUiIdle } from '../src/utils/uiIdle';
import { useForegroundMotionAllowed } from '../client/motionEnvironment';
import { StartupWarmContext } from '../client/StartupWarmContext';
import { ThemeProvider, useAppTheme } from '../src/theme/ThemeContext';
import ThemeLogo from '../client/ThemeLogo';
import { getSplashAppIconSlug } from '../src/services/appIcon';
import type { AppIconSlug } from '../src/data/appIcons';
// Chat notifications stay a static import: the tap and deep link
// listeners must exist on the first frame of a cold start. Every other
// bridge below loads through a dynamic import after Home paints, so its
// module graph is not even evaluated during startup.
import ChatNotificationBridge from '../client/ChatNotificationBridge';
import { AiProcessingProvider } from '../client/AiProcessing';
import { hapticAppOpenStrong, hapticWheelTick } from '../src/utils/haptics';
import { APP_OPEN_HAPTIC_SUPPRESS_KEY, isAppOpenHapticSuppressed, shouldFireWarmOpenHaptic } from '../shared/appOpenHaptic';
import { getInstalledAppVersion } from '../src/services/appVersion';
import './global.css';
// Side effect only: defines the Android background step task and the
// iOS HealthKit observer subscription at module load, including
// headless/background starts where no screen mounts.
import '../src/services/backgroundSteps';

enableFreeze(false);

const SPLASH_MAX_WAIT_MS = 5500;
const SPLASH_FADE_MS = 180;
const STARS = [
  { left: '8%', top: '12%', size: 4 },
  { left: '18%', top: '24%', size: 3 },
  { left: '82%', top: '14%', size: 4 },
  { left: '70%', top: '28%', size: 3 },
  { left: '30%', top: '10%', size: 3 },
  { left: '58%', top: '8%', size: 4 },
  { left: '90%', top: '34%', size: 3 },
  { left: '12%', top: '40%', size: 3 },
] as const;
const FIREFLIES = [
  { left: '16%', top: '62%' },
  { left: '78%', top: '58%' },
  { left: '66%', top: '72%' },
  { left: '26%', top: '76%' },
  { left: '88%', top: '78%' },
] as const;

function SplashOverlay({ ready, onDismiss }: { ready: boolean; onDismiss: () => void }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const appVersion = getInstalledAppVersion();
  const [fading, setFading] = useState(false);
  const [iconSlug, setIconSlug] = useState<AppIconSlug>('winter');
  const fade = useStableAnimatedValue(1);
  const stars = useStableAnimatedValue(1);
  const logo = useStableAnimatedValue(1);
  const title = useStableAnimatedValue(1);
  const subtitle = useStableAnimatedValue(1);
  const drift = useStableAnimatedValue(0);
  const animations = useRef<Animated.CompositeAnimation[]>([]);
  const fadeAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const fadeFallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadingRef = useRef(false);
  const fadeTurn = useRef(0);
  const dismissed = useRef(false);
  const allowMotion = useForegroundMotionAllowed();
  const motionRef = useRef(allowMotion);
  motionRef.current = allowMotion;
  const introStarted = useRef(false);

  const finish = useCallback(() => {
    if (dismissed.current) return;
    dismissed.current = true;
    if (fadeFallback.current) clearTimeout(fadeFallback.current);
    fadeFallback.current = null;
    fadeAnimation.current?.stop();
    fadeAnimation.current = null;
    onDismiss();
  }, [onDismiss]);
  const stopIntro = useCallback(() => {
    animations.current.forEach(animation => animation.stop());
    animations.current = [];
    stars.stopAnimation(); logo.stopAnimation(); title.stopAnimation(); subtitle.stopAnimation(); drift.stopAnimation();
  }, [drift, logo, stars, subtitle, title]);
  const dismiss = useCallback(() => {
    if (fadingRef.current || dismissed.current) return;
    fadingRef.current = true;
    const turn = ++fadeTurn.current;
    const finishCurrent = () => { if (fadeTurn.current === turn) finish(); };
    setFading(true);
    stopIntro();
    if (!motionRef.current) { finish(); return; }
    fadeFallback.current = setTimeout(finishCurrent, SPLASH_FADE_MS + 250);
    fadeAnimation.current = Animated.timing(fade, { toValue: 0, duration: SPLASH_FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    fadeAnimation.current.start(({ finished }) => { if (finished) finishCurrent(); });
  }, [fade, finish, stopIntro]);

  useEffect(() => {
    let cancelled = false;
    // Safety cap only: the existing diary loading screen can take over
    // if storage/network recovery takes longer than the branded splash.
    const safety = setTimeout(dismiss, SPLASH_MAX_WAIT_MS);
    // Reading a custom icon must never delay honoring Reduce Motion.
    void getSplashAppIconSlug().then(slug => {
      if (!cancelled && !fadingRef.current) setIconSlug(slug);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      // Disarm a late native completion. A development StrictMode remount
      // can now start a fresh fade rather than leaving the overlay stuck.
      fadeTurn.current += 1;
      fadingRef.current = false;
      introStarted.current = false;
      clearTimeout(safety);
      if (fadeFallback.current) clearTimeout(fadeFallback.current);
      fadeFallback.current = null;
      stopIntro();
      fadeAnimation.current?.stop();
      fadeAnimation.current = null;
    };
  }, [dismiss, stopIntro]);
  useEffect(() => {
    if (!allowMotion) {
      if (fadingRef.current) finish();
      else { logo.setValue(1); drift.setValue(0); }
      return;
    }
    if (ready || fadingRef.current || introStarted.current) return;
    introStarted.current = true;
    logo.setValue(0.72);
    const intro = Animated.spring(logo, { toValue: 1, damping: 11, stiffness: 150, mass: 0.82, useNativeDriver: true, isInteraction: false });
    const driftLoop = Animated.loop(Animated.sequence([
      Animated.timing(drift, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(drift, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]));
    animations.current.push(intro, driftLoop);
    intro.start();
    driftLoop.start();
    return stopIntro;
  }, [allowMotion, drift, finish, logo, ready, stopIntro]);
  useEffect(() => { if (ready) dismiss(); }, [ready, dismiss]);

  const logoScale = logo.interpolate({ inputRange: [0, 0.72, 1], outputRange: [0.78, 1.045, 1] });
  const logoLift = logo.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });
  const logoRotate = logo.interpolate({ inputRange: [0, 1], outputRange: ['-5deg', '0deg'] });
  const titleLift = title.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const subtitleLift = subtitle.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const fireflyLift = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });
  const starOpacity = stars.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] });

  return (
    <Animated.View
      pointerEvents={fading ? 'none' : 'auto'}
      accessibilityLabel="Oakawol Calorie Tracker"
      style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 999, elevation: 999, backgroundColor: colors.bg, opacity: fade, overflow: 'hidden' }}
    >
      {STARS.map((star, index) => (
        <Animated.View
          key={index}
          pointerEvents="none"
          style={{
            position: 'absolute', left: star.left, top: star.top, width: star.size, height: star.size, borderRadius: 2,
            backgroundColor: colors.yellow, opacity: starOpacity, transform: [{ rotate: '45deg' }],
          }}
        />
      ))}
      {FIREFLIES.map((firefly, index) => (
        <Animated.View
          key={index}
          pointerEvents="none"
          style={{
            position: 'absolute', left: firefly.left, top: firefly.top, width: 5, height: 5, borderRadius: 999,
            backgroundColor: colors.green, opacity: starOpacity,
            transform: [{ translateY: fireflyLift }],
          }}
        />
      ))}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 16 }}>
        <Animated.View style={{ opacity: logo, transform: [{ translateY: logoLift }, { scale: logoScale }, { rotate: logoRotate }] }}>
          <ThemeLogo size={116} iconSlug={iconSlug} />
        </Animated.View>
        <Animated.Text
          style={{
            color: colors.text, fontSize: 38, lineHeight: 44, fontWeight: '900', letterSpacing: -0.8, textAlign: 'center',
            opacity: title, transform: [{ translateY: titleLift }],
          }}
        >
          Oakawol
        </Animated.Text>
        <Animated.Text
          style={{
            color: colors.coral, fontSize: 19, lineHeight: 25, fontWeight: '800', letterSpacing: 3, textAlign: 'center', textTransform: 'uppercase',
            opacity: subtitle, transform: [{ translateY: subtitleLift }],
          }}
        >
          Calorie Tracker
        </Animated.Text>
      </View>
      <Text
        accessibilityLabel={appVersion.versionLabel}
        maxFontSizeMultiplier={1.15}
        style={{
          position: 'absolute',
          left: 24,
          right: 24,
          bottom: Math.max(18, insets.bottom + 10),
          color: colors.muted,
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '600',
          textAlign: 'center',
          includeFontPadding: true,
        }}
      >
        {appVersion.versionLabel}
      </Text>
    </Animated.View>
  );
}

function AppOpenHapticBridge() {
  const previousState = useRef<string | null>(AppState.currentState);
  const hasBeenActive = useRef(AppState.currentState === 'active');

  // Cold open is independent of splash lifetime: a fast local restore
  // must still consume the OTA suppression marker exactly once.
  useEffect(() => {
    let alive = true;
    let coldPending = false;
    let warmAlreadyPlayed = false;
    let subscription: ReturnType<typeof AppState.addEventListener> | undefined;
    const fireColdIfActive = (state: string | null) => {
      if (!alive || !coldPending || warmAlreadyPlayed || state !== 'active') return;
      coldPending = false;
      if (Platform.OS === 'android') void hapticAppOpenStrong();
      else {
        subscription?.remove();
        subscription = undefined;
        void hapticWheelTick();
      }
    };
    if (Platform.OS === 'android') subscription = AppState.addEventListener('change', nextState => {
      if (shouldFireWarmOpenHaptic(previousState.current, nextState, hasBeenActive.current)) {
        warmAlreadyPlayed = true;
        coldPending = false;
        void hapticAppOpenStrong();
      } else {
        fireColdIfActive(nextState);
      }
      if (nextState === 'active') hasBeenActive.current = true;
      previousState.current = nextState;
    });
    void AsyncStorage.getItem(APP_OPEN_HAPTIC_SUPPRESS_KEY).catch(() => null).then(suppressOpenHaptic => {
      if (!alive) return;
      if (suppressOpenHaptic) void AsyncStorage.removeItem(APP_OPEN_HAPTIC_SUPPRESS_KEY).catch(() => undefined);
      coldPending = !isAppOpenHapticSuppressed(suppressOpenHaptic);
      // iOS has no warm-open pulse. Only listen if the one pending cold-open
      // pulse is waiting for foreground, then detach immediately after it fires.
      if (coldPending && Platform.OS !== 'android' && AppState.currentState !== 'active') {
        subscription = AppState.addEventListener('change', fireColdIfActive);
      }
      // Storage can resolve after backgrounding or after a real warm-open pulse.
      fireColdIfActive(AppState.currentState);
    });
    return () => { alive = false; subscription?.remove(); };
  }, []);

  return null;
}

type BridgeComponent = React.ComponentType<Record<string, never>>;

/** Keep nonessential bridge module evaluation outside the first paint. */
function lazyBridge(load: () => Promise<{ default: BridgeComponent }>, name: string): BridgeComponent {
  let cached: BridgeComponent | null = null;
  return function LazyBridge() {
    const [Loaded, setLoaded] = useState<BridgeComponent | null>(() => cached);
    useEffect(() => {
      if (cached) return undefined;
      let alive = true;
      const cancel = enqueueIdleWork(async () => {
        try {
          const module = await load();
          cached = module.default;
          if (alive) setLoaded(() => module.default);
        } catch {
          // No payloads, tokens or exception details in production logs.
          if (__DEV__) console.warn(`Optional startup feature unavailable: ${name}`);
        }
      });
      return () => { alive = false; cancel(); };
    }, []);
    return Loaded ? <Loaded /> : null;
  };
}

const ReminderPrompt = lazyBridge(() => import('../client/ReminderPrompt'), 'reminders');
const VideoUploadBridge = lazyBridge(() => import('../client/VideoUploadBridge'), 'video uploads');
const WidgetSync = lazyBridge(() => import('../client/WidgetSync'), 'widget');
const UpdatePill = lazyBridge(() => import('../client/UpdatePill'), 'updates');
const GlobalCompanion = lazyBridge(
  () => import('../src/components/GlobalCompanion').then(module => ({ default: module.GlobalCompanion as BridgeComponent })),
  'companion',
);

function RootNavigator() {
  const { isDark, colors } = useAppTheme();
  const { ready } = useNutritionPick(['ready']);
  const [splashDone, setSplashDone] = useState(false);
  const [bridgesReady, setBridgesReady] = useState(false);
  const onSplashDismiss = useCallback(() => setSplashDone(true), []);
  useEffect(() => {
    if (!splashDone || !ready || bridgesReady) return;
    return scheduleAfterUiIdle(() => setBridgesReady(true));
  }, [bridgesReady, ready, splashDone]);
  useEffect(() => {
    if (!bridgesReady) return;
    // Warm after the first paint and real hydration, without a fixed delay.
    return enqueueIdleWork(async () => {
      await import('../src/services/indianFoods')
        .then(module => module.preloadIndianFoods())
        .catch(() => undefined);
    });
  }, [bridgesReady]);
  return (
    <AiProcessingProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <StartupWarmContext.Provider value={bridgesReady}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
      </StartupWarmContext.Provider>
      <ChatNotificationBridge />
      {bridgesReady && <VideoUploadBridge />}
      {bridgesReady && <ReminderPrompt />}
      {bridgesReady && <WidgetSync />}
      {bridgesReady && <UpdatePill />}
      {bridgesReady && <GlobalCompanion />}
      <AppOpenHapticBridge />
      {!splashDone && <SplashOverlay ready={ready} onDismiss={onSplashDismiss} />}
    </AiProcessingProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <NutritionProvider>
            <RootNavigator />
          </NutritionProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
