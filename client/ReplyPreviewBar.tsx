import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect } from 'react';
import { Animated, ViewStyle } from 'react-native';

export default function ReplyPreviewBar({ style, children }: { style?: ViewStyle; children: React.ReactNode }) {
  const progress = useStableAnimatedValue(0);
  useEffect(() => {
    Animated.spring(progress, { toValue: 1, damping: 17, stiffness: 260, mass: 0.78, useNativeDriver: true }).start();
  }, [progress]);
  return (
    <Animated.View style={[style, {
      opacity: progress,
      transform: [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
      ],
    }]}>
      {children}
    </Animated.View>
  );
}
