import React, { useEffect } from 'react';
import type NativeLottiePlayer from './LottiePlayer';
export type { LottieDiagnostic } from './LottiePlayer';

// The native player intentionally uses the supplied fallback when its
// native view cannot load. On web, Metro still resolves a guarded require
// of lottie-react-native's optional web peer, which prevents the entire
// app from bundling. Choose this lightweight fallback at resolution time.
export function hasLottieNativeView(): boolean {
  return false;
}

export default React.memo(function LottiePlayer({
  fallback = null,
  onDiagnostic,
}: React.ComponentProps<typeof NativeLottiePlayer>) {
  useEffect(() => {
    onDiagnostic?.({
      nativeView: false,
      loaded: false,
      failed: false,
      reducedMotion: typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
      lowPower: false,
      appState: 'active',
      playing: false,
      playCalls: 0,
      finishCalls: 0,
      cancelledFinishes: 0,
    });
  }, [onDiagnostic]);
  return <>{fallback}</>;
});
