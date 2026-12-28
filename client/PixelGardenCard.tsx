import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useIsFocused } from 'expo-router';
import Svg, { Rect } from 'react-native-svg';
import { useAppTheme } from '../src/theme/ThemeContext';
import { computeDailyQuests, type CropStage, type DailyQuest } from '../src/utils/dailyQuests';
import { hapticStreakMilestone, hapticTabSelect } from '../src/utils/haptics';
import { Card, s } from './ui';
import { FeedbackPressable, useReducedMotion } from './Motion';
import { useMotionAppState } from './motionEnvironment';

const STAGE_LABEL: Record<CropStage, string> = {
  0: 'Seed',
  1: 'Sprout',
  2: 'Bloom',
  3: 'Golden Harvest',
};

const PixelCrop = React.memo(function PixelCrop({ stage, color, pulseAllowed }: { stage: CropStage; color: string; pulseAllowed: boolean }) {
  const stem = '#4ADE80';
  const leaf = '#22C55E';
  const soil = '#5C4033';
  const soilTop = '#7C5846';
  const pulse = useSharedValue(1);

  useEffect(() => {
    // Visited tabs stay attached while hidden, so the harvest pulse must
    // stop on blur instead of looping behind another tab.
    if (pulseAllowed) {
      pulse.value = withRepeat(withSequence(withTiming(1.08, { duration: 900 }), withTiming(1, { duration: 900 })), -1, true);
    } else {
      cancelAnimation(pulse);
      pulse.value = 1;
    }
    return () => cancelAnimation(pulse);
  }, [pulse, pulseAllowed]);

  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  return (
    <Animated.View style={animStyle}>
    <Svg width={44} height={44} viewBox="0 0 12 12">
      {/* Soil bed */}
      <Rect x={1} y={9} width={10} height={2} fill={soil} />
      <Rect x={2} y={8} width={8} height={1} fill={soilTop} />

      {stage === 0 && (
        <>
          <Rect x={5} y={7} width={2} height={1} fill="#D97706" />
        </>
      )}

      {stage === 1 && (
        <>
          <Rect x={5} y={6} width={2} height={2} fill={stem} />
          <Rect x={4} y={5} width={2} height={1} fill={leaf} />
          <Rect x={6} y={5} width={2} height={1} fill={leaf} />
        </>
      )}

      {stage === 2 && (
        <>
          <Rect x={5} y={4} width={2} height={4} fill={stem} />
          <Rect x={3} y={5} width={2} height={1} fill={leaf} />
          <Rect x={7} y={5} width={2} height={1} fill={leaf} />
          <Rect x={4} y={2} width={4} height={2} fill={color} />
        </>
      )}

      {stage === 3 && (
        <>
          <Rect x={5} y={4} width={2} height={4} fill={stem} />
          <Rect x={3} y={6} width={2} height={1} fill={leaf} />
          <Rect x={7} y={6} width={2} height={1} fill={leaf} />
          <Rect x={4} y={1} width={4} height={4} fill={color} />
          <Rect x={5} y={2} width={2} height={2} fill="#FFFBEB" />
          <Rect x={2} y={2} width={1} height={1} fill="#FDE047" />
          <Rect x={9} y={2} width={1} height={1} fill="#FDE047" />
        </>
      )}
    </Svg>
    </Animated.View>
  );
});

interface PixelGardenCardProps {
  calories: number;
  calorieGoal: number;
  protein: number;
  proteinGoal: number;
  waterMl: number;
  waterGoalMl?: number;
  waterIsFloor?: boolean;
  waterUnit?: 'ml' | 'floz';
  mealsLogged: number;
}

