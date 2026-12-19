// Side effect first: defines and registers the closed app delivered
// receipt task synchronously for headless Android notification wakes.
import '../src/services/chatDeliveredTask';
import React, { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AccessibilityInfo, Animated, AppState, Easing, InteractionManager, Platform, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { enableFreeze } from 'react-native-screens';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NutritionProvider } from '../src/store';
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
import { hapticAppOpenStrong, hapticGoalCelebration, hapticWheelTick } from '../src/utils/haptics';
import { APP_OPEN_HAPTIC_SUPPRESS_KEY, isAppOpenHapticSuppressed, shouldFireWarmOpenHaptic } from '../shared/appOpenHaptic';
import { getInstalledAppVersion } from '../src/services/appVersion';
import './global.css';
// Side effect only: defines the Android background step task and the
// iOS HealthKit observer subscription at module load, including
// headless/background starts where no screen mounts.
import '../src/services/backgroundSteps';

enableFreeze(false);

const SPLASH_SEEN_KEY = '@oakawol/splash-seen/v1';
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

function SplashOverlay() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const appVersion = getInstalledAppVersion();
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const [iconSlug, setIconSlug] = useState<AppIconSlug>('default');
  const fade = useRef(new Animated.Value(1)).current;
  const stars = useRef(new Animated.Value(0)).current;
  const logo = useRef(new Animated.Value(0)).current;
  const title = useRef(new Animated.Value(0)).current;
  const subtitle = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const loops: Animated.CompositeAnimation[] = [];
    timers.push(setTimeout(() => { if (!cancelled) { setFading(true); setVisible(false); } }, 5500));

    const run = async () => {
      let firstLaunch = false;
      let openHapticSuppressed = false;
      try {
        const [seen, splashIcon, suppressOpenHaptic] = await Promise.all([
          AsyncStorage.getItem(SPLASH_SEEN_KEY),
          getSplashAppIconSlug().catch(() => 'default' as AppIconSlug),
          AsyncStorage.getItem(APP_OPEN_HAPTIC_SUPPRESS_KEY).catch(() => null),
        ]);
        firstLaunch = seen !== 'true';
        openHapticSuppressed = isAppOpenHapticSuppressed(suppressOpenHaptic);
        if (suppressOpenHaptic) void AsyncStorage.removeItem(APP_OPEN_HAPTIC_SUPPRESS_KEY).catch(() => undefined);
        if (!cancelled) setIconSlug(splashIcon);
      } catch {
        firstLaunch = false;
      }
      if (cancelled) return;
      const reducedMotion = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      const duration = reducedMotion ? 650 : firstLaunch ? 4000 : 1500;

      if (Platform.OS === 'android') {
        if (!openHapticSuppressed) void hapticAppOpenStrong();
      } else {
        void hapticWheelTick();
        timers.push(setTimeout(() => { void hapticGoalCelebration(); }, Math.max(0, duration - 500)));
      }

      if (reducedMotion) { stars.setValue(1); logo.setValue(1); title.setValue(1); subtitle.setValue(1); } else {
        Animated.timing(stars, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
        Animated.spring(logo, { toValue: 1, damping: 11, stiffness: 150, mass: 0.82, useNativeDriver: true }).start();
        Animated.timing(title, { toValue: 1, duration: 450, delay: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        Animated.timing(subtitle, { toValue: 1, duration: 450, delay: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      }

      const driftLoop = Animated.loop(Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      loops.push(driftLoop);
      if (!reducedMotion) driftLoop.start();

      timers.push(setTimeout(() => {
        if (!cancelled) setFading(true);
        Animated.timing(fade, { toValue: 0, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
          if (!cancelled) setVisible(false);
        });
      }, Math.max(0, duration - 320)));
      timers.push(setTimeout(() => {
        if (!cancelled) setVisible(false);
      }, duration + 700));
      timers.push(setTimeout(() => {
        void AsyncStorage.setItem(SPLASH_SEEN_KEY, 'true').catch(() => undefined);
      }, duration));
    };

    void run();
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      loops.forEach(loop => loop.stop());
    };
  }, [drift, fade, logo, stars, subtitle, title]);

  if (!visible) return null;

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

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = AppState.addEventListener('change', nextState => {
      if (shouldFireWarmOpenHaptic(previousState.current, nextState, hasBeenActive.current)) {
        void hapticAppOpenStrong();
      }
      if (nextState === 'active') hasBeenActive.current = true;
      previousState.current = nextState;
    });
    return () => subscription.remove();
  }, []);

  return null;
}

