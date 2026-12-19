import React from 'react';
import LottiePlayer from './LottiePlayer';

export type PhaseOneAnimationKind =
  | 'goalCelebration'
  | 'mealCheck'
  | 'footprints'
  | 'waterDrop'
  | 'streakFlame'
  | 'aiThinking'
  | 'scanner';

// Each animation JSON is required only when its kind first renders.
// The tab header flame is on the startup path; the other six files
// must not be evaluated just because this module was imported.
const LOADERS: Record<PhaseOneAnimationKind, () => unknown> = {
  goalCelebration: () => require('../assets/animations/goal-celebration.json'),
  mealCheck: () => require('../assets/animations/meal-check.json'),
  footprints: () => require('../assets/animations/footprints.json'),
  waterDrop: () => require('../assets/animations/water-drop.json'),
  streakFlame: () => require('../assets/animations/streak-flame.json'),
  aiThinking: () => require('../assets/animations/ai-thinking.json'),
  scanner: () => require('../assets/animations/scanner.json'),
};

const loadedSources = new Map<PhaseOneAnimationKind, unknown>();

function sourceFor(kind: PhaseOneAnimationKind): unknown {
  let source = loadedSources.get(kind);
  if (source === undefined) {
    source = LOADERS[kind]();
    loadedSources.set(kind, source);
  }
  return source;
}

const STILL_PROGRESS: Record<PhaseOneAnimationKind, number> = {
  goalCelebration: 0.82,
  mealCheck: 0.9,
  footprints: 0.72,
  waterDrop: 0.5,
  streakFlame: 0.5,
  aiThinking: 0.42,
  scanner: 0.45,
};

export default React.memo(function PhaseOneAnimation({
  kind,
  size = 40,
  width,
  height,
  active = true,
  loop = true,
  speed = 1,
  fallback = null,
  onFinish,
}: {
  kind: PhaseOneAnimationKind;
  size?: number;
  width?: number;
  height?: number;
  active?: boolean;
  loop?: boolean;
  speed?: number;
  fallback?: React.ReactNode;
  onFinish?: () => void;
}) {
  return (
    <LottiePlayer
      source={sourceFor(kind)}
      sourceKey={`phase1:${kind}`}
      width={width ?? size}
      height={height ?? size}
      active={active}
      loop={loop}
      speed={speed}
      stillProgress={STILL_PROGRESS[kind]}
      fallback={fallback}
      onFinish={onFinish}
    />
  );
});
