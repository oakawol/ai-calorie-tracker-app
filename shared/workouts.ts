import { shiftDate } from './dates';
import type { WorkoutExercise, WorkoutLog, WorkoutPlan } from './types';

export type MuscleGroup = 'Chest' | 'Back' | 'Legs' | 'Shoulders' | 'Arms' | 'Core';
export const MUSCLE_GROUPS: MuscleGroup[] = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'];
export const RADAR_ORDER: MuscleGroup[] = ['Shoulders', 'Chest', 'Arms', 'Legs', 'Core', 'Back'];

export interface ExerciseDef {
  id: string;
  name: string;
  muscle: MuscleGroup;
  equipment: string;
  steps: string[];
  cue: string;
  homeFriendly: boolean;
}

function ex(id: string, name: string, muscle: MuscleGroup, equipment: string, homeFriendly: boolean, cue: string, steps: string): ExerciseDef {
  return { id, name, muscle, equipment, homeFriendly, cue, steps: steps.split('|') };
}

export const EXERCISE_CATALOG: ExerciseDef[] = [
  ex('bench-press', 'Barbell Bench Press', 'Chest', 'Barbell and bench', false, 'Press the bar up and slightly back toward your face.', 'Lie on the bench with feet planted and grip just wider than shoulders|Lower the bar to mid chest with elbows near forty five degrees|Press up until arms are straight without bouncing the bar'),
  ex('incline-db-press', 'Incline Dumbbell Press', 'Chest', 'Dumbbells and incline bench', true, 'Keep wrists stacked over elbows the whole way.', 'Set the bench to a gentle incline and sit tall|Start with dumbbells beside your upper chest|Press up and together then lower slowly to a stretch'),
  ex('push-up', 'Push Up', 'Chest', 'Bodyweight', true, 'Your body stays one straight line from head to heels.', 'Place hands under shoulders and brace your stomach|Lower until your chest nearly touches the floor|Push the floor away until arms lock out'),
  ex('cable-fly', 'Cable Fly', 'Chest', 'Cable machine', false, 'Hug a big tree and keep a soft bend in elbows.', 'Stand tall with one handle in each hand at shoulder height|Bring hands together in front of your chest in a wide arc|Open slowly until you feel a gentle chest stretch'),
  ex('dips', 'Chest Dips', 'Chest', 'Dip bars', false, 'Lean a little forward so chest does more work.', 'Support yourself on the bars with arms straight|Lower until upper arms are near parallel to the floor|Press up without shrugging your shoulders'),
  ex('deadlift', 'Deadlift', 'Back', 'Barbell', false, 'Push the floor away and keep the bar close to legs.', 'Stand with the bar over mid foot and hinge to grip it|Brace hard and lift by driving hips and knees together|Stand tall then hinge back down with a flat back'),
  ex('pull-up', 'Pull Up', 'Back', 'Pull up bar', true, 'Pull elbows down to your ribs not behind you.', 'Hang from the bar with an overhand grip|Pull until your chin clears the bar|Lower slowly to straight arms without swinging'),
  ex('barbell-row', 'Barbell Row', 'Back', 'Barbell', false, 'Row to your lower ribs and keep your back flat.', 'Hinge forward holding the bar below your knees|Pull the bar into your stomach squeezing shoulder blades|Lower with control and keep your torso still'),
  ex('lat-pulldown', 'Lat Pulldown', 'Back', 'Cable machine', false, 'Chest tall and elbows drive down to your sides.', 'Sit with thighs pinned and grip the bar wide|Pull the bar to your upper chest|Let the bar rise slowly until arms are straight'),
  ex('seated-row', 'Seated Cable Row', 'Back', 'Cable machine', false, 'Finish each rep with shoulder blades pinched together.', 'Sit tall holding the handle with arms straight|Pull the handle to your belly keeping elbows close|Reach forward slowly without rounding your back'),
  ex('squat', 'Barbell Squat', 'Legs', 'Barbell and rack', false, 'Knees track over toes and chest stays proud.', 'Set the bar on your upper back and unrack with care|Sit down between your heels until thighs are near parallel|Drive through whole feet to stand tall'),
  ex('leg-press', 'Leg Press', 'Legs', 'Leg press machine', false, 'Never let your lower back curl off the pad.', 'Place feet shoulder width on the platform|Lower until knees bend near ninety degrees|Press away without locking knees hard'),
  ex('romanian-deadlift', 'Romanian Deadlift', 'Legs', 'Barbell or dumbbells', true, 'Hips travel back like closing a door behind you.', 'Hold weights in front of thighs with soft knees|Slide weights down legs while pushing hips back|Squeeze glutes to stand when hamstrings stretch'),
  ex('walking-lunge', 'Walking Lunge', 'Legs', 'Dumbbells or bodyweight', true, 'Take a long step and keep your torso tall.', 'Step forward and lower until both knees bend|Front thigh reaches near parallel to the floor|Push through the front foot into the next step'),
  ex('leg-curl', 'Lying Leg Curl', 'Legs', 'Leg curl machine', false, 'Curl with hamstrings and keep hips pressed down.', 'Lie face down with the pad above your heels|Curl heels toward your glutes|Lower slowly until legs are nearly straight'),
  ex('calf-raise', 'Standing Calf Raise', 'Legs', 'Machine or step', true, 'Pause at the top and stretch at the bottom.', 'Stand tall with balls of feet on a step edge|Rise onto toes as high as you can|Lower slowly below the step for a calf stretch'),
  ex('overhead-press', 'Overhead Press', 'Shoulders', 'Barbell or dumbbells', true, 'Squeeze glutes so your lower back stays quiet.', 'Hold weights at shoulder height with forearms vertical|Press overhead until arms are straight by your ears|Lower to shoulders with control'),
  ex('lateral-raise', 'Lateral Raise', 'Shoulders', 'Dumbbells', true, 'Lead with elbows and stop at shoulder height.', 'Stand tall holding light dumbbells by your sides|Raise arms out to the sides with soft elbows|Lower slowly without swinging your body'),
  ex('rear-delt-fly', 'Rear Delt Fly', 'Shoulders', 'Dumbbells or cables', true, 'Open your arms like wings and pinch shoulder blades.', 'Hinge forward with dumbbells hanging below chest|Raise arms out to the sides squeezing rear shoulders|Lower slowly and keep your neck relaxed'),
  ex('face-pull', 'Face Pull', 'Shoulders', 'Cable machine and rope', false, 'Pull the rope to your forehead with elbows high.', 'Set the cable near face height and grip the rope|Pull toward your face splitting the rope ends apart|Return slowly keeping shoulders down'),
  ex('barbell-curl', 'Barbell Curl', 'Arms', 'Barbell', false, 'Elbows stay pinned and only forearms move.', 'Hold the bar with palms up at thigh level|Curl the bar to shoulder height without leaning back|Lower slowly until arms are straight'),
  ex('hammer-curl', 'Hammer Curl', 'Arms', 'Dumbbells', true, 'Thumbs point up for the whole curl.', 'Hold dumbbells by your sides with neutral grip|Curl up keeping wrists straight and elbows still|Lower slowly to the start'),
  ex('triceps-pushdown', 'Triceps Pushdown', 'Arms', 'Cable machine', false, 'Lock elbows at your sides and press down hard.', 'Grip the bar or rope at chest height|Press down until arms are fully straight|Let it rise slowly until forearms are near parallel'),
  ex('overhead-extension', 'Overhead Triceps Extension', 'Arms', 'Dumbbell or cable', true, 'Elbows point forward and stay close to your head.', 'Hold one dumbbell overhead with both hands|Lower it behind your head with control|Extend arms straight without flaring elbows'),
  ex('incline-curl', 'Incline Dumbbell Curl', 'Arms', 'Dumbbells and incline bench', true, 'Let arms hang behind you for a deep biceps stretch.', 'Lie back on an incline bench holding dumbbells|Curl up while upper arms stay still|Lower slowly to a full stretch'),
  ex('plank', 'Plank', 'Core', 'Bodyweight', true, 'Squeeze glutes and ribs down like a zipper closing.', 'Rest on forearms with elbows under shoulders|Extend legs and make one straight line|Breathe steadily while holding the brace'),
  ex('dead-bug', 'Dead Bug', 'Core', 'Bodyweight', true, 'Your lower back stays gently pressed to the floor.', 'Lie on your back with arms up and knees bent|Lower opposite arm and leg slowly|Return and switch sides without arching'),
  ex('cable-crunch', 'Cable Crunch', 'Core', 'Cable machine and rope', false, 'Curl ribs toward pelvis instead of pulling with arms.', 'Kneel facing the cable holding rope by your head|Crunch down rounding your upper back|Rise slowly keeping hips still'),
  ex('hanging-leg-raise', 'Hanging Leg Raise', 'Core', 'Pull up bar', true, 'Lift with your stomach and avoid swinging.', 'Hang from the bar with a firm grip|Raise legs until thighs pass hip height|Lower slowly without rocking'),
  ex('russian-twist', 'Russian Twist', 'Core', 'Bodyweight or light weight', true, 'Turn your whole chest not just your arms.', 'Sit tall leaning back slightly with feet lifted or planted|Rotate your torso to one side with control|Rotate to the other side keeping hips still'),
  ex('mountain-climber', 'Mountain Climber', 'Core', 'Bodyweight', true, 'Hips stay level while knees drive forward fast.', 'Start in a high plank with hands under shoulders|Drive one knee toward your chest|Switch legs quickly while bracing your core'),
];

