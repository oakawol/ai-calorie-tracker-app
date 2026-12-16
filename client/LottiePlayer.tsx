import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, UIManager, View, type LayoutChangeEvent } from 'react-native';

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

export default React.memo(function LottiePlayer({
  source,
  sourceKey,
  width,
  height,
  active = true,
  loop = true,
  speed = 1,
  stillProgress = 0.18,
  forcePlay = false,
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
  forcePlay?: boolean;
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
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState ?? 'unknown');
  const lowPower = useLowPowerMode();
  const appActive = appState === 'active' || appState === 'unknown';
  const playing = forcePlay || (active && appActive && !reducedMotion);
  const style = useMemo(() => ({ width, height }), [width, height]);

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

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(value => { if (alive) setReducedMotion(value); })
      .catch(() => undefined);
    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    const appSub = AppState.addEventListener('change', setAppState);
    return () => {
      alive = false;
      motionSub.remove();
      appSub.remove();
    };
  }, []);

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
    [0, 80, 300].forEach((delay, index) => {
      timers.current.push(setTimeout(() => playNow(index === 2), delay));
    });
  }, [clearTimers, playNow, playing]);

  useEffect(() => {
    finishedRef.current = false;
    restartCountRef.current = 0;
    setFailed(false);
    setLoaded(false);
  }, [sourceKey]);

  useEffect(() => {
    if (!LottieView || failed) return undefined;
    if (playing) schedulePlay();
    else {
      clearTimers();
      ref.current?.pause();
    }
    return clearTimers;
  }, [LottieView, failed, playing, sourceKey, schedulePlay, clearTimers]);

  if (!LottieView || failed) return <>{fallback}</>;
  return (
    <View style={style} pointerEvents="none">
      <LottieView
        key={`${sourceKey}:${playing ? 'playing' : 'still'}`}
        ref={ref}
        source={source}
        autoPlay={playing}
        loop={loop}
        progress={playing ? 0 : stillProgress}
        speed={speed}
        renderMode="SOFTWARE"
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
    </View>
  );
});
