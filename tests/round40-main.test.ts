import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { appUpdateCardState } from '../shared/appVersion';
import { sameGeneratedFoodIdentity } from '../shared/foodHistory';
import {
  boundedStepMilestoneSeen,
  crossedStepMilestones,
  highestFreshStepMilestone,
  MAX_STEP_MILESTONE_STEPS,
} from '../shared/stepMilestones';
import type { Food } from '../shared/types';
import { isOffWheelStep, wheelValueIndex, wheelValues } from '../shared/wheel';

const read = (path: string) => readFileSync(path, 'utf8');

const food = (overrides: Partial<Food> = {}): Food => ({
  id: 'food one',
  name: 'Masala Munch',
  brand: 'Kurkure',
  serving: '1 pack',
  source: 'ai_scan',
  barcode: '890 1234 5678',
  quantity: '56.2 g',
  servingGrams: 56.2,
  macros: { calories: 292, protein: 3.8, carbs: 33.3, fat: 16 },
  fiber: 2,
  nutritionPer100g: { calories: 519, protein: 6.7, carbs: 59.3, fat: 28.5, fiber: 3.6 },
  ...overrides,
});

describe('round40 main', () => {
  it('onboarding wheel keeps a saved decimal as the centred value', () => {
    const values = wheelValues(30, 400, 1, 70.4);
    expect(values[wheelValueIndex(values, 70.4)]).toBe(70.4);
    expect(values.slice(wheelValueIndex(values, 70.4) - 1, wheelValueIndex(values, 70.4) + 2))
      .toEqual([70, 70.4, 71]);
    expect(isOffWheelStep(70.4, 30, 400)).toBe(true);
    expect(isOffWheelStep(70, 30, 400)).toBe(false);
    expect(wheelValues(30, 400, 1, 70)).not.toContain(70.4);

    const picker = read('src/components/WheelPicker.tsx');
    expect(picker).toContain('preservedValue');
    expect(picker).toContain('wheelValueIndex(values, value)');
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).toContain('key={`${owner}:target`}');
    expect(onboarding).toContain('key={`${owner}:weight`}');
    expect(onboarding).toContain('key={`${owner}:height`}');
  });

  it('generated image identity needs brand barcode and nutrition to match', () => {
    expect(sameGeneratedFoodIdentity(food(), food({ id: 'saved one', barcode: '89012345678' }))).toBe(true);
    expect(sameGeneratedFoodIdentity(food(), food({ brand: 'Other' }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({ barcode: '89012345679' }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({ barcode: undefined }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({
      macros: { calories: 293, protein: 3.8, carbs: 33.3, fat: 16 },
    }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({ fiber: undefined }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({
      nutritionPer100g: { calories: 520, protein: 6.7, carbs: 59.3, fat: 28.5, fiber: 3.6 },
    }))).toBe(false);
    expect(sameGeneratedFoodIdentity(food(), food({ servingGrams: 28.1 }))).toBe(false);

    const store = read('src/store.tsx');
    expect(store).toContain('!sameGeneratedFoodIdentity(food, target)');
    expect(store).toContain('!sameGeneratedFoodIdentity(entry, target)');
    expect(store).not.toContain('food.name !== target.name || food.serving !== target.serving');
  });

  it('native integrations busy state belongs to one owner', () => {
    const card = read('client/NativeIntegrationsCard.tsx');
    expect(card).toContain('busyRef = useRef<{ owner: string | undefined; token: number } | null>(null)');
    expect(card).toContain('if (busyRef.current?.owner === owner) return;');
    expect(card).toContain('accountRef.current === owner && busyRef.current?.token === token');
    expect(card).toContain('if (busyRef.current?.owner !== account) busyRef.current = null;');
    expect(card).toContain('if (busyRef.current?.token === token) busyRef.current = null;');
    expect(card).not.toContain('busyRef.current = true');
    expect(card).not.toContain('busyRef.current = false');
  });

  it('app updates card syncs pending available downloading and checking', () => {
    const native = {
      isChecking: false,
      isDownloading: false,
      isUpdateAvailable: false,
      isUpdatePending: false,
    };
    expect(appUpdateCardState('idle', { ...native, isChecking: true })).toBe('checking');
    expect(appUpdateCardState('idle', { ...native, isUpdateAvailable: true })).toBe('available');
    expect(appUpdateCardState('available', { ...native, isDownloading: true, isUpdateAvailable: true }))
      .toBe('downloading');
    expect(appUpdateCardState('downloading', { ...native, isUpdatePending: true })).toBe('ready');
    expect(appUpdateCardState('ready', native)).toBe('idle');
    expect(appUpdateCardState('available', native)).toBe('idle');
    expect(appUpdateCardState('checking', native)).toBe('checking');
    expect(appUpdateCardState('upToDate', native)).toBe('upToDate');
    expect(appUpdateCardState('applying', { ...native, isUpdatePending: true })).toBe('applying');

    const card = read('client/AppUpdateCard.tsx');
    expect(card).toContain('const state = appUpdateCardState(localState, updates);');
    expect(card).toContain('downloadPercent(updates.downloadProgress)');
  });

  it('body fat slider keeps the exact saved value until a step is chosen', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain(
      'useState<number | null>(n.profile.bodyFatPct === undefined ? null : n.profile.bodyFatPct)',
    );
    expect(settings).not.toContain('Math.round(n.profile.bodyFatPct)');
    expect(settings).not.toContain('Math.round(prev.bodyFat)');
    expect(settings).not.toContain('Math.round(source.bodyFat)');
    expect(settings).toContain('Math.floor(gridIndex + 0.000001) + 1');
    expect(settings).toContain('Math.ceil(gridIndex - 0.000001) - 1');
  });

  it('huge steps milestone work and storage stay capped', () => {
    const crossed = crossedStepMilestones(Number.MAX_SAFE_INTEGER, 8000);
    expect(crossed).toHaveLength(129);
    expect(crossed.at(-1)).toBe(`steps-${MAX_STEP_MILESTONE_STEPS}`);
    expect(highestFreshStepMilestone(Number.MAX_SAFE_INTEGER, 8000, [])).toBe('steps-250000');
    expect(boundedStepMilestoneSeen([
      'pct-100',
      'steps-2000',
      'steps-250000',
      'steps-252000',
      'steps-999999999',
      'steps-2001',
      'junk',
      42,
      null,
    ])).toEqual(['pct-100', 'steps-2000', 'steps-250000']);
    expect(boundedStepMilestoneSeen(crossed)).toHaveLength(129);

    const notifications = read('src/services/chatNotifications.ts');
    expect(notifications).toContain('boundedStepMilestoneSeen(Array.isArray(storedSeen) ? storedSeen : [])');
    expect(notifications).toContain('JSON.stringify(boundedStepMilestoneSeen(seen))');
  });

  it('progress steps load is guarded by owner and request', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain(
      'const isCurrent = () => request === stepsRequest.current && userRef.current === owner\n      && stepsVisibleRef.current && localDate() === date;',
    );
    expect(progress.match(/if \(!isCurrent\(\)\) return;/g)).toHaveLength(3);
    expect(progress).toContain('stepsRequest.current += 1;');
    // A request guard alone cannot protect state already stored before
    // the account/date transition; render must gate the old snapshot.
    expect(progress).toContain('visibleStepsSnapshot(stepsSnapshot, n.user?.id, localDate())');
    expect(progress).toContain('const steps = visibleSteps?.steps ?? null;');
    expect(progress).toContain('const stepsNote = visibleSteps?.note ??');

  });
});
