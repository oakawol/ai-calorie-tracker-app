import { describe, expect, it } from 'vitest';
import { EXERCISE_CATALOG, MUSCLE_GROUPS } from '../shared/workouts';
import { EXERCISE_LIBRARY, filterExercises, libraryExerciseById } from '../client/exercises/catalog';
import { ALL_PATTERNS, keyframeCount, patternDuration, poseAt } from '../client/exercises/poses';

describe('expanded exercise library', () => {
  it('has well over one hundred exercises with unique ids and names', () => {
    expect(EXERCISE_LIBRARY.length).toBeGreaterThanOrEqual(120);
    expect(new Set(EXERCISE_LIBRARY.map((item) => item.id)).size).toBe(EXERCISE_LIBRARY.length);
    expect(new Set(EXERCISE_LIBRARY.map((item) => item.name)).size).toBe(EXERCISE_LIBRARY.length);
  });

  it('keeps every original catalog id so saved sessions still resolve', () => {
    for (const item of EXERCISE_CATALOG) {
      expect(libraryExerciseById(item.id), item.id).toBeDefined();
    }
  });

  it('covers every muscle group plus glutes and calves in depth', () => {
    for (const muscle of MUSCLE_GROUPS) {
      expect(EXERCISE_LIBRARY.filter((item) => item.muscle === muscle).length, muscle).toBeGreaterThanOrEqual(14);
    }
    expect(EXERCISE_LIBRARY.filter((item) => item.zones[0] === 'glutes').length).toBeGreaterThanOrEqual(8);
    expect(EXERCISE_LIBRARY.filter((item) => item.zones[0] === 'calves').length).toBeGreaterThanOrEqual(5);
    expect(EXERCISE_LIBRARY.filter((item) => item.homeFriendly).length).toBeGreaterThanOrEqual(70);
    expect(EXERCISE_LIBRARY.filter((item) => !item.homeFriendly).length).toBeGreaterThanOrEqual(35);
  });

  it('includes every required push up variation', () => {
    const ids = new Set(EXERCISE_LIBRARY.map((item) => item.id));
    for (const id of [
      'push-up', 'wide-push-up', 'diamond-push-up', 'decline-push-up', 'incline-push-up',
      'archer-push-up', 'pike-push-up', 'hindu-push-up', 'clap-push-up', 'one-arm-push-up',
      'wall-push-up', 'knee-push-up',
    ]) expect(ids.has(id), id).toBe(true);
  });

  it('includes the full pull up and chin up family', () => {
    const ids = new Set(EXERCISE_LIBRARY.map((item) => item.id));
    for (const id of [
      'pull-up', 'chin-up', 'neutral-grip-pull-up', 'wide-grip-pull-up', 'close-grip-pull-up',
      'assisted-pull-up', 'negative-pull-up', 'weighted-pull-up',
    ]) expect(ids.has(id), id).toBe(true);
  });

  it('includes home staples and gym machines and cables', () => {
    const ids = new Set(EXERCISE_LIBRARY.map((item) => item.id));
    for (const id of [
      'dips', 'bodyweight-squat', 'forward-lunge', 'glute-bridge', 'plank', 'side-plank',
      'burpee', 'mountain-climber', 'leg-press', 'face-pull', 'lat-pulldown', 'pec-deck',
      'leg-extension', 'seated-leg-curl', 'cable-fly', 'hip-abduction-machine', 'hack-squat',
    ]) expect(ids.has(id), id).toBe(true);
  });

  it('every exercise has muscle zones equipment how to steps and a form cue', () => {
    for (const item of EXERCISE_LIBRARY) {
      expect(item.zones.length, item.id).toBeGreaterThanOrEqual(1);
      expect(item.equipment.length, item.id).toBeGreaterThan(0);
      expect(item.steps.length, item.id).toBeGreaterThanOrEqual(3);
      expect(item.steps.every((step) => step.length > 12), item.id).toBe(true);
      expect(item.cue.length, item.id).toBeGreaterThan(8);
      expect(ALL_PATTERNS).toContain(item.pattern);
    }
  });

  it('filters by muscle setting and search text', () => {
    expect(filterExercises({ setting: 'Home' }).every((item) => item.homeFriendly)).toBe(true);
    expect(filterExercises({ muscle: 'Legs' }).every((item) => item.muscle === 'Legs')).toBe(true);
    expect(filterExercises({ query: 'diamond' }).map((item) => item.id)).toContain('diamond-push-up');
    expect(filterExercises({ query: 'glutes' }).length).toBeGreaterThanOrEqual(8);
    expect(filterExercises({ query: 'zzzz' })).toHaveLength(0);
  });
});

