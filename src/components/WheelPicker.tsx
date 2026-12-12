import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { hapticWheelTick } from '../utils/haptics';
import { wheelValues } from '../../shared/wheel';

const ITEM_HEIGHT = 38;
const VISIBLE = 5;

export function WheelPicker({ label, value, min, max, step = 1, unit, onChange, onFocus, colors, fill = false }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (value: number) => void;
  onFocus?: () => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string };
  fill?: boolean;
}) {
  const values = useMemo(() => wheelValues(min, max, step), [max, min, step]);
  const index = Math.max(0, Math.min(values.length - 1, Math.round((value - min) / step)));
  const scrollRef = useRef<ScrollView>(null);
  const lastIndex = useRef(index);
  const dragging = useRef(false);

  useEffect(() => {
    if (!dragging.current) scrollRef.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: false });
    lastIndex.current = index;
  }, [index]);

  const chooseIndex = (nextIndex: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(values.length - 1, nextIndex));
    if (clamped === lastIndex.current) return;
    lastIndex.current = clamped;
    onChange(values[clamped] ?? min);
    if (haptic) void hapticWheelTick();
  };
  const fromScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    chooseIndex(Math.round(event.nativeEvent.contentOffset.y / ITEM_HEIGHT));
  };
  const nudge = (direction: 1 | -1) => {
    onFocus?.();
    const next = Math.max(0, Math.min(values.length - 1, lastIndex.current + direction));
    chooseIndex(next);
    scrollRef.current?.scrollTo({ y: next * ITEM_HEIGHT, animated: true });
  };

  return <View style={{ flex: fill ? 1 : undefined, alignSelf: 'stretch', gap: 8, minWidth: 132 }}>
    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${label} picker`}
      accessibilityHint="Scroll the wheel or use plus and minus buttons"
      accessibilityValue={{ min, max, now: value, text: `${value} ${unit}` }}
      accessibilityActions={[{ name: 'increment', label: `Increase ${label}` }, { name: 'decrement', label: `Decrease ${label}` }]}
      onAccessibilityAction={event => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ height: ITEM_HEIGHT * VISIBLE, borderRadius: 18, overflow: 'hidden', backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line }}
    >
      <View pointerEvents="none" style={{ position: 'absolute', left: 8, right: 8, top: ITEM_HEIGHT * 2, height: ITEM_HEIGHT, borderRadius: 11, borderWidth: 1, borderColor: colors.coral, backgroundColor: `${colors.coral}18`, zIndex: 2 }} />
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * 2 }}
        onScrollBeginDrag={() => { dragging.current = true; onFocus?.(); }}
        onScrollEndDrag={() => { dragging.current = false; }}
        onMomentumScrollEnd={event => { dragging.current = false; fromScroll(event); }}
        onScroll={fromScroll}
        scrollEventThrottle={16}
      >
        {values.map((item, itemIndex) => {
          const distance = Math.abs(itemIndex - index);
          return <View key={item} style={{ height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', transform: [{ scale: distance === 0 ? 1.08 : distance === 1 ? 0.94 : 0.84 }] }}>
            <Text style={{ color: distance === 0 ? colors.text : colors.muted, opacity: distance === 0 ? 1 : distance === 1 ? 0.62 : 0.3, fontSize: distance === 0 ? 23 : 18, fontWeight: distance === 0 ? '800' : '600' }}>
              {item}<Text style={{ fontSize: 12, color: colors.muted }}> {unit}</Text>
            </Text>
          </View>;
        })}
      </ScrollView>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 42, backgroundColor: `${colors.cardInner}CC` }} />
      <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 42, backgroundColor: `${colors.cardInner}CC` }} />
    </View>
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} onPress={() => nudge(-1)} style={{ width: 38, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line }}><Minus color={colors.text} size={17} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${label}`} onPress={() => nudge(1)} style={{ width: 38, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.line }}><Plus color={colors.text} size={17} /></Pressable>
    </View>
  </View>;
}
