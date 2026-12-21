import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Bell from 'lucide-react-native/icons/bell';
import CheckCircle2 from 'lucide-react-native/icons/check-circle-2';
import Info from 'lucide-react-native/icons/info';
import XCircle from 'lucide-react-native/icons/x-circle';
import { useAppTheme } from '../src/theme/ThemeContext';
import PhaseOneAnimation from './PhaseOneAnimation';
import Svg, { Circle, G } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);

/** Allocate once per mount; eager Animated.Value construction in useRef
 * otherwise creates throwaway nodes on every chat or composer render. */
export function useStableAnimatedValue(initialValue: number): Animated.Value {
  const ref = useRef<Animated.Value | null>(null);
  if (ref.current === null) ref.current = new Animated.Value(initialValue);
  return ref.current;
}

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

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type AnimatedPressableStyle = React.ComponentProps<typeof AnimatedPressable>['style'];

// Read only the two values press feedback must preserve, walking the
// style in order so the last opacity and transform win, exactly as a
// full flatten resolved them. Flattening merged every style property
// into a new object on every render of every pressable in the app.
function pressableBase(style: StyleProp<ViewStyle>): { opacity: number; transform: ViewStyle['transform'] } {
  let opacity = 1;
  let transform: ViewStyle['transform'];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const viewStyle = node as ViewStyle;
    if ('opacity' in viewStyle) opacity = typeof viewStyle.opacity === 'number' ? viewStyle.opacity : 1;
    if ('transform' in viewStyle) transform = Array.isArray(viewStyle.transform) ? viewStyle.transform : undefined;
  };
  walk(style);
  return { opacity, transform };
}

// The multiply and transform nodes are created once per base value
// instead of on every render. A fresh animated node each render made
// the native side tear down and rebuild the animation graph.
function usePressableAnimatedStyle(
  style: StyleProp<ViewStyle>,
  scale: Animated.Value,
  opacity: Animated.Value,
) {
  const base = useMemo(() => pressableBase(style), [style]);
  const animatedOpacity = useMemo(() => Animated.multiply(opacity, base.opacity), [base.opacity, opacity]);
  const transform = useMemo(
    () => [...(base.transform ?? []), { scale }],
    [base.transform, scale],
  );
  return useMemo<AnimatedPressableStyle>(
    () => [style, { opacity: animatedOpacity, transform }] as AnimatedPressableStyle,
    [animatedOpacity, style, transform],
  );
}

