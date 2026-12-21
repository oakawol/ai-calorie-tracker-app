import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined), removeItem: vi.fn(async () => undefined) },
}));
vi.mock('expo', () => ({ isRunningInExpoGo: () => true }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import { stepsDistanceKm } from '../shared/insights';
import { cleanStepsSnapshot } from '../shared/stepsCard';
import { quantityForMultiplier, quantityMultiplier } from '../shared/quantityUnits';
import { calculateWeeklySummary } from '../shared/nutrition';
import { computeDailyQuests } from '../src/utils/dailyQuests';
import { validOpenAiBaseUrl } from '../src/lib/scannerSettings';
import { mergedSleepMinutes } from '../shared/sleepIntervals';
import { healthConnectMealExtras, healthConnectMealType } from '../shared/healthConnectMeal';
import { mealExportFingerprint } from '../shared/healthExport';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { microSummary } from '../shared/microSummary';
import { referenceVoiceMeal, voiceEstimateMismatch } from '../shared/voiceMeal';
import { liveSendBufferAction } from '../shared/transcribeLive';
import { weeklyWaterIsFloor } from '../shared/water';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { knownAggregateValue } from '../src/services/healthConnect';
import type { FoodLog, IndianFood } from '../shared/types';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-21',
  meal: 'lunch', createdAt: '2026-12-21T08:00:00.000Z',
  macros: { calories: 200, protein: 10, carbs: 20, fat: 5 },
  ...patch,
});

