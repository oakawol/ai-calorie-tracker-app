import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Stop } from 'react-native-svg';
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Flame from 'lucide-react-native/icons/flame';
import { hapticGoalCelebration, hapticRingTick } from '../utils/haptics';
import { useAppTheme } from '../theme/ThemeContext';

const SIZE = 250, CENTER = SIZE / 2, RADIUS = 106, CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const WebCircle = Circle as React.ComponentType<React.ComponentProps<typeof Circle> & {style?: {transition: string}} >;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
interface CalorieRingProps { consumed: number; goal: number; dateKey: string }

/** Scrubbing explores the calorie budget; it never changes logged meals or targets. */
export default function CalorieRing({consumed, goal, dateKey}: CalorieRingProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const displaySize = width < 350 ? 214 : width < 430 ? 232 : SIZE;
  const scale = displaySize / SIZE;
  const safeGoal = Number.isFinite(goal) && goal > 0 ? goal : 0;
  const safeConsumed = Number.isFinite(consumed) && consumed >= 0 ? consumed : 0;
  const ratio = safeGoal ? clamp(safeConsumed / safeGoal) : 0;
  const progress = useSharedValue(0);
  const [webProgress, setWebProgress] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const [interacting, setInteracting] = useState(false);
  const latest = useRef({ratio, safeGoal}); latest.current = {ratio, safeGoal};
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const origin = useRef({x: 0, y: 0});
  const previous = useRef(ratio);
  const lastTick = useRef(-1);
  const celebrated = useRef(false);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animate = (value: number, duration = 700) => {
    if (Platform.OS === 'web') setWebProgress(value);
    else progress.value = withTiming(value, {duration});
  };
  const animateRef = useRef(animate); animateRef.current = animate;
  useEffect(() => {
    setPreview(null); setInteracting(false); celebrated.current = false;
    if (restoreTimer.current) clearTimeout(restoreTimer.current);
    // A date change or hydration never produces achievement feedback.
    if (Platform.OS === 'web') {const frame = requestAnimationFrame(() => setWebProgress(ratio)); return () => cancelAnimationFrame(frame);}
    progress.value = withTiming(ratio, {duration: 1000});
  }, [ratio, dateKey, progress]);
  useEffect(() => () => {if (restoreTimer.current) clearTimeout(restoreTimer.current);}, []);
  const animatedProps = useAnimatedProps(() => ({strokeDashoffset: CIRCUMFERENCE * (1 - progress.value)}));

  const explore = (value: number) => {
    const next = clamp(value), tick = Math.round(next * 36);
    if (tick !== lastTick.current) {lastTick.current = tick; void hapticRingTick();}
    if (next >= .995 && previous.current < .995 && !celebrated.current) {
      celebrated.current = true; void hapticGoalCelebration();
    }
    previous.current = next; setPreview(next); animateRef.current(next, 0);
  };
  const exploreRef = useRef(explore); exploreRef.current = explore;
  const finish = () => {setInteracting(false); setPreview(null); animateRef.current(latest.current.ratio);};
  const finishRef = useRef(finish); finishRef.current = finish;
  const angleAt = (x: number, y: number) => ((Math.atan2(y / scaleRef.current - CENTER, x / scaleRef.current - CENTER) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  const inRing = (event: GestureResponderEvent) => {
    const {locationX: x, locationY: y} = event.nativeEvent;
    const distance = Math.hypot(x / scaleRef.current - CENTER, y / scaleRef.current - CENTER);
    return latest.current.safeGoal > 0 && distance >= 82 && distance <= 125;
  };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: inRing,
    onMoveShouldSetPanResponder: () => false,
    onPanResponderGrant: event => {
      if (restoreTimer.current) clearTimeout(restoreTimer.current);
      const {pageX, pageY, locationX, locationY} = event.nativeEvent;
      origin.current = {x: pageX - locationX, y: pageY - locationY};
      setInteracting(true); celebrated.current = false; lastTick.current = -1;
      const value = angleAt(locationX, locationY); previous.current = value;
      exploreRef.current(value);
    },
    onPanResponderMove: event => {
      const raw = angleAt(event.nativeEvent.pageX - origin.current.x, event.nativeEvent.pageY - origin.current.y);
      // Keep a sweep at 0/100% when the gesture crosses the top seam.
      const value = previous.current > .75 && raw < .25 ? 1 : previous.current < .25 && raw > .75 ? 0 : raw;
      exploreRef.current(value);
    },
    onPanResponderRelease: () => finishRef.current(),
    onPanResponderTerminate: () => finishRef.current(),
    onPanResponderTerminationRequest: () => true,
  // All mutable inputs are refs so a drag remains stable through preview renders.
  }), []);
  const accessibleStep = (direction: number) => {
    if (!safeGoal) return;
    if (restoreTimer.current) clearTimeout(restoreTimer.current);
    if (preview === null) {previous.current = ratio; celebrated.current = false; lastTick.current = -1;}
    explore(clamp((preview ?? ratio) + direction * .05));
    restoreTimer.current = setTimeout(() => finishRef.current(), 1800);
  };
  const remaining = safeGoal - safeConsumed;
  const percent = Math.round((preview ?? ratio) * 100);
  const webKeyboard = Platform.OS === 'web' ? {
    onKeyDown: (event: {key: string; preventDefault(): void}) => {
      if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(event.key)) {event.preventDefault(); accessibleStep(event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : -1);}
      if (event.key === 'Escape') {event.preventDefault(); finish();}
    },
  } : {};
  return <View focusable tabIndex={0} {...webKeyboard} accessibilityRole="adjustable" accessibilityLabel="Calorie budget ring" accessibilityHint="Drag around the ring to explore your budget. Adjust up or down to explore in five percent steps." accessibilityValue={{min: 0, max: 100, now: percent, text: percent + ' percent of calorie goal'}} accessibilityActions={[{name: 'increment', label: 'Explore more calories'}, {name: 'decrement', label: 'Explore fewer calories'}]} onAccessibilityAction={event => {if (event.nativeEvent.actionName === 'increment') accessibleStep(1); if (event.nativeEvent.actionName === 'decrement') accessibleStep(-1);}} {...pan.panHandlers} style={{width: displaySize, height: displaySize, alignSelf: 'center', justifyContent: 'center', alignItems: 'center'}}>
    <Svg pointerEvents="none" width={displaySize} height={displaySize} viewBox={`0 0 ${SIZE} ${SIZE}`} style={{position: 'absolute'}}><Defs><LinearGradient id="calorieRingGradient" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0%" stopColor={colors.blue}/><Stop offset="55%" stopColor={colors.purple}/><Stop offset="100%" stopColor={colors.orange}/></LinearGradient></Defs><Circle cx={CENTER} cy={CENTER} r={RADIUS} stroke={colors.cardInner} strokeWidth={13} fill="none"/><G transform="rotate(-90 125 125)">{Platform.OS === 'web' ? <WebCircle cx={CENTER} cy={CENTER} r={RADIUS} stroke="url(#calorieRingGradient)" strokeWidth={13} fill="none" strokeDasharray={String(CIRCUMFERENCE)} strokeDashoffset={CIRCUMFERENCE * (1 - webProgress)} strokeLinecap="round" style={{transition: interacting || preview !== null ? 'none' : 'stroke-dashoffset 1000ms ease-out'}}/> : <AnimatedCircle cx={CENTER} cy={CENTER} r={RADIUS} stroke="url(#calorieRingGradient)" strokeWidth={13} fill="none" strokeDasharray={String(CIRCUMFERENCE)} strokeLinecap="round" animatedProps={animatedProps}/>}</G></Svg>
    <View pointerEvents="none" style={{alignItems: 'center'}}><Flame color={colors.orange} fill={colors.orange} size={23}/><Text style={{color: colors.text, fontSize: width < 350 ? 44 : 53, lineHeight: width < 350 ? 54 : 64, includeFontPadding: true, fontWeight: '700', letterSpacing: -2, marginTop: 4}}>{preview === null ? Math.round(Math.abs(remaining)).toLocaleString() : Math.round(preview * safeGoal).toLocaleString()}</Text><Text style={{color: colors.muted, fontSize: 13, lineHeight: 21}}>{preview === null ? remaining < 0 ? 'over your goal' : 'kcal remaining' : 'kcal · ' + percent + '% of goal'}</Text><View style={{marginTop: 13, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, backgroundColor: `${colors.green}26`}}><Text style={{color: colors.green, fontSize: 10, fontWeight: '700'}}>{preview !== null ? 'EXPLORING YOUR BUDGET' : ratio >= 1 ? 'DAILY GOAL REACHED' : 'YOU’VE GOT THIS'}</Text></View></View>
  </View>;
}