export const MotionPressable = React.memo(function MotionPressable({ children, style, disabled, onPressIn, onPressOut, ...props }: PressableProps & { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const animate = useCallback((toScale: number, toOpacity: number, duration: number) => {
    Animated.parallel([
      Animated.spring(scale, { toValue: reduced ? 1 : toScale, speed: 42, bounciness: 0, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: toOpacity, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [opacity, reduced, scale]);
  const animatedStyle = usePressableAnimatedStyle(style, scale, opacity);
  return (
    <AnimatedPressable
      {...props}
      style={animatedStyle}
      disabled={disabled}
      hitSlop={props.hitSlop ?? 6}
      pressRetentionOffset={props.pressRetentionOffset ?? 12}
      android_ripple={props.android_ripple ?? { color: 'rgba(127,127,127,0.16)', borderless: false }}
      onPressIn={event => { if (!disabled) animate(0.965, 0.86, 70); onPressIn?.(event); }}
      onPressOut={event => { animate(1, 1, 110); onPressOut?.(event); }}
    >
      {children}
    </AnimatedPressable>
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
  // Nodes depend only on the animated value, so an inline style prop
  // changing identity each render never recreates them.
  const transform = useMemo(() => [
    { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
    { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
  ], [value]);
  const animatedStyle = useMemo(() => [style, { opacity: value, transform }], [style, transform, value]);
  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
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

export type FeedbackKind = 'success' | 'error' | 'info';

export function FeedbackBanner({ kind, message }: { kind: FeedbackKind; message: string }) {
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
  const color = kind === 'success' ? colors.green : kind === 'info' ? colors.blue : colors.danger;
  const transform = useMemo(() => [
    { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] }) },
    { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
  ], [enter, shake]);
  const animatedStyle = useMemo(() => ({
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 9, borderWidth: 1, borderColor: color,
    backgroundColor: colors.cardInner, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 11, opacity: enter,
    transform,
  }), [color, colors.cardInner, enter, transform]);
  return (
    <Animated.View accessibilityLiveRegion="polite" style={animatedStyle}>
      {kind === 'success' ? <PhaseOneAnimation kind="mealCheck" size={26} loop={false} fallback={<CheckCircle2 size={22} color={color} />} /> : kind === 'info' ? <Info size={22} color={color} /> : <XCircle size={22} color={color} />}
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
  const barStyles = useMemo(
    () => bars.map(bar => ({ width: 3.5, height: 20, borderRadius: 3, backgroundColor: color, transform: [{ scaleY: bar }] })),
    [bars, color],
  );
  return (
    <View accessibilityLabel={playing ? 'Music playing' : 'Music paused'} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 22 }}>
      {barStyles.map((barStyle, index) => <Animated.View key={index} style={barStyle} />)}
    </View>
  );
}

export function AnimatedBell({ active, color, size = 21 }: { active: boolean; color: string; size?: number }) {
  const swing = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!active || reduced) { swing.setValue(0); return undefined; }
    let loop: Animated.CompositeAnimation | null = null;
    const startLoop = () => {
      if (loop) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(swing, { toValue: 1, duration: 150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(swing, { toValue: -1, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(swing, { toValue: 0, duration: 150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.delay(1400),
      ]));
      loop.start();
    };
    const stopLoop = () => { loop?.stop(); loop = null; swing.setValue(0); };
    if (AppState.currentState === 'active') startLoop();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') startLoop();
      else stopLoop();
    });
    return () => { sub.remove(); stopLoop(); };
  }, [active, reduced, swing]);
  const animatedStyle = useMemo(() => ({
    transform: [{ rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] }) }],
  }), [swing]);
  return <Animated.View style={animatedStyle}><Bell size={size} color={color} /></Animated.View>;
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
  const animatedStyle = useMemo(() => [style, { transform: [{ scale }] }], [scale, style]);
  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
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

// Drop in Pressable with calm press feedback. Supports style objects,
// style arrays and pressed style functions like the plain Pressable.
type FeedbackPressableProps = Omit<PressableProps, 'style' | 'children'> & {
  children?: React.ReactNode;
  feedback?: boolean;
  style?: ViewStyle | (ViewStyle | false | null | undefined)[] | ((state: { pressed: boolean }) => ViewStyle | (ViewStyle | false | null | undefined)[]);
};

// feedback false renders a plain Pressable. Message bubbles use it:
// no animated opacity, no scale and no press out animation, so a
// long press or a scroll touch can never wobble the bubble on
// Android. Ripple, long press, accessibility and style pass through
// exactly as given, and a pressed style function is handled by the
// plain Pressable itself with no state rerender.
function PlainFeedbackPressable({ children, style, disabled, feedback: _feedback, ...props }: FeedbackPressableProps) {
  return (
    <Pressable
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole ?? 'button'}
      hitSlop={props.hitSlop ?? 6}
      android_ripple={props.android_ripple ?? null}
      style={style as PressableProps['style']}
    >
      {children}
    </Pressable>
  );
}

function AnimatedFeedbackPressable({ children, style, disabled, feedback: _feedback, onPressIn, onPressOut, ...props }: FeedbackPressableProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = React.useState(false);
  const reduced = useReducedMotion();
  const animate = useCallback((toScale: number, toOpacity: number, duration: number) => {
    Animated.parallel([
      Animated.spring(scale, { toValue: reduced ? 1 : toScale, speed: 42, bounciness: 0, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: toOpacity, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [opacity, reduced, scale]);
  const resolvedStyle = typeof style === 'function' ? style({ pressed }) : style;
  const animatedStyle = usePressableAnimatedStyle(resolvedStyle, scale, opacity);
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole ?? 'button'}
      hitSlop={props.hitSlop ?? 6}
      android_ripple={props.android_ripple ?? { color: 'rgba(127,127,127,0.16)', borderless: false }}
      onPressIn={event => { if (typeof style === 'function') setPressed(true); if (!disabled) animate(0.97, 0.88, 70); onPressIn?.(event); }}
      onPressOut={event => { if (typeof style === 'function') setPressed(false); animate(1, 1, 110); onPressOut?.(event); }}
      style={animatedStyle}
    >
      {children}
    </AnimatedPressable>
  );
}

export const FeedbackPressable = React.memo(function FeedbackPressable(props: FeedbackPressableProps) {
  return props.feedback === false
    ? <PlainFeedbackPressable {...props} />
    : <AnimatedFeedbackPressable {...props} />;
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
  const dotStyles = useMemo(() => dots.map(dot => ({
    width: 6, height: 6, borderRadius: 3, backgroundColor: color, opacity: dot,
    transform: [{ scale: dot.interpolate({ inputRange: [0.25, 1], outputRange: [0.8, 1.15] }) }],
  })), [color, dots]);
  return (
    <View accessibilityLabel="Thinking" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {dotStyles.map((dotStyle, index) => (
        <Animated.View key={index} style={dotStyle} />
      ))}
    </View>
  );
}
