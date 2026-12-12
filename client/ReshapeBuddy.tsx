import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { hapticTabSelect } from '../src/utils/haptics';
import { getCompanionTimeState } from '../src/services/companionAI';
import { C, Card } from './ui';

export type BuddyMood = 'sleepy' | 'happy' | 'flexing' | 'hydrated' | 'festive';

interface ReshapeBuddyProps {
  mood: BuddyMood;
  streak: number;
  onPress?: () => void;
}

const MOOD_COPY: Record<BuddyMood, { color: string; line: string; badge: string }> = {
  sleepy: {
    color: '#94A3B8',
    line: 'Ready when you are! Log your first meal.',
    badge: '💤 Waiting',
  },
  happy: {
    color: C.coral,
    line: 'Nice rhythm today! Keep nourishing.',
    badge: '✨ On Track',
  },
  flexing: {
    color: C.green,
    line: 'Protein goal crushed! Gains locked in.',
    badge: '💪 Protein Hit',
  },
  hydrated: {
    color: C.blue,
    line: 'Hydrated & glowing! Great balance.',
    badge: '💧 Hydrated',
  },
  festive: {
    color: C.yellow,
    line: 'Festive vibes! Enjoy mindfully today.',
    badge: '🎉 Festive',
  },
};

export default function ReshapeBuddy({ mood, streak, onPress }: ReshapeBuddyProps) {
  const floatY = useSharedValue(0);
  const scale = useSharedValue(1);
  const [taps, setTaps] = useState(0);
  const timeInfo = getCompanionTimeState();
  const effectiveMood: BuddyMood = timeInfo.state === 'sleepy' && mood !== 'festive' ? 'sleepy' : mood;

  useEffect(() => {
    floatY.value = withRepeat(
      withSequence(
        withTiming(-4, { duration: 1100 }),
        withTiming(0, { duration: 1100 })
      ),
      -1,
      true
    );
  }, [floatY]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }, { scale: scale.value }],
  }));

  const info = MOOD_COPY[effectiveMood];

  const handleTap = () => {
    void hapticTabSelect();
    setTaps((t) => t + 1);
    scale.value = withSequence(
      withSpring(1.14, { damping: 8, stiffness: 260 }),
      withSpring(1, { damping: 12, stiffness: 200 })
    );
    onPress?.();
  };

  return (
    <Card style={{ paddingVertical: 14 }}>
      <Pressable
        accessibilityLabel="Tap Reshape Buddy"
        onPress={handleTap}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}
      >
        <Animated.View style={animStyle}>
          <Svg width={56} height={56} viewBox="0 0 56 56">
            <Circle cx={28} cy={28} r={24} fill={`${info.color}22`} stroke={info.color} strokeWidth={2.5} />
            {effectiveMood === 'sleepy' ? (
              <>
                <Path d="M18 25 Q21 28 24 25" stroke={C.text} strokeWidth={2.2} strokeLinecap="round" fill="none" />
                <Path d="M32 25 Q35 28 38 25" stroke={C.text} strokeWidth={2.2} strokeLinecap="round" fill="none" />
                <Circle cx={28} cy={35} r={2.5} fill={C.text} />
              </>
            ) : (
              <>
                <Circle cx={21} cy={24} r={2.6} fill={C.text} />
                <Circle cx={35} cy={24} r={2.6} fill={C.text} />
                <Path
                  d="M21 33 Q28 39 35 33"
                  stroke={C.text}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}
            <Circle cx={16} cy={30} r={2.4} fill="#FF6B4A66" />
            <Circle cx={40} cy={30} r={2.4} fill="#FF6B4A66" />
          </Svg>
        </Animated.View>

        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: info.color, fontSize: 12, fontWeight: '700' }}>{info.badge}</Text>
            {streak > 0 && (
              <Text style={{ color: C.muted, fontSize: 12 }}>· 🔥 {streak}d</Text>
            )}
            <Text style={{ color: C.muted, fontSize: 11 }}>· Tap to chat 💬</Text>
          </View>
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>
            {timeInfo.state === 'sleepy'
              ? timeInfo.greeting
              : taps > 0 && taps % 3 === 0
                ? 'Hehe, that tickles! Keep logging!'
                : info.line}
          </Text>
        </View>
      </Pressable>
    </Card>
  );
}
