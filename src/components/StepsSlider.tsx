import React, { useRef, useState } from 'react';
import { PanResponder, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { STEPS_MAX, STEPS_MIN, STEPS_STEP, snapSteps, stepsDifficulty } from '../../shared/steps';
import { hapticRingTick, hapticTabSelect } from '../utils/haptics';
import { s } from '../../client/ui';

export function StepsSlider({ value, onChange, colors }: {
  value: number;
  onChange: (value: number) => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string; green: string; yellow: string; danger: string };
}) {
  const [width, setWidth] = useState(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const label = stepsDifficulty(value);
  const color = label === 'Very hard' ? colors.danger : label === 'Hard' ? colors.yellow : colors.green;
  const fraction = (value - STEPS_MIN) / (STEPS_MAX - STEPS_MIN);
  const setFromX = (x: number) => {
    if (!width) return;
    const next = snapSteps(STEPS_MIN + Math.min(1, Math.max(0, x / width)) * (STEPS_MAX - STEPS_MIN));
    if (next === valueRef.current) return;
    valueRef.current = next;
    onChange(next);
    void hapticRingTick();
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
    const next = snapSteps(valueRef.current + direction * STEPS_STEP);
    if (next === valueRef.current) return;
    valueRef.current = next;
    onChange(next);
    void hapticRingTick();
  };
  return <View style={{ gap: 12 }}>
    <View style={s.row}>
      <Text style={[s.label, { fontSize: 14, color: colors.text }]}>Daily step goal</Text>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ color, fontSize: 22, fontWeight: '800' }}>{value.toLocaleString()} steps</Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 }}>{label.toUpperCase()}</Text>
      </View>
    </View>
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Daily step goal slider"
      accessibilityHint="Swipe up or down to change your daily step goal. Haptic ticks mark each five hundred steps."
      accessibilityValue={{ min: STEPS_MIN, max: STEPS_MAX, now: value, text: `${value} steps per day` }}
      accessibilityActions={[{ name: 'increment', label: 'Increase daily steps' }, { name: 'decrement', label: 'Decrease daily steps' }]}
      onAccessibilityAction={event => adjust(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={{ height: 48, justifyContent: 'center' }}
    >
      <View pointerEvents="none" style={{ height: 10, borderRadius: 999, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
        <View style={{ width: `${fraction * 100}%`, height: '100%', borderRadius: 999, backgroundColor: color }} />
      </View>
      {[6000, 9000, 12000].map(tick => <View key={tick} pointerEvents="none" style={{ position: 'absolute', left: `${((tick - STEPS_MIN) / (STEPS_MAX - STEPS_MIN)) * 100}%`, marginLeft: -1, width: 2, height: 16, borderRadius: 2, backgroundColor: colors.muted, opacity: 0.75 }} />)}
      <View pointerEvents="none" style={{ position: 'absolute', left: `${fraction * 100}%`, marginLeft: -17, width: 34, height: 34, borderRadius: 17, backgroundColor: color, borderWidth: 4, borderColor: colors.text, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 6, elevation: 6 }} />
    </View>
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {([['Easy', '4k–6k', colors.green], ['Moderate', '6.5k–9k', colors.green], ['Hard', '9.5k–12k', colors.yellow], ['Very hard', '12.5k–16k', colors.danger]] as const).map(([name, range, itemColor]) => {
        const active = label === name;
        return <View key={name} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 2, borderRadius: 11, borderWidth: 1, borderColor: active ? itemColor : colors.line, backgroundColor: active ? `${itemColor}22` : colors.cardInner }}>
          <Text style={{ color: active ? itemColor : colors.muted, fontSize: 11, fontWeight: '800', textAlign: 'center' }}>{name}</Text>
          <Text style={{ color: colors.muted, fontSize: 9, fontWeight: '600', textAlign: 'center' }}>{range}</Text>
        </View>;
      })}
    </View>
  </View>;
}
