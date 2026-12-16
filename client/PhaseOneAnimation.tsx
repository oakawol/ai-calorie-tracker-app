import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, UIManager, View } from 'react-native';

export type PhaseOneAnimationKind =
  | 'goalCelebration'
  | 'mealCheck'
  | 'footprints'
  | 'waterDrop'
  | 'streakFlame'
  | 'aiThinking'
  | 'scanner';

const SOURCES: Record<PhaseOneAnimationKind, unknown> = {
  goalCelebration: require('../assets/animations/goal-celebration.json'),
  mealCheck: require('../assets/animations/meal-check.json'),
  footprints: require('../assets/animations/footprints.json'),
  waterDrop: require('../assets/animations/water-drop.json'),
  streakFlame: require('../assets/animations/streak-flame.json'),
  aiThinking: require('../assets/animations/ai-thinking.json'),
  scanner: require('../assets/animations/scanner.json'),
};

const STILL_PROGRESS: Record<PhaseOneAnimationKind, number> = {
  goalCelebration: 0.82,
  mealCheck: 0.9,
  footprints: 0.72,
  waterDrop: 0.5,
  streakFlame: 0.5,
  aiThinking: 0.42,
  scanner: 0.45,
};

type LottieHandle = { play: () => void; pause: () => void; reset: () => void };
type LottieComponent = React.ComponentType<{
  ref?: React.Ref<LottieHandle>;
  source: unknown;
  autoPlay?: boolean;
  loop?: boolean;
  progress?: number;
  speed?: number;
  resizeMode?: 'contain';
  onAnimationLoaded?: () => void;
  onAnimationFailure?: () => void;
  onAnimationFinish?: (isCancelled: boolean) => void;
  style?: { width: number; height: number };
}>;

let cachedLottie: LottieComponent | null | undefined;

function hasLottieNativeView(): boolean {
  const manager = UIManager as typeof UIManager & {
    hasViewManagerConfig?: (name: string) => boolean;
  };
  if (typeof manager.hasViewManagerConfig === 'function') {
    return manager.hasViewManagerConfig('LottieAnimationView');
  }
  return typeof UIManager.getViewManagerConfig === 'function'
    && Boolean(UIManager.getViewManagerConfig('LottieAnimationView'));
}

function loadLottie(): LottieComponent | null {
  if (cachedLottie !== undefined) return cachedLottie;
  try {
    if (!hasLottieNativeView()) {
      cachedLottie = null;
      return cachedLottie;
    }
    const mod = require('lottie-react-native') as { default?: LottieComponent };
    cachedLottie = mod.default ?? null;
  } catch {
    cachedLottie = null;
  }
  return cachedLottie;
}

function useLowPowerMode(): boolean {
  const [lowPower, setLowPower] = useState(false);
  useEffect(() => {
    let alive = true;
    let subscription: { remove: () => void } | undefined;
    try {
      if (!requireOptionalNativeModule('ExpoBattery')) return undefined;
      const Battery = require('expo-battery') as {
        getPowerStateAsync: () => Promise<{ lowPowerMode: boolean }>;
        addPowerStateListener: (listener: (state: { lowPowerMode: boolean }) => void) => { remove: () => void };
      };
      void Battery.getPowerStateAsync()
        .then(state => { if (alive) setLowPower(Boolean(state.lowPowerMode)); })
        .catch(() => undefined);
      subscription = Battery.addPowerStateListener(state => {
        if (alive) setLowPower(Boolean(state.lowPowerMode));
      });
    } catch {
      return undefined;
    }
    return () => {
      alive = false;
      subscription?.remove();
    };
  }, []);
  return lowPower;
}

export default React.memo(function PhaseOneAnimation({
  kind,
  size = 40,
  width,
  height,
  active = true,
  loop = true,
  speed = 1,
  fallback = null,
  onFinish,
}: {
  kind: PhaseOneAnimationKind;
  size?: number;
  width?: number;
  height?: number;
  active?: boolean;
  loop?: boolean;
  speed?: number;
  fallback?: React.ReactNode;
  onFinish?: () => void;
}) {
  const LottieView = loadLottie();
  const ref = useRef<LottieHandle | null>(null);
  const finishedRef = useRef(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const lowPower = useLowPowerMode();
  const playing = active && appActive && !reducedMotion && !lowPower;
  const viewWidth = width ?? size;
  const viewHeight = height ?? size;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(value => { if (alive) setReducedMotion(value); })
      .catch(() => undefined);
    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    const appSub = AppState.addEventListener('change', state => setAppActive(state === 'active'));
    return () => {
      alive = false;
      motionSub.remove();
      appSub.remove();
    };
  }, []);

  useEffect(() => {
    finishedRef.current = false;
    setFailed(false);
  }, [kind]);

  useEffect(() => {
    if (!LottieView || failed) return;
    if (playing && !finishedRef.current) ref.current?.play();
    else ref.current?.pause();
  }, [LottieView, failed, playing, kind]);

  if (!LottieView || failed) return <>{fallback}</>;
  return (
    <View style={{ width: viewWidth, height: viewHeight }} pointerEvents="none">
      <LottieView
        ref={ref}
        source={SOURCES[kind]}
        autoPlay={playing}
        loop={loop}
        progress={playing ? undefined : STILL_PROGRESS[kind]}
        speed={speed}
        onAnimationLoaded={() => {
          if (playing && !finishedRef.current) ref.current?.play();
          else ref.current?.pause();
        }}
        onAnimationFailure={() => setFailed(true)}
        onAnimationFinish={isCancelled => {
          if (!loop && !isCancelled) {
            finishedRef.current = true;
            onFinish?.();
          }
        }}
        resizeMode="contain"
        style={{ width: viewWidth, height: viewHeight }}
      />
    </View>
  );
});
