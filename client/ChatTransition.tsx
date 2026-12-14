import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { hapticTabSelect } from '../src/utils/haptics';

export default function ChatTransition({ leaving, onExited, children }: { leaving: boolean; onExited?: () => void; children: React.ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let alive = true;
    void hapticTabSelect();
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!alive) return;
      Animated.timing(progress, { toValue: 1, duration: reduced ? 120 : 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }).catch(() => Animated.timing(progress, { toValue: 1, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start());
    return () => { alive = false; };
  }, [progress]);
  useEffect(() => {
    if (!leaving) return;
    void hapticTabSelect();
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      Animated.timing(progress, { toValue: 0, duration: reduced ? 100 : 380, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(({ finished }) => { if (finished) onExited?.(); });
    }).catch(() => onExited?.());
  }, [leaving, onExited, progress]);
  return <Animated.View style={{ flex: 1, opacity: progress.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.72, 1] }),
    transform: [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [54, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.975, 1] }) },
    ] }}>
    <View style={{ flex: 1 }}>{children}</View>
  </Animated.View>;
}
