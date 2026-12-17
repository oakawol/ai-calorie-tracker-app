import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, UIManager, type LayoutChangeEvent } from 'react-native';

export type LottieMotion = 'none' | 'bob' | 'drift' | 'sway' | 'pulse' | 'march' | 'burn' | 'spinPulse';

// Strong wrapper motion so small icons clearly read as animated at a glance.
// Amplitude scales with icon size. Native driver keeps it off the JS thread.
const MOTION: Record<Exclude<LottieMotion, 'none'>, { duration: number; x: number; y: number; scale: number; rotate: number }> = {
  bob: { duration: 950, x: 0, y: 0.13, scale: 1.1, rotate: 5 },
  drift: { duration: 1250, x: 0.16, y: 0.05, scale: 1.06, rotate: 2 },
  sway: { duration: 1150, x: 0.1, y: 0.06, scale: 1.08, rotate: 8 },
  pulse: { duration: 900, x: 0, y: 0.04, scale: 1.18, rotate: 3 },
  march: { duration: 800, x: 0.06, y: 0.14, scale: 1.12, rotate: 7 },
  burn: { duration: 700, x: 0.04, y: 0.1, scale: 1.16, rotate: 9 },
  spinPulse: { duration: 1400, x: 0, y: 0.05, scale: 1.15, rotate: 16 },
};

export type LottieDiagnostic = {
  nativeView: boolean;
  loaded: boolean;
  failed: boolean;
  reducedMotion: boolean;
  lowPower: boolean;
  appState: string;
  playing: boolean;
  playCalls: number;
  finishCalls: number;
  cancelledFinishes: number;
};

type LottieHandle = { play: () => void; pause: () => void; reset: () => void };
type LottieComponent = React.ComponentType<{
  ref?: React.Ref<LottieHandle>;
  source: unknown;
  autoPlay?: boolean;
  loop?: boolean;
  progress?: number;
  speed?: number;
  renderMode?: 'AUTOMATIC' | 'HARDWARE' | 'SOFTWARE';
  resizeMode?: 'contain';
  onLayout?: (event: LayoutChangeEvent) => void;
  onAnimationLoaded?: () => void;
  onAnimationFailure?: (error: string) => void;
  onAnimationFinish?: (isCancelled: boolean) => void;
  style?: { width: number; height: number };
}>;

let cachedLottie: LottieComponent | null = null;

export function hasLottieNativeView(): boolean {
  try {
    const manager = UIManager as typeof UIManager & {
      hasViewManagerConfig?: (name: string) => boolean;
    };
    if (typeof manager.hasViewManagerConfig === 'function') {
      return manager.hasViewManagerConfig('LottieAnimationView');
    }
    return typeof UIManager.getViewManagerConfig === 'function'
      && Boolean(UIManager.getViewManagerConfig('LottieAnimationView'));
  } catch {
    return false;
  }
}

function loadLottie(): LottieComponent | null {
  if (cachedLottie) return cachedLottie;
  try {
    if (!hasLottieNativeView()) return null;
    const mod = require('lottie-react-native') as { default?: LottieComponent };
    cachedLottie = mod.default ?? null;
  } catch {
    return null;
  }
  return cachedLottie;
}

/**
 * One shared environment subscription for every Lottie player.
 * Reduced motion, app state and low power used to subscribe per icon.
 * A screen with many animations now pays for one listener set only.
 */
type LottieEnvironment = { reducedMotion: boolean; appState: string; lowPower: boolean };
let environment: LottieEnvironment = {
  reducedMotion: false,
  appState: AppState.currentState ?? 'unknown',
  lowPower: false,
};
const environmentListeners = new Set<() => void>();
let environmentStarted = false;
function updateEnvironment(patch: Partial<LottieEnvironment>): void {
  const next = { ...environment, ...patch };
  if (
    next.reducedMotion === environment.reducedMotion &&
    next.appState === environment.appState &&
    next.lowPower === environment.lowPower
  ) return;
  environment = next;
  environmentListeners.forEach(listener => listener());
}
function startEnvironment(): void {
  if (environmentStarted) return;
  environmentStarted = true;
  void AccessibilityInfo.isReduceMotionEnabled()
    .then(value => updateEnvironment({ reducedMotion: value }))
    .catch(() => undefined);
  AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
    updateEnvironment({ reducedMotion: value });
  });
  AppState.addEventListener('change', value => updateEnvironment({ appState: value }));
  try {
    if (!requireOptionalNativeModule('ExpoBattery')) return;
    const Battery = require('expo-battery') as {
      getPowerStateAsync: () => Promise<{ lowPowerMode: boolean }>;
      addPowerStateListener: (listener: (state: { lowPowerMode: boolean }) => void) => { remove: () => void };
    };
    void Battery.getPowerStateAsync()
      .then(state => updateEnvironment({ lowPower: Boolean(state.lowPowerMode) }))
      .catch(() => undefined);
    Battery.addPowerStateListener(state => {
      updateEnvironment({ lowPower: Boolean(state.lowPowerMode) });
    });
  } catch {
    // Low power is diagnostic only. Playback never depends on it.
  }
}
function subscribeEnvironment(listener: () => void): () => void {
  startEnvironment();
  environmentListeners.add(listener);
  return () => { environmentListeners.delete(listener); };
}
function environmentSnapshot(): LottieEnvironment {
  return environment;
}
function useLottieEnvironment(): LottieEnvironment {
  return useSyncExternalStore(subscribeEnvironment, environmentSnapshot, environmentSnapshot);
}

