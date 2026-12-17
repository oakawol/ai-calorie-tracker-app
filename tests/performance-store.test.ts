import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const store = readFileSync('src/store.tsx', 'utf8');
const tabLayout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');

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

  it('keeps the tab shell off the meal status slice', () => {
    expect(tabLayout).toContain('useNutritionData()');
    expect(tabLayout).not.toContain('useNutrition()');
    expect(tabLayout).not.toContain('useNutritionMealStatus');
  });
});
