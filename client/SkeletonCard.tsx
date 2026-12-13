import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { C, Card } from './ui';

interface SkeletonCardProps {
  lines?: number;
}

export default function SkeletonCard({ lines = 3 }: SkeletonCardProps) {
  const opacity = useSharedValue(0.35);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.75, { duration: 750 }),
        withTiming(0.35, { duration: 750 })
      ),
      -1,
      true
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Card>
      <View style={{ gap: 10 }}>
        {Array.from({ length: lines }, (_, i) => (
          <Animated.View
            key={i}
            style={[
              animatedStyle,
              {
                height: i === 0 ? 18 : 12,
                width: i === 0 ? '55%' : i === lines - 1 ? '70%' : '92%',
                borderRadius: 8,
                backgroundColor: C.cardInner,
              },
            ]}
          />
        ))}
      </View>
    </Card>
  );
}