function PixelGardenCard({
  calories,
  calorieGoal,
  protein,
  proteinGoal,
  waterMl,
  waterGoalMl,
  waterIsFloor,
  waterUnit,
  mealsLogged,
}: PixelGardenCardProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  // All four crops share the same presentation environment.
  const focused = useIsFocused();
  const appActive = useMotionAppState() === 'active';
  const visible = focused && appActive;
  const reducedMotion = useReducedMotion(true);
  const { quests, completedCount } = useMemo(
    () => computeDailyQuests({
      calories,
      calorieGoal,
      protein,
      proteinGoal,
      waterMl,
      waterGoalMl,
      waterIsFloor,
      waterUnit,
      mealsLogged,
    }),
    [calories, calorieGoal, protein, proteinGoal, waterMl, waterGoalMl, waterIsFloor, waterUnit, mealsLogged],
  );
  const [selected, setSelected] = useState<DailyQuest | null>(quests[0] ?? null);
  const celebratedRef = useRef(false);

  useEffect(() => {
    if (completedCount === 4 && !celebratedRef.current) {
      celebratedRef.current = true;
      // Consume hidden completions silently, without replaying on return.
      if (visible) void hapticStreakMilestone();
    } else if (completedCount < 4) {
      celebratedRef.current = false;
    }
  }, [completedCount, visible]);

  const activeQuest = quests.find((q) => q.id === selected?.id) ?? quests[0]!;

  const isOled = colors.bg === '#000000';

  return (
    <Card>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[s.label, { color: colors.text }]}>Cozy Pixel Garden</Text>
          <Text style={[s.sub, { color: colors.muted }]}>
            {completedCount === 4
              ? '4/4 Golden Harvest complete!'
              : `${completedCount}/4 Daily Quests harvested`}
          </Text>
        </View>
        <View style={[s.pill, { backgroundColor: `${colors.coral}20` }]}>
          <Text style={{ color: colors.coral, fontSize: 12, fontWeight: '700' }}>
            {completedCount}/4
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: compact ? 6 : 8 }}>
        {quests.map((q) => {
          const isSelected = activeQuest.id === q.id;
          return (
            <FeedbackPressable
              key={q.id}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`Quest ${q.title}`}
              onPress={() => {
                void hapticTabSelect();
                setSelected(q);
              }}
              style={{
                flex: 1,
                minWidth: 0,
                alignItems: 'center',
                paddingVertical: 10,
                paddingHorizontal: 4,
                borderRadius: 14,
                backgroundColor: isSelected ? (isOled ? 'rgba(255,107,74,0.18)' : 'rgba(232,93,4,0.11)') : (isOled ? 'rgba(255,255,255,0.04)' : colors.cardInner),
                borderWidth: isSelected ? 1.5 : 1,
                borderColor: isSelected ? colors.coral : colors.line,
                gap: 4,
              }}
            >
              {isSelected && (
                <View style={{ position: 'absolute', top: 5, right: 5, width: 18, height: 18, borderRadius: 6, backgroundColor: colors.coral, borderColor: colors.coral, borderWidth: 1, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-7deg' }] }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>✓</Text>
                </View>
              )}
              <PixelCrop stage={q.stage} color={q.cropColor} pulseAllowed={q.stage === 3 && !reducedMotion && focused && appActive} />
              <Text numberOfLines={2} style={{ color: isSelected ? colors.coral : colors.text, fontSize: 10, lineHeight: 13, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>
                {q.cropName}
              </Text>
            </FeedbackPressable>
          );
        })}
      </View>

      <View
        style={{
          backgroundColor: colors.cardInner,
          borderRadius: 12,
          padding: 12,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
            {activeQuest.title} · {STAGE_LABEL[activeQuest.stage]}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{activeQuest.detail}</Text>
        </View>
        <Text style={{ color: activeQuest.completed ? colors.green : colors.coral, fontSize: 12, fontWeight: '700' }}>
          {activeQuest.completed ? 'Done ✓' : `${activeQuest.progressIsFloor ? '≥' : ''}${Math.round(activeQuest.progress * 100)}%`}
        </Text>
      </View>
    </Card>
  );
}

export default React.memo(PixelGardenCard);
