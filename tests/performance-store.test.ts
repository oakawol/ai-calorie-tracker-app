import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickNutritionFields } from '../src/lib/nutritionPick';

const store = readFileSync('src/store.tsx', 'utf8');
const tabLayout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(full) ? [full] : [];
  });
}

describe('split store contexts', () => {
  it('provides data session meal status and actions separately', () => {
    for (const name of ['DataContext', 'SessionContext', 'MealStatusContext', 'ActionsContext']) {
      expect(store).toContain(name);
    }
    for (const hook of ['useNutritionData', 'useNutritionSession', 'useNutritionMealStatus', 'useNutritionActions']) {
      expect(store).toContain(`export function ${hook}`);
    }
  });

  it('keeps action identity stable while calling the latest implementation', () => {
    expect(store).toContain('actionsRef.current = Object.fromEntries');
    expect(store).toContain('const stableActions = useMemo<NutritionActions>');
  });

  it('keeps the tab shell on picked fields only', () => {
    expect(tabLayout).toContain('useNutritionPick([');
    expect(tabLayout).not.toContain('useNutrition()');
    expect(tabLayout).not.toContain('useNutritionData()');
    expect(tabLayout).not.toContain('mealAddStatus');
  });
});

describe('nutrition selector picks', () => {
  const profile = { displayName: 'Avi' };
  const logs = [{ id: '1' }];
  const base = { profile, logs, streak: { current: 3 } };

  it('keeps identity when an unpicked diary slice changes', () => {
    const first = pickNutritionFields(base, ['profile', 'streak'] as const, null);
    const afterDiaryChange = { ...base, logs: [...logs, { id: '2' }] };
    expect(pickNutritionFields(afterDiaryChange, ['profile', 'streak'] as const, first)).toBe(first);
  });

  it('returns a fresh object when a picked field changes', () => {
    const first = pickNutritionFields(base, ['logs'] as const, null);
    const nextLogs = [...logs];
    const second = pickNutritionFields({ ...base, logs: nextLogs }, ['logs'] as const, first);
    expect(second).not.toBe(first);
    expect(second.logs).toBe(nextLogs);
  });

  it('publishes through an external store with layout effect notify', () => {
    expect(store).toContain('useSyncExternalStore(subscribe, getSnapshot, getSnapshot)');
    expect(store).toContain('useLayoutEffect(() => {');
    expect(store).toContain('store.listeners');
  });

  it('leaves no whole store subscribers outside the store itself', () => {
    const offenders = ['app', 'client', 'src']
      .flatMap(sourceFiles)
      .filter(file => file.replace(/\\/g, '/') !== 'src/store.tsx')
      .filter(file => /useNutrition\(\)|useNutritionData\(\)|useNutritionSession\(\)|useNutritionActions\(\)/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('keeps pull refresh on the stable action only', () => {
    const hook = readFileSync('client/usePullRefresh.ts', 'utf8');
    expect(hook).toContain("useNutritionPick(['refreshData'])");
  });
});
