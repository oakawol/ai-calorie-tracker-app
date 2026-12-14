import type { ExerciseDef, MuscleGroup } from '../../shared/workouts';

/** Detailed muscle zones used for figure highlighting and the front/back map. */
export type MuscleZone =
  | 'chest' | 'back' | 'traps' | 'shoulders' | 'biceps' | 'triceps' | 'forearms'
  | 'abs' | 'obliques' | 'glutes' | 'quads' | 'hamstrings' | 'calves';

export const ZONE_LABELS: Record<MuscleZone, string> = {
  chest: 'Chest', back: 'Back / lats', traps: 'Traps', shoulders: 'Shoulders',
  biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', abs: 'Abs',
  obliques: 'Obliques', glutes: 'Glutes', quads: 'Quads', hamstrings: 'Hamstrings',
  calves: 'Calves',
};

export const ZONE_GROUP: Record<MuscleZone, MuscleGroup> = {
  chest: 'Chest', back: 'Back', traps: 'Back', shoulders: 'Shoulders',
  biceps: 'Arms', triceps: 'Arms', forearms: 'Arms', abs: 'Core', obliques: 'Core',
  glutes: 'Legs', quads: 'Legs', hamstrings: 'Legs', calves: 'Legs',
};

/** Movement patterns the parametric figure knows how to perform. */
export type MovementPattern =
  | 'bench-press' | 'incline-press' | 'decline-press' | 'chest-fly' | 'machine-press'
  | 'push-up' | 'push-up-wide' | 'push-up-diamond' | 'push-up-decline' | 'push-up-incline'
  | 'push-up-knee' | 'push-up-wall' | 'pike-push-up' | 'hindu-push-up' | 'archer-push-up'
  | 'clap-push-up' | 'one-arm-push-up' | 'dip' | 'bench-dip'
  | 'deadlift' | 'hinge' | 'kettlebell-swing' | 'pull-up' | 'lat-pulldown' | 'barbell-row'
  | 'seated-row' | 'one-arm-row' | 'inverted-row' | 'straight-arm-pulldown' | 'superman'
  | 'squat' | 'goblet-squat' | 'leg-press' | 'hack-squat' | 'leg-extension' | 'leg-curl'
  | 'lunge' | 'split-squat' | 'step-up' | 'glute-bridge' | 'hip-thrust' | 'calf-raise'
  | 'seated-calf' | 'wall-sit' | 'jump-squat' | 'lateral-lunge' | 'nordic-curl'
  | 'donkey-kick' | 'fire-hydrant' | 'hip-abduction' | 'cable-kickback' | 'hamstring-slide'
  | 'overhead-press' | 'lateral-raise' | 'front-raise' | 'rear-fly' | 'face-pull'
  | 'upright-row' | 'shrug' | 'landmine-press'
  | 'curl' | 'preacher-curl' | 'concentration-curl' | 'triceps-pushdown'
  | 'overhead-extension' | 'skull-crusher' | 'kickback'
  | 'plank' | 'side-plank' | 'shoulder-tap' | 'dead-bug' | 'bird-dog' | 'crunch'
  | 'sit-up' | 'bicycle' | 'reverse-crunch' | 'lying-leg-raise' | 'hanging-raise'
  | 'russian-twist' | 'mountain-climber' | 'burpee' | 'hollow-hold' | 'flutter-kick'
  | 'ab-wheel' | 'woodchopper' | 'pallof' | 'jumping-jack' | 'high-knees'
  | 'inchworm' | 'bear-crawl' | 'floor-press' | 'chest-supported-row' | 'incline-curl'
  | 'seated-leg-curl' | 'handstand-push-up' | 'hip-adduction';

/** Equipment drawn around the figure for a movement. */
export type EquipmentKind =
  | 'barbell-rack' | 'barbell' | 'dumbbells' | 'dumbbell' | 'kettlebell'
  | 'cable-high' | 'cable-low' | 'cable-rope' | 'cable-cross' | 'machine'
  | 'leg-press' | 'bench' | 'incline-bench' | 'decline-bench' | 'pullup-bar'
  | 'dip-bars' | 'floor' | 'wall' | 'step' | 'box' | 'chair' | 'band'
  | 'ab-wheel' | 'smith' | 'pec-deck' | 'lat-machine' | 'row-machine'
  | 'leg-machine' | 'calf-machine' | 'landmine' | 'none';

export type ExerciseVariant =
  | 'wide' | 'close' | 'neutral' | 'chin-up' | 'assisted' | 'negative'
  | 'weighted' | 'single-leg' | 'alternating' | 'rope' | 'ez-bar';

export interface ExerciseEntry extends ExerciseDef {
  pattern: MovementPattern;
  equipmentKind: EquipmentKind;
  /** First zone is the prime mover, the rest assist. */
  zones: MuscleZone[];
  variant?: ExerciseVariant;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  setting: 'Home' | 'Gym' | 'Home or gym';
}