export default React.memo(function LottiePlayer({
  source,
  sourceKey,
  width,
  height,
  active = true,
  loop = true,
  speed = 1,
  stillProgress = 0.18,
  motion = 'none',
  forcePlay = false,
  progressValue,
  fallback = null,
  onFinish,
  onDiagnostic,
}: {
  source: unknown;
  sourceKey: string;
  width: number;
  height: number;
  active?: boolean;
  loop?: boolean;
  speed?: number;
  stillProgress?: number;
  motion?: LottieMotion;
  forcePlay?: boolean;
  progressValue?: number;
  fallback?: React.ReactNode;
  onFinish?: () => void;
  onDiagnostic?: (diagnostic: LottieDiagnostic) => void;
}) {
  const [nativeRetry, setNativeRetry] = useState(0);
  const LottieView = loadLottie();
  const ref = useRef<LottieHandle | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finishedRef = useRef(false);
  const restartCountRef = useRef(0);
  const playCallsRef = useRef(0);
  const finishCallsRef = useRef(0);
  const cancelledFinishesRef = useRef(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { reducedMotion, appState, lowPower } = useLottieEnvironment();
  const appActive = appState === 'active' || appState === 'unknown';
  const playing = progressValue === undefined && (forcePlay || (active && appActive && !reducedMotion));
  const style = useMemo(() => ({ width, height }), [width, height]);
  const motionValue = useRef(new Animated.Value(0)).current;
  const motionSpec = motion === 'none' ? null : MOTION[motion];

  useEffect(() => {
    if (!playing || !motionSpec) {
      motionValue.stopAnimation();
      motionValue.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(motionValue, {
        toValue: 1, duration: motionSpec.duration / 2,
        easing: Easing.inOut(Easing.quad), useNativeDriver: true,
      }),
      Animated.timing(motionValue, {
        toValue: 0, duration: motionSpec.duration / 2,
        easing: Easing.inOut(Easing.quad), useNativeDriver: true,
      }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [playing, motionSpec, motionValue]);

  const motionStyle = useMemo(() => {
    if (!motionSpec) return style;
    const size = Math.max(width, height);
    return {
      ...style,
      transform: [
        { translateX: motionValue.interpolate({ inputRange: [0, 1], outputRange: [-motionSpec.x * size, motionSpec.x * size] }) },
        { translateY: motionValue.interpolate({ inputRange: [0, 1], outputRange: [motionSpec.y * size, -motionSpec.y * size] }) },
        { scale: motionValue.interpolate({ inputRange: [0, 1], outputRange: [1, motionSpec.scale] }) },
        { rotate: motionValue.interpolate({ inputRange: [0, 1], outputRange: [`${-motionSpec.rotate}deg`, `${motionSpec.rotate}deg`] }) },
      ],
    };
  }, [motionSpec, motionValue, style, width, height]);

  const report = useCallback(() => {
    onDiagnostic?.({
      nativeView: Boolean(LottieView),
      loaded,
      failed,
      reducedMotion,
      lowPower,
      appState,
      playing,
      playCalls: playCallsRef.current,
      finishCalls: finishCallsRef.current,
      cancelledFinishes: cancelledFinishesRef.current,
    });
  }, [LottieView, loaded, failed, reducedMotion, lowPower, appState, playing, onDiagnostic]);

  useEffect(() => { report(); }, [report, nativeRetry]);

  useEffect(() => {
    if (LottieView || nativeRetry >= 4) return undefined;
    const timer = setTimeout(() => setNativeRetry(value => value + 1), 250 * (nativeRetry + 1));
    return () => clearTimeout(timer);
  }, [LottieView, nativeRetry]);

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  const playNow = useCallback((resetFirst = false) => {
    if (!playing || finishedRef.current) return;
    if (resetFirst) ref.current?.reset();
    playCallsRef.current += 1;
    ref.current?.play();
    report();
  }, [playing, report]);

  const schedulePlay = useCallback(() => {
    clearTimers();
    if (!playing) return;
    // One immediate play plus one gentle retry. The old triple play with a
    // reset made small icons jump and cost native calls on every layout.
    timers.current.push(setTimeout(() => playNow(false), 0));
    timers.current.push(setTimeout(() => playNow(false), 180));
  }, [clearTimers, playNow, playing]);

  useEffect(() => {
    finishedRef.current = false;
    restartCountRef.current = 0;
    setFailed(false);
    setLoaded(false);
  }, [sourceKey]);

  useEffect(() => {
    if (!LottieView || failed || progressValue !== undefined) return undefined;
    if (playing) schedulePlay();
    else {
      clearTimers();
      ref.current?.pause();
    }
    return clearTimers;
  }, [LottieView, failed, playing, progressValue, sourceKey, schedulePlay, clearTimers]);

  if (!LottieView || failed) return <>{fallback}</>;
  return (
    <Animated.View style={motionStyle} pointerEvents="none">
      <LottieView
        key={sourceKey}
        ref={ref}
        source={source}
        autoPlay={playing}
        loop={loop}
        progress={progressValue ?? (playing ? 0 : stillProgress)}
        speed={speed}
        renderMode="AUTOMATIC"
        onLayout={event => {
          const { width: layoutWidth, height: layoutHeight } = event.nativeEvent.layout;
          if (layoutWidth > 0 && layoutHeight > 0) schedulePlay();
        }}
        onAnimationLoaded={() => {
          setLoaded(true);
          schedulePlay();
        }}
        onAnimationFailure={() => setFailed(true)}
        onAnimationFinish={isCancelled => {
          finishCallsRef.current += 1;
          if (isCancelled) cancelledFinishesRef.current += 1;
          report();
          if (isCancelled && playing && restartCountRef.current < 4) {
            restartCountRef.current += 1;
            timers.current.push(setTimeout(() => playNow(true), 60));
            return;
          }
          if (!loop && !isCancelled) {
            finishedRef.current = true;
            onFinish?.();
          }
        }}
        resizeMode="contain"
        style={style}
      />
    </Animated.View>
  );
});
