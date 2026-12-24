import React, { useCallback, useState } from 'react';
import { AppState, InteractionManager, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMotionAppState } from './motionEnvironment';
import { createTabRevealQueue } from '../shared/tabRevealQueue';

/**
 * Keep first paint focused on real above-fold content. Below-fold sections
 * wait for interactions, then share a one-section-per-frame reveal queue.
 * A starvation fallback guarantees focused content appears even if a native
 * interaction handle never releases. Hidden/background tabs never start
 * new deferred mounts; returning resumes the queue. Once shown, keep the
 * section mounted and remember a warmed cache key across remounts.
 */
const shownKeys = new Set<string>();
const enqueueReveal = createTabRevealQueue(
  callback => requestAnimationFrame(callback),
  handle => cancelAnimationFrame(handle),
);

function PendingDeferred({ minHeight, timeoutMs, onReveal }: {
  minHeight: number;
  timeoutMs: number;
  onReveal: () => void;
}) {
  const appState = useMotionAppState();
  useFocusEffect(useCallback(() => {
    if (appState === 'background' || appState === 'inactive') return;
    let cancelled = false;
    let queued = false;
    let cancelQueued: (() => void) | undefined;
    const reveal = () => {
      if (cancelled || queued) return;
      queued = true;
      cancelQueued = enqueueReveal(() => {
        if (cancelled || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
        onReveal();
      });
    };
    const task = InteractionManager.runAfterInteractions(reveal);
    const fallback = setTimeout(reveal, timeoutMs);
    return () => {
      cancelled = true;
      clearTimeout(fallback);
      task.cancel();
      cancelQueued?.();
    };
  }, [appState, onReveal, timeoutMs]));

  return <View pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" style={{ minHeight, width: '100%' }} />;
}
export default function Deferred({
  children, minHeight = 320, timeoutMs = 900, cacheKey,
}: {
  children: React.ReactNode;
  minHeight?: number;
  timeoutMs?: number;
  cacheKey?: string;
}) {
  const [shown, setShown] = useState(() => (cacheKey ? shownKeys.has(cacheKey) : false));
  const onReveal = useCallback(() => {
    if (cacheKey) shownKeys.add(cacheKey);
    setShown(true);
  }, [cacheKey]);
  // The finished section has no focus/app-state subscription.
  if (shown) return <>{children}</>;
  return <PendingDeferred minHeight={minHeight} timeoutMs={timeoutMs} onReveal={onReveal} />;
}
