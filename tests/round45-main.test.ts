import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mealExportFingerprintForTypes } from '../shared/healthExport';
import { quantityBase } from '../shared/quantityUnits';
import type { Food, FoodLog } from '../shared/types';
import { weeklyShareStepsLine } from '../shared/weeklyAverage';

const source = (path: string) => readFileSync(path, 'utf8');
const count = (text: string, needle: string) => text.split(needle).length - 1;

const mealLog = (): FoodLog => ({
  id: 'meal1',
  name: 'Paneer',
  serving: '200 g',
  servingGrams: 200,
  source: 'manual',
  date: '2026-12-21',
  meal: 'lunch',
  createdAt: '2026-12-21T08:00:00.000Z',
  macros: { calories: 530, protein: 36, carbs: 7, fat: 40 },
});

describe('round45 main fixes', () => {
  it('health connect starts sync after setup and onboarding finish syncs once', () => {
    const card = source('client/NativeIntegrationsCard.tsx');
    expect(card).toContain(
      'if (nextHealth.enabled && n.profile.onboardingCompleted && isCurrent()) await n.syncHealth();',
    );
    const onboarding = source('app/onboarding.tsx');
    expect(onboarding).toContain("'syncHealth'");
    expect(onboarding).toContain('const ownerRef = useRef(owner);');
    expect(onboarding).toContain('if (healthSyncedForRef.current === syncOwner) return;');
    expect(onboarding).toContain('const status = await getHealthStatus(finishAccountId).catch(() => null);');
    expect(onboarding).toContain('if (status ? status.enabled : healthConnected) startHealthSyncOnce(finishOwner);');
    expect(onboarding).toContain('if (onboardingDone) startHealthSyncOnce(connectOwner);');
    expect(onboarding).toContain('if (ownerRef.current !== finishOwner) return;');
    expect(onboarding).toContain('if (ownerRef.current !== connectOwner) return;');
    expect(onboarding).toContain('if (ownerRef.current !== disconnectOwner) return;');
    expect(count(onboarding, 'startHealthSyncOnce(finishOwner)')).toBe(1);
    expect(count(onboarding, 'startHealthSyncOnce(connectOwner)')).toBe(1);
    expect(onboarding).not.toContain('await n.syncHealth()');
  });

  it('weekly share steps use a floor when measured days are partial', () => {
    const partial = weeklyShareStepsLine({
      averageSteps: 6000,
      weeklySteps: 18000,
      measuredDays: 3,
      totalDays: 7,
      providerName: 'Apple Health',
    });
    expect(partial).toBe(
      'Average steps 6,000 on measured days. Weekly steps at least 18,000 across 3 measured days.',
    );
    expect(partial).not.toMatch(/[-‐-―]/);
    expect(weeklyShareStepsLine({
      averageSteps: 5000,
      weeklySteps: 5000,
      measuredDays: 1,
      totalDays: 7,
      providerName: 'Health Connect',
    })).toContain('at least 5,000 across 1 measured day.');
    const full = weeklyShareStepsLine({
      averageSteps: 6000,
      weeklySteps: 42000,
      measuredDays: 7,
      totalDays: 7,
      providerName: 'Apple Health',
    });
    expect(full).toBe('Average steps 6,000. Weekly steps 42,000 across 7 measured days.');
    expect(full).not.toContain('at least');
    expect(weeklyShareStepsLine({
      averageSteps: null,
      weeklySteps: 0,
      measuredDays: 0,
      totalDays: 7,
      providerName: 'Apple Health',
    })).toBe('Steps unavailable without Apple Health');
    const report = source('client/screens/WeeklyReportScreen.tsx');
    expect(report).toContain(
      'weeklyShareStepsLine({ averageSteps, weeklySteps, measuredDays: knownSteps.length, totalDays: days.length, providerName: HEALTH_PROVIDER_NAME })',
    );
    expect(report).not.toContain('weekly steps ${weeklySteps}');
  });

  it('ios meal export caches authorized types and keeps fingerprint exact', () => {
    const healthKit = source('src/services/healthKit.ts');
    expect(healthKit).toContain('const AUTHORIZED_TYPES_CACHE_MS = 30 * 1000;');
    expect(healthKit).toContain('const cached = authorizedTypesCache.get(key);');
    expect(healthKit).toContain('authorizedTypesCache.set(key, { types: authorizedTypes, at: Date.now() });');
    expect(healthKit).toContain('authorizedTypesCache.clear();');
    expect(healthKit).toContain('authorizedTypesCache.delete(account);');
    const requestBody = healthKit.slice(
      healthKit.indexOf('export async function requestHealthAccess'),
      healthKit.indexOf('export async function setHealthEnabled'),
    );
    expect(requestBody).toContain('invalidateHealthCaches(accountId);');
    const setEnabledBody = healthKit.slice(
      healthKit.indexOf('export async function setHealthEnabled'),
      healthKit.indexOf('function dateRange'),
    );
    expect(setEnabledBody).toContain('if (enabled) return requestHealthAccess(accountId);');
    expect(setEnabledBody).toContain('invalidateHealthCaches(accountId);');
    expect(healthKit).toContain('mealExportFingerprintForTypes(log, authorizedTypes)');
    expect(healthKit).toContain(
      'const allowed = entries.filter(entry => sharingAuthorized(module, entry.type));',
    );
    const log = mealLog();
    const partial = mealExportFingerprintForTypes(log, ['HKQuantityTypeIdentifierDietaryEnergyConsumed']);
    const full = mealExportFingerprintForTypes(log, [
      'HKQuantityTypeIdentifierDietaryEnergyConsumed',
      'HKQuantityTypeIdentifierDietaryFiber',
    ]);
    const fullReordered = mealExportFingerprintForTypes(log, [
      'HKQuantityTypeIdentifierDietaryFiber',
      'HKQuantityTypeIdentifierDietaryEnergyConsumed',
    ]);
    expect(partial).not.toBe(full);
    expect(full).toBe(fullReordered);
  });

  it('log screen quantity base memo follows food identity', () => {
    const logScreen = source('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('const baseQuantity = useMemo(');
    expect(logScreen).toContain('() => food ? quantityBase(food)');
    expect(logScreen).toContain('[food],');
    expect(logScreen).not.toContain('const baseQuantity = food ? quantityBase(food)');
    const food: Food = {
      id: 'cookies',
      name: 'Cookies',
      serving: '2 cookies (15 g each)',
      source: 'manual',
      macros: { calories: 140, protein: 2, carbs: 20, fat: 6 },
    };
    expect(quantityBase(food)).toMatchObject({ grams: 30, pieces: 2 });
  });
});