export function exerciseById(id: string): ExerciseDef | undefined {
  return EXERCISE_CATALOG.find((item) => item.id === id);
}

export function setsVolume(sets: { reps: number; weightKg?: number }[]): number {
  return sets.reduce((total, set) => total + Math.max(0, set.reps) * Math.max(0, set.weightKg ?? 0), 0);
}

export function exerciseVolume(exercise: WorkoutExercise): number {
  return setsVolume(exercise.sets);
}

export function workoutVolume(workout: WorkoutLog): number {
  return (workout.exercises ?? []).reduce((total, exercise) => total + exerciseVolume(exercise), 0);
}

export function workoutSets(workout: WorkoutLog): number {
  return (workout.exercises ?? []).reduce((total, exercise) => total + exercise.sets.length, 0);
}

export function workoutReps(workout: WorkoutLog): number {
  return (workout.exercises ?? []).reduce(
    (total, exercise) => total + exercise.sets.reduce((sum, set) => sum + Math.max(0, set.reps), 0),
    0,
  );
}

export function muscleVolumes(workouts: WorkoutLog[]): Record<MuscleGroup, number> {
  const totals = Object.fromEntries(MUSCLE_GROUPS.map((muscle) => [muscle, 0])) as Record<MuscleGroup, number>;
  for (const workout of workouts) {
    for (const exercise of workout.exercises ?? []) {
      const muscle = MUSCLE_GROUPS.find((item) => item.toLowerCase() === exercise.muscle.toLowerCase());
      if (!muscle) continue;
      const volume = exerciseVolume(exercise);
      totals[muscle] += volume > 0 ? volume : exercise.sets.reduce((sum, set) => sum + Math.max(0, set.reps), 0) * 10;
    }
  }
  return totals;
}

