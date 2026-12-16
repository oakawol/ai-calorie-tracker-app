import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, UIManager, View } from 'react-native';
import type { WeatherIconKind } from '../shared/weather';

const SOURCES: Record<WeatherIconKind, unknown> = {
  sun: require('../assets/weather/sun.json'),
  moon: require('../assets/weather/moon.json'),
  cloud: require('../assets/weather/cloud.json'),
  rain: require('../assets/weather/rain.json'),
  thunderstorm: require('../assets/weather/thunderstorm.json'),
  snow: require('../assets/weather/snow.json'),
  fog: require('../assets/weather/fog.json'),
  haze: require('../assets/weather/haze.json'),
};

type LottieHandle = { play: () => void; pause: () => void };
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

export function hasAnimatedWeatherPlayer(): boolean {
  return loadLottie() !== null;
}

export default React.memo(function AnimatedWeatherIcon({
  kind,
  size = 22,
  active = true,
  fallback,
}: {
  kind: WeatherIconKind;
  size?: number;
  active?: boolean;
  fallback: React.ReactNode;
}) {
  const LottieView = loadLottie();
  const ref = useRef<LottieHandle | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const lowPower = useLowPowerMode();
  const playing = active && appActive && !reducedMotion && !lowPower;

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
    setFailed(false);
  }, [kind]);

  useEffect(() => {
    if (!LottieView || failed) return;
    if (playing) ref.current?.play();
    else ref.current?.pause();
  }, [LottieView, failed, playing, kind]);

  if (!LottieView || failed) return <>{fallback}</>;
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <LottieView
        ref={ref}
        source={SOURCES[kind]}
        autoPlay={playing}
        loop
        progress={playing ? undefined : 0.18}
        speed={1.5}
        onAnimationLoaded={() => {
          if (playing) ref.current?.play();
          else ref.current?.pause();
        }}
        onAnimationFailure={() => setFailed(true)}
        resizeMode="contain"
        style={{ width: size, height: size }}
      />
    </View>
  );
});
