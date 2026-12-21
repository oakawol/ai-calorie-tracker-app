import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertLengthDraft } from '../shared/appSettingsLogic';
import { parseChatAction, scaleChatFood } from '../shared/chatActions';
import { appendCoachTranscriptEntry } from '../shared/coachVoice';
import { mealExportFingerprintForTypes } from '../shared/healthExport';
import { changedExtraExceedsParent } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog } from '../shared/types';
import { hasKnownWater, weeklyWaterIsFloor } from '../shared/water';
import { buildWidgetSnapshot, widgetSnapshotSyncKey } from '../shared/widgetData';

const source = (path: string) => readFileSync(path, 'utf8');

const mealLog = (patch: Partial<FoodLog> = {}): FoodLog => ({
  id: 'meal1',
  name: 'Paneer',
  serving: '200 g',
  servingGrams: 200,
  source: 'manual',
  date: '2026-12-21',
  meal: 'lunch',
  createdAt: '2026-12-21T08:00:00.000Z',
  macros: { calories: 530, protein: 36, carbs: 7, fat: 40 },
  ...patch,
});

describe('round44 main fixes', () => {
  it('untouched extras never block a macro edit and changed extras still block', () => {
    expect(changedExtraExceedsParent(false, 12, 5, 0.2)).toBe(false);
    expect(changedExtraExceedsParent(true, 12, 5, 0.2)).toBe(true);
    expect(changedExtraExceedsParent(true, 5.1, 5, 0.2)).toBe(false);
    expect(changedExtraExceedsParent(true, undefined, 5, 0.2)).toBe(false);
    const logScreen = source('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('changedExtraExceedsParent(saturatedChanged, saturatedValue, scaled.fat, 0.2)');
    expect(logScreen).toContain('changedExtraExceedsParent(transChanged, transValue, scaled.fat, 0.2)');
    expect(logScreen).toContain('changedExtraExceedsParent(addedChanged, addedValue, sugarValue ?? scaled.carbs, 0.5)');
    // Final save already drops untouched extras to unknown.
    expect(logScreen).toContain('baseExtras.transFat !== food.transFat || rawTransFat <= scaled.fat + 0.2');
    expect(logScreen).toContain('baseExtras.addedSugar !== food.addedSugar || rawAddedSugar <= (sugar ?? scaled.carbs) + 0.2');
  });

  it('widget waits for onboarding and clears through the native setter', () => {
    const widgetSync = source('client/WidgetSync.tsx');
    expect(widgetSync).toContain('if (!n.profile.onboardingCompleted)');
    expect(widgetSync).toContain('clearWidgetSnapshot();');
    expect(widgetSync).toContain('baseGoals: n.baseGoals');
    const service = source('src/services/widgetSync.ts');
    expect(service).toContain("loadNative()?.setSnapshot('')");
    const store = source('src/store.tsx');
    expect(store).toContain('clearWidgetSnapshot();');
  });

  it('widget snapshot carries the base goal and native reset uses it', () => {
    const snapshot = buildWidgetSnapshot({
      logs: [],
      goals: { ...DEFAULT_GOALS, calories: 2400 },
      baseGoals: { ...DEFAULT_GOALS, calories: 2000 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-21',
      now: new Date('2026-12-21T12:00:00'),
    });
    expect(snapshot.caloriesGoal).toBe(2400);
    expect(snapshot.baseCaloriesGoal).toBe(2000);
    const android = source('plugins/widget/android/OakawolWidgetProvider.kt');
    expect(android).toContain('json.optDouble("baseCaloriesGoal", caloriesGoal)');
    expect(android).toContain('value("caloriesLeft", baseCaloriesGoal)');
    const ios = source('plugins/widget/ios/OakawolWidget.swift');
    expect(ios).toContain('var baseCaloriesGoal: Double?');
    expect(ios).toContain('copy.caloriesGoal = copy.baseCaloriesGoal ?? copy.caloriesGoal');
  });

  it('coach add multiplies gram amount by the times count with a cap', () => {
    const action = parseChatAction('add 200g paneer x2');
    expect(action).toMatchObject({ kind: 'add_food', query: 'paneer', quantity: 1, grams: 400 });
    const food: Food = {
      id: 'paneer',
      name: 'Paneer',
      serving: '100 g',
      servingGrams: 100,
      source: 'manual',
      macros: { calories: 265, protein: 18, carbs: 3.5, fat: 20 },
    };
    if (action?.kind === 'add_food') {
      const scaled = scaleChatFood(food, action.quantity, action.grams);
      expect(scaled.servingGrams).toBe(400);
      expect(scaled.macros.calories).toBe(1060);
    }
    expect(parseChatAction('add 200g paneer x30')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('add 200g paneer')).toMatchObject({ kind: 'add_food', grams: 200, quantity: 1 });
  });

  it('steps goal takes the new target and asks when amounts are unclear', () => {
    expect(parseChatAction('change my steps goal from 8000 to 10000'))
      .toMatchObject({ kind: 'set_steps_goal', stepsGoal: 10000 });
    expect(parseChatAction('change steps goal from 8k to 10k'))
      .toMatchObject({ kind: 'set_steps_goal', stepsGoal: 10000 });
    expect(parseChatAction('set my steps goal to 10000'))
      .toMatchObject({ kind: 'set_steps_goal', stepsGoal: 10000 });
    expect(parseChatAction('set steps goal 8000 10000'))
      .toMatchObject({ kind: 'invalid_action' });
  });

  it('apple health fingerprint changes when authorized types grow', () => {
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
    const healthKit = source('src/services/healthKit.ts');
    expect(healthKit).toContain('mealExportFingerprintForTypes(log, authorizedTypes)');
    const card = source('client/NativeIntegrationsCard.tsx');
    expect(card).toContain('if (nextHealth.enabled && !nextHealth.partial && isCurrent()) await n.syncHealth();');
  });

  it('known zero water stays known and floor behavior stays', () => {
    const dates = ['2026-12-21'];
    expect(hasKnownWater([{ date: '2026-12-21', amountMl: 0 }], [], dates)).toBe(true);
    expect(hasKnownWater([], [{ date: '2026-12-21', waterMl: 0 }], dates)).toBe(true);
    expect(hasKnownWater([], [{ date: '2026-12-21' }], dates)).toBe(false);
    expect(hasKnownWater([], [], dates)).toBe(false);
    expect(weeklyWaterIsFloor({
      dates,
      today: '2026-12-21',
      waterLogs: [{ date: '2026-12-21', amountMl: 0 }],
      entriesByDate: new Map([['2026-12-21', [{ waterMl: 0 }]]]),
    })).toBe(false);
    expect(weeklyWaterIsFloor({
      dates,
      today: '2026-12-21',
      waterLogs: [{ date: '2026-12-21', amountMl: 0 }],
      entriesByDate: new Map([['2026-12-21', [{}]]]),
    })).toBe(true);
  });

  it('coach transcript dedupes consecutive repeats only', () => {
    let entries: string[] = [];
    entries = appendCoachTranscriptEntry(entries, 'Coach', 'Great work.');
    entries = appendCoachTranscriptEntry(entries, 'Coach', 'Great work.');
    expect(entries).toEqual(['Coach: Great work.']);
    entries = appendCoachTranscriptEntry(entries, 'You', 'Thanks.');
    entries = appendCoachTranscriptEntry(entries, 'Coach', 'Great work.');
    expect(entries).toEqual(['Coach: Great work.', 'You: Thanks.', 'Coach: Great work.']);
  });

  it('body length drafts convert on unit switch', () => {
    expect(convertLengthDraft('80', 'metric', 'imperial')).toBe('31.5');
    expect(convertLengthDraft('31.5', 'imperial', 'metric')).toBe('80');
    expect(convertLengthDraft('', 'metric', 'imperial')).toBe('');
    expect(convertLengthDraft('abc', 'metric', 'imperial')).toBe('abc');
    expect(convertLengthDraft('80', 'metric', 'metric')).toBe('80');
    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('setWaist(value => convertLengthDraft(value, fromUnit, unitSystem));');
    expect(progress).not.toContain('setBodyFat(value => convertLengthDraft');
  });

  it('weekly report pull refresh reloads weekly steps fresh', () => {
    const report = source('client/screens/WeeklyReportScreen.tsx');
    expect(report).toContain('readHealthSummary(date, owner, fresh ? { fresh: true } : undefined)');
    expect(report).toContain('usePullRefresh(useCallback(() => loadWeeklySteps(true), [loadWeeklySteps]))');
  });

  it('widget dedupe key ignores the updated stamp', () => {
    const base = buildWidgetSnapshot({
      logs: [],
      goals: DEFAULT_GOALS,
      profile: DEFAULT_PROFILE,
      date: '2026-12-21',
      now: new Date('2026-12-21T12:00:00'),
    });
    const later = { ...base, updatedAt: '2026-12-21T13:00:00.000Z' };
    expect(widgetSnapshotSyncKey(base)).toBe(widgetSnapshotSyncKey(later));
    expect(widgetSnapshotSyncKey({ ...base, caloriesLeft: base.caloriesLeft - 1 }))
      .not.toBe(widgetSnapshotSyncKey(base));
    const service = source('src/services/widgetSync.ts');
    expect(service).toContain('const syncKey = widgetSnapshotSyncKey(snapshot);');
  });
});