export function muscleCoverage(workouts: WorkoutLog[]): Record<MuscleGroup, number> {
  const volumes = muscleVolumes(workouts);
  const max = Math.max(0, ...Object.values(volumes));
  const coverage = Object.fromEntries(MUSCLE_GROUPS.map((muscle) => [muscle, 0])) as Record<MuscleGroup, number>;
  if (max <= 0) return coverage;
  for (const muscle of MUSCLE_GROUPS) coverage[muscle] = Math.round((volumes[muscle] / max) * 100);
  return coverage;
}

export function muscleBalancePercent(workouts: WorkoutLog[]): number {
  const coverage = Object.values(muscleCoverage(workouts));
  if (coverage.every((value) => value === 0)) return 0;
  const mean = coverage.reduce((sum, value) => sum + value, 0) / coverage.length;
  const spread = Math.sqrt(coverage.reduce((sum, value) => sum + (value - mean) ** 2, 0) / coverage.length);
  return Math.max(0, Math.min(100, Math.round(mean * (1 - spread / 100))));
}

export function lowCoverageMuscles(workouts: WorkoutLog[], threshold = 40): MuscleGroup[] {
  const coverage = muscleCoverage(workouts);
  if (Object.values(coverage).every((value) => value === 0)) return [...MUSCLE_GROUPS];
  return MUSCLE_GROUPS.filter((muscle) => coverage[muscle] < threshold);
}

