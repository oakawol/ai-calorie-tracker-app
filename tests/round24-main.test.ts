import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiJobKey, findDuplicateAiJob, type AiJobSnapshot } from '../shared/aiProcessing';
import {
  HOME_NUTRIENT_PICKS,
  homeNutrientValues,
  normalizeAppSettings,
} from '../shared/appSettingsLogic';
import { combineFoods } from '../shared/foodHistory';
import { calculateAdaptiveTdee } from '../shared/algorithms';
import {
  calculateDailyTargets,
  maintainStableDays,
  resolveFiberGoalG,
} from '../shared/nutrition';
import { DEFAULT_APP_SETTINGS } from '../src/lib/accountData';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');

const job = (patch: Partial<AiJobSnapshot>): AiJobSnapshot => ({
  id: 'one',
  key: 'food-text:2 roti',
  title: 'Understanding your meal',
  statuses: ['Hang tight. Loading the macros.'],
  readyLabel: 'Meal macros are ready',
  status: 'processing',
  foreground: true,
  ownerKey: 'user-1',
  createdAt: 1000,
  ...patch,
});

describe('round 24 main fixes', () => {
  it('AI job dedupe separates target, hint and owner', () => {
    const lunch = aiJobKey('food-text', '2 roti', ['2026-12-21:lunch']);
    const dinner = aiJobKey('food-text', '2 roti', ['2026-12-21:dinner']);
    const otherDay = aiJobKey('food-text', '2 roti', ['2026-12-20:lunch']);
    expect(lunch).not.toBe(dinner);
    expect(lunch).not.toBe(otherDay);
    expect(aiJobKey('food-text', ' 2   Roti ', ['2026-12-21:lunch'])).toBe(lunch);

    const photo = '1234:abcd:wxyz';
    const noHint = aiJobKey('food-photo', photo, ['2026-12-21:lunch', undefined]);
    const hinted = aiJobKey('food-photo', photo, ['2026-12-21:lunch', 'only half eaten']);
    const otherHint = aiJobKey('food-photo', photo, ['2026-12-21:lunch', 'no ghee']);
    expect(noHint).not.toBe(hinted);
    expect(hinted).not.toBe(otherHint);
    // A delimiter inside a hint can never forge another context part.
    expect(aiJobKey('food-photo', photo, ['a|b'])).not.toBe(
      aiJobKey('food-photo', photo, ['a', 'b']),
    );
    // A long identity cannot push the target out of the key.
    const longText = 'roti '.repeat(80);
    expect(aiJobKey('food-text', longText, ['2026-12-21:lunch'])).not.toBe(
      aiJobKey('food-text', longText, ['2026-12-21:dinner']),
    );

    const mine = job({});
    const theirs = job({ id: 'two', ownerKey: 'user-2' });
    const guest = job({ id: 'three', ownerKey: undefined });
    expect(findDuplicateAiJob([theirs, mine], mine.key, 'user-1')).toBe(mine);
    expect(findDuplicateAiJob([mine], mine.key, 'user-2')).toBeUndefined();
    expect(findDuplicateAiJob([mine, guest], mine.key, undefined)).toBe(guest);
    expect(findDuplicateAiJob([guest], mine.key, 'user-1')).toBeUndefined();

    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain("aiJobKey('barcode', lookupCode, [`${target.date}:${target.meal}`])");
    expect(log).toContain('`${target.date}:${target.meal}`, hint, previousFood?.id');
    expect(log).toContain('`${target.date}:${target.meal}`, readingLabel ? undefined : hint');
    expect(log).toContain("aiJobKey('food-text', mealText, [`${target.date}:${target.meal}`])");
    expect(log).toContain("aiJobKey('voice-transcript', transcriptText, [target ? `${target.date}:${target.meal}` : 'no-target', snapshot.id])");
    expect(log).toContain("aiJobKey('food-correction', `${snapshot.id}:${correctionText}`, [target ? `${target.date}:${target.meal}` : 'no-target'])");
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain("ownerKey: ownerAtSend ?? 'guest'");
    expect(chat).toContain("ownerKey: ownerAtStart ?? 'guest'");
    const sheet = read('client/AiProcessing.tsx');
    expect(sheet).toContain('findDuplicateAiJob([...jobsRef.current.values()], options.key, options.ownerKey)');
    expect(sheet).toContain('ownerKey: job.ownerKey');
  });

  it('onboarding weight wheel reaches 400 kg and 882 lb', () => {
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).toContain('label="Target weight" value={targetKg} min={30} max={400}');
    expect(onboarding).toContain('label="Current weight" value={weightKg} min={30} max={400}');
    expect(onboarding.match(/max=\{882\}/g)).toHaveLength(2);
    expect(onboarding).not.toContain('Math.max(200');
    expect(onboarding).not.toContain('Math.max(441');
    // 882 lb converts just past 400 kg and 66 lb just under 30 kg, so
    // the conversion clamps into the valid range instead of failing
    // the save check at either end of the wheel.
    expect(onboarding.match(/Math\.max\(30, Math\.min\(400, Math\.round\(value \/ KG_TO_LB \* 10\) \/ 10\)\)/g))
      .toHaveLength(2);
    expect(Math.max(30, Math.min(400, Math.round(882 / 2.20462 * 10) / 10))).toBe(400);
    expect(Math.max(30, Math.min(400, Math.round(66 / 2.20462 * 10) / 10))).toBe(30);
  });

  it('legacy home nutrient picks normalize away and fiber uses the resolved goal', () => {
    const normalized = normalizeAppSettings({
      homeNutrients: ['Fiber', 'Protein', 'Iron', 'Sugar', 'Iron', 'Calcium', 'Bogus'] as never,
    }, DEFAULT_APP_SETTINGS);
    // Legacy picks already on Home drop out and never eat a slot, so
    // the two real extras behind them survive.
    expect(normalized.homeNutrients).toEqual(['Iron', 'Calcium']);
    expect(normalizeAppSettings({
      homeNutrients: ['Fibre', 'vitamin_c_mg', 'Sodium'] as never,
    }, DEFAULT_APP_SETTINGS).homeNutrients).toEqual(['Sodium']);
    for (const pick of HOME_NUTRIENT_PICKS) {
      expect(['Protein', 'Fiber', 'Carbs', 'Fat', 'Sugar']).not.toContain(pick);
    }
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('HOME_NUTRIENT_PICKS');
    expect(settings).toContain('HOME_NUTRIENTS.includes(item)');

    // If a Fiber extra ever reaches Home, its target is the resolved
    // goal, never a stale saved default.
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('homeNutrientValues(n.appSettings.homeNutrients, entries, { ...goal, fiber: fiberGoal }, micros.rows)');
    const profile = { ...DEFAULT_PROFILE, fiberGoalG: 42 };
    const resolved = resolveFiberGoalG(profile, { ...DEFAULT_GOALS, fiber: 30 });
    expect(resolved).toBe(42);
    const entry: FoodLog = {
      id: 'log', name: 'Meal', serving: '1 serving', source: 'manual',
      macros: { calories: 400, protein: 20, carbs: 40, fat: 15 },
      fiber: 10, date: '2026-12-21', meal: 'lunch',
      createdAt: '2026-12-21T07:30:00',
    };
    const values = homeNutrientValues(
      ['Fiber'], [entry], { ...DEFAULT_GOALS, fiber: resolved }, [],
    );
    expect(values[0]?.target).toBe(42);
    expect(values[0]?.display).toContain('/ 42 g');
  });

  it('maintain stable days need a recent and covered weigh in run', () => {
    const today = '2026-12-21';
    const weigh = (date: string, weight = 70) => ({ date, weight });
    // Daily cover ending today counts the whole span.
    expect(maintainStableDays([
      weigh('2026-12-15'), weigh('2026-12-18'), weigh('2026-12-21'),
    ], 70, today)).toBe(7);
    // Weekly cover still counts, inside a week is recent enough.
    expect(maintainStableDays([
      weigh('2026-11-30'), weigh('2026-12-07'), weigh('2026-12-14'),
    ], 70, today)).toBe(15);
    // A stale latest weigh in claims nothing.
    expect(maintainStableDays([
      weigh('2026-11-01'), weigh('2026-11-02'),
    ], 70, today)).toBe(0);
    expect(maintainStableDays([weigh('2026-12-13')], 70, today)).toBe(0);
    // Two far apart in range weigh ins do not stretch stable across
    // the uncovered gap. Only the covered tail counts.
    expect(maintainStableDays([
      weigh('2026-11-01'), weigh('2026-12-20'), weigh('2026-12-21'),
    ], 70, today)).toBe(2);
    // Out of range latest, out of range break, future and bad rows.
    expect(maintainStableDays([weigh('2026-12-21', 72)], 70, today)).toBe(0);
    expect(maintainStableDays([
      weigh('2026-12-14'), weigh('2026-12-17', 72), weigh('2026-12-21'),
    ], 70, today)).toBe(1);
    expect(maintainStableDays([
      weigh('2026-12-21'), weigh('2026-12-25'), weigh('bad'), weigh('2026-12-20', 900),
    ], 70, today)).toBe(1);
    expect(maintainStableDays([], 70, today)).toBe(0);
    expect(maintainStableDays([weigh('2026-12-21')], 0, today)).toBe(0);

    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('maintainStableDays(sortedWeights, goalWeight, n.todayDate)');
  });

  it('error ranges read as wording with no en dash', () => {
    expect(() => calculateDailyTargets({ ...DEFAULT_PROFILE, age: 12 }))
      .toThrow('Enter a valid adult age (18 to 100), height (100 to 250 cm), and weight (30 to 400 kg).');
    expect(() => calculateAdaptiveTdee({
      profile: DEFAULT_PROFILE, weights: [], intake: [],
      asOfDate: '2026-12-21', windowDays: 7,
    })).toThrow('Use a 14 to 90 day adaptation window.');
    const food: Food = {
      id: 'food', name: 'Food', serving: '1 serving', source: 'manual',
      macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
    };
    expect(() => combineFoods('Routine', Array.from({ length: 31 }, () => food)))
      .toThrow('Name your routine and include 1 to 30 foods.');
    for (const path of ['shared/nutrition.ts', 'shared/algorithms.ts', 'shared/foodHistory.ts']) {
      const source = read(path);
      for (const line of source.split('\n')) {
        if (/throw|Error\(/.test(line)) expect(line).not.toContain('–');
      }
    }
  });
});
