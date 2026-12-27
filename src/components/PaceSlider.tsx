import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View, type LayoutChangeEvent } from 'react-native';
import AlertTriangle from 'lucide-react-native/icons/alert-triangle';
import Check from 'lucide-react-native/icons/check';
import { effectivePacePlan, PACE_CAUTION, paceDifficulty, paceMax, paceMin, paceWarning, snapPace } from '../../shared/pace';
import type { TrainingExperience } from '../../shared/types';
import { hapticDelete, hapticGoalCelebration, hapticStrongSelection, hapticStrongSnap, hapticTabSelect } from '../utils/haptics';
import { s } from '../../client/ui';
import { FeedbackPressable } from '../../client/Motion';

type Goal = 'lose' | 'maintain' | 'gain';

const LOSE_CHIPS = [
  { label: 'Gentle', range: '0.10 to 0.35', target: 0.25, color: '#22C55E' },
  { label: 'Steady', range: '0.40 to 0.60', target: 0.5, color: '#84CC16' },
  { label: 'Fast', range: '0.65 to 0.85', target: 0.75, color: '#F59E0B' },
  { label: 'Very Fast', range: '0.90 to 1.00', target: 0.95, color: '#EF4444' },
] as const;
const GAIN_CHIPS = [
  { label: 'Lean Bulk', range: '0.25 to 0.35', target: 0.3, color: '#22C55E' },
  { label: 'Steady Bulk', range: '0.40 to 0.50', target: 0.45, color: '#84CC16' },
  { label: 'Fast Bulk', range: '0.55 to 0.75', target: 0.65, color: '#F59E0B' },
] as const;

function paceColor(rate: number, goal: Goal): string {
  if (goal === 'gain') return rate <= 0.35 ? '#22C55E' : rate <= 0.5 ? '#84CC16' : '#F59E0B';
  if (rate <= 0.35) return '#22C55E';
  if (rate <= 0.6) return '#84CC16';
  if (rate <= 0.85) return '#F59E0B';
  return '#EF4444';
}