export function radarValues(workouts: WorkoutLog[]): { muscle: MuscleGroup; value: number }[] {
  const coverage = muscleCoverage(workouts);
  return RADAR_ORDER.map((muscle) => ({ muscle, value: coverage[muscle] / 100 }));
}

export interface AnalyticsSummary {
  days: number;
  volumeKg: number;
  strengthSets: number;
  consistencyPercent: number;
  balancePercent: number;
  minutes: number;
  calories: number;
  sessions: number;
}

export function analyticsSummary(workouts: WorkoutLog[], timeframeDays: number, today: string): AnalyticsSummary {
  const start = shiftDate(today, -(timeframeDays - 1));
  const inRange = workouts.filter((workout) => workout.date >= start && workout.date <= today);
  const activeDays = new Set(inRange.map((workout) => workout.date)).size;
  const expectedDays = Math.max(1, Math.round(timeframeDays / 7) * 3);
  return {
    days: activeDays,
    volumeKg: Math.round(inRange.reduce((sum, workout) => sum + workoutVolume(workout), 0)),
    strengthSets: inRange.reduce((sum, workout) => sum + workoutSets(workout), 0),
    consistencyPercent: Math.min(100, Math.round((activeDays / expectedDays) * 100)),
    balancePercent: muscleBalancePercent(inRange),
    minutes: inRange.reduce((sum, workout) => sum + workout.minutes, 0),
    calories: inRange.reduce((sum, workout) => sum + workout.calories, 0),
    sessions: inRange.length,
  };
}

