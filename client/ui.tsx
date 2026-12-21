import { useStableAnimatedValue } from './useStableAnimatedValue';
import React from 'react';
import { Animated, Easing, Platform, RefreshControl, StyleSheet, View, Text, TextInput, ScrollView, useWindowDimensions, type KeyboardTypeOptions, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCurrentPalette, useAppTheme, type AppPalette } from '../src/theme/ThemeContext';
import { useScrollEdgeHaptics } from '../src/utils/scrollEdgeHaptics';
import { hapticButtonPress } from '../src/utils/haptics';
import { isTabletLandscape, TABLET_CONTENT_MAX_WIDTH } from '../shared/tabletLayout';
import { MotionPressable, useReducedMotion } from './Motion';

// Neutral, opaque surfaces keep the content legible and reduce scroll
// compositing on every device. Frozen variants retain stable identities
// for callers, including the optional native chrome blur outside cards.
const GLASS_TOKENS = {
  darkAndroid: Object.freeze({
    dark: true,
    surface: '#111111',
    surfaceStrong: '#1B1B1B',
    inner: '#1B1B1B',
    border: '#292929',
    blur: 72,
    chromeBlur: 65,
  }),
  darkOther: Object.freeze({
    dark: true,
    surface: '#111111',
    surfaceStrong: '#1B1B1B',
    inner: '#1B1B1B',
    border: '#292929',
    blur: 72,
    chromeBlur: 65,
  }),
  lightAndroid: Object.freeze({
    dark: false,
    surface: '#FFFFFF',
    surfaceStrong: '#FFFFFF',
    inner: '#F4F4F6',
    border: '#E5E5EA',
    blur: 72,
    chromeBlur: 65,
  }),
  lightOther: Object.freeze({
    dark: false,
    surface: '#FFFFFF',
    surfaceStrong: '#FFFFFF',
    inner: '#F4F4F6',
    border: '#E5E5EA',
    blur: 72,
    chromeBlur: 65,
  }),
};

export function glassTokens(colors: AppPalette = getCurrentPalette()) {
  const dark = colors.bg === '#000000' || colors.bg.startsWith('#0') || colors.bg.startsWith('#1');
  if (Platform.OS === 'android') return dark ? GLASS_TOKENS.darkAndroid : GLASS_TOKENS.lightAndroid;
  return dark ? GLASS_TOKENS.darkOther : GLASS_TOKENS.lightOther;
}

export const C: AppPalette = new Proxy({} as AppPalette, {
  get: (_target, property) => getCurrentPalette()[property as keyof AppPalette],
  ownKeys: () => Reflect.ownKeys(getCurrentPalette()),
  getOwnPropertyDescriptor: (_target, property) => ({
    enumerable: true,
    configurable: true,
    value: getCurrentPalette()[property as keyof AppPalette],
  }),
});

type SharedStyles = {
  page: ViewStyle;
  eyebrow: TextStyle;
  title: TextStyle;
  sub: TextStyle;
  card: ViewStyle;
  row: ViewStyle;
  label: TextStyle;
  input: TextStyle;
  button: ViewStyle;
  buttonText: TextStyle;
  pill: ViewStyle;
  pillText: TextStyle;
  error: TextStyle;
};

let cachedPalette: AppPalette | null = null;
let cachedStyles: SharedStyles | null = null;
function sharedStyles(): SharedStyles {
  const colors = getCurrentPalette();
  if (cachedPalette === colors && cachedStyles) return cachedStyles;
  cachedPalette = colors;
  const glass = glassTokens(colors);
  cachedStyles = {
    page: { padding: 32, paddingTop: 28, gap: 20, paddingBottom: 148, width: '100%', maxWidth: '100%' },
    eyebrow: { fontSize: 10, lineHeight: 16, fontWeight: '700', letterSpacing: 1.2, color: colors.muted, includeFontPadding: true },
    title: { fontSize: 34, lineHeight: 43, fontWeight: '700', letterSpacing: -1, color: colors.text, includeFontPadding: true },
    sub: { color: colors.muted, fontSize: 13, lineHeight: 21, flexShrink: 1, minWidth: 0, includeFontPadding: true },
    card: {
      backgroundColor: glass.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glass.border,
      borderRadius: 22,
      padding: 24,
      gap: 16,
      shadowOpacity: 0,
      elevation: 0,
    },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    label: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: colors.text, includeFontPadding: true },
    input: { backgroundColor: glass.inner, color: colors.text, borderWidth: StyleSheet.hairlineWidth, borderColor: glass.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, fontSize: 15, lineHeight: 21, includeFontPadding: true },
    button: { backgroundColor: colors.text, borderRadius: 14, minHeight: 50, paddingVertical: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 0, flexShrink: 1 },
    buttonText: { color: colors.bg, fontWeight: '700', fontSize: 14, lineHeight: 20, includeFontPadding: true },
    pill: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12, backgroundColor: glass.inner, borderWidth: StyleSheet.hairlineWidth, borderColor: glass.border },
    pillText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
    error: { color: colors.danger, fontSize: 13, lineHeight: 20 },
  };
  return cachedStyles;
}

