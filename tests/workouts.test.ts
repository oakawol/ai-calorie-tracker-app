import { describe, expect, it } from 'vitest';
import {
  EXERCISE_CATALOG,
  MUSCLE_GROUPS,
  activityStreaks,
  analyticsSummary,
  buildWeeklyPlan,
  exerciseVolume,
  findAppleHealthOverlap,
  matchCatalogExercises,
  muscleBalancePercent,
  muscleCoverage,
  radarValues,
  setsVolume,
  templateSession,
  trainingCalendar,
  volumeTrend,
  workoutVolume,
} from '../shared/workouts';
import type { WorkoutLog } from '../shared/types';

function workout(partial: Partial<WorkoutLog>): WorkoutLog {
  return {
    id: 'w1',
    date: '2026-12-13',
    kind: 'strength',
    title: 'Session',
    minutes: 45,
    calories: 220,
    source: 'manual',
    createdAt: '2026-12-13T10:00:00.000Z',
    exercises: [],
    ...partial,
  };
}

describe('exercise catalog', () => {
  it('has at least twenty four exercises across every muscle group with steps', () => {
    expect(EXERCISE_CATALOG.length).toBeGreaterThanOrEqual(24);
    for (const muscle of MUSCLE_GROUPS) {
      expect(EXERCISE_CATALOG.filter((item) => item.muscle === muscle).length).toBeGreaterThanOrEqual(4);
    }
    for (const item of EXERCISE_CATALOG) {
      expect(item.steps.length).toBeGreaterThanOrEqual(3);
      expect(item.equipment.length).toBeGreaterThan(0);
      expect(item.cue.length).toBeGreaterThan(0);
    }
    expect(new Set(EXERCISE_CATALOG.map((item) => item.id)).size).toBe(EXERCISE_CATALOG.length);
  });
});

describe('workout volume and analytics', () => {
  const chest = workout({
    exercises: [{ exerciseId: 'bench-press', name: 'Barbell Bench Press', muscle: 'Chest', sets: [{ reps: 10, weightKg: 60 }, { reps: 8, weightKg: 60 }] }],
  });
  const legs = workout({
    id: 'w2',
    date: '2026-12-12',
    exercises: [{ exerciseId: 'squat', name: 'Barbell Squat', muscle: 'Legs', sets: [{ reps: 5, weightKg: 100 }] }],
  });

  it('computes set and workout volume from reps and weight', () => {
    expect(setsVolume([{ reps: 10, weightKg: 60 }, { reps: 8, weightKg: 60 }])).toBe(1080);
    expect(exerciseVolume(chest.exercises![0]!)).toBe(1080);
    expect(workoutVolume(chest)).toBe(1080);
    expect(setsVolume([{ reps: 12 }])).toBe(0);
  });

  it('summarises a timeframe from real workouts only', () => {
    const summary = analyticsSummary([chest, legs], 7, '2026-12-13');
    expect(summary.days).toBe(2);
    expect(summary.volumeKg).toBe(1580);
    expect(summary.strengthSets).toBe(3);
    expect(summary.sessions).toBe(2);
    expect(analyticsSummary([], 7, '2026-12-13').consistencyPercent).toBe(0);
  });

  it('coverage radar and balance react to trained muscles', () => {
    const coverage = muscleCoverage([chest, legs]);
    expect(coverage.Chest).toBe(100);
    expect(coverage.Back).toBe(0);
    expect(radarValues([chest, legs]).map((item) => item.muscle)).toEqual(['Shoulders', 'Chest', 'Arms', 'Legs', 'Core', 'Back']);
    expect(muscleBalancePercent([])).toBe(0);
    expect(muscleBalancePercent([chest])).toBeLessThan(60);
  });

  it('streaks calendar and trend use workout dates', () => {
    const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].map((date, index) => workout({ id: `s${index}`, date }));
    expect(activityStreaks(days, '2026-12-13')).toEqual({ current: 4, best: 4 });
    expect(activityStreaks(days, '2026-12-15').current).toBe(0);
    expect(trainingCalendar(days, '2026-12-13', 7)).toHaveLength(7);
    expect(volumeTrend([chest], '2026-12-13', 3).at(-1)?.volumeKg).toBe(1080);
  });
});

describe('apple health overlap and plans', () => {
  it('detects overlap only with apple health workouts', () => {
    const apple = workout({ id: 'apple', source: 'appleHealth', minutes: 60, createdAt: '2026-12-13T10:00:00.000Z' });
    const manual = workout({ id: 'manual', source: 'manual', minutes: 60, createdAt: '2026-12-13T10:30:00.000Z' });
    expect(findAppleHealthOverlap([apple], '2026-12-13T10:30:00.000Z', 30)?.id).toBe('apple');
    expect(findAppleHealthOverlap([apple], '2026-12-13T12:00:00.000Z', 30)).toBeNull();
    expect(findAppleHealthOverlap([manual], '2026-12-13T10:30:00.000Z', 30)).toBeNull();
  });

  it('builds weekly plans with the asked days and home limits', () => {
    const gymPlan = buildWeeklyPlan({ gymAccess: true, daysPerWeek: 4, goal: 'Build muscle' });
    expect(gymPlan.sessions).toHaveLength(4);
    expect(new Set(gymPlan.sessions.map((session) => session.weekday)).size).toBe(4);
    const homePlan = buildWeeklyPlan({ gymAccess: false, daysPerWeek: 3, goal: 'Lose fat' });
    const homeIds = new Set(EXERCISE_CATALOG.filter((item) => item.homeFriendly).map((item) => item.id));
    for (const session of homePlan.sessions) {
      for (const exercise of session.exercises) expect(homeIds.has(exercise.exerciseId)).toBe(true);
    }
    expect(buildWeeklyPlan({ gymAccess: true, daysPerWeek: 9, goal: 'Build strength' }).sessions).toHaveLength(6);
  });

  it('template and catalog matching stay inside the catalog', () => {
    const template = templateSession('Full body', false);
    expect(template.exercises.length).toBeGreaterThanOrEqual(4);
    expect(matchCatalogExercises(['Push Up', 'squat', 'not a real move']).map((item) => item.id)).toContain('push-up');
  });
});