export function activityStreaks(workouts: WorkoutLog[], today: string): { current: number; best: number } {
  const days = [...new Set(workouts.map((workout) => workout.date))].sort();
  if (!days.length) return { current: 0, best: 0 };
  let best = 1;
  let run = 1;
  for (let index = 1; index < days.length; index += 1) {
    run = shiftDate(days[index - 1]!, 1) === days[index] ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const daySet = new Set(days);
  let cursor = daySet.has(today) ? today : shiftDate(today, -1);
  let current = 0;
  while (daySet.has(cursor)) {
    current += 1;
    cursor = shiftDate(cursor, -1);
  }
  return { current, best };
}

export interface TrainingDay {
  date: string;
  sets: number;
  volumeKg: number;
  exercises: number;
  minutes: number;
  sessions: number;
}

export function trainingDay(workouts: WorkoutLog[], date: string): TrainingDay {
  const dayWorkouts = workouts.filter((workout) => workout.date === date);
  return {
    date,
    sets: dayWorkouts.reduce((sum, workout) => sum + workoutSets(workout), 0),
    volumeKg: Math.round(dayWorkouts.reduce((sum, workout) => sum + workoutVolume(workout), 0)),
    exercises: dayWorkouts.reduce((sum, workout) => sum + (workout.exercises?.length ?? 0), 0),
    minutes: dayWorkouts.reduce((sum, workout) => sum + workout.minutes, 0),
    sessions: dayWorkouts.length,
  };
}

export function trainingCalendar(workouts: WorkoutLog[], today: string, days = 35): TrainingDay[] {
  return Array.from({ length: days }, (_, index) => trainingDay(workouts, shiftDate(today, index - (days - 1))));
}

export function volumeTrend(workouts: WorkoutLog[], today: string, days = 14): { date: string; volumeKg: number }[] {
  return Array.from({ length: days }, (_, index) => {
    const date = shiftDate(today, index - (days - 1));
    return { date, volumeKg: trainingDay(workouts, date).volumeKg };
  });
}

export function exerciseTotals(workouts: WorkoutLog[]): { name: string; muscle: string; sets: number; volumeKg: number }[] {
  const map = new Map<string, { name: string; muscle: string; sets: number; volumeKg: number }>();
  for (const workout of workouts) {
    for (const exercise of workout.exercises ?? []) {
      const current = map.get(exercise.name) ?? { name: exercise.name, muscle: exercise.muscle, sets: 0, volumeKg: 0 };
      current.sets += exercise.sets.length;
      current.volumeKg += exerciseVolume(exercise);
      map.set(exercise.name, current);
    }
  }
  return [...map.values()].map((item) => ({ ...item, volumeKg: Math.round(item.volumeKg) })).sort((a, b) => b.volumeKg - a.volumeKg);
}

export function findAppleHealthOverlap(
  workouts: WorkoutLog[],
  candidateStartIso: string,
  candidateMinutes: number,
): WorkoutLog | null {
  const start = new Date(candidateStartIso).getTime();
  if (!Number.isFinite(start) || candidateMinutes <= 0) return null;
  const end = start + candidateMinutes * 60000;
  for (const workout of workouts) {
    if (workout.source !== 'appleHealth') continue;
    const otherStart = new Date(workout.createdAt).getTime();
    if (!Number.isFinite(otherStart)) continue;
    const otherEnd = otherStart + Math.max(1, workout.minutes) * 60000;
    if (start < otherEnd && otherStart < end) return workout;
  }
  return null;
}

export function estimateStrengthCalories(minutes: number, weightKg: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0 || !Number.isFinite(weightKg) || weightKg <= 0) return 0;
  return Math.round((minutes / 60) * weightKg * 5);
}

function plannedExercise(def: ExerciseDef, goal: string): WorkoutExercise {
  const sets = goal === 'Build strength' ? 4 : goal === 'Lose fat' ? 3 : 3;
  const reps = goal === 'Build strength' ? 6 : goal === 'Lose fat' ? 14 : 10;
  return {
    exerciseId: def.id,
    name: def.name,
    muscle: def.muscle,
    sets: Array.from({ length: sets }, () => ({ reps, weightKg: 0 })),
  };
}