describe('round28 main', () => {
  it('distance is estimated and unknown height stays unknown', () => {
    expect(stepsDistanceKm(10000, 0)).toBeNull();
    expect(stepsDistanceKm(0, 178)).toBe(0);
    expect(stepsDistanceKm(10000, 178)).toBeGreaterThan(0);
    expect(source('client/screens/TodayScreen.tsx')).toContain('Est. distance');
    expect(source('client/StepsChatCard.tsx')).toContain('EST. DISTANCE');
    const snapshot = cleanStepsSnapshot({
      steps: 100, goal: 8000, distanceKm: null, burnKcal: 5,
      date: '2026-12-21', capturedAt: Date.now(), source: 'Health Connect',
    });
    expect(snapshot?.distanceKm).toBeNull();
  });

  it('Android active calories aggregate zero without origin is unknown', () => {
    expect(knownAggregateValue(0, [])).toBeNull();
    expect(knownAggregateValue(0, undefined)).toBeNull();
    expect(knownAggregateValue(0, ['com.google.android.apps.fitness'])).toBe(0);
    expect(knownAggregateValue(123, ['com.google.android.apps.fitness'])).toBe(123);
  });

  it('quantity unit switch returns the exact typed amount', () => {
    const base = { grams: 333, pieces: 3, plates: 1, plateLabel: 'Plate' as const };
    const startMultiplier = quantityMultiplier('gram', 100, base);
    const plates = quantityForMultiplier('plate', startMultiplier, base);
    const backGrams = quantityForMultiplier('gram', quantityMultiplier('plate', plates, base), base);
    expect(backGrams).toBeCloseTo(100, 6);
    const pieces = quantityForMultiplier('piece', startMultiplier, base);
    const backFromPieces = quantityForMultiplier('gram', quantityMultiplier('piece', pieces, base), base);
    expect(backFromPieces).toBeCloseTo(100, 6);
  });

  it('weekly macro adherence is per day, not from the average', () => {
    const goals = { calories: 2000, protein: 100, carbs: 200, fat: 50 };
    const summary = calculateWeeklySummary([
      log({ id: 'a', date: '2026-12-20', macros: { calories: 2000, protein: 0, carbs: 0, fat: 0 } }),
      log({ id: 'b', date: '2026-12-21', macros: { calories: 2000, protein: 200, carbs: 400, fat: 100 } }),
    ], goals, '2026-12-21');
    expect(summary.average.protein).toBe(100);
    expect(summary.proteinAdherence).toBe(0);
    expect(summary.carbsAdherence).toBe(0);
    expect(summary.fatAdherence).toBe(0);
  });

  it('weekly water unknown days make a floor and hydration quest shows floor', () => {
    const dates = ['2026-12-20', '2026-12-21'];
    expect(weeklyWaterIsFloor({
      dates, today: '2026-12-21',
      waterLogs: [{ date: '2026-12-21', amountMl: 500 }],
      entriesByDate: new Map([['2026-12-21', [{ waterMl: 0 }]]]),
    })).toBe(true);
    expect(weeklyWaterIsFloor({
      dates, today: '2026-12-21',
      waterLogs: [
        { date: '2026-12-20', amountMl: 500 },
        { date: '2026-12-21', amountMl: 500 },
      ],
      entriesByDate: new Map([
        ['2026-12-20', [{ waterMl: 0 }]],
        ['2026-12-21', [{ waterMl: 0 }]],
      ]),
    })).toBe(false);
    const quests = computeDailyQuests({
      calories: 1000, calorieGoal: 2000, protein: 50, proteinGoal: 100,
      waterMl: 500, waterGoalMl: 2000, waterIsFloor: true, mealsLogged: 1,
    }).quests;
    expect(quests.find(quest => quest.id === 'hydration')?.detail).toContain('≥500');
  });

  it('BYOK base URL rejects query and hash', () => {
    expect(validOpenAiBaseUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1');
    expect(validOpenAiBaseUrl('https://api.openai.com/v1?key=secret')).toBeNull();
    expect(validOpenAiBaseUrl('https://api.openai.com/v1#part')).toBeNull();
    expect(validOpenAiBaseUrl('https://user:pass@api.openai.com/v1')).toBeNull();
    expect(validOpenAiBaseUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1');
  });

  it('sleep staged and unstaged merge without double counting', () => {
    const hour = 3600000;
    // Staged night 0 to 8 with awake gap, generic summary 0 to 8,
    // separate unstaged nap 12 to 13.
    expect(mergedSleepMinutes(
      [{ start: 0, end: 3 * hour }, { start: 4 * hour, end: 8 * hour }],
      [{ start: 0, end: 8 * hour }, { start: 12 * hour, end: 13 * hour }],
    )).toBe(8 * 60);
    expect(mergedSleepMinutes([], [])).toBeNull();
  });

  it('Health Connect meal type and extra nutrients keep unknown missing', () => {
    expect(healthConnectMealType('breakfast')).toBe(1);
    expect(healthConnectMealType('lunch')).toBe(2);
    expect(healthConnectMealType('dinner')).toBe(3);
    expect(healthConnectMealType('snack')).toBe(4);
    const meal = log({
      meal: 'dinner', fiber: 5, sugar: 2, sodiumMg: 500, saturatedFat: 1.5,
      transFat: 0.1, addedSugar: 1,
      micronutrients: { iron_mg: 3, vitamin_d_mcg: 10 },
      missingNutrients: ['sodium'],
    });
    const extras = healthConnectMealExtras(meal);
    expect(extras.dietaryFiber).toEqual({ value: 5, unit: 'grams' });
    expect(extras.saturatedFat).toEqual({ value: 1.5, unit: 'grams' });
    expect(extras.transFat).toEqual({ value: 0.1, unit: 'grams' });
    expect(extras.sodium).toBeUndefined();
    expect(extras.iron?.value).toBeCloseTo(0.003);
    expect(extras.vitaminD?.value).toBeCloseTo(0.00001);
    expect(mealExportFingerprint(meal)).not.toBe(mealExportFingerprint({ ...meal, meal: 'lunch' }));
    expect(mealExportFingerprint(meal)).not.toBe(mealExportFingerprint({ ...meal, fiber: 6 }));
  });

  it('widget snapshot carries avatar cutoff and exact states', () => {
    const snapshot = buildWidgetSnapshot({
      logs: [log({ macros: { calories: 2000, protein: 120, carbs: 200, fat: 50 }, fiber: 30 })],
      goals: { ...DEFAULT_GOALS, calories: 2000, protein: 100, fiber: 30 },
      profile: { ...DEFAULT_PROFILE, avatarId: 'female-03' },
      date: '2026-12-21', dayCutoffHour: 4,
    });
    expect(snapshot.avatarId).toBe('female-03');
    expect(snapshot.dayCutoffHour).toBe(4);
    expect(snapshot.caloriesState).toBe('DONE');
    expect(snapshot.proteinState).toBe('EXTRA');
    expect(snapshot.fiberState).toBe('DONE');
    const swift = source('plugins/widget/ios/OakawolWidget.swift');
    const kotlin = source('plugins/widget/android/OakawolWidgetProvider.kt');
    const layout = source('plugins/widget/android/oakawol_widget.xml');
    expect(swift).not.toContain('caloriesLeft: 714');
    expect(swift).toContain('dayCutoffHour');
    expect(kotlin).toContain('dayCutoffHour');
    expect(layout).not.toContain('714');
    expect(layout).not.toContain('62.6g');
  });

  it('home meal catalogue sodium and saturated stay unknown, unparsed ingredient caps coverage', () => {
    const catalogue: IndianFood[] = [{
      id: 'dal', name: 'Dal', local_names: [], category: 'Food', serving_label: '1 bowl',
      serving_grams: 100, calories: 120, protein_g: 7, carbs_g: 18, fat_g: 2, fiber_g: 4,
      micronutrients: { sodium_mg: 400, saturated_fat_g: 0.5, iron_mg: 3 },
    }];
    const home = log({
      scanFoodType: 'home_meal',
      ingredients: [{ name: 'Dal', quantity: '100 g', source: 'test', estimated_calories: 120, protein_g: 7, carbs_g: 18, fat_g: 2 }],
    });
    const homeSummary = microSummary([home], catalogue);
    expect(homeSummary.rows.find(row => row.key === 'sodium_mg')?.known).toBe(false);
    expect(homeSummary.rows.find(row => row.key === 'saturated_fat_g')?.known).toBe(false);
    expect(homeSummary.rows.find(row => row.key === 'iron_mg')?.known).toBe(true);

    const withUnparsed = log({
      ingredients: [
        { name: 'Dal', quantity: '100 g', source: 'test', estimated_calories: 120, protein_g: 7, carbs_g: 18, fat_g: 2 },
        { name: 'mystery herb', quantity: 'some', source: 'test', estimated_calories: 5, protein_g: 0, carbs_g: 1, fat_g: 0 },
      ],
    });
    const summary = microSummary([withUnparsed], catalogue);
    const iron = summary.rows.find(row => row.key === 'iron_mg');
    expect(iron?.coveragePct).toBeLessThan(100);
    expect(iron?.valueLabel.startsWith('≥')).toBe(true);
  });

  it('voice banana size scales and paneer size without grams is not invented', () => {
    const small = referenceVoiceMeal('3 small banana');
    const medium = referenceVoiceMeal('3 banana');
    const large = referenceVoiceMeal('1 large banana');
    expect(small?.serving_description).toContain('3 small banana');
    expect(small!.estimated_calories).toBeLessThan(medium!.estimated_calories);
    expect(large?.serving_description).toContain('1 large banana');
    expect(large!.estimated_calories).toBeGreaterThan(referenceVoiceMeal('1 banana')!.estimated_calories);
    expect(referenceVoiceMeal('small paneer')).toBeNull();
    expect(referenceVoiceMeal('100 g paneer')?.estimated_calories).toBe(265);
    expect(voiceEstimateMismatch('2 small banana', {
      food_name: 'Banana', serving_description: '2 medium banana',
      estimated_calories: 210, protein_g: 2.6, carbs_g: 53.8, fat_g: 0.8,
      confidence: 'high',
      ingredients: [{ name: 'Banana', quantity: '2 medium', source: 'USDA', estimated_calories: 210, protein_g: 2.6, carbs_g: 53.8, fat_g: 0.8 }],
    })).toBe('size banana');
  });

  it('voice live buffer overflow falls back instead of dropping the middle', () => {
    expect(liveSendBufferAction({ bufferedBytes: 0, chunkBytes: 3200 })).toBe('buffer');
    expect(liveSendBufferAction({ bufferedBytes: 16000 * 2 * 30, chunkBytes: 3200 })).toBe('fallback');
    expect(liveSendBufferAction({ bufferedBytes: 0, chunkBytes: 3200, socketBufferedBytes: 300000 })).toBe('fallback');
    expect(source('client/VoiceMealCard.tsx')).toContain('Never drop middle audio');
  });

  it('LogScreen preview fields, AI preserve, edit draft and Quick Add zero', () => {
    const text = source('client/screens/LogScreen.tsx');
    expect(text).toContain("'sodium', 'saturated', 'trans', 'added'");
    expect(text).toContain('Blank optional numbers stay unknown, not zero');
    expect(text).toContain('capturePreviewDraft');
    expect(text).toContain('openPreview(corrected, undefined, true, target, draft)');
    expect(text).toContain('Keep the draft open until the diary save succeeds');
    expect(text).toContain('Your draft is still here');
    expect(text).toContain('True zero is valid for water and black coffee');
    expect(text).not.toContain('vals.every(v => Number(v) === 0)');
  });

  it('profile manual preview, DOB save only, weight range and journey wording', () => {
    const profile = source('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('Manual target stays');
    expect(profile).toContain('manualPreview');
    const settings = source('client/screens/SettingsScreen.tsx');
    expect(settings).not.toContain('ageToSyncFromDob');
    expect(settings).toContain('Age from date of birth changes only when Save is pressed');
    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('Change in range');
    expect(progress).toContain('One entry in range');
    const journey = source('client/CurrentJourneyCard.tsx');
    expect(journey).not.toContain('Empty state');
    expect(journey).toContain('Your path starts here');
  });

  it('camera focus wording matches the Expo API', () => {
    const food = source('client/FoodCamera.tsx');
    const chat = source('client/ChatCamera.tsx');
    expect(food).toContain('Tap to refocus');
    expect(food).not.toContain('Tap to focus');
    expect(food).toContain("Platform.OS !== 'ios'");
    expect(chat).toContain("Platform.OS !== 'ios'");
  });
});
