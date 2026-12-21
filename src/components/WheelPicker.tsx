import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { hapticWheelTick } from '../utils/haptics';
import { isOffWheelStep, wheelValueIndex, wheelValues } from '../../shared/wheel';

const ITEM_HEIGHT = 40;
const VISIBLE = 5;

export function WheelPicker({ label, value, min, max, step = 1, unit, onChange, onFocus, colors, fill = false, formatValue }: {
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
  formatValue?: (value: number) => string;
}) {
  // A saved decimal stays on the wheel as its own centred row.
  // The shown value and the saved value then stay the same.
  const [preservedValue, setPreservedValue] = useState<number | null>(
    () => isOffWheelStep(value, min, max, step) ? value : null,
  );
  if (isOffWheelStep(value, min, max, step) && preservedValue !== value) {
    setPreservedValue(value);
  }
  const values = useMemo(
    () => wheelValues(min, max, step, preservedValue ?? undefined),
    [max, min, preservedValue, step],
  );
  const index = wheelValueIndex(values, value);
  const scrollRef = useRef<ScrollView>(null);
  const lastIndex = useRef(index);
  const dragging = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    if (!dragging.current) {
      scrollRef.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: mounted.current });
    }
    mounted.current = true;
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

  const display = useCallback(
    (item: number) => formatValue ? formatValue(item) : `${Math.round(item * 1000000) / 1000000}`,
    [formatValue],
  );
  const windowStart = Math.max(0, index - 14);
  const windowEnd = Math.min(values.length, index + 15);
  const visibleValues = useMemo(() => values.slice(windowStart, windowEnd), [values, windowEnd, windowStart]);

  return (
    <View style={{ flex: fill ? 1 : undefined, alignSelf: 'stretch', gap: 8, minWidth: 132 }}>
      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.4 }}>{label}</Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label} picker`}
        accessibilityHint="Scroll the wheel to choose a value"
        accessibilityValue={{ min, max, now: value, text: `${display(value)} ${unit}` }}
        accessibilityActions={[{ name: 'increment', label: `Increase ${label}` }, { name: 'decrement', label: `Decrease ${label}` }]}
        onAccessibilityAction={event => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={{ height: ITEM_HEIGHT * VISIBLE, borderRadius: 18, overflow: 'hidden', backgroundColor: colors.cardInner, borderWidth: 1.5, borderColor: colors.line }}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 7, right: 7, top: ITEM_HEIGHT * 2, height: ITEM_HEIGHT,
            borderRadius: 12, borderWidth: 2.5, borderColor: '#737373',
            backgroundColor: 'rgba(245, 184, 65, 0.18)', zIndex: 2,
            shadowColor: '#D4D4D4', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.75, shadowRadius: 9, elevation: Platform.OS === 'android' ? 0 : 5,
          }}
        />
        <ScrollView
          ref={scrollRef}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          snapToInterval={ITEM_HEIGHT}
          decelerationRate="fast"
          contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * 2 }}
          onScrollBeginDrag={() => { dragging.current = true; onFocus?.(); }}
          onScrollEndDrag={event => { dragging.current = false; fromScroll(event); }}
          onMomentumScrollEnd={event => { dragging.current = false; fromScroll(event); }}
          onScroll={fromScroll}
          scrollEventThrottle={16}
        >
          {windowStart > 0 && <View style={{ height: windowStart * ITEM_HEIGHT }} />}
          {visibleValues.map((item, visibleIndex) => {
            const itemIndex = windowStart + visibleIndex;
            const distance = Math.abs(itemIndex - index);
            return (
              <View key={`${item}-${itemIndex}`} style={{ height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', transform: [{ scale: distance === 0 ? 1.08 : distance === 1 ? 0.94 : 0.84 }] }}>
                <Text style={{ color: distance === 0 ? colors.text : colors.muted, opacity: distance === 0 ? 1 : distance === 1 ? 0.62 : 0.3, fontSize: distance === 0 ? 23 : 18, fontWeight: distance === 0 ? '900' : '600' }}>
                  {display(item)}
                  {!formatValue && <Text style={{ fontSize: 12, color: colors.muted }}> {unit}</Text>}
                </Text>
              </View>
            );
          })}
          {windowEnd < values.length && <View style={{ height: (values.length - windowEnd) * ITEM_HEIGHT }} />}
        </ScrollView>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 34, backgroundColor: `${colors.cardInner}B8` }} />
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 34, backgroundColor: `${colors.cardInner}B8` }} />
      </View>
    </View>
  );
}
