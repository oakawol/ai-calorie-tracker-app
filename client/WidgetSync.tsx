import { useEffect } from 'react';
import { AppState } from 'react-native';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { localDate } from '../shared/dates';
import { useNutritionPick } from '../src/store';
import { useAppTheme } from '../src/theme/ThemeContext';
import { syncWidgetSnapshot } from '../src/services/widgetSync';
import { microSummary } from './MicronutrientsCard';

export default function WidgetSync() {
  const n = useNutritionPick(['goals', 'logs', 'profile', 'ready', 'todayDate']);
  const { mode } = useAppTheme();

  useEffect(() => {
    if (!n.ready) return;
    const sync = () => {
      const date = n.todayDate;
      const entries = n.logs.filter(log => log.date === date);
      const fiberEaten = microSummary(entries).fiberG;
      const snapshot = buildWidgetSnapshot({
        logs: entries.map(entry => ({ ...entry, fiber: undefined })),
        goals: n.goals,
        profile: n.profile,
        theme: mode,
        date,
      });
      snapshot.fiberEaten = Math.round(fiberEaten * 10) / 10;
      snapshot.fiberOver = snapshot.fiberEaten > snapshot.fiberGoal;
      snapshot.fiberValue = Math.round(Math.abs(snapshot.fiberGoal - snapshot.fiberEaten) * 10) / 10;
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
  }, [mode, n.goals, n.logs, n.profile, n.ready, n.todayDate]);

  return null;
}
