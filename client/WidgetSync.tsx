import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { diaryDateFor } from '../shared/appSettingsLogic';
import { useNutritionPick } from '../src/store';
import { useAppTheme } from '../src/theme/ThemeContext';
import { clearWidgetSnapshot, hasNativeWidget, syncWidgetSnapshot } from '../src/services/widgetSync';
import { microSummary, useFoodCatalogueReady } from './MicronutrientsCard';

export default function WidgetSync() {
  const n = useNutritionPick(['baseGoals', 'goals', 'logs', 'profile', 'ready', 'todayDate', 'appSettings', 'user']);
  const { mode } = useAppTheme();
  const currentOwner = n.user?.id;
  const [mealScope, setMealScope] = useState<{ owner?: string; date: string } | null>(null);
  // Decide from the existing post-paint diary scan, never by scanning the
  // history on the render path. Yesterday's meals don't need today's fibre catalogue.
  const catalogueReady = useFoodCatalogueReady(n.ready && Boolean(n.profile.onboardingCompleted)
    && n.logs.length > 0 && mealScope?.date === n.todayDate && mealScope?.owner === currentOwner);
  const ownerRef = useRef(currentOwner);
  const readyRef = useRef(n.ready);
  ownerRef.current = currentOwner;
  readyRef.current = n.ready;
  const onboardingRef = useRef(n.profile.onboardingCompleted);
  onboardingRef.current = n.profile.onboardingCompleted;
  const entriesRef = useRef<{ logs: typeof n.logs; date: string; owner: typeof currentOwner; entries: typeof n.logs } | null>(null);

  // A failed native clear must not leave the previous user's nutrition in
  // the launcher indefinitely. Retry on foreground, never by polling;
  // stop listening after success or if this owner/onboarding state changes.
  useEffect(() => {
    if (!n.ready || n.profile.onboardingCompleted) return;
    entriesRef.current = null;
    if (clearWidgetSnapshot() || !hasNativeWidget()) return;
    let alive = true;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active' || !alive || !readyRef.current || onboardingRef.current || ownerRef.current !== currentOwner) return;
      if (clearWidgetSnapshot()) { alive = false; sub.remove(); }
    });
    return () => { if (alive) { alive = false; sub.remove(); } };
  }, [currentOwner, n.profile.onboardingCompleted, n.ready]);

  // catalogueReady is a real dependency: microSummary reads the lazily
  // loaded catalogue for fiber, so the widget must resync once it lands.
  useEffect(() => {
    if (!n.ready || !n.profile.onboardingCompleted) return;
    // Build once per committed diary/theme/day/catalogue snapshot. On
    // resume retry the same immutable payload; native write dedupe still
    // decides if it needs recovery after a failed write or clear.
    const date = n.todayDate;
    const prior = entriesRef.current;
    const entries = prior?.logs === n.logs && prior.date === date && prior.owner === currentOwner
      ? prior.entries
      : n.logs.filter(log => log.date === date);
    if (!prior || prior.date !== date || prior.owner !== currentOwner || Boolean(prior.entries.length) !== Boolean(entries.length)) {
      setMealScope(entries.length ? { date, owner: currentOwner } : null);
    }
    entriesRef.current = { logs: n.logs, date, owner: currentOwner, entries };
    const summary = microSummary(entries);
    const snapshot = buildWidgetSnapshot({
      // The summary supplies fiber; reuse the immutable foods instead of cloning every field.
      logs: entries,
      goals: n.goals,
      baseGoals: n.baseGoals,
      profile: n.profile,
      theme: mode,
      date,
      fiberEaten: summary.fiberG,
      fiberKnown: entries.length === 0 || (summary.rows.find(row => row.key === 'fiber_g')?.coveragePct ?? 0) >= 100,
      dayCutoffHour: n.appSettings.dayCutoffHour,
    });
    let alive = true;
    const sync = () => {
      // The store rolls its local diary date on foreground. Avoid writing
      // an old day before that React update commits, or after a new owner
      // rendered but before this effect's old listener was removed.
      if (!alive || !readyRef.current || !onboardingRef.current || ownerRef.current !== currentOwner || diaryDateFor(new Date(), n.appSettings.dayCutoffHour) !== date) return;
      syncWidgetSnapshot(snapshot);
    };
    // Diary changes and foreground returns cover every real update.
    // A minute timer only rewrote the same snapshot all day.
    sync();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') sync();
    });
    return () => {
      alive = false;
      listener.remove();
    };
  }, [catalogueReady, currentOwner, mode, n.appSettings.dayCutoffHour, n.baseGoals, n.goals, n.logs, n.profile, n.ready, n.todayDate]);

  return null;
}
