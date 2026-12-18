import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, StyleSheet, Text, View, type PressableProps, type ViewStyle } from 'react-native';
import { Bell, CheckCircle2, XCircle } from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import PhaseOneAnimation from './PhaseOneAnimation';
import Svg, { Circle, G } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);

/**
 * One shared reduced motion subscription for the whole app.
 * Every pressable and animation used to subscribe on its own.
 */
let reducedMotionValue = false;
const reducedMotionListeners = new Set<() => void>();
let reducedMotionStarted = false;
function startReducedMotion(): void {
  if (reducedMotionStarted) return;
  reducedMotionStarted = true;
  void AccessibilityInfo.isReduceMotionEnabled()
    .then(value => {
      if (value === reducedMotionValue) return;
      reducedMotionValue = value;
      reducedMotionListeners.forEach(listener => listener());
    })
    .catch(() => undefined);
  AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
    if (value === reducedMotionValue) return;
    reducedMotionValue = value;
    reducedMotionListeners.forEach(listener => listener());
  });
}
export function useReducedMotion(): boolean {
  return React.useSyncExternalStore(
    listener => {
      startReducedMotion();
      reducedMotionListeners.add(listener);
      return () => { reducedMotionListeners.delete(listener); };
    },
    () => reducedMotionValue,
    () => reducedMotionValue,
  );
}

export const MotionPressable = React.memo(function MotionPressable({ children, style, disabled, onPressIn, onPressOut, ...props }: PressableProps & { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const animate = (toScale: number, toOpacity: number, duration: number) => {
    Animated.parallel([
      Animated.spring(scale, { toValue: reduced ? 1 : toScale, speed: 42, bounciness: 0, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: toOpacity, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  };
  const flatStyle = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const baseOpacity = typeof flatStyle.opacity === 'number' ? flatStyle.opacity : 1;
  const layoutStyle: ViewStyle = {
    flex: flatStyle.flex,
    flexGrow: flatStyle.flexGrow,
    flexShrink: flatStyle.flexShrink,
    flexBasis: flatStyle.flexBasis,
    width: flatStyle.width,
    minWidth: flatStyle.minWidth,
    maxWidth: flatStyle.maxWidth,
    height: flatStyle.height,
    minHeight: flatStyle.minHeight,
    maxHeight: flatStyle.maxHeight,
    alignSelf: flatStyle.alignSelf,
    margin: flatStyle.margin,
    marginHorizontal: flatStyle.marginHorizontal,
    marginVertical: flatStyle.marginVertical,
    marginTop: flatStyle.marginTop,
    marginBottom: flatStyle.marginBottom,
    marginLeft: flatStyle.marginLeft,
    marginRight: flatStyle.marginRight,
  };
  return (
    <Pressable
      {...props}
      style={layoutStyle}
      disabled={disabled}
      hitSlop={props.hitSlop ?? 6}
      pressRetentionOffset={props.pressRetentionOffset ?? 12}
      android_ripple={props.android_ripple ?? { color: 'rgba(127,127,127,0.16)', borderless: false }}
      onPressIn={event => { if (!disabled) animate(0.965, 0.86, 70); onPressIn?.(event); }}
      onPressOut={event => { animate(1, 1, 110); onPressOut?.(event); }}
    >
      <Animated.View style={[style, { width: '100%', ...(flatStyle.height !== undefined || flatStyle.flex !== undefined || flatStyle.flexGrow !== undefined ? { height: '100%' as const } : null), opacity: Animated.multiply(opacity, baseOpacity), transform: [...(Array.isArray(flatStyle.transform) ? flatStyle.transform : []), { scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
});

export function EnterMotion({ children, delay = 0, style }: { children: React.ReactNode; delay?: number; style?: ViewStyle }) {
  const value = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) { value.setValue(1); return; }
    const animation = Animated.timing(value, { toValue: 1, duration: 340, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [delay, reduced, value]);
  return <Animated.View style={[style, { opacity: value, transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) }] }]}>{children}</Animated.View>;
}

export function EmptyState({ title, message, action, visual }: { title: string; message?: string; action?: React.ReactNode; visual?: React.ReactNode }) {
  const { colors } = useAppTheme();
  return (
    <EnterMotion style={{ alignItems: 'center', gap: 8, paddingVertical: 18, paddingHorizontal: 16 }}>
      {visual ?? <PhaseOneAnimation kind="waterDrop" size={54} speed={0.72} fallback={<View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: colors.cardInner }} />} />}
      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '800', textAlign: 'center' }}>{title}</Text>
      {!!message && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>{message}</Text>}
      {action}
    </EnterMotion>
  );
}

export function FeedbackBanner({ kind, message }: { kind: 'success' | 'error'; message: string }) {
  const { colors } = useAppTheme();
  const shake = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    enter.setValue(reduced ? 1 : 0);
    if (!reduced) Animated.spring(enter, { toValue: 1, speed: 24, bounciness: 5, useNativeDriver: true }).start();
    if (kind === 'error' && !reduced) {
      shake.setValue(0);
      Animated.sequence([1, -1, 0.65, -0.65, 0].map(toValue => Animated.timing(shake, { toValue, duration: 55, easing: Easing.inOut(Easing.quad), useNativeDriver: true }))).start();
    }
  }, [enter, kind, message, reduced, shake]);
  const color = kind === 'success' ? colors.green : colors.danger;
  return (
    <Animated.View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderColor: color, backgroundColor: colors.cardInner, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 11, opacity: enter, transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] }) }, { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }] }}>
      {kind === 'success' ? <PhaseOneAnimation kind="mealCheck" size={26} loop={false} fallback={<CheckCircle2 size={22} color={color} />} /> : <XCircle size={22} color={color} />}
      <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700', flex: 1 }}>{message}</Text>
    </Animated.View>
  );
}

