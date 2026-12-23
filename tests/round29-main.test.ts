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

import { calculateWeeklySummary } from '../shared/nutrition';
import { normalizedHealthPriority, settingsSearchMatches } from '../shared/appSettingsLogic';
import { isTrueZeroDrink } from '../shared/ingredientEstimate';
import { validateEstimate } from '../src/services/aiMealScanner';
import { voiceEstimateMismatch } from '../shared/voiceMeal';
import { knownAggregateValue } from '../src/services/healthConnect';
import { DEFAULT_GOALS } from '../shared/seed';
import type { FoodLog } from '../shared/types';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-21',
  meal: 'lunch', createdAt: '2026-12-21T08:00:00.000Z',
  macros: { calories: 200, protein: 10, carbs: 20, fat: 5 },
  ...patch,
});

describe('round29 main', () => {
  it('Home steps unknown means percent unknown, never zero percent', () => {
    const today = source('client/screens/TodayScreen.tsx');
    expect(today).toContain('Unknown steps means unknown percent, never zero percent');
    expect(today).toContain('const percent = steps === null ? null');
    expect(today).toContain("percent === null ? 'Unknown' : percent + '%'");
    expect(today).toContain('Steps unknown. Percent of steps goal unknown.');
    expect(today).toContain('unknown: steps === null');
    expect(today).not.toContain('const percent = steps === null ? 0');
  });

  it('Progress adherence with no logged days is unknown', () => {
    const empty = calculateWeeklySummary([], DEFAULT_GOALS, '2026-12-21');
    expect(empty.loggedDays).toBe(0);
    expect(empty.adherence).toBeNull();
    expect(empty.proteinAdherence).toBeNull();
    expect(empty.carbsAdherence).toBeNull();
    expect(empty.fatAdherence).toBeNull();
    expect(empty.days.every(day => day.adherence === null)).toBe(true);
    const one = calculateWeeklySummary([log({})], DEFAULT_GOALS, '2026-12-21');
    expect(one.proteinAdherence).not.toBeNull();
    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('No logged days this week. Adherence is unknown.');
    expect(progress).toContain("'Unknown adherence'");
  });

  it('Android widget theme avatar cutoff ditto iOS native parity', () => {
    const kotlin = source('plugins/widget/android/OakawolWidgetProvider.kt');
    const layout = source('plugins/widget/android/oakawol_widget.xml');
    const plugin = source('plugins/withOakawolWidget.js');
    const swift = source('plugins/widget/ios/OakawolWidget.swift');
    expect(kotlin).toContain('Android ditto iOS: same theme, same avatar, same diary day');
    expect(kotlin).toContain('json.optString("theme") == "light"');
    expect(kotlin).toContain('json.optString("avatarId", "male-01")');
    expect(kotlin).toContain('json.optInt("dayCutoffHour", 0).coerceIn(0, 6)');
    expect(kotlin).toContain('new APK and IPA, never in an OTA update');
    expect(layout).toContain('widget_avatar');
    expect(layout).toContain('Your avatar');
    for (const file of [
      'oakawol_widget_background_light.xml', 'oakawol_ring_blue_light.xml',
      'oakawol_ring_orange_light.xml', 'oakawol_ring_green_light.xml',
      'oakawol_widget_button_light.xml', 'oakawol_widget_button_dark.xml',
      'oakawol_avatar_female.xml', 'oakawol_avatar_male.xml',
    ]) {
      expect(plugin).toContain(file);
      expect(source(`plugins/widget/android/${file}`)).toContain('android');
    }
    expect(swift).toContain('WidgetTheme.named(snap.theme)');
    expect(swift).toContain('CuteSprite(avatarId: snap.avatarId)');
  });

  it('health priority mapping across phones and copy says weight only', () => {
    expect(normalizedHealthPriority(['Apple Health', 'Phone'], 'android'))
      .toEqual(['Health Connect', 'Phone']);
    expect(normalizedHealthPriority(['Phone', 'Apple Health'], 'android'))
      .toEqual(['Phone', 'Health Connect']);
    expect(normalizedHealthPriority(['Health Connect', 'Phone'], 'ios'))
      .toEqual(['Apple Health', 'Phone']);
    const card = source('client/NativeIntegrationsCard.tsx');
    expect(card).toContain('normalizedHealthPriority(n.appSettings.healthSourcePriority, Platform.OS)');
    expect(card).toContain('wins for matching weight readings only');
    expect(card).not.toContain('weight and sleep readings');
  });

  it('scanner true zero drinks pass and fake zero food still fails', () => {
    expect(isTrueZeroDrink('Black coffee')).toBe(true);
    expect(isTrueZeroDrink('Water')).toBe(true);
    expect(isTrueZeroDrink('Unsweetened tea')).toBe(true);
    expect(isTrueZeroDrink('Coke Zero')).toBe(true);
    expect(isTrueZeroDrink('Diet Coke')).toBe(true);
    expect(isTrueZeroDrink('Coconut water')).toBe(false);
    expect(isTrueZeroDrink('Sweet tea')).toBe(false);
    expect(isTrueZeroDrink('Dal')).toBe(false);
    const zero = {
      food_type: 'home_meal', food_name: 'Black coffee',
      serving_description: '1 cup', estimated_calories: 0,
      protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'high',
      ingredients: [{
        name: 'Black coffee', quantity: '1 cup', source: 'typical',
        estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
        fiber_g: 0, sugar_g: 0,
      }],
    };
    expect(validateEstimate(zero).estimated_calories).toBe(0);
    expect(validateEstimate({
      food_type: 'packet', food_name: 'Coke Zero', brand: 'Coke',
      serving_description: '1 can', estimated_calories: 0,
      protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'high',
    }, { stripIngredients: true }).estimated_calories).toBe(0);
    expect(() => validateEstimate({
      ...zero, food_name: 'Dal',
      ingredients: [{ ...zero.ingredients[0], name: 'Dal' }],
    })).toThrow();
    expect(voiceEstimateMismatch('black coffee', {
      food_type: 'home_meal', food_name: 'Black coffee',
      serving_description: '1 cup', estimated_calories: 0,
      protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 'high',
      ingredients: zero.ingredients,
    })).toBeNull();
    const server = source('server/calorie-api/server.mjs');
    expect(server).toContain('function isTrueZeroDrink(value)');
    expect(server).toContain('true zero drink such as water, black coffee');
  });

  it('Android positive active calories with missing origin stay known', () => {
    expect(knownAggregateValue(123, [])).toBe(123);
    expect(knownAggregateValue(123, undefined)).toBe(123);
    expect(knownAggregateValue(0, [])).toBeNull();
    expect(knownAggregateValue(0, undefined)).toBeNull();
    expect(knownAggregateValue(0, ['com.google.android.apps.fitness'])).toBe(0);
    expect(knownAggregateValue(undefined, ['com.google.android.apps.fitness'])).toBeNull();
  });

  it('hydration floor percent shows at least', () => {
    const card = source('client/HydrationCard.tsx');
    expect(card).toContain("`${floor ? '≥' : ''}${Math.round(total / goal * 100)}%`");
    expect(card).toContain("'Unknown percent'");
  });

  it('estimated burn is labelled Est. burn', () => {
    const today = source('client/screens/TodayScreen.tsx');
    expect(today).toContain("burnEstimated ? 'Est. burn' : 'Burn'");
    expect(today).toContain('burnEstimated={healthSummary?.activeCalories == null');
    const stepsCard = source('client/StepsChatCard.tsx');
    expect(stepsCard).toContain('>EST. BURN</Text>');
    expect(stepsCard).toContain('Estimated burn ${burnText} kilocalories.');
  });

  it('Settings search plain words and date label has no dashes', () => {
    expect(settingsSearchMatches('Personal Info', 'date birth dob age', 'date of birth')).toBe(true);
    expect(settingsSearchMatches('Reset Password', 'reset change password forgot', 'change my password')).toBe(true);
    expect(settingsSearchMatches('App Settings', 'water hydration steps dark mode', 'dark mode')).toBe(true);
    expect(settingsSearchMatches('App Settings', 'water hydration steps', 'water')).toBe(true);
    expect(settingsSearchMatches('Personal Info', 'date birth', 'water')).toBe(false);
    const settings = source('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('settingsSearchMatches(section, keywords[section]');
    expect(settings).toContain('label="Date of birth year month day"');
    expect(settings).not.toContain('YYYY-MM-DD');
    expect(settings).not.toContain('—');
    expect(settings).not.toContain('–');
  });
});
