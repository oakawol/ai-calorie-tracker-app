import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { homeNutrientValues } from '../shared/appSettingsLogic';
import { fastingGapForDate, fastingHoursToday, isFastingEligible } from '../shared/fasting';
import { formatMacroGrams, formatMacroPair } from '../shared/macroFormat';
import type { FoodLog, Goals } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');
const today = read('client/screens/TodayScreen.tsx');
const log = read('client/screens/LogScreen.tsx');
const profile = read('client/screens/ProfileScreen.tsx');
const settings = read('client/screens/SettingsScreen.tsx');
const ui = read('client/ui.tsx');

const entry = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log', name: 'Meal', serving: '1 serving', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-20', meal: 'lunch', createdAt: '2026-12-20T07:30:00',
  ...patch,
});
const goals: Goals = { calories: 2000, protein: 120, carbs: 220, fat: 60, fiber: 30, waterMl: 2500 };

describe('round 4 Home Nutrition Profile Settings', () => {
  it('formats macro grams with one unit style everywhere', () => {
    expect(formatMacroGrams(12.345)).toBe('12.3 g');
    expect(formatMacroGrams(12)).toBe('12 g');
    expect(formatMacroGrams(Number.NaN)).toBe('Unknown');
    expect(formatMacroPair(12.34, 120)).toBe('12.3 / 120 g');
    expect(formatMacroPair(4, 30, true)).toBe('≥4 / 30 g');
    expect(log).toContain('P {formatMacroGrams(entry.macros.protein)}');
    expect(log).not.toContain('P {entry.macros.protein} ·');
  });

  it('marks partial home nutrients as at least and keeps unknown targets visible', () => {
    const values = homeNutrientValues(['Sodium', 'Iron'], [
      entry({ id: 'a', sodiumMg: 500 }),
      entry({ id: 'b', name: 'Mystery' }),
    ], goals, [{ label: 'Iron', value: 0, unit: 'mg', rda: 18, known: false }]);
    expect(values[0]?.display).toBe('≥500 / 2300 mg');
    expect(values[1]?.display).toBe('Unknown / 18 mg');
    expect(settings).toContain('Already on Home: calories, protein, fiber, carbs, fats, sugar and water.');
  });

  it('fasting clock ignores backfilled meals', () => {
    const dinner = entry({ id: 'dinner', name: 'Dinner', date: '2026-12-19', createdAt: '2026-12-19T20:00:00' });
    const backfill = entry({ id: 'backfill', name: 'Old snack', date: '2026-12-18', createdAt: '2026-12-20T09:00:00' });
    expect(isFastingEligible(dinner)).toBe(true);
    expect(isFastingEligible(backfill)).toBe(false);
    const result = fastingHoursToday([dinner, backfill], '2026-12-20', Date.parse('2026-12-20T10:00:00'));
    expect(result.lastMealName).toBe('Dinner');
    expect(result.hours).toBeCloseTo(14);
    const breakfast = entry({ id: 'bf', date: '2026-12-20', createdAt: '2026-12-20T08:00:00' });
    expect(fastingGapForDate([dinner, breakfast, backfill], '2026-12-20')).toBeCloseTo(12);
  });

  it('routine delete exists and a duplicate routine gets a message', () => {
    expect(today).toContain("'deleteRoutine'");
    expect(today).toContain("accessibilityLabel={'Delete routine ' + routine.name}");
    expect(today).toContain("setRoutineMessage('That routine is already saved.')");
    expect(read('src/store.tsx')).toContain("throw new Error('That routine is already saved.')");
  });

  it('Android cards are opaque and macro tiles use minHeight', () => {
    expect(today).toContain("Platform.OS === 'android' ? (isDarkTheme ? '#14141C' : '#FFFFFF')");
    expect(log).toContain("Platform.OS === 'android' ? (isOled ? '#161822' : '#FFFFFF')");
    expect(today).toContain('minHeight: 68');
    expect(today).not.toContain('height: 68');
    expect(log).toContain('minHeight: hero ? undefined : 108');
  });

  it('message kind is explicit, never guessed from text', () => {
    expect(log).toContain('const [messageKind, setMessageKind]');
    expect(log).not.toContain("message.startsWith('Added')");
    expect(log).not.toContain('color: C.green, fontSize: 13, fontWeight: \'700\' }}>{message}');
    expect(read('client/Motion.tsx')).toContain("'success' | 'error' | 'info'");
  });

  it('profile shows the actual protein goal and validates steps and age', () => {
    expect(profile).toContain('proteinGoal: String(n.goals.protein)');
    expect(profile).not.toContain('proteinGoal: String(n.profile.proteinGoalG');
    expect(profile).toContain('journeyTargetError({');
    expect(read('shared/profileTargets.ts')).toContain('steps < 1');
    expect(profile).toContain('patch.dailyStepsGoal = Number(stepsGoal)');
    expect(profile).toContain('!Number.isInteger(merged.age)');
    expect(profile).toContain('merged.dailyStepsGoal < 1');
  });

  it('journey marker and labels sit at their true positions', () => {
    const journey = read('client/CurrentJourneyCard.tsx');
    expect(journey).not.toContain("color: 'transparent'");
    expect(journey).toContain("left: `${ratio * 100}%`");
    expect(journey).toContain("left: `${progress * 100}%`");
  });

  it('embedded profile photo has no duplicate text or buttons', () => {
    const editor = read('client/ProfilePhotoEditor.tsx');
    expect(editor).not.toContain('Drag and zoom, then save.');
    expect(editor).not.toContain('>Change photo<');
    expect(editor).not.toContain('Shows in header, chat and reports');
    const embedded = editor.slice(editor.indexOf('if (embedded)'), editor.indexOf('const Wrapper'));
    expect(embedded.match(/accessibilityLabel="Take profile photo"/g)).toHaveLength(1);
  });

  it('settings feedback is sticky with a kind, and iOS keyboard offset is single', () => {
    expect(settings).toContain('automaticallyAdjustKeyboardInsets={false}');
    expect(settings).toContain('footer={message ? (');
    expect(settings).toContain('<FeedbackBanner kind={messageKind} message={message} />');
    expect(ui).toContain('automaticallyAdjustKeyboardInsets={automaticallyAdjustKeyboardInsets}');
  });

  it('body fat slider shows an honest unset state', () => {
    expect(settings).toContain('<SegmentSlider label="Body fat" value={bodyFat}');
    expect(settings).not.toContain('value={bodyFat ?? 20}');
    expect(settings).toContain('const active = !unset && segmentValue <= safeValue;');
    expect(settings).toContain("text: unset ? 'Not set' : format(safeValue)");
  });

  it('height inches keep one decimal and the unit label matches the input', () => {
    expect(settings).toContain("options={['cm', 'in']}");
    expect(settings).not.toContain('Height inches');
    expect(settings).toContain("heightValueCm(cm, 'imperial').toFixed(1)");
    expect(settings).toContain("label={heightUnit === 'cm' ? 'Height (cm)' : 'Height (in)'}");
  });

  it('no double bottom padding spacers under Page', () => {
    expect(today).not.toContain('<View style={{ height: 18 }} />');
    expect(log).not.toContain('<View style={{ height: 18 }} />');
    expect(profile).not.toContain('<View style={{ height: 64 }} />');
  });

  it('field labels reserve two lines and keyboard types match the field', () => {
    expect(ui).toContain('numberOfLines={2}');
    expect(ui).toContain('minHeight: 32');
    expect(ui).toContain('keyboardType={keyboardType ??');
    expect(profile).toContain("keyboardType={key === 'age' ? 'number-pad' : 'decimal-pad'}");
    expect(settings).toContain('keyboardType="phone-pad"');
    expect(settings).toContain('keyboardType="numbers-and-punctuation"');
    expect(log).toContain('keyboardType="number-pad"');
  });
});
