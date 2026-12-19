import { useCallback, useState } from 'react';
import { useNutritionPick } from '../src/store';

export function usePullRefresh(extra?: () => Promise<unknown>) {
  const nutrition = useNutritionPick(['refreshData']);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.allSettled([nutrition.refreshData(), extra?.()]).finally(() => setRefreshing(false));
  }, [extra, nutrition]);
  return { refreshing, onRefresh };
}