export const s: SharedStyles = new Proxy({} as SharedStyles, {
  get: (_target, property) => sharedStyles()[property as keyof SharedStyles],
  ownKeys: () => Reflect.ownKeys(sharedStyles()),
  getOwnPropertyDescriptor: (_target, property) => ({
    enumerable: true,
    configurable: true,
    value: sharedStyles()[property as keyof SharedStyles],
  }),
});

export function Page({ children, onScrollActivity, footer, safeArea = false, scrollRef, onScrollOffset, onViewportHeight, refreshing = false, onRefresh, backdrop, keyboardShouldPersistTaps = 'handled', automaticallyAdjustKeyboardInsets = true }: { children: React.ReactNode; onScrollActivity?: () => void; footer?: React.ReactNode; safeArea?: boolean; scrollRef?: React.RefObject<ScrollView | null>; onScrollOffset?: (offset: number) => void; onViewportHeight?: (height: number) => void; refreshing?: boolean; onRefresh?: () => void; backdrop?: React.ReactNode; keyboardShouldPersistTaps?: 'always' | 'never' | 'handled'; automaticallyAdjustKeyboardInsets?: boolean }) {
  const onScroll = useScrollEdgeHaptics((event) => { onScrollActivity?.(); onScrollOffset?.(event.nativeEvent.contentOffset.y); });
  const { width, height } = useWindowDimensions();
  const tabletLandscape = isTabletLandscape(width, height, Platform.OS);
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  // A plain system surface is the default. Feature-specific callers
  // can still supply a custom backdrop; no extra SVG layers otherwise.
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: safeArea ? insets.top : 0 }}>
      {backdrop}
      <ScrollView
        ref={scrollRef}
        onLayout={(event) => onViewportHeight?.(event.nativeEvent.layout.height)}
        style={{ backgroundColor: 'transparent' }}
        contentContainerStyle={[s.page, width < 700 && { paddingHorizontal: width < 350 ? 14 : width < 400 ? 16 : 18, paddingTop: 20, gap: width < 350 ? 14 : 16, paddingBottom: safeArea ? Math.max(156, insets.bottom + 132) : footer ? 140 : 132 }, tabletLandscape && { width: '100%', maxWidth: TABLET_CONTENT_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 34, paddingTop: 20, gap: 16, paddingBottom: Math.max(148, insets.bottom + 124) }]}
        onScroll={onScroll}
        automaticallyAdjustKeyboardInsets={automaticallyAdjustKeyboardInsets}
        scrollEventThrottle={onScrollActivity || onScrollOffset ? 32 : 64}
        bounces
        alwaysBounceVertical
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode="on-drag"
        removeClippedSubviews={false}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.coral} colors={[colors.coral, colors.green]} progressBackgroundColor={colors.card} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const glass = glassTokens(colors);
  return (
    <View
      style={[
        s.card,
        {
          width: '100%',
          maxWidth: '100%',
          minWidth: 0,
          alignSelf: 'stretch',
          overflow: 'hidden',
          padding: width < 350 ? 15 : width < 430 ? 17 : 24,
          gap: width < 350 ? 12 : width < 430 ? 14 : 16,
          backgroundColor: glass.surface,
          borderColor: glass.border,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: 22,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Button({ title, onPress, secondary = false, disabled = false, style, accessibilityLabel, selected }: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean; style?: ViewStyle; accessibilityLabel?: string; selected?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <MotionPressable
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={selected === undefined ? { disabled } : { disabled, checked: selected }}
      disabled={disabled}
      onPress={() => { void hapticButtonPress(); onPress(); }}
      style={[s.button, { backgroundColor: disabled ? colors.cardInner : secondary ? colors.cardInner : colors.text, borderWidth: StyleSheet.hairlineWidth, borderColor: disabled ? colors.line : secondary ? colors.line : colors.text }, style] as ViewStyle[]}
    >
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.buttonText, { color: disabled ? colors.muted : secondary ? colors.text : colors.bg, textAlign: 'center', flexShrink: 1 }]}>{title}</Text>
    </MotionPressable>
  );
}

export function Heading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode }) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const compact = width < 430;
  return (
    <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'flex-start', gap: compact ? 12 : 16 }}>
      <View style={{ gap: 7, flex: 1, minWidth: 0 }}>
        <Text maxFontSizeMultiplier={1.2} style={[s.eyebrow, { color: colors.muted }]}>{eyebrow}</Text>
        <Text maxFontSizeMultiplier={1.18} style={[s.title, { color: colors.text, fontSize: width < 350 ? 27 : width < 430 ? 30 : 34, lineHeight: width < 350 ? 35 : width < 430 ? 38 : 43 }]}>{title}</Text>
        <Text maxFontSizeMultiplier={1.3} style={[s.sub, { color: colors.muted, fontSize: 13.5, lineHeight: 21 }]}>{subtitle}</Text>
      </View>
      {!!action && <View style={{ alignSelf: compact ? 'flex-start' : 'auto', maxWidth: '100%', minWidth: 0 }}>{action}</View>}
    </View>
  );
}

