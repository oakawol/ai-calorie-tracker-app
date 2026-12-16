import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { hasRiveNativeBuild } from '../src/services/appVersion';

export type RiveDiagnostic = {
  nativePlayer: boolean;
  loaded: boolean;
  failed: boolean;
  reducedMotion: boolean;
  appState: string;
};

type RiveModule = {
  RiveView: React.ComponentType<Record<string, unknown>>;
  useRiveFile: (input: number) => {
    riveFile: unknown;
    isLoading: boolean;
    error: Error | null;
  };
  Fit: { Contain: unknown };
};

let cachedRive: RiveModule | null | undefined;

export function loadRiveModule(): RiveModule | null {
  if (cachedRive !== undefined) return cachedRive;
  // The Rive package creates native Nitro objects while its JS module loads.
  // Older native builds must never require it because that can abort the app
  // before a JS try catch can run. Fail closed before the require.
  if (!hasRiveNativeBuild()) {
    cachedRive = null;
    return cachedRive;
  }
  try {
    const mod = require('@rive-app/react-native') as RiveModule;
    cachedRive = mod && typeof mod.RiveView === 'function' && typeof mod.useRiveFile === 'function' ? mod : null;
  } catch {
    cachedRive = null;
  }
  return cachedRive;
}

export function hasRiveNativePlayer(): boolean {
  return loadRiveModule() !== null;
}

function RiveInner({
  rive,
  source,
  width,
  height,
  paused,
  artboardName,
  stateMachineName,
  triggerName,
  triggerSignal,
  onDiagnostic,
  fallback,
}: {
  rive: RiveModule;
  source: number;
  width: number;
  height: number;
  paused: boolean;
  artboardName?: string;
  stateMachineName?: string;
  triggerName?: string;
  triggerSignal?: number;
  onDiagnostic?: (diagnostic: Omit<RiveDiagnostic, 'nativePlayer' | 'reducedMotion' | 'appState'>) => void;
  fallback: React.ReactNode;
}) {
  const { riveFile, isLoading, error } = rive.useRiveFile(source);
  const viewRef = useRef<{ triggerInput?: (name: string) => void } | null>(null);
  const [triggerFailed, setTriggerFailed] = useState(false);

  useEffect(() => {
    if (!riveFile || !triggerName || triggerFailed) return undefined;
    const timer = setTimeout(() => {
      try {
        viewRef.current?.triggerInput?.(triggerName);
      } catch {
        setTriggerFailed(true);
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [riveFile, triggerName, triggerSignal, triggerFailed]);
  const loaded = Boolean(riveFile);
  const failed = Boolean(error);

  useEffect(() => {
    onDiagnostic?.({ loaded, failed });
  }, [loaded, failed, onDiagnostic]);

  if (failed || triggerFailed) return <>{fallback}</>;
  if (!riveFile || isLoading) return <>{fallback}</>;
  const RiveView = rive.RiveView;
  return (
    <RiveView
      hybridRef={{ f: (ref: { triggerInput?: (name: string) => void } | null) => { viewRef.current = ref; } }}
      autoPlay={!paused}
      paused={paused}
      fit={rive.Fit.Contain}
      file={riveFile}
      artboardName={artboardName}
      stateMachineName={stateMachineName}
      onError={() => onDiagnostic?.({ loaded: false, failed: true })}
      style={{ width, height }}
    />
  );
}

export default React.memo(function RivePlayer({
  source,
  width,
  height,
  active = true,
  artboardName,
  stateMachineName,
  triggerName,
  triggerSignal,
  fallback = null,
  onDiagnostic,
}: {
  source: number;
  width: number;
  height: number;
  active?: boolean;
  artboardName?: string;
  stateMachineName?: string;
  triggerName?: string;
  triggerSignal?: number;
  fallback?: React.ReactNode;
  onDiagnostic?: (diagnostic: RiveDiagnostic) => void;
}) {
  const rive = loadRiveModule();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState ?? 'unknown');
  const [inner, setInner] = useState<{ loaded: boolean; failed: boolean }>({ loaded: false, failed: false });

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

  useEffect(() => {
    onDiagnostic?.({
      nativePlayer: Boolean(rive),
      loaded: inner.loaded,
      failed: inner.failed,
      reducedMotion,
      appState,
    });
  }, [rive, inner, reducedMotion, appState, onDiagnostic]);

  if (!rive) return <>{fallback}</>;
  const paused = !active || reducedMotion || (appState !== 'active' && appState !== 'unknown');
  return (
    <RiveInner
      rive={rive}
      source={source}
      width={width}
      height={height}
      paused={paused}
      artboardName={artboardName}
      stateMachineName={stateMachineName}
      triggerName={triggerName}
      triggerSignal={triggerSignal}
      onDiagnostic={setInner}
      fallback={fallback}
    />
  );
});
