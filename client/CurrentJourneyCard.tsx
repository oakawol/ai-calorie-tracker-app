import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import PencilLine from 'lucide-react-native/icons/pencil-line';
import Plus from 'lucide-react-native/icons/plus';
import Star from 'lucide-react-native/icons/star';
import TrendingDown from 'lucide-react-native/icons/trending-down';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticStrongSelection } from '../src/utils/haptics';
import { C, Progress, s } from './ui';
import { bulkPlan } from '../shared/pace';
import { formatWeightKg, weeklyRateValueKg } from '../shared/appSettingsLogic';
import { FeedbackPressable } from './Motion';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export type JourneyGoal = 'lose' | 'gain' | 'maintain';

// Built once instead of on every call and every render.
const JOURNEY_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const JOURNEY_NUMBER_FORMAT = new Intl.NumberFormat();

export function friendlyJourneyDate(value: string | null): string {
  if (!value) return 'Set your pace';
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return 'Set your pace';
  return JOURNEY_DATE_FORMAT.format(date);
}

export function journeyProgress(startWeight: number, latestWeight: number, goalWeight: number): number {
  if (![startWeight, latestWeight, goalWeight].every(value => Number.isFinite(value) && value >= 30 && value <= 400)) return 0;
  const total = startWeight - goalWeight;
  if (Math.abs(total) < 0.05) return Math.abs(latestWeight - goalWeight) <= 0.05 ? 1 : 0;
  return Math.min(1, Math.max(0, (startWeight - latestWeight) / total));
}

export function journeyGoalReached(goal: JourneyGoal, latestWeight: number, goalWeight: number): boolean {
  if (![latestWeight, goalWeight].every(value => Number.isFinite(value) && value >= 30 && value <= 400)) return false;
  // Overshooting past the goal in the journey direction still counts.
  if (goal === 'lose') return latestWeight <= goalWeight + 0.05;
  if (goal === 'gain') return latestWeight >= goalWeight - 0.05;
  return Math.abs(latestWeight - goalWeight) <= 0.05;
}

type CurrentJourneyCardProps = {
  goal: JourneyGoal;
  hasWeight: boolean;
  startWeight: number;
  latestWeight: number;
  goalWeight: number;
  weeklyRate: number;
  surplusKcal?: number;
  bulkTier?: string;
  expectedGoalDate: string | null;
  stableDays: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  onEdit: () => void;
  onStart: () => void;
  unitSystem?: 'metric' | 'imperial';
  dynamicExtraCalories?: number;
};

function JourneyPath({ progress, color }: { progress: number; color: string }) {
  const { colors } = useAppTheme();
  const [width, setWidth] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const animated = useSharedValue(0);
  const height = 58;
  const inset = 16;
  const pathWidth = Math.max(0, width - inset * 2);
  const pointAt = (ratio: number) => {
    const x = inset + pathWidth * ratio;
    const y = 38 - Math.sin(ratio * Math.PI) * 20;
    return { x, y };
  };
  const start = pointAt(0);
  const end = pointAt(1);
  const control = { x: width / 2, y: -2 };
  const path = width > 0 ? `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}` : '';
  const pathLength = Math.max(1, pathWidth * 1.08);
  const now = pointAt(progress);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (active) setReducedMotion(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    animated.value = withTiming(progress, {
      duration: reducedMotion ? 120 : 950,
      easing: Easing.out(Easing.cubic),
    });
  }, [animated, progress, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: pathLength * (1 - animated.value),
  }));
  const nowStyle = useAnimatedStyle(() => {
    const ratio = animated.value;
    return {
      transform: [
        { translateX: inset + pathWidth * ratio - 15 },
        { translateY: 38 - Math.sin(ratio * Math.PI) * 20 - 15 },
      ],
    };
  });

  return (
    <View accessibilityLabel={'Journey progress ' + Math.round(progress * 100) + ' percent'} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height, position: 'relative' }}>
      {width > 0 && (
        <>
          <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
            <Path d={path} fill="none" stroke={colors.line} strokeWidth={5} strokeLinecap="round" />
            <AnimatedPath
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={`${pathLength} ${pathLength}`}
              animatedProps={animatedProps}
            />
            {[0, 0.5, 0.75, 1].map((ratio) => {
              const point = pointAt(ratio);
              const reached = progress >= ratio;
              return (
                <Circle
                  key={ratio}
                  cx={point.x}
                  cy={point.y}
                  r={ratio === 1 ? 9 : 6}
                  fill={reached ? color : colors.card}
                  stroke={reached ? color : colors.line}
                  strokeWidth={2.5}
                />
              );
            })}
          </Svg>
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                left: 0,
                top: 0,
                width: 30,
                height: 30,
                borderRadius: 15,
                borderWidth: 3,
                borderColor: color,
                backgroundColor: colors.card,
                alignItems: 'center',
                justifyContent: 'center',
              },
              nowStyle,
            ]}
          >
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
          </Animated.View>
          <View style={{ position: 'absolute', right: Math.max(0, inset - 9), top: end.y - 9, width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }}>
            <Star color={progress >= 1 ? colors.onAccent : colors.yellow} fill={progress >= 1 ? colors.onAccent : colors.yellow} size={14} />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, Math.min(width - 44, now.x - 22)), top: 0, width: 44, alignItems: 'center' }}>
            <Text style={{ color, fontSize: 10.5, lineHeight: 14, fontWeight: '900' }}>Now</Text>
          </View>
        </>
      )}
    </View>
  );
}