describe('parametric figure poses', () => {
  it('every pattern has keyframes and interpolates inside the stage', () => {
    for (const pattern of ALL_PATTERNS) {
      expect(keyframeCount(pattern), pattern).toBeGreaterThanOrEqual(2);
      expect(patternDuration(pattern)).toBeGreaterThan(500);
      for (const phase of [0, 0.25, 0.5, 0.75, 0.99]) {
        const pose = poseAt(pattern, phase);
        for (const joint of Object.values(pose)) {
          expect(Number.isFinite(joint[0]), pattern).toBe(true);
          expect(Number.isFinite(joint[1]), pattern).toBe(true);
          expect(joint[0], pattern).toBeGreaterThan(-30);
          expect(joint[0], pattern).toBeLessThan(370);
          expect(joint[1], pattern).toBeGreaterThan(-30);
          expect(joint[1], pattern).toBeLessThan(280);
        }
      }
    }
  });

  it('actually moves between start and peak instead of bobbing', () => {
    for (const id of ['leg-press', 'face-pull', 'bench-press', 'pull-up', 'push-up', 'deadlift', 'squat']) {
      const item = libraryExerciseById(id)!;
      const start = poseAt(item.pattern, 0, item.variant);
      const peak = poseAt(item.pattern, 0.5, item.variant);
      const moved = Object.keys(start).some((joint) => {
        const a = start[joint as keyof typeof start];
        const b = peak[joint as keyof typeof peak];
        return Math.hypot(a[0] - b[0], a[1] - b[1]) > 18;
      });
      expect(moved, id).toBe(true);
    }
  });

  it('loops back to the start pose and honours grip variants', () => {
    const start = poseAt('pull-up', 0);
    const looped = poseAt('pull-up', 1);
    expect(looped.head).toEqual(start.head);
    const wide = poseAt('pull-up', 0, 'wide');
    const close = poseAt('pull-up', 0, 'close');
    expect(wide.wN[0]).toBeGreaterThan(close.wN[0] + 30);
    expect(patternDuration('pull-up', 'negative')).toBeGreaterThan(patternDuration('pull-up'));
  });
});

describe('exercise form audit', () => {
  it('press elbows travel toward the feet and the bar stays off the face', () => {
    for (const pattern of ['bench-press', 'incline-press', 'decline-press'] as const) {
      const bottom = poseAt(pattern, 0);
      const top = poseAt(pattern, 0.5);
      // Head is on the left and feet on the right in side view. Elbows
      // tuck toward the feet, never back toward the head.
      expect(bottom.eN[0], pattern).toBeGreaterThan(bottom.sN[0] + 18);
      expect(bottom.wN[0], pattern).toBeGreaterThan(bottom.head[0] + 34);
      expect(Math.abs(top.wN[0] - top.sN[0]), pattern).toBeLessThan(16);
      expect(top.wN[1], pattern).toBeLessThan(bottom.wN[1] - 30);
    }
  });

  it('push up elbows point toward the feet at the bottom', () => {
    for (const pattern of ['push-up', 'push-up-diamond', 'push-up-decline', 'push-up-knee', 'pike-push-up'] as const) {
      const bottom = poseAt(pattern, 0.5);
      expect(bottom.eN[0], pattern).toBeGreaterThan(bottom.sN[0] + 14);
    }
  });

  it('keeps upper arm and forearm lengths believable in press and arm work', () => {
    const length = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
    for (const pattern of ['overhead-press', 'triceps-pushdown', 'preacher-curl', 'face-pull'] as const) {
      for (const phase of [0, 0.5]) {
        const pose = poseAt(pattern, phase);
        expect(length(pose.sN, pose.eN), pattern).toBeGreaterThan(18);
        expect(length(pose.eN, pose.wN), pattern).toBeGreaterThan(18);
      }
    }
  });

  it('maps floor press and machine variants to their own movements', () => {
    expect(libraryExerciseById('floor-press')?.pattern).toBe('floor-press');
    expect(libraryExerciseById('chest-supported-row')?.pattern).toBe('chest-supported-row');
    expect(libraryExerciseById('seated-leg-curl')?.pattern).toBe('seated-leg-curl');
    expect(libraryExerciseById('hip-adduction-machine')?.pattern).toBe('hip-adduction');
    expect(libraryExerciseById('handstand-push-up')?.pattern).toBe('handstand-push-up');
  });
});
