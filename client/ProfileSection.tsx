import React, { useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card } from './ui';

const expandedThisSession = new Set<string>();

type ProfileSectionProps = {
  id: string;
  title: string;
  summary: string;
  icon: React.ReactNode;
  badge?: string;
  danger?: boolean;
  children: React.ReactNode;
};

export default function ProfileSection({ id, title, summary, icon, badge, danger = false, children }: ProfileSectionProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const [expanded, setExpanded] = useState(() => expandedThisSession.has(id));
  const [contentHeight, setContentHeight] = useState(0);
  const progress = useRef(new Animated.Value(expandedThisSession.has(id) ? 1 : 0)).current;
  const sectionAccents = [colors.orange, colors.blue, colors.purple, colors.green, colors.pink, colors.periwinkle, colors.peach, colors.lavender];
  const accent = danger ? colors.danger : sectionAccents[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % sectionAccents.length]!;

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (next) expandedThisSession.add(id);
    else expandedThisSession.delete(id);
    void hapticTabSelect();
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        progress.stopAnimation();
        Animated.timing(progress, {
          toValue: next ? 1 : 0,
          duration: reduced ? 1 : 300,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: false,
        }).start();
      });
  };

  return (
    <Card
      style={{
        gap: 0,
        padding: 0,
        overflow: 'hidden',
        ...(danger ? { borderColor: colors.danger, borderWidth: 1.5, backgroundColor: colors.dangerSurface } : null),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${expanded ? 'Collapse' : 'Expand'} section`}
        accessibilityHint={summary}
        accessibilityState={{ expanded }}
        onPress={toggle}
        style={({ pressed }) => ({
          minHeight: 76,
          paddingHorizontal: width < 350 ? 14 : 17,
          paddingVertical: 15,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 13,
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.992 : 1 }],
        })}
      >
        <View
          style={{
            width: 44,
            height: 44,
            flexShrink: 0,
            borderRadius: 15,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: danger ? colors.dangerSurfaceInner : `${accent}22`,
            borderWidth: 1,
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
              style={{ flexShrink: 1, color: danger ? colors.danger : colors.text, fontSize: width < 380 ? 15 : 16.5, lineHeight: width < 380 ? 20 : 22, fontWeight: '900', includeFontPadding: true }}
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
            style={{ color: danger ? colors.danger : colors.muted, fontSize: 12.5, lineHeight: 18, includeFontPadding: true }}
          >
            {summary}
          </Text>
        </View>
        <Animated.View
          style={{
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: 17,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: expanded ? accent : colors.cardInner,
            borderWidth: 1,
            borderColor: expanded ? accent : colors.line,
            transform: [{ rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
          }}
        >
          <ChevronDown color={expanded ? colors.onAccent : colors.muted} size={19} strokeWidth={2.6} />
        </Animated.View>
      </Pressable>
      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
        style={{
          height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] }),
          opacity: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.25, 1] }),
          overflow: 'hidden',
        }}
      >
        <View
          onLayout={(event) => {
            const nextHeight = Math.ceil(event.nativeEvent.layout.height);
            if (nextHeight > 0 && nextHeight !== contentHeight) setContentHeight(nextHeight);
          }}
          style={{
            paddingHorizontal: width < 350 ? 14 : 17,
            paddingTop: 15,
            paddingBottom: 17,
            gap: 14,
            borderTopWidth: 1,
            borderTopColor: danger ? colors.danger : colors.line,
          }}
        >
          {children}
        </View>
      </Animated.View>
    </Card>
  );
}
