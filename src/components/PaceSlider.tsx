import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { AlertTriangle, Check } from 'lucide-react-native';
import { PACE_CAUTION, PACE_MAX, PACE_MIN, paceDifficulty, paceWarning } from '../../shared/pace';
import { hapticDelete, hapticGoalCelebration, hapticRingTick, hapticTabSelect } from '../utils/haptics';
import { s } from '../../client/ui';

type Goal = 'lose' | 'maintain' | 'gain';

const CHIPS = [
  { label: 'Easy', range: '0.1 to 0.35', target: 0.25, color: '#22C55E' },
  { label: 'Moderate', range: '0.4 to 0.6', target: 0.5, color: '#84CC16' },
  { label: 'Hard', range: '0.65 to 0.85', target: 0.75, color: '#F59E0B' },
  { label: 'Very hard', range: '0.9 to 1', target: 0.95, color: '#EF4444' },
] as const;

function paceColor(rate: number): string {
  if (rate <= 0.35) return '#22C55E';
  if (rate <= 0.6) return '#84CC16';
  if (rate <= 0.85) return '#F59E0B';
  return '#EF4444';
}

export function PaceSlider({ goal, rate, onRateChange, acknowledged, onAcknowledgedChange, colors }: {
  goal: Goal;
  rate: number;
  onRateChange: (rate: number) => void;
  acknowledged: boolean;
  onAcknowledgedChange: (value: boolean) => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string; green: string; yellow: string; danger: string };
}) {
  const [width, setWidth] = useState(0);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const animation = useRef<ReturnType<typeof setInterval> | null>(null);
  const warning = paceWarning(goal, rate);
  const color = paceColor(rate);
  const paceLabel = paceDifficulty(rate);
  const fraction = (rate - PACE_MIN) / (PACE_MAX - PACE_MIN);
  const dailyChange = Math.round(rate * 1100);

  useEffect(() => () => {
    if (animation.current) clearInterval(animation.current);
  }, []);

  const applyRate = (next: number, strong = false) => {
    const clamped = Math.round(Math.min(PACE_MAX, Math.max(PACE_MIN, next)) * 100) / 100;
    if (clamped === rateRef.current) return;
    const crossedVeryHard = rateRef.current < 0.9 && clamped >= 0.9;
    const crossedCaution = rateRef.current < PACE_CAUTION && clamped >= PACE_CAUTION;
    rateRef.current = clamped;
    onRateChange(clamped);
    if (clamped < PACE_CAUTION) onAcknowledgedChange(false);
    if (crossedVeryHard || crossedCaution || strong) void hapticDelete();
    else void hapticRingTick();
  };

  const setFromX = (x: number) => {
    if (!width) return;
    if (animation.current) clearInterval(animation.current);
    applyRate(PACE_MIN + Math.min(1, Math.max(0, x / width)) * (PACE_MAX - PACE_MIN));
  };

  const setFromEvent = (event: GestureResponderEvent) => setFromX(event.nativeEvent.locationX);

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: setFromEvent,
    onPanResponderMove: setFromEvent,
    onPanResponderRelease: () => { void hapticTabSelect(); },
    onPanResponderTerminate: () => { void hapticTabSelect(); },
    onPanResponderTerminationRequest: () => false,
  });

  const animateTo = (target: number) => {
    if (animation.current) clearInterval(animation.current);
    void hapticGoalCelebration();
    const start = rateRef.current;
    const startedAt = Date.now();
    animation.current = setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / 380);
      const eased = 1 - Math.pow(1 - progress, 3);
      applyRate(start + (target - start) * eased);
      if (progress >= 1 && animation.current) {
        clearInterval(animation.current);
        animation.current = null;
        if (target >= 0.9) void hapticDelete();
      }
    }, 16);
  };

  const adjust = (direction: 1 | -1) => applyRate(rateRef.current + direction * 0.05);

  return (
    <View style={{ gap: 12 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14, color: colors.text }]}>Weekly rate</Text>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Text style={{ color, fontSize: 22, fontWeight: '900' }}>{rate.toFixed(2).replace(/0$/, '')} kg / week</Text>
          <Text style={{ color, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 }}>{paceLabel.toUpperCase()}</Text>
        </View>
      </View>

      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Weekly rate slider"
        accessibilityHint="Swipe to change the weekly rate"
        accessibilityValue={{ min: PACE_MIN, max: PACE_MAX, now: rate, text: `${rate.toFixed(2)} kilograms per week` }}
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

      <View style={{ flexDirection: 'row', gap: 6 }}>
        {CHIPS.map(chip => {
          const active = paceLabel === chip.label;
          return (
            <Pressable
              key={chip.label}
              accessibilityRole="radio"
              accessibilityLabel={`${chip.label} pace`}
              accessibilityState={{ checked: active }}
              onPress={() => animateTo(chip.target)}
              style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 9, paddingHorizontal: 2, borderRadius: 12, borderWidth: active ? 2 : 1, borderColor: active ? chip.color : colors.line, backgroundColor: active ? `${chip.color}26` : colors.cardInner }}
            >
              <Text style={{ color: active ? chip.color : colors.muted, fontSize: 11, fontWeight: '900', textAlign: 'center' }}>{chip.label}</Text>
              <Text style={{ color: colors.muted, fontSize: 9, fontWeight: '700', textAlign: 'center' }}>{chip.range} kg</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ padding: 13, borderRadius: 14, backgroundColor: `${color}1A`, borderWidth: 1, borderColor: `${color}66`, alignItems: 'center', gap: 2 }}>
        <Text style={{ color, fontSize: 20, fontWeight: '900' }}>
          {goal === 'gain' ? `About ${dailyChange.toLocaleString()} kcal surplus a day` : `About ${dailyChange.toLocaleString()} kcal deficit a day`}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '700' }}>From your pace only. Your full target comes later.</Text>
      </View>

      {warning && (
        <View accessibilityRole="alert" style={{ gap: 11, padding: 15, borderRadius: 16, borderWidth: 1.5, borderColor: colors.danger, backgroundColor: colors.cardInner }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <AlertTriangle color={colors.danger} size={20} />
            <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '900' }}>Fast pace check</Text>
          </View>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 20 }}>{warning}</Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="I understand this fast pace can be harmful and I want to continue"
            accessibilityState={{ checked: acknowledged }}
            onPress={() => { void hapticGoalCelebration(); onAcknowledgedChange(!acknowledged); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderRadius: 13, borderWidth: 1.5, borderColor: acknowledged ? colors.green : colors.line, backgroundColor: acknowledged ? `${colors.green}18` : colors.cardInner }}
          >
            <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: acknowledged ? '#8A5A2B' : colors.muted, backgroundColor: acknowledged ? '#8A5A2B' : 'transparent', transform: [{ rotate: '-8deg' }] }}>
              {acknowledged && <Check color="#FFF8EC" size={16} strokeWidth={3.4} />}
            </View>
            <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700' }}>I understand this fast pace can be harmful. I still want to continue.</Text>
          </Pressable>
        </View>
      )}
      <Text style={[s.sub, { color: colors.muted, fontSize: 11 }]}>A planning guide only. Real results vary and safety caps still apply.</Text>
    </View>
  );
}
