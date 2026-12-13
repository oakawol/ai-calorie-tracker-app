import React, { useRef, useState } from 'react';
import { PanResponder, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { AlertTriangle, Check } from 'lucide-react-native';
import { PACE_CAUTION, PACE_MAX, PACE_MIN, PACE_STEP, paceDifficulty, paceWarning, snapPace } from '../../shared/pace';
import { hapticDelete, hapticRingTick, hapticTabSelect } from '../utils/haptics';
import { s } from '../../client/ui';

type Goal = 'lose' | 'maintain' | 'gain';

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
  const warning = paceWarning(goal, rate);
  const paceColor = rate >= PACE_CAUTION ? colors.danger : rate > 0.5 ? colors.yellow : colors.green;
  const paceLabel = paceDifficulty(rate);
  const fraction = (rate - PACE_MIN) / (PACE_MAX - PACE_MIN);

  const setFromX = (x: number) => {
    if (!width) return;
    const next = snapPace(PACE_MIN + Math.min(1, Math.max(0, x / width)) * (PACE_MAX - PACE_MIN));
    if (next === rateRef.current) return;
    const crossedCaution = rateRef.current < PACE_CAUTION && next >= PACE_CAUTION;
    rateRef.current = next;
    onRateChange(next);
    if (next < PACE_CAUTION) onAcknowledgedChange(false);
    void (crossedCaution ? hapticDelete() : hapticRingTick());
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

  const adjust = (direction: 1 | -1) => {
    const next = snapPace(rateRef.current + direction * PACE_STEP);
    if (next === rateRef.current) return;
    const crossedCaution = rateRef.current < PACE_CAUTION && next >= PACE_CAUTION;
    rateRef.current = next;
    onRateChange(next);
    if (next < PACE_CAUTION) onAcknowledgedChange(false);
    void (crossedCaution ? hapticDelete() : hapticRingTick());
  };

  return <View style={{ gap: 12 }}>
    <View style={s.row}>
      <Text style={[s.label, { fontSize: 14, color: colors.text }]}>Weekly rate</Text>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ color: paceColor, fontSize: 22, fontWeight: '800' }}>{rate.toFixed(2).replace(/0$/, '')} kg / week</Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 }}>{paceLabel.toUpperCase()}</Text>
      </View>
    </View>

    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Weekly rate slider"
      accessibilityHint="Swipe up or down to change the weekly rate. Haptic ticks mark each step."
      accessibilityValue={{ min: PACE_MIN, max: PACE_MAX, now: rate, text: `${rate.toFixed(2)} kilograms per week` }}
      accessibilityActions={[{ name: 'increment', label: 'Increase weekly rate' }, { name: 'decrement', label: 'Decrease weekly rate' }]}
      onAccessibilityAction={event => adjust(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={{ height: 48, justifyContent: 'center' }}
    >
      <View pointerEvents="none" style={{ height: 10, borderRadius: 999, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
        <View style={{ width: `${fraction * 100}%`, height: '100%', borderRadius: 999, backgroundColor: paceColor }} />
      </View>
      {[0.25, 0.5, 0.75, 1].map(tick => <View key={tick} pointerEvents="none" style={{ position: 'absolute', left: `${((tick - PACE_MIN) / (PACE_MAX - PACE_MIN)) * 100}%`, marginLeft: -1, width: 2, height: tick >= PACE_CAUTION ? 18 : 14, borderRadius: 2, backgroundColor: tick >= PACE_CAUTION ? colors.danger : colors.muted, opacity: 0.75 }} />)}
      <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -17, width: 34, height: 34, borderRadius: 17, backgroundColor: paceColor, borderWidth: 4, borderColor: colors.text, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 6, elevation: 6 }} />
    </View>
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {([['Easy', '0.1–0.35', colors.green], ['Moderate', '0.4–0.6', colors.green], ['Hard', '0.65–0.85', colors.yellow], ['Very hard', '0.9–1', colors.danger]] as const).map(([label, range, color]) => {
        const active = paceLabel === label;
        return <View key={label} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 2, borderRadius: 11, borderWidth: 1, borderColor: active ? color : colors.line, backgroundColor: active ? `${color}22` : colors.cardInner }}>
          <Text style={{ color: active ? color : colors.muted, fontSize: 11, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
          <Text style={{ color: colors.muted, fontSize: 9, fontWeight: '600', textAlign: 'center' }}>{range} kg</Text>
        </View>;
      })}
    </View>

    {warning && <View accessibilityRole="alert" style={{ gap: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.cardInner }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <AlertTriangle color={colors.danger} size={20} />
        <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '800' }}>Fast pace check</Text>
      </View>
      <Text style={{ color: colors.text, fontSize: 13, lineHeight: 20 }}>{warning}</Text>
      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>This is general guidance, not medical advice. Talk to a clinician first if you have a medical condition, are pregnant, take medicines affected by weight change, or feel unwell. Oakawol Calorie Tracker will also cap your calorie adjustment for safety.</Text>
      <View
        accessible
        accessibilityRole="checkbox"
        accessibilityLabel="I understand this fast pace can be harmful and I want to continue"
        accessibilityState={{ checked: acknowledged }}
        onStartShouldSetResponder={() => true}
        onResponderRelease={() => { void hapticTabSelect(); onAcknowledgedChange(!acknowledged); }}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11, padding: 13, borderRadius: 13, borderWidth: 1, borderColor: acknowledged ? colors.green : colors.line, backgroundColor: acknowledged ? `${colors.green}18` : colors.cardInner }}
      >
        <View style={{ width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: acknowledged ? colors.green : colors.muted, backgroundColor: acknowledged ? colors.green : 'transparent' }}>
          {acknowledged && <Check color="#10251C" size={16} strokeWidth={3} />}
        </View>
        <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '600' }}>I understand this fast pace can be harmful. I still want to continue.</Text>
      </View>
      {!acknowledged && <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>Tick this check to continue, or slide back to a gentler pace.</Text>}
    </View>}
    <Text style={[s.sub, { color: colors.muted }]}>This is a planning preference, not a promised result. The final calorie adjustment is capped at 25% below maintenance for loss or 15% above for gain.</Text>
  </View>;
}
