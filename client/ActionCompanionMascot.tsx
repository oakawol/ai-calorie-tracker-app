import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { useStableAnimatedValue } from './useStableAnimatedValue';
import { HOME_GREETING_ASSETS } from './homeGreetingPoseAssets';
import type { GreetingPose } from '../shared/homeGreetingPoses';

const SIZE = 52;
const MOTION_MS = 1320;

// Same 52dp companion tile as before; only one lightweight activity is
// mounted rather than decoding the entire 1152×3456 avatar atlas for a toast.
export default React.memo(function ActionCompanionMascot({ pose, active, reduced }: {
  pose: GreetingPose; active: boolean; reduced: boolean;
}) {
  const { colors } = useAppTheme();
  const { source, frames } = HOME_GREETING_ASSETS[pose];
  const progress = useStableAnimatedValue(0);
  const started = useRef(false);
  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(0);
    if (!active || reduced || started.current) return;
    started.current = true;
    const animation = Animated.timing(progress, {
      toValue: 1, duration: MOTION_MS, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    });
    animation.start();
    return () => { started.current = false; animation.stop(); progress.stopAnimation(); progress.setValue(0); };
  }, [active, pose, progress, reduced]);
  const frameOffset = useMemo(() => {
    if (frames <= 1 || reduced || !active) return 0;
    const count = frames * 2;
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let i = 0; i < count; i++) {
      inputRange.push(i / count, (i + 1) / count - 0.0001);
      const x = -(i % frames) * SIZE;
      outputRange.push(x, x);
    }
    inputRange.push(1);
    outputRange.push(0);
    return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  }, [active, frames, progress, reduced]);
  const lift = useMemo(() => reduced || !active || frames > 1 ? 0
    : progress.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -1.8, 0, -1.8, 0] }),
  [active, frames, progress, reduced]);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: SIZE, height: SIZE, borderRadius: 14, backgroundColor: '#FFF3D6',
        borderWidth: 1, borderColor: colors.line, overflow: 'hidden', flexShrink: 0 }}>
      <Animated.View style={{ width: SIZE, height: SIZE, transform: [{ translateY: lift }] }}>
        <Animated.Image source={source} fadeDuration={0} resizeMode="stretch"
          style={{ position: 'absolute', top: 0, left: 0, width: SIZE * frames, height: SIZE,
            transform: [{ translateX: frameOffset }] }} />
      </Animated.View>
    </View>
  );
});