const SPLITS: Record<number, { name: string; muscles: MuscleGroup[] }[]> = {
  2: [
    { name: 'Full Body A', muscles: ['Legs', 'Chest', 'Back', 'Core'] },
    { name: 'Full Body B', muscles: ['Back', 'Shoulders', 'Legs', 'Arms'] },
  ],
  3: [
    { name: 'Push Day', muscles: ['Chest', 'Shoulders', 'Arms'] },
    { name: 'Pull Day', muscles: ['Back', 'Arms', 'Core'] },
    { name: 'Legs Day', muscles: ['Legs', 'Core'] },
  ],
  4: [
    { name: 'Upper Strength', muscles: ['Chest', 'Back', 'Shoulders'] },
    { name: 'Lower Strength', muscles: ['Legs', 'Core'] },
    { name: 'Upper Pump', muscles: ['Back', 'Chest', 'Arms'] },
    { name: 'Legs and Core', muscles: ['Legs', 'Core', 'Shoulders'] },
  ],
  5: [
    { name: 'Chest and Triceps', muscles: ['Chest', 'Arms'] },
    { name: 'Back and Biceps', muscles: ['Back', 'Arms'] },
    { name: 'Legs', muscles: ['Legs'] },
    { name: 'Shoulders', muscles: ['Shoulders', 'Core'] },
    { name: 'Full Body Pump', muscles: ['Chest', 'Back', 'Legs', 'Arms'] },
  ],
  6: [
    { name: 'Push A', muscles: ['Chest', 'Shoulders', 'Arms'] },
    { name: 'Pull A', muscles: ['Back', 'Arms'] },
    { name: 'Legs A', muscles: ['Legs', 'Core'] },
    { name: 'Push B', muscles: ['Shoulders', 'Chest', 'Arms'] },
    { name: 'Pull B', muscles: ['Back', 'Core'] },
    { name: 'Legs B', muscles: ['Legs', 'Arms'] },
  ],
};

const WEEKDAY_PATTERNS: Record<number, number[]> = {
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 5, 6],
  6: [1, 2, 3, 4, 5, 6],
};

export function buildWeeklyPlan(input: { gymAccess: boolean; daysPerWeek: number; goal: string }): WorkoutPlan {
  const days = Math.max(2, Math.min(6, Math.round(input.daysPerWeek)));
  const split = SPLITS[days]!;
  const weekdays = WEEKDAY_PATTERNS[days]!;
  const used = new Map<MuscleGroup, number>();
  const pick = (muscle: MuscleGroup): ExerciseDef => {
    const pool = EXERCISE_CATALOG.filter((item) => item.muscle === muscle && (input.gymAccess || item.homeFriendly));
    const index = used.get(muscle) ?? 0;
    used.set(muscle, index + 1);
    return pool[index % pool.length]!;
  };
  const sessions = split.map((session, index) => {
    const exercises: WorkoutExercise[] = [];
    for (const muscle of session.muscles) {
      exercises.push(plannedExercise(pick(muscle), input.goal));
      if (session.muscles.length <= 2) exercises.push(plannedExercise(pick(muscle), input.goal));
    }
    return {
      weekday: weekdays[index]!,
      name: session.name,
      muscles: session.muscles.join(' and '),
      exercises,
    };
  });
  return {
    id: `plan-${Date.now().toString(36)}`,
    name: `${input.goal} plan`,
    gymAccess: input.gymAccess,
    daysPerWeek: days,
    goal: input.goal,
    sessions,
    createdAt: new Date().toISOString(),
  };
}

export function templateSession(goal: string, gymAccess: boolean): { name: string; exercises: WorkoutExercise[] } {
  const muscles: MuscleGroup[] = goal === 'Upper body' ? ['Chest', 'Back', 'Shoulders', 'Arms'] : goal === 'Legs' ? ['Legs', 'Legs', 'Core'] : ['Legs', 'Chest', 'Back', 'Shoulders', 'Core'];
  const used = new Map<MuscleGroup, number>();
  const exercises = muscles.map((muscle) => {
    const pool = EXERCISE_CATALOG.filter((item) => item.muscle === muscle && (gymAccess || item.homeFriendly));
    const index = used.get(muscle) ?? 0;
    used.set(muscle, index + 1);
    return plannedExercise(pool[index % pool.length]!, 'Build muscle');
  });
  return { name: `${goal} template session`, exercises };
}

export function matchCatalogExercises(names: string[]): ExerciseDef[] {
  const found: ExerciseDef[] = [];
  for (const name of names) {
    const lower = name.toLowerCase().trim();
    const match = EXERCISE_CATALOG.find((item) => item.name.toLowerCase() === lower)
      ?? EXERCISE_CATALOG.find((item) => lower.includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(lower));
    if (match && !found.some((item) => item.id === match.id)) found.push(match);
  }
  return found;
}
