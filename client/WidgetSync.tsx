import { useEffect } from 'react';
import { AppState } from 'react-native';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { localDate } from '../shared/dates';
import { useNutritionPick } from '../src/store';
import { useAppTheme } from '../src/theme/ThemeContext';
import { clearWidgetSnapshot, syncWidgetSnapshot } from '../src/services/widgetSync';
import { microSummary, useFoodCatalogueReady } from './MicronutrientsCard';

export default function WidgetSync() {
  const n = useNutritionPick(['baseGoals', 'goals', 'logs', 'profile', 'ready', 'todayDate', 'appSettings']);
  const { mode } = useAppTheme();
  const catalogueReady = useFoodCatalogueReady();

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
    const sync = () => {
      const date = n.todayDate;
      const entries = n.logs.filter(log => log.date === date);
      const summary = microSummary(entries);
      const snapshot = buildWidgetSnapshot({
        logs: entries.map(entry => ({ ...entry, fiber: undefined })),
        goals: n.goals,
        baseGoals: n.baseGoals,
        profile: n.profile,
        theme: mode,
        date,
        fiberEaten: summary.fiberG,
        fiberKnown: entries.length === 0 || (summary.rows.find(row => row.key === 'fiber_g')?.coveragePct ?? 0) >= 100,
        dayCutoffHour: n.appSettings.dayCutoffHour,
      });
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
  }, [catalogueReady, mode, n.appSettings.dayCutoffHour, n.baseGoals, n.goals, n.logs, n.profile, n.ready, n.todayDate]);

  return null;
}
