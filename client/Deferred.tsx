import React, { useEffect, useState } from 'react';
import { InteractionManager, View } from 'react-native';

/**
 * Below-fold deferral for tab screens.
 *
 * The first frame of a tab switch should only pay for what is on screen:
 * greeting, calorie card, search box, top stats. Heavy sections under the
 * fold (meal lists, charts, photos, badges, food library) mount one beat
 * later, after the current interaction settles and one animation frame has
 * painted the above-fold content. A timeout fallback guarantees the section
 * can never stay stuck hidden if an interaction handle is never released.
 *
 * Once shown it stays shown for the life of this mount, so switching away
 * and back to an already visited tab never replays the deferral. With a
 * cacheKey it also stays instant across remounts (for example leaving the
 * Nutrition add flow and coming back), because the expensive first mount
 * already happened once this session.
 *
 * The placeholder keeps an approximate height so the scroll position and
 * total scroll height do not jump when the real section lands.
 */
const shownKeys = new Set<string>();

export default function Deferred({
  children,
  minHeight = 320,
  timeoutMs = 900,
  delayMs = 0,
  cacheKey,
}: {
  children: React.ReactNode;
  /** Approximate height of the deferred section, held by the placeholder. */
  minHeight?: number;
  /** Hard fallback: reveal by this long even if interactions never settle. */
  timeoutMs?: number;
  /** Extra stagger after interactions, to spread several heavy sections. */
  delayMs?: number;
  /** Once revealed under this key, later remounts render instantly. */
  cacheKey?: string;
}) {
  const [shown, setShown] = useState(() => (cacheKey ? shownKeys.has(cacheKey) : false));

  useEffect(() => {
    if (shown) return undefined;
    let cancelled = false;
    let frame = 0;
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    const reveal = () => {
      if (cancelled) return;
      if (cacheKey) shownKeys.add(cacheKey);
      setShown(true);
    };
    const task = InteractionManager.runAfterInteractions(() => {
      frame = requestAnimationFrame(() => {
        if (delayMs > 0) delayTimer = setTimeout(reveal, delayMs);
        else reveal();
      });
    });
    const fallback = setTimeout(reveal, timeoutMs);
    return () => {
      cancelled = true;
      clearTimeout(fallback);
      if (delayTimer) clearTimeout(delayTimer);
      cancelAnimationFrame(frame);
      task.cancel();
    };
  }, [cacheKey, delayMs, shown, timeoutMs]);

  if (shown) return <>{children}</>;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ minHeight, width: '100%' }}
    />
  );
}