export function Equalizer({ playing, color }: { playing: boolean; color: string }) {
  const bars = useRef([0.35, 0.8, 0.55, 1].map(value => new Animated.Value(value))).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!playing || reduced) {
      bars.forEach((bar, index) => Animated.timing(bar, { toValue: [0.35, 0.8, 0.55, 1][index] ?? 0.5, duration: 160, useNativeDriver: true }).start());
      return undefined;
    }
    let alive = true;
    const loops = bars.map((bar, index) => Animated.loop(Animated.sequence([
      Animated.timing(bar, { toValue: 1, duration: 260 + index * 55, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bar, { toValue: 0.28, duration: 300 + index * 45, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])));
    const appSub = AppState.addEventListener('change', state => {
      if (!alive) return;
      if (state === 'active') loops.forEach(loop => loop.start());
      else loops.forEach(loop => loop.stop());
    });
    loops.forEach(loop => loop.start());
    return () => { alive = false; appSub.remove(); loops.forEach(loop => loop.stop()); };
  }, [bars, playing, reduced]);
  return (
    <View accessibilityLabel={playing ? 'Music playing' : 'Music paused'} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 22 }}>
      {bars.map((bar, index) => <Animated.View key={index} style={{ width: 3.5, height: 20, borderRadius: 3, backgroundColor: color, transform: [{ scaleY: bar }] }} />)}
    </View>
  );
}

export function AnimatedBell({ active, color, size = 21 }: { active: boolean; color: string; size?: number }) {
  const swing = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!active || reduced) { swing.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(swing, { toValue: 1, duration: 150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(swing, { toValue: -1, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(swing, { toValue: 0, duration: 150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(1400),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, reduced, swing]);
  return <Animated.View style={{ transform: [{ rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] }) }] }}><Bell size={size} color={color} /></Animated.View>;
}

export function PopValue({ children, trigger, style, fromScale = 0.72 }: { children: React.ReactNode; trigger: string | number; style?: object; fromScale?: number }) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced) return;
    scale.setValue(fromScale);
    Animated.spring(scale, { toValue: 1, speed: 28, bounciness: 9, useNativeDriver: true }).start();
  }, [fromScale, reduced, scale, trigger]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}


