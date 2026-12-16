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
      source={SOURCES[kind]}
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
