import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeDiaryData, type DiaryData } from '../shared/diaryMerge';
import type { FoodLog } from '../shared/types';

const log = (id: string, name = id): FoodLog => ({
  id, name, serving: '1 serving', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 2 },
  date: '2026-12-20', meal: 'lunch', createdAt: '2026-12-20T08:00:00.000Z',
});

const diary = (patch: Partial<DiaryData> = {}): DiaryData => ({
  logs: [],
  weights: [],
  goals: { calories: 2000, protein: 120, carbs: 220, fat: 65 },
  profile: {
    displayName: 'Aviral', age: 25, height: 175, weight: 70, targetWeight: 68,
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

describe('diary merge without ancestor (legacy dirty cache)', () => {
  it('unions collections by id and local wins same id', () => {
    const local = diary({ logs: [log('a', 'local a'), log('b')] });
    const remote = diary({ logs: [log('a', 'remote a'), log('c')] });
    const merged = mergeDiaryData(local, remote);
    expect(merged.logs.map(entry => entry.id).sort()).toEqual(['a', 'b', 'c']);
    expect(merged.logs.find(entry => entry.id === 'a')?.name).toBe('local a');
  });

  it('merges weights by date with local winning the same date', () => {
    const local = diary({ weights: [{ id: 'w1', date: '2026-12-20', weight: 69 }] });
    const remote = diary({
      weights: [
        { id: 'w9', date: '2026-12-20', weight: 71 },
        { id: 'w8', date: '2026-12-19', weight: 70 },
      ],
    });
    const merged = mergeDiaryData(local, remote);
    expect(merged.weights).toEqual([
      { id: 'w8', date: '2026-12-19', weight: 70 },
      { id: 'w1', date: '2026-12-20', weight: 69 },
    ]);
  });

  it('unions completed days', () => {
    const merged = mergeDiaryData(
      diary({ completedDays: ['2026-12-18'] }),
      diary({ completedDays: ['2026-12-19', '2026-12-18'] }),
    );
    expect(merged.completedDays).toEqual(['2026-12-18', '2026-12-19']);
  });

  it('keeps edited scalar sections local and untouched sections remote', () => {
    const local = diary({
      profile: { ...diary().profile, displayName: 'Local Name' },
      goals: { calories: 1800, protein: 120, carbs: 220, fat: 65 },
    });
    const remote = diary({
      profile: { ...diary().profile, displayName: 'Remote Name' },
      goals: { calories: 2200, protein: 140, carbs: 240, fat: 70 },
      appSettings: { ...diary().appSettings, glassSizeMl: 500 },
    });
    const merged = mergeDiaryData(local, remote, {
      localEdited: { profile: true, goals: false, appSettings: false },
    });
    expect(merged.profile.displayName).toBe('Local Name');
    expect(merged.goals.calories).toBe(2200);
    expect(merged.appSettings.glassSizeMl).toBe(500);
  });

  it('merges sleep by date and coach checkins by week', () => {
    const local = diary({
      sleepLogs: [{ id: 's1', date: '2026-12-20', hours: 7 }],
      coachCheckins: [{
        weekStart: '2026-12-20', date: '2026-12-20',
        previousGoals: diary().goals, goals: diary().goals, adjustment: 0,
        explanation: 'local', status: 'steady',
      }],
    });
    const remote = diary({
      sleepLogs: [
        { id: 's9', date: '2026-12-20', hours: 6 },
        { id: 's8', date: '2026-12-19', hours: 8 },
      ],
      coachCheckins: [{
        weekStart: '2026-12-13', date: '2026-12-13',
        previousGoals: diary().goals, goals: diary().goals, adjustment: 0,
        explanation: 'remote', status: 'steady',
      }],
    });
    const merged = mergeDiaryData(local, remote);
    expect(merged.sleepLogs.map(entry => [entry.date, entry.hours]).sort()).toEqual([
      ['2026-12-19', 8],
      ['2026-12-20', 7],
    ]);
    expect(merged.coachCheckins.map(entry => entry.weekStart).sort()).toEqual(['2026-12-13', '2026-12-20']);
  });
});

describe('diary merge three way with ancestor', () => {
  const ancestor = diary({ logs: [log('a'), log('b'), log('c')] });

  it('keeps additions from both sides', () => {
    const local = diary({ logs: [log('a'), log('b'), log('c'), log('local-new')] });
    const remote = diary({ logs: [log('a'), log('b'), log('c'), log('remote-new')] });
    const merged = mergeDiaryData(local, remote, { ancestor });
    expect(merged.logs.map(entry => entry.id).sort()).toEqual(['a', 'b', 'c', 'local-new', 'remote-new']);
  });

  it('honours a deletion when the other side did not touch the entry', () => {
    const local = diary({ logs: [log('a'), log('c')] }); // deleted b locally
    const remote = diary({ logs: [log('a'), log('b'), log('c', 'remote edit')] });
    const merged = mergeDiaryData(local, remote, { ancestor });
    expect(merged.logs.map(entry => entry.id).sort()).toEqual(['a', 'c']);
    expect(merged.logs.find(entry => entry.id === 'c')?.name).toBe('remote edit');
  });

  it('keeps an edit made against a deletion on the other side', () => {
    const local = diary({ logs: [log('a'), log('b', 'local edit'), log('c')] });
    const remote = diary({ logs: [log('a'), log('c')] }); // deleted b remotely
    const merged = mergeDiaryData(local, remote, { ancestor });
    expect(merged.logs.find(entry => entry.id === 'b')?.name).toBe('local edit');
  });

  it('takes the side that changed a same id entry, local on true conflict', () => {
    const localOnly = mergeDiaryData(
      diary({ logs: [log('a', 'local edit'), log('b'), log('c')] }),
      diary({ logs: [log('a'), log('b'), log('c')] }),
      { ancestor },
    );
    expect(localOnly.logs.find(entry => entry.id === 'a')?.name).toBe('local edit');
    const both = mergeDiaryData(
      diary({ logs: [log('a', 'local edit'), log('b'), log('c')] }),
      diary({ logs: [log('a', 'remote edit'), log('b'), log('c')] }),
      { ancestor },
    );
    expect(both.logs.find(entry => entry.id === 'a')?.name).toBe('local edit');
  });

  it('merges profile goals and settings field by field', () => {
    const base = diary();
    const local = diary({
      profile: { ...base.profile, displayName: 'Local Name' },
      goals: { ...base.goals, calories: 1800 },
      appSettings: { ...base.appSettings, glassSizeMl: 300 },
    });
    const remote = diary({
      profile: { ...base.profile, targetWeight: 65 },
      goals: { ...base.goals, protein: 150 },
      appSettings: { ...base.appSettings, soundVolume: 0.2 },
    });
    const merged = mergeDiaryData(local, remote, { ancestor: base });
    expect(merged.profile.displayName).toBe('Local Name');
    expect(merged.profile.targetWeight).toBe(65);
    expect(merged.goals.calories).toBe(1800);
    expect(merged.goals.protein).toBe(150);
    expect(merged.appSettings.glassSizeMl).toBe(300);
    expect(merged.appSettings.soundVolume).toBe(0.2);
  });

  it('honours a weight deletion and a remote weight edit by date', () => {
    const base = diary({
      weights: [
        { id: 'w1', date: '2026-12-19', weight: 70 },
        { id: 'w2', date: '2026-12-20', weight: 70 },
      ],
    });
    const local = diary({ weights: [{ id: 'w2', date: '2026-12-20', weight: 70 }] });
    const remote = diary({
      weights: [
        { id: 'w1', date: '2026-12-19', weight: 70 },
        { id: 'w2', date: '2026-12-20', weight: 69 },
      ],
    });
    const merged = mergeDiaryData(local, remote, { ancestor: base });
    expect(merged.weights).toEqual([{ id: 'w2', date: '2026-12-20', weight: 69 }]);
  });

  it('unions routine done days when both sides ticked the same routine', () => {
    const routine = { id: 'r1', name: 'Walk', doneDates: ['2026-12-18'] };
    const merged = mergeDiaryData(
      diary({ routines: [{ ...routine, doneDates: ['2026-12-18', '2026-12-20'] }] }),
      diary({ routines: [{ ...routine, doneDates: ['2026-12-18', '2026-12-19'] }] }),
      { ancestor: diary({ routines: [routine] }) },
    );
    expect(merged.routines[0]?.doneDates).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
  });

  it('does not mutate its inputs', () => {
    const local = diary({ logs: [log('a')] });
    const remote = diary({ logs: [log('b')] });
    const before = JSON.stringify([local, remote, ancestor]);
    mergeDiaryData(local, remote, { ancestor });
    expect(JSON.stringify([local, remote, ancestor])).toBe(before);
  });
});

describe('diary sync safety wiring', () => {
  const store = readFileSync('src/store.tsx', 'utf8');
  const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

  it('blocks oracle upload until the initial cloud base is known', () => {
    expect(store).toContain('diaryBaseKnownRef');
    expect(store.indexOf('if (!diaryBaseKnownRef.current)')).toBeLessThan(store.indexOf('oracleSaveDiary(dataToSave'));
    // The only diary save site uploads on the loaded base version.
    expect(store.match(/oracleSaveDiary\(/g)).toHaveLength(1);
    expect(store).not.toContain('dirty && cached ? null');
  });

  it('merges dirty cached and edited while syncing instead of overwriting', () => {
    expect(store).toContain('mergeAndAdoptDiary');
    expect(store).toContain('editedWhileSyncing');
    expect(store).not.toContain('if (editedWhileSyncing) {\n        scheduleOracleSyncRef.current');
  });

  it('stores a per account sync ancestor and clears it on account deletion', () => {
    expect(store).toContain('syncAncestor/v1');
    expect(store).toContain('ancestorKey(owner), ancestorMetaKey(owner), corruptBackupKey(accountKey(owner))');
  });

  it('guards refresh and persist races with revision checks', () => {
    expect(store).toContain('dataRevisionRef');
    expect(store).toContain('mergeAndAdoptDiary');
    const refresh = store.slice(store.indexOf('async function refreshDataInternal'), store.indexOf('async function syncHealthInternal'));
    expect(refresh).toContain('turn !== revision.current');
    expect(refresh).not.toContain('apply(parsed)');
  });

  it('merges on a 409 conflict and retries on the new base', () => {
    expect(store).toContain('status === 409');
  });

  it('server rejects a null base over an existing diary', () => {
    expect(server).toContain('if (existing && body.baseUpdatedAt !== existing.updated_at)');
    expect(server).not.toContain("typeof body.baseUpdatedAt === 'number' && body.baseUpdatedAt !== existing.updated_at");
  });
});

it('keeps latest food history metadata together with its timestamp', () => {
 const base = {...log('h'), lastLoggedAt:'2026-12-20T08:00:00Z',logCount:2,ingredientsText:'Old'};
 const local={...base,lastLoggedAt:'2026-12-21T08:00:00Z',logCount:3,ingredientsText:'Local label'};
 const remote={...base,lastLoggedAt:'2026-12-22T08:00:00Z',logCount:3,ingredientsText:'New remote label'};
 const merged=mergeDiaryData(diary({foodHistory:[local]}),diary({foodHistory:[remote]}),{ancestor:diary({foodHistory:[base]})});
 expect(merged.foodHistory[0]).toMatchObject({ingredientsText:'New remote label',lastLoggedAt:remote.lastLoggedAt,logCount:3});
});