export function PaceSlider({ goal, rate, onRateChange, acknowledged, onAcknowledgedChange, colors, weightKg, experience, maintenanceKcal, calorieFloorKcal }: {
  goal: Goal;
  rate: number;
  onRateChange: (rate: number) => void;
  acknowledged: boolean;
  onAcknowledgedChange: (value: boolean) => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string; green: string; yellow: string; danger: string };
  weightKg?: number;
  experience?: TrainingExperience;
  maintenanceKcal?: number;
  calorieFloorKcal?: number;
}) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(width);
  widthRef.current = width;
  const originRef = useRef(0);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const animation = useRef<number | null>(null);
  const warning = paceWarning(goal, rate);
  const color = paceColor(rate, goal);
  const minRate = paceMin(goal);
  const maxRate = paceMax(goal);
  const minRateRef = useRef(minRate);
  minRateRef.current = minRate;
  const maxRateRef = useRef(maxRate);
  maxRateRef.current = maxRate;
  const paceLabel = paceDifficulty(rate, goal);
  const chips = goal === 'gain' ? GAIN_CHIPS : LOSE_CHIPS;
  const fraction = Math.min(1, Math.max(0, (rate - minRate) / (maxRate - minRate)));
  const pacePlan = effectivePacePlan({ goal, selectedRateKg: rate, weightKg, experience, maintenanceKcal, calorieFloorKcal });
  const dailyChange = goal === 'gain' ? pacePlan.surplusKcal : pacePlan.deficitKcal;

  const cancelAnimation = () => {
    if (animation.current !== null) {
      cancelAnimationFrame(animation.current);
      animation.current = null;
    }
  };

  useEffect(() => cancelAnimation, []);

  useEffect(() => {
    cancelAnimation();
  }, [goal]);

  const applyRate = (next: number, strong = false) => {
    const clamped = snapPace(next, goal);
    if (clamped === rateRef.current) return;
    const crossedVeryHard = rateRef.current < 0.9 && clamped >= 0.9;
    const crossedCaution = rateRef.current < PACE_CAUTION && clamped >= PACE_CAUTION;
    const crossedSection = paceDifficulty(rateRef.current, goal) !== paceDifficulty(clamped, goal);
    rateRef.current = clamped;
    onRateChange(clamped);
    if (clamped < PACE_CAUTION) onAcknowledgedChange(false);
    if (crossedVeryHard || crossedCaution) void hapticDelete();
    else if (strong || crossedSection) void hapticStrongSelection();
    else void hapticStrongSnap();
  };
  const applyRef = useRef(applyRate);
  applyRef.current = applyRate;

  const pan = useMemo(() => {
    const setFromX = (x: number) => {
      const w = widthRef.current;
      if (!w || !Number.isFinite(x)) return;
      if (animation.current !== null) {
        cancelAnimationFrame(animation.current);
        animation.current = null;
      }
      const min = minRateRef.current;
      const max = maxRateRef.current;
      applyRef.current(min + Math.min(1, Math.max(0, x / w)) * (max - min));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: event => {
        const { pageX, locationX } = event.nativeEvent;
        if (Number.isFinite(pageX) && Number.isFinite(locationX)) {
          originRef.current = pageX - locationX;
        }
        if (Number.isFinite(locationX)) setFromX(locationX);
      },
      onPanResponderMove: event => {
        setFromX(event.nativeEvent.pageX - originRef.current);
      },
      onPanResponderRelease: () => { void hapticStrongSelection(); },
      onPanResponderTerminate: () => { void hapticTabSelect(); },
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  const animateTo = (target: number) => {
    cancelAnimation();
    void hapticStrongSelection();
    const start = rateRef.current;
    const startedAt = Date.now();
    const tick = () => {
      const progress = Math.min(1, (Date.now() - startedAt) / 380);
      const eased = 1 - Math.pow(1 - progress, 3);
      applyRef.current(start + (target - start) * eased);
      if (progress < 1) {
        animation.current = requestAnimationFrame(tick);
      } else {
        animation.current = null;
        if (target >= 0.9) void hapticDelete();
      }
    };
    animation.current = requestAnimationFrame(tick);
  };

  const adjust = (direction: 1 | -1) => {
    cancelAnimation();
    applyRate(rateRef.current + direction * 0.05);
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14, color: colors.text }]}>Weekly rate</Text>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color, fontSize: 22, lineHeight: 30, fontWeight: '900', includeFontPadding: true }}>{rate.toFixed(2).replace(/0$/, '')} kg / week</Text>
          <Text numberOfLines={1} style={{ color, fontSize: 11, lineHeight: 16, fontWeight: '900', letterSpacing: 0.8, includeFontPadding: true }}>{paceLabel.toUpperCase()}</Text>
        </View>
      </View>

      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Weekly rate slider"
        accessibilityHint="Swipe to change the weekly rate"
        accessibilityValue={{ min: minRate, max: maxRate, now: rate, text: `${rate.toFixed(2)} kilograms per week` }}
        accessibilityActions={[{ name: 'increment', label: 'Increase weekly rate' }, { name: 'decrement', label: 'Decrease weekly rate' }]}
        onAccessibilityAction={event => adjust(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        style={{ height: 48, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 12, borderRadius: 999, backgroundColor: colors.cardInner, borderWidth: 1.5, borderColor: colors.line, overflow: 'hidden' }}>
          <View style={{ width: `${fraction * 100}%`, height: '100%', borderRadius: 999, backgroundColor: color }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -17, width: 34, height: 34, borderRadius: 17, backgroundColor: color, borderWidth: 4, borderColor: '#FFF8EC', shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 6, elevation: 6 }} />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {chips.map(chip => {
          const active = paceLabel === chip.label;
          return (
            <FeedbackPressable
              key={chip.label}
              accessibilityRole="radio"
              accessibilityLabel={`${chip.label} pace`}
              accessibilityState={{ checked: active }}
              onPress={() => animateTo(chip.target)}
              style={{ flexGrow: 1, flexBasis: goal === 'gain' ? '30%' : '46%', minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 11, paddingHorizontal: 6, borderRadius: 14, borderWidth: active ? 2 : 1, borderColor: active ? chip.color : colors.line, backgroundColor: active ? `${chip.color}26` : colors.cardInner }}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={{ width: '100%', color: active ? chip.color : colors.muted, fontSize: 12.5, lineHeight: 18, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>{chip.label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ width: '100%', color: colors.muted, fontSize: 10, lineHeight: 15, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>{chip.range} kg</Text>
            </FeedbackPressable>
          );
        })}
      </View>

      <View style={{ padding: 13, borderRadius: 14, backgroundColor: `${color}1A`, borderWidth: 1, borderColor: `${color}66`, alignItems: 'center', gap: 2 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ width: '100%', color, fontSize: 20, lineHeight: 28, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>
          {goal === 'gain' ? `About ${dailyChange.toLocaleString()} kcal surplus a day` : `About ${dailyChange.toLocaleString()} kcal deficit a day`}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: '700', textAlign: 'center' }}>{goal === 'gain' ? 'About weekly kg x 1000. Trend check after 2 to 3 weeks.' : 'From your pace only. Your full target comes later.'}</Text>
      </View>

      {goal === 'gain' && rate >= 0.55 && (
        <Text accessibilityRole="alert" style={{ color: '#F59E0B', fontSize: 12, lineHeight: 18, fontWeight: '800', textAlign: 'center' }}>Fast Bulk can add more body fat than muscle.</Text>
      )}
      {warning && (
        <View accessibilityRole="alert" style={{ gap: 11, padding: 15, borderRadius: 16, borderWidth: 1.5, borderColor: colors.danger, backgroundColor: colors.cardInner }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <AlertTriangle color={colors.danger} size={20} />
            <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '900' }}>Fast pace check</Text>
          </View>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 20 }}>{warning}</Text>
          <FeedbackPressable
            accessibilityRole="checkbox"
            accessibilityLabel="I understand this fast pace can be harmful and I want to continue"
            accessibilityState={{ checked: acknowledged }}
            onPress={() => { void hapticGoalCelebration(); onAcknowledgedChange(!acknowledged); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderRadius: 13, borderWidth: 1.5, borderColor: acknowledged ? colors.green : colors.line, backgroundColor: acknowledged ? `${colors.green}18` : colors.cardInner }}
          >
            <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: acknowledged ? '#737373' : colors.muted, backgroundColor: acknowledged ? '#737373' : 'transparent', transform: [{ rotate: '-8deg' }] }}>
              {acknowledged && <Check color="#FFF8EC" size={16} strokeWidth={3.4} />}
            </View>
            <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700' }}>I understand this fast pace can be harmful. I still want to continue.</Text>
          </FeedbackPressable>
        </View>
      )}
      <Text style={[s.sub, { color: colors.muted, fontSize: 11 }]}>A planning guide only. Real results vary and safety caps still apply.</Text>
    </View>
  );
}
