import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Text, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticStrongSelection } from '../src/utils/haptics';
import { Card } from './ui';
import { FeedbackPressable } from './Motion';

const expandedThisSession = new Set<string>();

type ProfileSectionProps = {
  id: string;
  title: string;
  summary: string;
  icon: React.ReactNode;
  badge?: string;
  danger?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onExpand?: () => void;
  onLayout?: (y: number) => void;
  collapsedContent?: React.ReactNode;
  collapsedContentHeight?: number;
  children: React.ReactNode;
};

export default function ProfileSection({
  id,
  title,
  summary,
  icon,
  badge,
  danger = false,
  expanded: controlledExpanded,
  onExpandedChange,
  onExpand,
  onLayout,
  collapsedContent,
  collapsedContentHeight = 44,
  children,
}: ProfileSectionProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const [internalExpanded, setInternalExpanded] = useState(() => expandedThisSession.has(id));
  const expanded = controlledExpanded ?? internalExpanded;
  const [contentHeight, setContentHeight] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const progress = useSharedValue(expanded ? 1 : 0);
  const animatedHeight = useSharedValue(0);
  const previousExpanded = useRef(expanded);
  const sectionAccents = [colors.orange, colors.blue, colors.purple, colors.green, colors.pink, colors.periwinkle, colors.peach, colors.lavender];
  const accent = danger ? colors.danger : sectionAccents[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % sectionAccents.length]!;
  const horizontalPadding = width < 350 ? 14 : 17;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (active) setReducedMotion(value); })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const animateTo = (next: boolean, measuredHeight = contentHeight) => {
    const duration = reducedMotion ? 140 : Math.min(560, Math.max(340, 320 + measuredHeight * 0.08));
    cancelAnimation(progress);
    cancelAnimation(animatedHeight);
    progress.value = withTiming(next ? 1 : 0, { duration, easing: Easing.inOut(Easing.cubic) });
    animatedHeight.value = withTiming(next ? measuredHeight : 0, { duration, easing: Easing.inOut(Easing.cubic) });
  };

  useEffect(() => {
    if (previousExpanded.current === expanded) return;
    previousExpanded.current = expanded;
    if (expanded) expandedThisSession.add(id);
    else expandedThisSession.delete(id);
    animateTo(expanded);
    // animateTo reads the latest measured height and motion preference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, id]);

  const toggle = () => {
    const next = !expanded;
    previousExpanded.current = next;
    if (controlledExpanded === undefined) setInternalExpanded(next);
    onExpandedChange?.(next);
    if (next) expandedThisSession.add(id);
    else expandedThisSession.delete(id);
    void hapticStrongSelection();
    animateTo(next);
    if (next) onExpand?.();
  };

  const bodyStyle = useAnimatedStyle(() => ({
    height: animatedHeight.value,
    opacity: interpolate(progress.value, [0, 0.28, 1], [0, 0.35, 1]),
  }));
  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.value, [0, 1], [-8, 0]) }],
  }));
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${progress.value * 180}deg` },
      { scale: interpolate(progress.value, [0, 0.5, 1], [1, 1.06, 1]) },
    ],
  }));
  const collapsedStyle = useAnimatedStyle(() => ({
    height: (1 - progress.value) * collapsedContentHeight,
    opacity: 1 - progress.value,
  }));

  return (
    <View onLayout={(event) => onLayout?.(event.nativeEvent.layout.y)}>
    <Card
      style={{
        gap: 0,
        padding: 0,
        overflow: 'hidden',
        borderRadius: 26,
        ...(danger ? { borderColor: colors.danger, borderWidth: 1.5, backgroundColor: colors.dangerSurface } : null),
      }}
    >
      <FeedbackPressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${expanded ? 'Collapse' : 'Expand'} section`}
        accessibilityHint={summary}
        accessibilityState={{ expanded }}
        onPress={toggle}
        style={({ pressed }) => ({
          minHeight: 82,
          paddingHorizontal: horizontalPadding,
          paddingVertical: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 13,
          opacity: pressed ? 0.82 : 1,
          transform: [{ scale: pressed ? 0.992 : 1 }],
        })}
      >
        <View
          style={{
            width: 52,
            height: 52,
            flexShrink: 0,
            borderRadius: 17,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: danger ? colors.dangerSurfaceInner : `${accent}22`,
            borderWidth: 1.5,
            borderColor: danger ? colors.danger : accent,
          }}
        >
          {icon}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              maxFontSizeMultiplier={1.18}
              style={{ flexShrink: 1, color: danger ? colors.danger : colors.text, fontSize: width < 380 ? 17 : 18.5, lineHeight: width < 380 ? 22 : 24, fontWeight: '900', includeFontPadding: true }}
            >
              {title}
            </Text>
            {!!badge && (
              <View style={{ flexShrink: 0, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: accent }}>
                <Text maxFontSizeMultiplier={1.1} style={{ color: colors.onAccent, fontSize: 10, lineHeight: 14, fontWeight: '900', includeFontPadding: true }}>{badge}</Text>
              </View>
            )}
          </View>
          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.2}
            style={{ color: danger ? colors.danger : colors.muted, fontSize: 13, lineHeight: 18, includeFontPadding: true }}
          >
            {summary}
          </Text>
        </View>
        <Animated.View
          style={[
            {
              width: 46,
              height: 46,
              flexShrink: 0,
              borderRadius: 23,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: expanded ? accent : colors.cardInner,
              borderWidth: 1,
              borderColor: expanded ? accent : colors.line,
            },
            chevronStyle,
          ]}
        >
          <ChevronDown color={expanded ? colors.onAccent : colors.muted} size={22} strokeWidth={2.7} />
        </Animated.View>
      </FeedbackPressable>

      {!!collapsedContent && (
        <Animated.View pointerEvents={expanded ? 'none' : 'auto'} style={[{ overflow: 'hidden', paddingHorizontal: horizontalPadding }, collapsedStyle]}>
          {collapsedContent}
        </Animated.View>
      )}

      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
        style={[{ overflow: 'hidden' }, bodyStyle]}
      >
        <Animated.View
          onLayout={(event) => {
            const nextHeight = Math.ceil(event.nativeEvent.layout.height);
            if (nextHeight <= 0 || Math.abs(nextHeight - contentHeight) <= 1) return;
            setContentHeight(nextHeight);
            if (expanded) {
              animatedHeight.value = withTiming(nextHeight, {
                duration: reducedMotion ? 120 : 300,
                easing: Easing.inOut(Easing.cubic),
              });
            }
          }}
          style={[
            {
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              paddingHorizontal: horizontalPadding,
              paddingTop: 15,
              paddingBottom: 17,
              gap: 14,
              borderTopWidth: 1,
              borderTopColor: danger ? colors.danger : colors.line,
            },
            contentStyle,
          ]}
        >
          {children}
        </Animated.View>
      </Animated.View>
    </Card>
    </View>
  );
}