type BridgeComponent = React.ComponentType<Record<string, never>>;

/**
 * One nonessential bridge, loaded on demand.
 *
 * The wrapper only mounts once the startup gate opens, then waits its
 * stagger slot before the dynamic import, so five module graphs and
 * their first effects never land in the same frame as Home or each
 * other. A failed import renders nothing: a broken bridge must never
 * take Home down with it. The loaded component is cached at module
 * level, so a remount is instant and never re-evaluates the graph.
 */
function lazyBridge(load: () => Promise<{ default: BridgeComponent }>, delayMs: number): BridgeComponent {
  let cached: BridgeComponent | null = null;
  return function LazyBridge() {
    const [Loaded, setLoaded] = useState<BridgeComponent | null>(() => cached);
    useEffect(() => {
      if (cached) return undefined;
      let alive = true;
      const timer = setTimeout(() => {
        load()
          .then(module => {
            cached = module.default;
            if (alive) setLoaded(() => module.default);
          })
          .catch(() => undefined);
      }, delayMs);
      return () => { alive = false; clearTimeout(timer); };
    }, []);
    return Loaded ? <Loaded /> : null;
  };
}

const ReminderPrompt = lazyBridge(() => import('../client/ReminderPrompt'), 0);
const VideoUploadBridge = lazyBridge(() => import('../client/VideoUploadBridge'), 120);
const WidgetSync = lazyBridge(() => import('../client/WidgetSync'), 240);
const UpdatePill = lazyBridge(() => import('../client/UpdatePill'), 360);
const GlobalCompanion = lazyBridge(
  () => import('../src/components/GlobalCompanion').then(module => ({ default: module.GlobalCompanion as BridgeComponent })),
  480,
);

function RootNavigatorInner() {
  const { isDark, colors } = useAppTheme();
  // Startup budget: Home paints first and the splash finishes. Non Home
  // bridges (companion, reminders, video reconcile, widget sync, update
  // check) wait for interactions to settle and a minimum delay past the
  // returning user splash, whichever is later, with a hard fallback so
  // they always start. Chat notifications, auth and splash stay
  // immediate.
  const [bridgesReady, setBridgesReady] = useState(false);
  useEffect(() => {
    let done = false;
    let interactionsDone = false;
    let minDelayDone = false;
    const start = () => { if (!done) { done = true; setBridgesReady(true); } };
    const maybeStart = () => { if (interactionsDone && minDelayDone) start(); };
    const task = InteractionManager.runAfterInteractions(() => { interactionsDone = true; maybeStart(); });
    const minTimer = setTimeout(() => { minDelayDone = true; maybeStart(); }, 1600);
    const fallback = setTimeout(start, 4000);
    return () => { done = true; task.cancel(); clearTimeout(minTimer); clearTimeout(fallback); };
  }, []);
  return (
    <AiProcessingProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
      {bridgesReady && <GlobalCompanion />}
      {bridgesReady && <ReminderPrompt />}
      <ChatNotificationBridge />
      {bridgesReady && <VideoUploadBridge />}
      {bridgesReady && <WidgetSync />}
      {bridgesReady && <UpdatePill />}
      <AppOpenHapticBridge />
      <SplashOverlay />
    </AiProcessingProvider>
  );
}

function RootNavigator() {
  useEffect(() => {
    // The food catalogue is megabytes of JSON plus a merge pass. It is
    // only a warm up here: Nutrition and search load it on first focus,
    // and Home micronutrients fill in when it lands. Keep the parse
    // well past splash and first scroll, and keep the service module
    // itself out of the startup graph.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => {
        void import('../src/services/indianFoods')
          .then(module => module.preloadIndianFoods())
          .catch(() => undefined);
      }, 2600);
    });
    return () => { task.cancel(); if (timer) clearTimeout(timer); };
  }, []);
  return <RootNavigatorInner />;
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