function TargetChip({ value, label, color, background }: { value: string; label: string; color: string; background: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, borderRadius: 15, borderWidth: 1, borderColor: color, backgroundColor: background, paddingHorizontal: 6, paddingVertical: 11, alignItems: 'center', gap: 1 }}>
      <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.12} style={{ color, fontSize: 15, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
      <Text numberOfLines={1} style={{ color: C.muted, fontSize: 10.5, lineHeight: 14, fontWeight: '700', includeFontPadding: true }}>{label}</Text>
    </View>
  );
}

export default function CurrentJourneyCard({
  goal,
  hasWeight,
  startWeight,
  latestWeight,
  goalWeight,
  weeklyRate,
  surplusKcal,
  bulkTier,
  expectedGoalDate,
  stableDays,
  calories,
  protein,
  carbs,
  fat,
  onEdit,
  onStart,
  unitSystem = 'metric',
  dynamicExtraCalories = 0,
}: CurrentJourneyCardProps) {
  const { colors, isDark } = useAppTheme();
  const progress = journeyProgress(startWeight, latestWeight, goalWeight);
  const remaining = Math.abs(latestWeight - goalWeight);
  const reached = hasWeight && journeyGoalReached(goal, latestWeight, goalWeight);
  const changed = goal === 'gain' ? latestWeight - startWeight : startWeight - latestWeight;
  const friendlyDate = friendlyJourneyDate(expectedGoalDate);
  const accent = goal === 'gain' ? colors.green : goal === 'maintain' ? colors.blue : colors.orange;
  const heroColors: [string, string] = goal === 'gain'
    ? ['#059669', '#22C55E']
    : goal === 'maintain'
      ? ['#2563EB', '#7C3AED']
      : ['#F97316', '#EC4899'];

  if (!hasWeight) {
    return (
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
            <Plus color={colors.muted} size={24} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: 19, lineHeight: 24, fontWeight: '900' }}>No weight yet</Text>
            <Text style={s.sub}>Your path starts here</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 170, gap: 3 }}>
            <Text style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900' }}>Add your first weight</Text>
            <Text style={s.sub}>We will build your path from there.</Text>
          </View>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Start journey"
            onPress={() => { void hapticStrongSelection(); onStart(); }}
            style={({ pressed }) => ({ borderRadius: 999, overflow: 'hidden', opacity: pressed ? 0.86 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '900' }}>Start journey</Text>
            </LinearGradient>
          </FeedbackPressable>
        </View>
      </View>
    );
  }

  if (reached) {
    const dots = [
      [8, 8, colors.orange], [30, 24, colors.green], [52, 6, colors.blue], [76, 22, colors.pink],
      [98, 9, colors.yellow], [118, 27, colors.purple], [140, 12, colors.green], [158, 30, colors.orange],
    ] as const;
    return (
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center' }}>
            <Star color={colors.onAccent} fill={colors.onAccent} size={23} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: 19, lineHeight: 24, fontWeight: '900' }}>Goal reached</Text>
            <Text style={s.sub}>Journey complete</Text>
          </View>
          <View pointerEvents="none" style={{ width: 168, height: 42, position: 'relative', flexShrink: 1, overflow: 'hidden' }}>
            {dots.map(([left, top, color], index) => (
              <View key={index} style={{ position: 'absolute', left, top, width: index % 3 === 0 ? 7 : 5, height: index % 3 === 0 ? 7 : 5, borderRadius: 4, backgroundColor: color }} />
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 180, gap: 3 }}>
            <Text style={{ color: colors.orange, fontSize: 25, lineHeight: 31, fontWeight: '900' }}>{formatWeightKg(goalWeight, unitSystem)} reached</Text>
            <Text style={s.sub}>You did it. Time to celebrate.</Text>
          </View>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Set new goal"
            onPress={() => { void hapticStrongSelection(); onEdit(); }}
            style={({ pressed }) => ({ minHeight: 44, borderRadius: 999, paddingHorizontal: 17, backgroundColor: isDark ? '#3A2410' : '#FFF1E6', borderWidth: 1, borderColor: colors.orange, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <Text style={{ color: colors.orange, fontSize: 13.5, fontWeight: '900' }}>Set new goal</Text>
          </FeedbackPressable>
        </View>
      </View>
    );
  }

  if (goal === 'maintain') {
    const low = goalWeight - 0.5;
    const high = goalWeight + 0.5;
    const rangeProgress = Math.min(1, Math.max(0, 0.5 + (latestWeight - goalWeight) / 1.5625));
    const inRange = latestWeight >= low && latestWeight <= high;
    return (
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900' }}>Stay in your healthy range</Text>
          <View style={{ borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: inRange ? `${colors.blue}26` : `${colors.orange}26`, borderWidth: 1, borderColor: inRange ? colors.blue : colors.orange }}>
            <Text style={{ color: inRange ? colors.blue : colors.orange, fontSize: 11.5, fontWeight: '900' }}>{inRange ? 'In range' : 'Near range'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <Text style={{ color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '900' }}>{formatWeightKg(latestWeight, unitSystem)}</Text>
          <Text style={s.sub}>{stableDays > 0 ? `stable for ${stableDays} ${stableDays === 1 ? 'day' : 'days'}` : 'latest weight'}</Text>
        </View>
        <View>
          <View style={{ height: 8, borderRadius: 999, backgroundColor: colors.cardInner, overflow: 'visible', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', left: '18%', right: '18%', height: 8, borderRadius: 999, backgroundColor: colors.blue }} />
            <View style={{ position: 'absolute', left: `${rangeProgress * 100}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.card, borderWidth: 4, borderColor: colors.blue }} />
          </View>
          <View style={{ position: 'relative', height: 18, marginTop: 9 }}>
            <Text style={[s.sub, { position: 'absolute', left: '18%', width: 72, marginLeft: -36, textAlign: 'center' }]}>{formatWeightKg(low, unitSystem)}</Text>
            <Text style={[s.sub, { position: 'absolute', left: '50%', width: 96, marginLeft: -48, textAlign: 'center', color: colors.blue, fontWeight: '900' }]}>Goal {formatWeightKg(goalWeight, unitSystem)}</Text>
            <Text style={[s.sub, { position: 'absolute', left: '82%', width: 72, marginLeft: -36, textAlign: 'center' }]}>{formatWeightKg(high, unitSystem)}</Text>
          </View>
        </View>
        <DailyTargets calories={calories} protein={protein} carbs={carbs} fat={fat} dynamicExtraCalories={dynamicExtraCalories} />
        <EditJourneyButton onEdit={onEdit} />
      </View>
    );
  }

  const heroLabel = goal === 'gain' ? 'GAINED SO FAR' : 'LOST SO FAR';
  const heroValue = `${changed > 0 ? (goal === 'gain' ? '+' : '') : ''}${formatWeightKg(Math.max(0, changed), unitSystem)}`;
  const heroNote = changed < -0.05
    ? 'Small setback. Your path is still here.'
    : progress >= 0.75
      ? 'Almost there. Keep going.'
      : progress >= 0.4
        ? 'Strong progress. Stay steady.'
        : 'Great start. Keep the pace steady.';
  // One bulk plan for both missing values instead of computing it twice.
  const bulk = goal === 'gain' && (bulkTier == null || surplusKcal == null)
    ? bulkPlan(weeklyRate, latestWeight)
    : null;
  const expectedParts = friendlyDate.split(', ');
  const expectedMain = expectedParts[0] ?? friendlyDate;
  const expectedYear = expectedParts[1] ?? '';

  return (
    <View style={{ gap: 15 }}>
      <LinearGradient colors={heroColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, padding: 17, gap: 5, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={{ color: 'rgba(255,255,255,0.82)', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 1.1 }}>{heroLabel}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: '#FFFFFF', fontSize: 34, lineHeight: 40, fontWeight: '900' }}>{heroValue}</Text>
          </View>
          <View style={{ flexShrink: 0, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.94)' }}>
            <Text style={{ color: goal === 'gain' ? '#047857' : '#DB2777', fontSize: 12, fontWeight: '900' }}>{formatWeightKg(remaining, unitSystem)} to go</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <Text style={{ flex: 1, minWidth: 0, color: 'rgba(255,255,255,0.9)', fontSize: 12.5, lineHeight: 17, fontWeight: '700' }}>{heroNote}</Text>
          <View style={{ flexShrink: 0, alignItems: 'flex-end', gap: 1 }}>
            <Text style={{ color: 'rgba(255,255,255,0.78)', fontSize: 10.5, fontWeight: '800' }}>Goal by</Text>
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '900' }}>{friendlyDate}</Text>
          </View>
        </View>
      </LinearGradient>

      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900' }}>Your path</Text>
          <Text style={{ color: accent, fontSize: 14, lineHeight: 19, fontWeight: '900' }}>{Math.round(progress * 100)}%</Text>
        </View>
        <JourneyPath progress={progress} color={accent} />
        <View style={{ position: 'relative', height: 34 }}>
          {([
            ['Start', `${formatWeightKg(startWeight, unitSystem)}`, colors.text, 0],
            ['50%', '', colors.muted, 0.5],
            ['75%', '', colors.muted, 0.75],
            ['Goal', `${formatWeightKg(goalWeight, unitSystem)}`, colors.text, 1],
          ] as const).map(([label, value, color, ratio]) => (
            <View key={label} style={{ position: 'absolute', left: `${ratio * 100}%`, width: 72, marginLeft: ratio === 0 ? 0 : ratio === 1 ? -72 : -36, alignItems: ratio === 0 ? 'flex-start' : ratio === 1 ? 'flex-end' : 'center', gap: 1 }}>
              <Text numberOfLines={1} style={{ color, fontSize: 11.5, lineHeight: 15, fontWeight: '900' }}>{label}</Text>
              {!!value && <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.muted, fontSize: 10.5, lineHeight: 14, fontWeight: '700' }}>{value}</Text>}
            </View>
          ))}
          <View style={{ position: 'absolute', left: `${progress * 100}%`, width: 72, marginLeft: progress <= 0.08 ? 0 : progress >= 0.92 ? -72 : -36, top: 16, alignItems: progress <= 0.08 ? 'flex-start' : progress >= 0.92 ? 'flex-end' : 'center' }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: accent, fontSize: 10.5, lineHeight: 14, fontWeight: '900' }}>{formatWeightKg(latestWeight, unitSystem)} now</Text>
          </View>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 9 }}>
        {[
          ['PACE', `${weeklyRateValueKg(weeklyRate, unitSystem).toFixed(2)} ${unitSystem === 'imperial' ? 'lb' : 'kg'}`, 'per week', colors.green],
          ['REMAINING', `${formatWeightKg(remaining, unitSystem)}`, 'to goal', colors.blue],
          ['EXPECTED', expectedMain, expectedYear || 'goal date', colors.purple],
        ].map(([label, value, note, color]) => (
          <View key={label} style={{ flex: 1, minWidth: 0, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.cardInner, padding: 11, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, minWidth: 0, color: colors.muted, fontSize: 9.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.5 }}>{label}</Text>
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900' }}>{value}</Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10.5, lineHeight: 14, fontWeight: '700' }}>{note}</Text>
          </View>
        ))}
      </View>

      <DailyTargets calories={calories} protein={protein} carbs={carbs} fat={fat} dynamicExtraCalories={dynamicExtraCalories} />
      {goal === 'gain' && (
        <Text style={[s.sub, { color: colors.muted, fontSize: 11.5, lineHeight: 17, textAlign: 'center' }]}>
          {bulkTier ?? bulk?.tier} · About +{JOURNEY_NUMBER_FORMAT.format(surplusKcal ?? bulk?.surplusKcal ?? 0)} kcal surplus
        </Text>
      )}
      <EditJourneyButton onEdit={onEdit} />
    </View>
  );
}

function DailyTargets({ calories, protein, carbs, fat, dynamicExtraCalories = 0 }: { calories: number; protein: number; carbs: number; fat: number; dynamicExtraCalories?: number }) {
  const { colors, isDark } = useAppTheme();
  return (
    <View style={{ gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={{ color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900' }}>Daily targets</Text>
        <Text style={[s.sub, { fontSize: 11 }]}>{dynamicExtraCalories > 0 ? `Includes ${JOURNEY_NUMBER_FORMAT.format(dynamicExtraCalories)} dynamic kcal today` : 'Based on your journey'}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TargetChip value={JOURNEY_NUMBER_FORMAT.format(calories)} label="kcal" color={colors.orange} background={isDark ? '#2A1A10' : '#FFF1E6'} />
        <TargetChip value={`${protein} g`} label="Protein" color={colors.pink} background={isDark ? '#2A1420' : '#FFF0F6'} />
        <TargetChip value={`${carbs} g`} label="Carbs" color={colors.blue} background={isDark ? '#101E33' : '#EFF6FF'} />
        <TargetChip value={`${fat} g`} label="Fat" color={colors.yellow} background={isDark ? '#2A2110' : '#FFFBEB'} />
      </View>
    </View>
  );
}

function EditJourneyButton({ onEdit }: { onEdit: () => void }) {
  return (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel="Edit journey"
      onPress={() => { void hapticStrongSelection(); onEdit(); }}
      style={({ pressed }) => ({ borderRadius: 17, overflow: 'hidden', opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}
    >
      <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
        <PencilLine color="#FFFFFF" size={18} />
        <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '900' }}>Edit journey</Text>
      </LinearGradient>
    </FeedbackPressable>
  );
}

export function CurrentJourneyCollapsed({ latestWeight, goalWeight, progress, goal, unitSystem = 'metric' }: { latestWeight: number; goalWeight: number; progress: number; goal: JourneyGoal; unitSystem?: 'metric' | 'imperial' }) {
  const { colors } = useAppTheme();
  const color = goal === 'gain' ? colors.green : goal === 'maintain' ? colors.blue : colors.orange;
  return (
    <View style={{ paddingTop: 2, paddingBottom: 13, gap: 7 }}>
      <Progress value={progress} color={color} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Text style={[s.sub, { fontSize: 11.5, fontWeight: '800' }]}>{formatWeightKg(latestWeight, unitSystem)} now</Text>
        <Text style={[s.sub, { fontSize: 11.5, fontWeight: '800' }]}>{formatWeightKg(goalWeight, unitSystem)} goal</Text>
      </View>
    </View>
  );
}

export function JourneyDirectionIcon({ goal }: { goal: JourneyGoal }) {
  const { colors } = useAppTheme();
  return goal === 'gain'
    ? <TrendingUp color={colors.green} size={24} />
    : <TrendingDown color={colors.pink} size={24} />;
}
