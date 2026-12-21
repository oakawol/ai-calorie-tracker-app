import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text } from 'react-native';
import {
  LAST_SEEN_ISLAND_EXPAND_MS,
  LAST_SEEN_ISLAND_HOLD_MS,
  LAST_SEEN_ISLAND_SHRINK_MS,
} from '../shared/androidLastSeenIsland';
import { useReducedMotion } from './Motion';

interface AndroidLastSeenIslandProps {
  label: string;
  top: number;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
}

/**
 * One shot Dynamic Island style drop under the Android chat header.
 * Transform and opacity only on the native driver, so the message list
 * never reflows and the animation cannot jank the JS thread. The pill
 * removes itself after shrinking back.
 */
export default function AndroidLastSeenIsland({
  label,
  top,
  backgroundColor,
  borderColor,
  textColor,
}: AndroidLastSeenIslandProps) {
  const progress = useStableAnimatedValue(0);
  const [visible, setVisible] = useState(true);
  const reduced = useReducedMotion();

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.timing(progress, {
        toValue: 1,
        duration: reduced ? 120 : LAST_SEEN_ISLAND_EXPAND_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.delay(LAST_SEEN_ISLAND_HOLD_MS),
      Animated.timing(progress, {
        toValue: 0,
        duration: reduced ? 120 : LAST_SEEN_ISLAND_SHRINK_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setVisible(false);
    });
    return () => animation.stop();
  }, [progress, reduced]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.wrap,
        {
          top,
          opacity: progress,
          transform: reduced
            ? []
            : [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-28, 0],
                  }),
                },
                {
                  scaleX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.8, 1],
                  }),
                },
                {
                  scaleY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.7, 1],
                  }),
                },
              ],
        },
      ]}
    >
      <Animated.View style={[styles.pill, { backgroundColor, borderColor }]}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.15}
          style={[styles.label, { color: textColor }]}
        >
          {label}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 41,
    elevation: 13,
    alignItems: 'center',
  },
  pill: {
    maxWidth: '94%',
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 8,
  },
  label: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '800',
    includeFontPadding: false,
    textAlign: 'center',
  },
});
