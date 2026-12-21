import { describe, expect, it } from 'vitest';
import { buildChatContext } from '../shared/chatContext';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';

describe('AI chat context', () => {
  it('builds a compact summary with today and recent days', () => {
    const context = buildChatContext({
      today: '2026-12-14',
      profile: { ...DEFAULT_PROFILE, displayName: 'Aviral', weight: 68, targetWeight: 62, goal: 'lose' },
      goals: { ...DEFAULT_GOALS, calories: 1692, protein: 110, fiber: 30, waterMl: 3500 },
      logs: [
        { id: '1', date: '2026-12-14', meal: 'lunch', name: 'Dal roti', serving: '1 plate', source: 'manual', createdAt: '2026-12-14T08:00:00Z', macros: { calories: 617, protein: 28, carbs: 54, fat: 34 }, waterMl: 300 },
        { id: '2', date: '2026-12-13', meal: 'dinner', name: 'Khichdi', serving: '1 bowl', source: 'manual', createdAt: '2026-12-13T15:00:00Z', macros: { calories: 500, protein: 18, carbs: 80, fat: 12 } },
      ],
      waterLogs: [{ id: 'w1', date: '2026-12-14', amountMl: 1000, createdAt: '2026-12-14T06:00:00Z' }],
      weights: [{ id: 'wt1', date: '2026-12-14', weight: 67.8 }],
      sleepLogs: [{ id: 's1', date: '2026-12-14', hours: 7.5 }],
      streak: { current: 5, longest: 9, freezes: 1, freezesUsed: 0, nextFreezeIn: 2, protectedDates: [] },
      steps: 6120,
      sleepHours: 7.5,
      fiberG: 12,
    });
    expect(context).toContain('617 kcal eaten');
    expect(context).toContain('1075 kcal left');
    expect(context).toContain('protein 28 g');
    expect(context).toContain('fiber 12 g');
    expect(context).toContain('1300 ml of 3500 ml');
    expect(context).toContain('6120 of');
    expect(context).not.toContain('workout');
    expect(context).toContain('Recovery score');
    expect(context).toContain('5 days current');
    expect(context).toContain('2026-12-13: 500 kcal');
    expect(context.length).toBeLessThanOrEqual(7000);
  });

  it('says missing data honestly', () => {
    const context = buildChatContext({
      today: '2026-12-14',
      profile: { ...DEFAULT_PROFILE },
      goals: { ...DEFAULT_GOALS },
      logs: [],
      waterLogs: [],
      weights: [],
      sleepLogs: [],
      streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 7, protectedDates: [] },
      steps: null,
      sleepHours: null,
      fiberG: 0,
    });
    expect(context).toContain('nothing logged yet');
    expect(context).toContain('not connected or not available');
    expect(context).toContain('not logged');
    expect(context).toContain('Weather: not available.');
    expect(context).toContain('Saved meals: not provided.');
    expect(context).toContain('Coach memories: not provided.');
    expect(context).toContain('Weight trend: no weights logged yet.');
    expect(context).toContain('Recent 14 days:');
    expect(context).toContain('2026-11-30: no food logged');
  });

  it('includes local time, saved meals, memories, weather and weight trend without gender', () => {
    const context = buildChatContext({
      now: new Date(2026, 11, 17, 21, 5).getTime(),
      profile: {
        ...DEFAULT_PROFILE, displayName: 'Aviral', height: 172, weight: 70, targetWeight: 64,
        goal: 'lose', sex: 'female', calculationBasis: 'female',
      },
      goals: { ...DEFAULT_GOALS, calories: 1800, protein: 120, carbs: 190, fat: 55, fiber: 30, waterMl: 3000, manualGoals: true },
      logs: [
        { id: '1', date: '2026-12-17', meal: 'dinner', name: 'Paneer sabzi', serving: '1 bowl', source: 'manual', createdAt: '2026-12-17T14:00:00Z', macros: { calories: 420, protein: 24, carbs: 18, fat: 28 }, fiber: 4 },
        { id: '2', date: '2026-12-03', meal: 'lunch', name: 'Khichdi', serving: '1 bowl', source: 'manual', createdAt: '2026-12-03T08:00:00Z', macros: { calories: 500, protein: 18, carbs: 80, fat: 12 } },
        { id: '3', date: '2026-12-02', meal: 'lunch', name: 'Old soup', serving: '1 bowl', source: 'manual', createdAt: '2026-12-02T08:00:00Z', macros: { calories: 200, protein: 8, carbs: 30, fat: 5 } },
      ],
      waterLogs: [{ id: 'w1', date: '2026-12-17', amountMl: 1500, createdAt: '2026-12-17T06:00:00Z' }],
      weights: [
        { id: 'wt1', date: '2026-11-20', weight: 70 },
        { id: 'wt2', date: '2026-12-17', weight: 68.4 },
      ],
      sleepLogs: [{ id: 's1', date: '2026-12-16', hours: 7 }],
      streak: { current: 6, longest: 12, freezes: 1, freezesUsed: 0, nextFreezeIn: 1, protectedDates: [] },
      steps: 8200,
      sleepHours: 7,
      fiberG: 14,
      savedFoods: [{
        id: 'saved1', name: 'Dal roti thali', meal: 'lunch', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
        foods: [
          { id: 'dal', name: 'Dal', serving: '1 bowl', source: 'manual', macros: { calories: 220, protein: 12, carbs: 30, fat: 6 } },
          { id: 'roti', name: 'Roti', serving: '2 pieces', source: 'manual', macros: { calories: 210, protein: 6, carbs: 42, fat: 2 } },
        ],
      }],
      memories: [
        'I am vegetarian',
        { id: 'm2', text: 'Paneer is my favourite protein', createdAt: 1, updatedAt: 2 },
      ],
      weather: {
        city: 'Indore', condition: 'Clear', temperature: 18.4, feelsLike: 17.8, isDay: false,
        high: 27, low: 13, humidity: 42, windKph: 9, rainChance: 0, sunrise: '7:02 AM', sunset: '5:58 PM',
      },
    });
    expect(context).toContain('Date: 2026-12-17');
    expect(context).toContain('Local time: 2026-12-17 21:05, night');
    expect(context).toContain('name Aviral');
    expect(context).toContain('height 172 cm, weight 68.4 kg (logged 2026-12-17)');
    expect(context).toContain('target weight 64 kg, goal lose weight');
    expect(context).toContain('Daily targets: 1800 kcal, protein 120 g, carbs 190 g, fat 55 g, fiber 30 g, water 3000 ml');
    expect(context).toContain('dinner: 420 kcal, protein 24 g, carbs 18 g, fat 28 g. Foods: Paneer sabzi (1 bowl, 420 kcal');
    expect(context).toContain('Today water:');
    expect(context).toContain('8200 of');
    expect(context).toContain('Sleep last night: 7 hours. Recovery score');
    expect(context).toContain('Streak: 6 days current, 12 days longest.');
    expect(context).toContain('Weather: Indore, Clear, 18.4 C, feels like 17.8 C');
    expect(context).toContain('Saved meals (1): Dal roti thali (usual meal lunch): 430 kcal, protein 18 g, carbs 72 g, fat 8 g. Foods: Dal (1 bowl, 220 kcal, protein 12 g); Roti (2 pieces, 210 kcal, protein 6 g).');
    expect(context).toContain('Coach memories (2): I am vegetarian | Paneer is my favourite protein');
    expect(context).toContain('Weight trend: down 1.6 kg from 70 kg on 2026-11-20 to 68.4 kg on 2026-12-17.');
    expect(context).toContain('2026-12-03: 500 kcal, protein 18 g, carbs 80 g, fat 12 g from 1 foods');
    expect(context).not.toContain('2026-12-02:');
    expect(context.toLowerCase()).not.toContain('female');
    expect(context.toLowerCase()).not.toContain('calculation basis');
    expect(context.length).toBeLessThanOrEqual(7000);
  });

  it('accepts a Date for now and reports daytime honestly', () => {
    const context = buildChatContext({
      today: '2026-12-17',
      now: new Date(2026, 11, 17, 9, 30),
      profile: { ...DEFAULT_PROFILE },
      goals: { ...DEFAULT_GOALS },
      logs: [],
      waterLogs: [],
      weights: [{ id: 'wt1', date: '2026-12-17', weight: 70 }],
      sleepLogs: [],
      streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 7, protectedDates: [] },
      steps: null,
      sleepHours: null,
      fiberG: 0,
      savedFoods: [],
      memories: [],
      weather: null,
    });
    expect(context).toContain('Local time: 2026-12-17 09:30, daytime');
    expect(context).toContain('Saved meals: none saved yet.');
    expect(context).toContain('Coach memories: none saved yet.');
    expect(context).toContain('only one logged weight, 70 kg on 2026-12-17, so no trend yet');
  });

  it('caps a very large context at 7000 characters', () => {
    const longName = 'Very long saved meal name '.repeat(8);
    const context = buildChatContext({
      today: '2026-12-17',
      now: new Date(2026, 11, 17, 12, 0),
      profile: { ...DEFAULT_PROFILE, displayName: 'A'.repeat(200) },
      goals: { ...DEFAULT_GOALS },
      logs: Array.from({ length: 40 }, (_, index) => ({
        id: `log-${index}`, date: '2026-12-17', meal: 'lunch' as const,
        name: `${longName} ${index}`, serving: '1 large plate', source: 'manual' as const,
        createdAt: '2026-12-17T08:00:00Z', macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
      })),
      waterLogs: [],
      weights: [],
      sleepLogs: [],
      streak: { current: 1, longest: 1, freezes: 0, freezesUsed: 0, nextFreezeIn: 6, protectedDates: [] },
      steps: 1000,
      sleepHours: 8,
      fiberG: 10,
      savedFoods: Array.from({ length: 30 }, (_, index) => ({
        id: `saved-${index}`, name: `${longName} ${index}`, meal: 'dinner' as const,
        createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
        foods: [{ id: `food-${index}`, name: longName, serving: '1 plate', source: 'manual' as const, macros: { calories: 500, protein: 20, carbs: 60, fat: 15 } }],
      })),
      memories: Array.from({ length: 30 }, (_, index) => `Memory ${index} ${'important detail '.repeat(12)}`),
      weather: { city: 'Indore', condition: 'Clear', temperature: 25, isDay: true },
    });
    expect(context.length).toBeLessThanOrEqual(7000);
  });

  it('states Dynamic Calories clearly so step calories are not added twice', () => {
    const context = buildChatContext({
      today: '2026-12-17',
      profile: { ...DEFAULT_PROFILE, activity: 1.2, weight: 68 },
      goals: { ...DEFAULT_GOALS, calories: 2476 },
      dynamicCalories: { enabled: true, baseCalories: 2000, extraCalories: 476, baselineSteps: 4000, steps: 14000 },
      logs: [], waterLogs: [], weights: [], sleepLogs: [],
      streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 5, protectedDates: [] },
      steps: 14000, sleepHours: null, fiberG: 0,
    });
    expect(context).toContain('base target 2000 kcal');
    expect(context).toContain('real diary day steps 14000');
    expect(context).toContain('baseline 4000 steps');
    expect(context).toContain('added 476 kcal');
    expect(context).toContain('effective target 2476 kcal');
    expect(context).toContain('Do not add step calories again');
  });
});
