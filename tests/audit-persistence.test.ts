import { describe, expect, it } from 'vitest';
import { mergeDiaryData, type DiaryData } from '../shared/diaryMerge';

const diary = (patch: Partial<DiaryData> = {}): DiaryData => ({
  logs: [],
  weights: [],
  goals: { calories: 2000, protein: 120, carbs: 220, fat: 65 },
  profile: {
    displayName: 'Test', age: 25, height: 175, weight: 70, targetWeight: 68,
    sex: 'male', activity: 1.375, goal: 'lose',
  },
  completedDays: [],
  foodHistory: [],
  savedFoods: [],
  waterLogs: [],
  coachCheckins: [],
  sleepLogs: [],
  routines: [],
  milestones: [],
  bodyLogs: [],
  biomarkers: [],
  progressPhotos: [],
  appSettings: {
    language: 'English', unitSystem: 'metric', navigationStyle: 'floating',
    soundEffects: true, soundVolume: 0.7, dayCutoffHour: 0, dynamicCalories: true,
    fastingTracker: false, glassSizeMl: 250, waterUnit: 'ml', homeNutrients: [],
    wakingTime: '8:00 AM', sleepingTime: '11:00 PM', reminderFrequency: 3,
    automaticReminders: false, healthSourcePriority: ['Apple Health', 'Health Connect', 'Phone'],
  },
  ...patch,
});

describe('concurrent diary edits', () => {
  const day = '2026-01-01';
  const next = '2026-01-02';
  const walk = (...doneDates: string[]) => diary({ routines: [{ id: 'r', name: 'Walk', doneDates }] });

  it('keeps independent routine checks without a shared version', () => {
    expect(mergeDiaryData(walk(day), walk(next)).routines).toEqual(walk(day, next).routines);
  });

  it('keeps an uncheck alongside a new check in either sync direction', () => {
    const options = { ancestor: walk(day) };
    expect(mergeDiaryData(walk(), walk(day, next), options).routines).toEqual(walk(next).routines);
    expect(mergeDiaryData(walk(day, next), walk(), options).routines).toEqual(walk(next).routines);
  });

  it('preserves independent changes to the same body log and resolves conflicts locally', () => {
    const body = (waistCm: number, chestCm: number, armCm: number) =>
      diary({ bodyLogs: [{ id: 'b', date: day, waistCm, chestCm, armCm }] });
    const merged = mergeDiaryData(body(85, 92, 31), body(86, 93, 32), { ancestor: body(86, 92, 30) });
    expect(merged.bodyLogs).toEqual(body(85, 93, 31).bodyLogs);
  });

  it.each([true, false])('keeps a remote reaction (liked=%s) alongside a local comment', liked => {
    const milestone = { id: 'm', date: day, title: 'Goal', value: '1', detail: '', comments: [] };
    const before = { ...milestone, liked: !liked, likes: Number(!liked) };
    const after = { ...milestone, liked, likes: Number(liked) };
    const comments = ['Nice'];
    const merged = mergeDiaryData(
      diary({ milestones: [{ ...before, comments }] }),
      diary({ milestones: [after] }),
      { ancestor: diary({ milestones: [before] }) },
    );
    expect(merged.milestones).toEqual([{ ...after, comments }]);
  });
});
