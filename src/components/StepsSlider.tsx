import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { STEPS_MAX, STEPS_MIN, STEPS_STEP, snapSteps, stepsDifficulty } from '../../shared/steps';
import { hapticDelete, hapticStrongSelection, hapticStrongSnap, hapticTabSelect } from '../utils/haptics';
import { s } from '../../client/ui';
import { FeedbackPressable } from '../../client/Motion';

const CHIPS = [
  { label: 'Gentle', range: '4k to 6k', target: 5000, color: '#22C55E' },
  { label: 'Steady', range: '6.5k to 9k', target: 8000, color: '#84CC16' },
  { label: 'Active', range: '9.5k to 12k', target: 11000, color: '#F59E0B' },
  { label: 'Very Active', range: '12.5k to 16k', target: 14000, color: '#EF4444' },
] as const;

function stepsColor(value: number): string {
  if (value <= 6000) return '#22C55E';
  if (value <= 9000) return '#84CC16';
  if (value <= 12000) return '#F59E0B';
  return '#EF4444';
}

export function StepsSlider({ value, onChange, colors }: {
  value: number;
  onChange: (value: number) => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string; green: string; yellow: string; danger: string };
}) {
  const [width, setWidth] = useState(0);
  const [display, setDisplay] = useState(value);
  const valueRef = useRef(value);
  valueRef.current = value;
  const displayRef = useRef(value);
  const animation = useRef<ReturnType<typeof setInterval> | null>(null);
  const roll = useRef<ReturnType<typeof setInterval> | null>(null);
  const label = stepsDifficulty(value);
  const color = stepsColor(value);
  const fraction = Math.min(1, Math.max(0, (value - STEPS_MIN) / (STEPS_MAX - STEPS_MIN)));

  useEffect(() => {
    if (roll.current) clearInterval(roll.current);
    const start = displayRef.current;
    const startedAt = Date.now();
    roll.current = setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / 260);
      const next = Math.round(start + (value - start) * progress);
      displayRef.current = next;
      setDisplay(next);
      if (progress >= 1 && roll.current) {
        clearInterval(roll.current);
        roll.current = null;
      }
    }, 16);
    return () => {
      if (roll.current) clearInterval(roll.current);
    };
  }, [value]);

  useEffect(() => () => {
    if (animation.current) clearInterval(animation.current);
  }, []);

  const applyValue = (next: number) => {
    const snapped = snapSteps(next);
    if (snapped === valueRef.current) return;
    const crossedVeryHard = valueRef.current < 12500 && snapped >= 12500;
    const crossedSection = stepsDifficulty(valueRef.current) !== stepsDifficulty(snapped);
    valueRef.current = snapped;
    onChange(snapped);
    if (crossedVeryHard) void hapticDelete();
    else if (crossedSection) void hapticStrongSelection();
    else void hapticStrongSnap();
  };

  const setFromX = (x: number) => {
    if (!width) return;
    if (animation.current) clearInterval(animation.current);
    applyValue(STEPS_MIN + Math.min(1, Math.max(0, x / width)) * (STEPS_MAX - STEPS_MIN));
  };

  const setFromEvent = (event: GestureResponderEvent) => setFromX(event.nativeEvent.locationX);

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: setFromEvent,
    onPanResponderMove: setFromEvent,
    onPanResponderRelease: () => { void hapticStrongSelection(); },
    onPanResponderTerminate: () => { void hapticTabSelect(); },
    onPanResponderTerminationRequest: () => false,
  });

  const animateTo = (target: number) => {
    if (animation.current) clearInterval(animation.current);
    void hapticStrongSelection();
    const start = valueRef.current;
    const startedAt = Date.now();
    animation.current = setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / 420);
      const eased = 1 - Math.pow(1 - progress, 3);
      applyValue(start + (target - start) * eased);
      if (progress >= 1 && animation.current) {
        clearInterval(animation.current);
        animation.current = null;
        if (target >= 12500) void hapticDelete();
      }
    }, 16);
  };

  const adjust = (direction: 1 | -1) => applyValue(valueRef.current + direction * STEPS_STEP);

  return (
    <View style={{ gap: 12 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14, color: colors.text }]}>Daily step goal</Text>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color, fontSize: 22, lineHeight: 30, fontWeight: '900', includeFontPadding: true }}>{display.toLocaleString()} steps</Text>
          <Text numberOfLines={1} style={{ color, fontSize: 11, lineHeight: 16, fontWeight: '900', letterSpacing: 0.8, includeFontPadding: true }}>{label.toUpperCase()}</Text>
        </View>
      </View>
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Daily step goal slider"
        accessibilityHint="Swipe to change your daily step goal"
        accessibilityValue={{ min: STEPS_MIN, max: STEPS_MAX, now: value, text: `${value} steps per day` }}
        accessibilityActions={[{ name: 'increment', label: 'Increase daily steps' }, { name: 'decrement', label: 'Decrease daily steps' }]}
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
        {CHIPS.map(chip => {
          const active = label === chip.label;
          return (
            <FeedbackPressable
              key={chip.label}
              accessibilityRole="radio"
              accessibilityLabel={`${chip.label} step goal`}
              accessibilityState={{ checked: active }}
              onPress={() => animateTo(chip.target)}
              style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 11, paddingHorizontal: 6, borderRadius: 14, borderWidth: active ? 2 : 1, borderColor: active ? chip.color : colors.line, backgroundColor: active ? `${chip.color}26` : colors.cardInner }}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ width: '100%', color: active ? chip.color : colors.muted, fontSize: 12.5, lineHeight: 18, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>{chip.label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ width: '100%', color: colors.muted, fontSize: 10.5, lineHeight: 16, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>{chip.range} steps</Text>
            </FeedbackPressable>
          );
        })}
      </View>
    </View>
  );
}