export function AnimatedRing({ size, radius, fraction, color, trackColor, strokeWidth = 6 }: { size: number; radius: number; fraction: number; color: string; trackColor: string; strokeWidth?: number }) {
  const circumference = 2 * Math.PI * radius;
  const safe = Math.max(0, Math.min(1, fraction));
  const progress = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    progress.value = reduced ? safe : withTiming(safe, { duration: 760 });
  }, [progress, reduced, safe]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: circumference * (1 - progress.value) }));
  return (
    <Svg width={size} height={size} style={{ position: 'absolute' }}>
      <Circle cx={size / 2} cy={size / 2} r={radius} stroke={trackColor} strokeWidth={strokeWidth} fill="none" />
      <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        <AnimatedCircle cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeDasharray={String(circumference)} animatedProps={animatedProps} />
      </G>
    </Svg>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Drop in Pressable with calm press feedback. Supports style objects,
// style arrays and pressed style functions like the plain Pressable.
export const FeedbackPressable = React.memo(function FeedbackPressable({ children, style, disabled, feedback = true, onPressIn, onPressOut, ...props }: Omit<PressableProps, 'style' | 'children'> & { children?: React.ReactNode; feedback?: boolean; style?: ViewStyle | (ViewStyle | false | null | undefined)[] | ((state: { pressed: boolean }) => ViewStyle | (ViewStyle | false | null | undefined)[]) }) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = React.useState(false);
  const reduced = useReducedMotion();
  const animate = (toScale: number, toOpacity: number, duration: number) => {
    Animated.parallel([
      Animated.spring(scale, { toValue: reduced ? 1 : toScale, speed: 42, bounciness: 0, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: toOpacity, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  };
  const resolvedStyle = typeof style === 'function' ? style({ pressed }) : style;
  const flatStyle = (StyleSheet.flatten(resolvedStyle) ?? {}) as ViewStyle;
  const baseOpacity = typeof flatStyle.opacity === 'number' ? flatStyle.opacity : 1;
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole ?? 'button'}
      hitSlop={props.hitSlop ?? 6}
      android_ripple={props.android_ripple ?? (feedback ? { color: 'rgba(127,127,127,0.16)', borderless: false } : null)}
      onPressIn={event => { if (typeof style === 'function') setPressed(true); if (feedback && !disabled) animate(0.97, 0.88, 70); onPressIn?.(event); }}
      onPressOut={event => { if (typeof style === 'function') setPressed(false); animate(1, 1, 110); onPressOut?.(event); }}
      style={[resolvedStyle, { opacity: Animated.multiply(opacity, baseOpacity), transform: [...(Array.isArray(flatStyle.transform) ? flatStyle.transform : []), { scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
});

export function ThinkingDots({ color }: { color: string }) {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.25))).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      dots.forEach(dot => dot.setValue(0.7));
      return undefined;
    }
    const loops = dots.map((dot, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 160),
      Animated.timing(dot, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(dot, { toValue: 0.25, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(480 - index * 160),
    ])));
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') loops.forEach(loop => loop.start());
      else loops.forEach(loop => loop.stop());
    });
    loops.forEach(loop => loop.start());
    return () => { appSub.remove(); loops.forEach(loop => loop.stop()); };
  }, [dots, reduced]);
  return (
    <View accessibilityLabel="Thinking" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {dots.map((dot, index) => (
        <Animated.View key={index} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, opacity: dot, transform: [{ scale: dot.interpolate({ inputRange: [0.25, 1], outputRange: [0.8, 1.15] }) }] }} />
      ))}
    </View>
  );
}
