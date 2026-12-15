import React from 'react';
import { View, Text, Pressable, TextInput, ScrollView, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import { getCurrentPalette, useAppTheme, type AppPalette } from '../src/theme/ThemeContext';
import { useScrollEdgeHaptics } from '../src/utils/scrollEdgeHaptics';
import { hapticButtonPress } from '../src/utils/haptics';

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
  cachedStyles = {
    page: { padding: 32, paddingTop: 34, gap: 24, paddingBottom: 340, width: '100%', maxWidth: '100%' },
    eyebrow: { fontSize: 10, lineHeight: 16, fontWeight: '700', letterSpacing: 2, color: colors.muted, includeFontPadding: true },
    title: { fontSize: 34, lineHeight: 43, fontWeight: '700', letterSpacing: -1.3, color: colors.text, includeFontPadding: true },
    sub: { color: colors.muted, fontSize: 13, lineHeight: 21, flexShrink: 1 },
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 24,
      padding: 24,
      gap: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.28,
      shadowRadius: 20,
      elevation: 8,
    },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    label: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: colors.text, includeFontPadding: true },
    input: { backgroundColor: colors.cardInner, color: colors.text, borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 14, fontSize: 14 },
    button: { backgroundColor: colors.coral, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    buttonText: { color: colors.onAccent, fontWeight: '700', fontSize: 13 },
    pill: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 10, backgroundColor: colors.cardInner },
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

export function Page({ children, onScrollActivity, footer }: { children: React.ReactNode; onScrollActivity?: () => void; footer?: React.ReactNode }) {
  const onScroll = useScrollEdgeHaptics(onScrollActivity ? () => onScrollActivity() : undefined);
  const { width } = useWindowDimensions();
  const { colors } = useAppTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={[s.page, width < 700 && { padding: 18, paddingTop: 25, paddingBottom: footer ? 400 : 340 }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
        bounces
        alwaysBounceVertical
      >
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const { colors, mode } = useAppTheme();
  return (
    <View
      style={[
        s.card,
        { width: '100%', maxWidth: '100%', alignSelf: 'stretch', overflow: 'hidden',
          backgroundColor: colors.card,
          borderColor: colors.line,
          borderWidth: mode === 'stardew_dark' || mode === 'matcha_forest' ? 2 : mode === 'light' ? 1.5 : 1,
          borderRadius: mode === 'stardew_dark' ? 16 : mode === 'matcha_forest' ? 20 : mode === 'light' ? 24 : 28,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Button({ title, onPress, secondary = false, disabled = false }: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={() => { void hapticButtonPress(); onPress(); }}
      style={[
        s.button,
        { backgroundColor: secondary ? colors.cardInner : colors.coral },
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text style={[s.buttonText, { color: secondary ? colors.text : colors.onAccent, textAlign: 'center', flexShrink: 1 }]}>{title}</Text>
    </Pressable>
  );
}

export function Heading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode }) {
  const { colors } = useAppTheme();
  return (
    <View style={[s.row, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
      <View style={{ gap: 8, flex: 1, minWidth: 0 }}>
        <Text style={[s.eyebrow, { color: colors.muted }]}>{eyebrow}</Text>
        <Text style={[s.title, { color: colors.text }]}>{title}</Text>
        <Text style={[s.sub, { color: colors.muted }]}>{subtitle}</Text>
      </View>
      {action}
    </View>
  );
}

export function Field({ label, value, onChange, keyboard = false, onFocus, onBlur }: { label: string; value: string; onChange: (v: string) => void; keyboard?: boolean; onFocus?: () => void; onBlur?: () => void }) {
  const { colors } = useAppTheme();
  return (
    <View style={{ gap: 8, flexGrow: 1, flexBasis: '44%', minWidth: 140 }}>
      <Text style={[s.sub, { fontSize: 12, color: colors.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        keyboardType={keyboard ? 'decimal-pad' : 'default'}
        style={[s.input, { backgroundColor: colors.cardInner, color: colors.text, borderColor: colors.line }]}
        placeholderTextColor={colors.muted}
      />
    </View>
  );
}

export function Progress({ value, color }: { value: number; color: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={{ height: 6, backgroundColor: colors.cardInner, borderRadius: 8, overflow: 'hidden' }}>
      <View style={{ height: 6, width: (Math.min(100, Math.max(0, value * 100)) + '%') as `${number}%`, backgroundColor: color, borderRadius: 8 }} />
    </View>
  );
}
