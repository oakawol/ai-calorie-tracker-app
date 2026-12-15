import React, { useEffect } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
  type SharedValue,
} from 'react-native-reanimated';
import { useAppTheme } from '../src/theme/ThemeContext';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const WIDTH = 300;
const HEIGHT = 96;

function wavePath(level: number, phase: number, amplitude: number, wavelength: number): string {
  'worklet';
  const surface = HEIGHT * (1 - level);
  let d = `M 0 ${HEIGHT} L 0 ${surface.toFixed(2)}`;
  for (let x = 0; x <= WIDTH; x += 15) {
    const y = surface + Math.sin((x / wavelength) * Math.PI * 2 + phase) * amplitude;
    d += ` L ${x} ${y.toFixed(2)}`;
  }
  d += ` L ${WIDTH} ${HEIGHT} Z`;
  return d;
}

function Bubble({ x, radius, offset, level, phase }: {
  x: number; radius: number; offset: number;
  level: SharedValue<number>; phase: SharedValue<number>;
}) {
  const animatedProps = useAnimatedProps(() => {
    const cycle = (phase.value + offset) % 1;
    const surface = HEIGHT * (1 - level.value);
    const depth = Math.max(0, HEIGHT - surface - 8);
    return {
      cy: HEIGHT - 6 - cycle * depth,
      cx: x + Math.sin((cycle + offset) * Math.PI * 4) * 3,
      opacity: level.value > 0.04 ? Math.sin(cycle * Math.PI) * 0.55 : 0,
    };
  });
  return <AnimatedCircle r={radius} fill="#FFFFFF" animatedProps={animatedProps} />;
}

export default function HydrationLiquid({ fraction, active = true }: { fraction: number; active?: boolean }) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const safe = Math.max(0, Math.min(1, fraction));
  const level = useSharedValue(safe);
  const wavePhase = useSharedValue(0);
  const bubblePhase = useSharedValue(0);

  useEffect(() => {
    level.value = withTiming(safe, { duration: reducedMotion ? 0 : 900, easing: Easing.out(Easing.cubic) });
  }, [safe, level, reducedMotion]);

  useEffect(() => {
    if (reducedMotion || !active) {
      cancelAnimation(wavePhase);
      cancelAnimation(bubblePhase);
      return;
    }
    wavePhase.value = withRepeat(withTiming(Math.PI * 2, { duration: 4200, easing: Easing.linear }), -1, false);
    bubblePhase.value = withRepeat(withTiming(1, { duration: 5200, easing: Easing.linear }), -1, false);
    return () => {
      cancelAnimation(wavePhase);
      cancelAnimation(bubblePhase);
    };
  }, [active, wavePhase, bubblePhase, reducedMotion]);

  const backWave = useAnimatedProps(() => ({
    d: wavePath(level.value, wavePhase.value * 0.7 + 1.6, reducedMotion ? 0 : 3.2, 150),
  }));
  const frontWave = useAnimatedProps(() => ({
    d: wavePath(level.value, wavePhase.value, reducedMotion ? 0 : 4.2, 110),
  }));

  return (
    <View
      accessibilityLabel="Hydration level"
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safe * 100) }}
      style={{ height: HEIGHT, overflow: 'hidden', borderRadius: 18, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line }}
    >
      <Svg width="100%" height={HEIGHT} preserveAspectRatio="none" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        <AnimatedPath fill={colors.blue} opacity={0.28} animatedProps={backWave} />
        <AnimatedPath fill={colors.blue} opacity={0.5} animatedProps={frontWave} />
        <Bubble x={52} radius={3.4} offset={0.1} level={level} phase={bubblePhase} />
        <Bubble x={118} radius={2.4} offset={0.45} level={level} phase={bubblePhase} />
        <Bubble x={176} radius={4} offset={0.7} level={level} phase={bubblePhase} />
        <Bubble x={238} radius={2.8} offset={0.28} level={level} phase={bubblePhase} />
      </Svg>
    </View>
  );
}
