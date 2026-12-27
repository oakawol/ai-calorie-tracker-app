import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { diaryDateFor } from '../shared/appSettingsLogic';
import { useNutritionPick } from '../src/store';
import { useAppTheme } from '../src/theme/ThemeContext';
import { clearWidgetSnapshot, syncWidgetSnapshot } from '../src/services/widgetSync';
import { microSummary, useFoodCatalogueReady } from './MicronutrientsCard';

export default function WidgetSync() {
  const n = useNutritionPick(['baseGoals', 'goals', 'logs', 'profile', 'ready', 'todayDate', 'appSettings', 'user']);
  const { mode } = useAppTheme();
  const catalogueReady = useFoodCatalogueReady();
  const currentOwner = n.user?.id;
  const ownerRef = useRef(currentOwner);
  const readyRef = useRef(n.ready);
  ownerRef.current = currentOwner;
  readyRef.current = n.ready;

  // catalogueReady is a real dependency: microSummary reads the lazily
  // loaded catalogue for fiber, so the widget must resync once it lands.
  useEffect(() => {
    if (!n.ready) return;
    // Default goals must never reach the widget.
    // Before onboarding ends and after sign out the snapshot clears.
    if (!n.profile.onboardingCompleted) {
      clearWidgetSnapshot();
      return;
    }
    // Build once per committed diary/theme/day/catalogue snapshot. On
    // resume retry the same immutable payload; native write dedupe still
    // decides if it needs recovery after a failed write or clear.
    const date = n.todayDate;
    const entries = n.logs.filter(log => log.date === date);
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
    const sync = () => {
      // The store rolls its local diary date on foreground. Avoid writing
      // an old day before that React update commits, or after a new owner
      // rendered but before this effect's old listener was removed.
      if (!readyRef.current || ownerRef.current !== currentOwner || diaryDateFor(new Date(), n.appSettings.dayCutoffHour) !== date) return;
      syncWidgetSnapshot(snapshot);
    };
    // Diary changes and foreground returns cover every real update.
    // A minute timer only rewrote the same snapshot all day.
    sync();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') sync();
    });
    return () => {
      listener.remove();
    };
  }, [catalogueReady, currentOwner, mode, n.appSettings.dayCutoffHour, n.baseGoals, n.goals, n.logs, n.profile, n.ready, n.todayDate]);

  return null;
}
