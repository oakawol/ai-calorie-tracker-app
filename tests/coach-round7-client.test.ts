import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChatAction, scaleChatFoodEdit } from '../shared/chatActions';
import { buildChatContext } from '../shared/chatContext';
import { buildAiCoachDaySummary } from '../shared/aiCoach';
import { balanceScores } from '../shared/insights';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { FoodLog } from '../shared/types';

const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
const voice = readFileSync('client/AiCoachVoiceModal.tsx', 'utf8');

describe('round 7 coach parser safety', () => {
  it('rejects negated commands in English and Hinglish', () => {
    for (const text of [
      'do not add 250 ml water',
      "don't add 2 roti",
      'never log my weight 70 kg',
      'roti mat add karo',
      'paani add mat karo 250 ml',
      'roti delete nahi karo',
      'weight log nahi karna 70 kg',
    ]) {
      expect(parseChatAction(text, { hour: 13 }), text).toMatchObject({ kind: 'invalid_action' });
    }
    expect(parseChatAction('should I not add roti')).toBeNull();
    expect(parseChatAction('yaad mat rakho main vegetarian hu')).toMatchObject({ kind: 'forget_memory' });
  });

  it('rejects non today diary commands', () => {
    for (const text of [
      'add 250 ml water tomorrow',
      'kal 2 roti add karo',
      'add 2 roti yesterday',
      'parso weight 70 kg log karo',
      'delete yesterday water entry',
      'next week steps goal 10000 set karo',
    ]) {
      expect(parseChatAction(text, { hour: 13 }), text).toMatchObject({ kind: 'invalid_action' });
    }
    expect(parseChatAction('remember kal mera birthday hai')).toMatchObject({ kind: 'remember_memory' });
    expect(parseChatAction('kal kya khaun')).toBeNull();
  });

  it('asks one at a time for compound diary commands and splits memory from a question', () => {
    expect(parseChatAction('add 250 ml water and 2 roti', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('2 roti add karo aur 250 ml paani add karo', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('add roti and delete dal', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('remember I like paneer. What should I eat today?')).toMatchObject({
      kind: 'remember_memory',
      text: 'I like paneer',
      followUp: 'What should I eat today?',
    });
    expect(parseChatAction('add 2 roti, 250 ml water', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('yaad rakho main vegetarian hu. Kal kya khaun?')).toMatchObject({
      kind: 'remember_memory',
      followUp: 'Kal kya khaun?',
    });
    expect(parseChatAction('remember I like paneer and add 2 roti', { hour: 13 })).toMatchObject({
      kind: 'remember_memory',
      followUp: 'add 2 roti',
    });
  });

  it('treats coconut water and water chestnut as food', () => {
    expect(parseChatAction('add 250 ml coconut water', { hour: 13 })).toMatchObject({
      kind: 'add_food', query: 'coconut water', grams: 250,
    });
    expect(parseChatAction('add 2 glasses coconut water', { hour: 13 })).toMatchObject({
      kind: 'add_food', query: 'coconut water', quantity: 2,
    });
    expect(parseChatAction('add 100 g water chestnut', { hour: 13 })).toMatchObject({
      kind: 'add_food', query: 'water chestnut', grams: 100,
    });
    expect(parseChatAction('delete coconut water')).toMatchObject({ kind: 'delete_food', query: 'coconut water' });
    expect(parseChatAction('coconut water double kar do')).toMatchObject({ kind: 'edit_food', query: 'coconut water', multiplier: 2 });
  });

  it('parses quantity and unit edges exactly or rejects clearly', () => {
    expect(parseChatAction('add 21 roti', { hour: 13 })).toMatchObject({ kind: 'add_food', query: 'roti', quantity: 21 });
    expect(parseChatAction('add 1 kg paneer', { hour: 13 })).toMatchObject({ kind: 'add_food', query: 'paneer', grams: 1000 });
    expect(parseChatAction('add 2 glasses of water')).toEqual({ kind: 'add_water', amountMl: 500 });
    expect(parseChatAction('log weight 68 kg 500 gram')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('weight 68 kilo 250 gram note karo')).toEqual({ kind: 'log_weight', weightKg: 68.25 });
    expect(parseChatAction('log weight 68.5 kg 500 gram')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('log weight 68kg500gram')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('add 101 roti', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('change paneer to 200 g')).toMatchObject({ kind: 'edit_food', query: 'paneer', grams: 200 });
  });

  it('edits food from stored quantity or grams and never from display text', () => {
    const base: FoodLog = {
      id: 'log1', date: '2026-12-21', meal: 'lunch', name: 'Paneer', serving: '100 g',
      servingGrams: 100, source: 'manual', createdAt: '2026-12-21T08:00:00Z',
      macros: { calories: 265, protein: 18, carbs: 4, fat: 20 },
    };
    expect(scaleChatFoodEdit(base, { kind: 'edit_food', query: 'paneer', quantity: 4 })).toBeNull();
    expect(scaleChatFoodEdit(base, { kind: 'edit_food', query: 'paneer', grams: 200 })?.macros.calories).toBe(530);
    const counted = { ...base, name: 'Roti', serving: '100 g display', quantity: '2 roti', servingGrams: 60 };
    const edited = scaleChatFoodEdit(counted, { kind: 'edit_food', query: 'roti', quantity: 4 });
    expect(edited?.macros.calories).toBe(530);
    expect(edited?.quantity).toBe('4 roti');
  });
});

describe('round 7 fiber and context honesty', () => {
  it('labels partial fiber as at least and unknown fiber as unknown', () => {
    const base = {
      calories: 1000, calorieGoal: 1800, protein: 80, proteinGoal: 110,
      fiber: 12, fiberGoal: 30, waterMl: 2000, waterGoalMl: 3000,
      steps: 6000, stepsGoal: 8000, weightKg: 68, goalWeightKg: 64, streakDays: 2,
    };
    expect(buildAiCoachDaySummary({ ...base, fiberCoveragePct: 50 }).fiberLabel).toContain('at least 12');
    expect(buildAiCoachDaySummary({ ...base, fiber: 0, fiberCoveragePct: 0 }).fiberLabel).toContain('Unknown');
  });

  it('scores fiber against the real fiber goal', () => {
    const entries: FoodLog[] = [{
      id: '1', date: '2026-12-21', meal: 'lunch', name: 'Dal', serving: '1 bowl', source: 'manual',
      createdAt: '2026-12-21T08:00:00Z', macros: { calories: 1800, protein: 110, carbs: 180, fat: 60 },
    }];
    const lowGoal = balanceScores({
      entries, goals: { calories: 1800, protein: 110, carbs: 180, fat: 60, fiber: 15 },
      waterMl: 3000, waterTargetMl: 3000, fiberG: 15, steps: 8000, stepsGoal: 8000, sleepMinutes: 480,
    });
    const highGoal = balanceScores({
      entries, goals: { calories: 1800, protein: 110, carbs: 180, fat: 60, fiber: 60 },
      waterMl: 3000, waterTargetMl: 3000, fiberG: 15, steps: 8000, stepsGoal: 8000, sleepMinutes: 480,
    });
    expect(lowGoal.nutrition).toBeGreaterThan(highGoal.nutrition);
  });

  it('keeps context lines whole and counts lines not shown', () => {
    const context = buildChatContext({
      today: '2026-12-21',
      now: new Date(2026, 11, 21, 12, 0),
      profile: { ...DEFAULT_PROFILE, displayName: 'Aviral' },
      goals: { ...DEFAULT_GOALS, fiber: 42 },
      logs: Array.from({ length: 40 }, (_, index) => ({
        id: `log-${index}`, date: '2026-12-21', meal: 'lunch' as const,
        name: `Long food name ${index} ${'detail '.repeat(8)}`, serving: '1 large plate',
        source: 'manual' as const, createdAt: '2026-12-21T08:00:00Z',
        macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
      })),
      waterLogs: [], weights: [], sleepLogs: [],
      streak: { current: 1, longest: 1, freezes: 0, freezesUsed: 0, nextFreezeIn: 6, protectedDates: [] },
      steps: 1000, sleepHours: 8, fiberG: 10, fiberCoveragePct: 50,
      savedFoods: Array.from({ length: 30 }, (_, index) => ({
        id: `saved-${index}`, name: `Saved meal ${index} ${'detail '.repeat(8)}`, meal: 'dinner' as const,
        createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
        foods: [{ id: `food-${index}`, name: 'Food', serving: '1 plate', source: 'manual' as const, macros: { calories: 500, protein: 20, carbs: 60, fat: 15 } }],
      })),
      memories: Array.from({ length: 30 }, (_, index) => `Memory ${index} ${'important detail '.repeat(12)}`),
    });
    expect(context.length).toBeLessThanOrEqual(7000);
    expect(context).toContain('not shown');
    expect(context).toContain('at least 10 g');
    for (const line of context.split('\n')) {
      expect(line).not.toMatch(/Memory \d+ important detail important$/);
    }
  });
});

describe('round 7 coach screen wiring', () => {
  it('builds context on send and voice open with no minute timer', () => {
    expect(screen).not.toContain('minuteTimer');
    expect(screen).not.toContain('contextNow');
    expect(screen).toContain('buildCurrentContext()');
    expect(screen).toContain('setVoiceContext(buildContextRef.current())');
  });

  it('clears stale account state and scopes the theme key', () => {
    expect(screen).toContain('setSteps(null);');
    expect(screen).toContain('setHealthSleepHours(null);');
    expect(screen).toContain('setMemoryDraft(\'\');');
    expect(screen).toContain('setDrawerSearch(\'\');');
    expect(screen).toContain('setRenameText(\'\');');
    expect(screen).toContain("setMode('fast');");
    expect(screen).toContain('oakawol.aiChatTheme.${owner');
    expect(voice).toContain("setAskText('');");
    expect(voice).toContain("setVoiceName('Aoede');");
    expect(voice).toContain("setLanguage('auto');");
  });

  it('uses one memory limit with no silent cut and refreshes memory after send', () => {
    expect(screen).not.toContain('value.slice(0, 300)');
    expect(screen).toContain('memoryDraft.trim().length > 1000');
    expect(screen).toContain('void refreshMemories().catch(() => undefined);');
  });

  it('stops the voice mic at once on close and can suppress the model turn', () => {
    expect(voice).toContain('stopMicNow();');
    expect(voice).toContain('suppressAssistantTurnRef');
    expect(screen).toContain('return true;');
  });
});
