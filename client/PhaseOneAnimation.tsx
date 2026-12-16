import React from 'react';
import LottiePlayer, { type LottieMotion } from './LottiePlayer';

export type PhaseOneAnimationKind =
  | 'goalCelebration'
  | 'mealCheck'
  | 'footprints'
  | 'waterDrop'
  | 'streakFlame'
  | 'aiThinking'
  | 'scanner';

const SOURCES: Record<PhaseOneAnimationKind, unknown> = {
  goalCelebration: require('../assets/animations/goal-celebration.json'),
  mealCheck: require('../assets/animations/meal-check.json'),
  footprints: require('../assets/animations/footprints.json'),
  waterDrop: require('../assets/animations/water-drop.json'),
  streakFlame: require('../assets/animations/streak-flame.json'),
  aiThinking: require('../assets/animations/ai-thinking.json'),
  scanner: require('../assets/animations/scanner.json'),
};

const STILL_PROGRESS: Record<PhaseOneAnimationKind, number> = {
  goalCelebration: 0.82,
  mealCheck: 0.9,
  footprints: 0.72,
  waterDrop: 0.5,
  streakFlame: 0.5,
  aiThinking: 0.42,
  scanner: 0.45,
};

// Strong clearly visible motion per moment. The streak flame keeps burning.
const MOTION: Record<PhaseOneAnimationKind, LottieMotion> = {
  goalCelebration: 'pulse',
  mealCheck: 'pulse',
  footprints: 'march',
  waterDrop: 'bob',
  streakFlame: 'burn',
  aiThinking: 'pulse',
  scanner: 'bob',
};

const SPEED: Record<PhaseOneAnimationKind, number> = {
  goalCelebration: 1.15,
  mealCheck: 1.25,
  footprints: 1.6,
  waterDrop: 1.5,
  streakFlame: 1.7,
  aiThinking: 1.5,
  scanner: 1.6,
};

export default React.memo(function PhaseOneAnimation({
  kind,
  size = 40,
  width,
  height,
  active = true,
  loop = true,
  speed,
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
      source={SOURCES[kind]}
      sourceKey={`phase1:${kind}`}
      width={width ?? size}
      height={height ?? size}
      active={active}
      loop={loop}
      speed={speed ?? SPEED[kind]}
      motion={MOTION[kind]}
      stillProgress={STILL_PROGRESS[kind]}
      fallback={fallback}
      onFinish={onFinish}
    />
  );
});