export function Field({ label, value, onChange, keyboard = false, keyboardType, autoCapitalize, onFocus, onBlur, readOnly = false }: { label: string; value: string; onChange: (v: string) => void; keyboard?: boolean; keyboardType?: KeyboardTypeOptions; autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'; onFocus?: () => void; onBlur?: () => void; readOnly?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View style={{ gap: 7, flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 120 }}>
      <Text numberOfLines={2} style={[s.sub, { fontSize: 12, lineHeight: 16, minHeight: 32, color: colors.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={readOnly ? `${label} read only` : label}
        accessibilityState={{ disabled: readOnly }}
        editable={!readOnly}
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        keyboardType={keyboardType ?? (keyboard ? 'decimal-pad' : 'default')}
        autoCapitalize={autoCapitalize}
        autoCorrect={keyboardType && keyboardType !== 'default' ? false : undefined}
        style={[s.input, { backgroundColor: colors.cardInner, color: readOnly ? colors.muted : colors.text, borderColor: colors.line, minWidth: 0, opacity: readOnly ? 0.78 : 1 }]}
        placeholderTextColor={colors.muted}
        selectionColor={colors.coral}
        cursorColor={colors.coral}
      />
    </View>
  );
}

export function Progress({ value, color, accessibilityLabel, accessibilityValueText }: {
  value: number;
  color: string;
  accessibilityLabel?: string;
  accessibilityValueText?: string;
}) {
  const { colors } = useAppTheme();
  const reduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const animated = useStableAnimatedValue(safeValue);
  React.useEffect(() => {
    const target = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
    if (reduced) { animated.setValue(target); return; }
    const animation = Animated.timing(animated, { toValue: target, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [animated, reduced, value]);
  // The bar itself is capped at full. The spoken value can carry the
  // true percent when it passes one hundred.
  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={accessibilityLabel ? {
        min: 0,
        max: 100,
        now: Math.round(safeValue * 100),
        text: accessibilityValueText,
      } : undefined}
      style={{ height: 6, backgroundColor: colors.cardInner, borderRadius: 8, overflow: 'hidden' }}
    >
      <Animated.View style={{ height: 6, width: '100%', backgroundColor: color, borderRadius: 8, transformOrigin: 'left center', transform: [{ scaleX: animated }] }} />
    </View>
  );
}
