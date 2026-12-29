import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Pressable, Text, useWindowDimensions, View } from 'react-native';
import FastImage from './FastImage';
import { homeCelebrationsForDate, type HomeCelebrationWindow } from '../shared/homeCelebrations';
import { localDate } from '../shared/dates';
import { getFestivalBadgeCopy } from '../shared/festivalBadgeStyle';
import { useAppTheme } from '../src/theme/ThemeContext';
import { festivalBadgeSource } from './FestivalSprite';
import { useReducedMotion } from './motionEnvironment';
import { useStableAnimatedValue } from './useStableAnimatedValue';

// A festival window (not every rerender, Home visit, or tab return) can
// receive one finite native animation per app process. No disk or API I/O.
const celebratedWindows = new Set<string>();
const CELEBRATION_MS = 620;
const MAX_CELEBRATED_WINDOWS = 128;
const CelebrationCard = React.memo(function CelebrationCard({ festival, active, count, index, onNext }: { festival: HomeCelebrationWindow; active: boolean; count: number; index: number; onNext: () => void }) {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion(true);
  const progress = useStableAnimatedValue(1);
  const windowKey = 'festival:' + festival.slug + ':' + festival.start;
  const source = festivalBadgeSource(festival.slug);
  const copy = getFestivalBadgeCopy(festival, isDark);
  const compact = width < 350;
  const mascotSize = compact ? 54 : 62;

  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(1);
    if (!active || reduced || festival.quiet || source == null || celebratedWindows.has(windowKey)) return;
    if (celebratedWindows.size >= MAX_CELEBRATED_WINDOWS) {
      const oldest = celebratedWindows.values().next().value;
      if (oldest !== undefined) celebratedWindows.delete(oldest);
    }
    celebratedWindows.add(windowKey);
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1, duration: CELEBRATION_MS, easing: Easing.inOut(Easing.quad),
      useNativeDriver: true, isInteraction: false,
    });
    animation.start();
    return () => {
      animation.stop();
      progress.stopAnimation();
      progress.setValue(1);
    };
  }, [active, festival.quiet, progress, reduced, source, windowKey]);

  // Transform only the mascot's visual surface: the card and adjacent content
  // stay in place. Static celebration art is always visible, even if motion
  // is disabled or the platform interrupts the animation.
  const translateY = progress.interpolate({ inputRange: [0, 0.4, 0.7, 1], outputRange: [0, -3, 0, 0] });
  const scale = progress.interpolate({ inputRange: [0, 0.4, 0.7, 1], outputRange: [1, 1.06, 0.99, 1] });

  return (
    <View accessible={count === 1} accessibilityLabel={count === 1 ? `${festival.name}. ${copy.title} ${copy.subtitle}` : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 8 : 11,
        borderWidth: 1, borderColor: copy.accent + (isDark ? '99' : '85'), backgroundColor: colors.card,
        borderRadius: 20, padding: 10, minHeight: 84 }}>
      <View accessible={count > 1} accessibilityLabel={count > 1 ? `${festival.name}. ${copy.title} ${copy.subtitle}` : undefined}
        style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 2 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.6}
          style={{ color: copy.accent, fontSize: 10, lineHeight: 13, letterSpacing: 1.05, fontWeight: '800' }}>{copy.eyebrow}</Text>
        <Text numberOfLines={2} maxFontSizeMultiplier={1.6}
          style={{ color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '800', letterSpacing: -0.25 }}>{copy.title}</Text>
        <Text numberOfLines={2} maxFontSizeMultiplier={1.6}
          style={{ color: colors.muted, fontSize: 12, lineHeight: 16 }}>{copy.subtitle}</Text>
      </View>
      {source != null && (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
          style={{ width: mascotSize, height: mascotSize, justifyContent: 'center', alignItems: 'center', flexShrink: 0 }}>
          <Animated.View style={{ width: mascotSize, height: mascotSize, transform: [{ translateY }, { scale }] }}>
            <FastImage source={source} resizeMode="contain" style={{ width: mascotSize, height: mascotSize }} />
          </Animated.View>
        </View>
      )}
      {count > 1 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Show next celebration, ${index + 1} of ${count}`}
          onPress={onNext}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Text style={{ color: copy.accent, fontSize: 11, lineHeight: 15, fontWeight: '700' }}>{index + 1}/{count} ›</Text>
        </Pressable>
      ) : !compact && <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ color: copy.accent, fontSize: 16, lineHeight: 20 }}>✦</Text>}
    </View>
  );
});

function FestivalHomeDecoration({ date = localDate(), active = true }: { date?: string; active?: boolean }) {
  const events = useMemo(() => homeCelebrationsForDate(date), [date]);
  const [selection, setSelection] = useState<{ date: string; index: number } | null>(null);
  const index = selection?.date === date ? Math.min(selection.index, Math.max(0, events.length - 1)) : 0;
  const next = useCallback(() => {
    if (events.length < 2) return;
    setSelection(current => ({ date, index: ((current?.date === date ? current.index : 0) + 1) % events.length }));
  }, [date, events.length]);
  const festival = events[index];
  // No event means no image mount, theme/motion subscription or animation.
  // Multiple active events share one card; user can tap to browse them,
  // rather than loading several images or running an auto-carousel.
  if (!festival) return null;
  return <CelebrationCard key={festival.slug + ':' + festival.start} festival={festival} active={active}
    count={events.length} index={index} onNext={next} />;
}

export default React.memo(FestivalHomeDecoration);
