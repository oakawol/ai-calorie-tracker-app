import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useAppTheme } from '../src/theme/ThemeContext';
import { useMotionAppState, useReducedMotion } from './motionEnvironment';

/** A compact water-level indicator. Only a changed value animates: no SVG
 * path recomputation or decorative loops on the continuously visible Home tab. */
export default function HydrationLiquid({ fraction, active = true }: { fraction: number; active?: boolean }) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const appActive = useMotionAppState() === 'active';
  const safe = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  const level = useSharedValue(safe);

  useEffect(() => {
    cancelAnimation(level);
    if (!active || !appActive || reducedMotion) {
      level.value = safe;
      return;
    }
    level.value = withTiming(safe, { duration: 350, easing: Easing.out(Easing.cubic) });
    return () => cancelAnimation(level);
  }, [active, appActive, level, reducedMotion, safe]);

  const animatedStyle = useAnimatedStyle(() => ({
    width: `${level.value * 100}%` as `${number}%`,
  }));

  return (
    <View
      accessibilityLabel="Hydration level"
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safe * 100) }}
      style={{ height: 6, overflow: 'hidden', borderRadius: 3, backgroundColor: colors.cardInner }}
    >
      <Animated.View style={[{ height: 6, borderRadius: 3, backgroundColor: colors.blue }, animatedStyle]} />
    </View>
  );
}
