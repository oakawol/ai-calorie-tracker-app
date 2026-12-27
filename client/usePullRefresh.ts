import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNutritionPick } from '../src/store';

export function usePullRefresh(extra?: () => Promise<unknown>) {
  const { refreshData, user } = useNutritionPick(['refreshData', 'user']);
  const scope = useMemo(() => ({ busy: false }), [user?.id]);
  const current = useRef<typeof scope | null>(scope);
  const [pending, setPending] = useState<typeof scope | null>(null);
  useEffect(() => {
    current.current = scope;
    return () => { current.current = null; };
  }, [scope]);
  const onRefresh = useCallback(() => {
    if (current.current !== scope || scope.busy) return;
    scope.busy = true;
    setPending(scope);
    // Capture synchronous throws as rejections as well, so neither operation
    // can strand the spinner or prevent the other one from being attempted.
    const run = async (fn?: () => Promise<unknown>) => fn?.();
    void Promise.allSettled([run(refreshData), run(extra)]).finally(() => {
      scope.busy = false;
      if (current.current === scope) setPending(null);
    });
  }, [extra, refreshData, scope]);
  return { refreshing: pending === scope, onRefresh };
}
