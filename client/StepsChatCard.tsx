import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import Svg, { Circle, Defs, G, LinearGradient, Stop } from 'react-native-svg';
import Reanimated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Check from 'lucide-react-native/icons/check';
import Footprints from 'lucide-react-native/icons/footprints';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Target from 'lucide-react-native/icons/target';
import { LinearGradient as ExpoLinearGradient } from 'expo-linear-gradient';
import { claimStepsCardAnimation, stepsCardAnimationClaimed, stepsPercent, stepsProgress, stepsRemaining, type StepsSnapshot } from '../shared/stepsCard';

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const RING_SIZE = 112;
const CONFETTI_COLORS = ['#F59E0B', '#FBBF24', '#22C55E', '#FEF3C7', '#F97316'];
const AMBER = '#F59E0B';
const AMBER_SOFT = 'rgba(245,158,11,0.13)';
const CREAM = '#FFF7E8';
const CREAM_MUTED = 'rgba(255,247,232,0.62)';
// Built once. The card rerenders on every count up step, and the
// toLocale calls they replace built a fresh Intl formatter each time.
const DATE_FORMAT = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' });
const TIME_FORMAT = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
const NUMBER_FORMAT = new Intl.NumberFormat();

function ConfettiPiece({ index, burst, reducedMotion }: {
  index: number;
  burst: SharedValue<number>;
  reducedMotion: boolean;
}) {
  const seed = useMemo(() => {
    const wave = Math.sin((index + 1) * 12.9898) * 43758.5453;
    const random = wave - Math.floor(wave);
    return {
      left: 4 + random * 92,
      drift: -34 + ((index * 37) % 69),
      fall: 92 + ((index * 29) % 86),
      rotate: 180 + ((index * 53) % 420),
      width: index % 3 === 0 ? 5 : 8,
      height: index % 4 === 0 ? 5 : 11,
      delay: (index % 7) * 0.035,
    };
  }, [index]);
  const style = useAnimatedStyle(() => {
    const local = Math.max(0, Math.min(1, (burst.value - seed.delay) / Math.max(0.01, 1 - seed.delay)));
    return {
      opacity: reducedMotion ? 0 : interpolate(local, [0, 0.12, 0.78, 1], [0, 1, 1, 0]),
      transform: [
        { translateX: seed.drift * local },
        { translateY: -18 + seed.fall * local * local },
        { rotate: `${seed.rotate * local}deg` },
        { scale: interpolate(local, [0, 0.18, 1], [0.4, 1, 0.82]) },
      ],
    };
  });
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{
        position: 'absolute',
        top: 8,
        left: `${seed.left}%`,
        width: seed.width,
        height: seed.height,
        borderRadius: index % 3 === 0 ? 99 : 2,
        backgroundColor: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
        zIndex: 5,
      }, style]}
    />
  );
}

function StepsChatCard({ snapshot, messageId, senderName, maxWidthRatio = 0.82 }: {
  snapshot: StepsSnapshot;
  messageId: string;
  senderName: string;
  maxWidthRatio?: number;
}) {
  const { width, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const ratio = stepsProgress(snapshot);
  const percent = stepsPercent(snapshot);
  const remaining = stepsRemaining(snapshot);
  const goalDone = snapshot.steps >= snapshot.goal;
  const cardWidth = Math.min(340, Math.max(0, (width - 24) * maxWidthRatio));
  // Narrow cards and large system fonts shrink the ring and padding so
  // the stat column keeps readable room. Warm Amber colours stay exact.
  const compact = cardWidth < 300;
  const ringSize = cardWidth < 252 || fontScale > 1.45 ? 86 : compact || fontScale > 1.25 ? 98 : RING_SIZE;
  const ringRadius = ringSize / 2 - 8;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const cardPadding = compact ? 12 : 16;
  // A tiny goal with huge steps can reach six figures. The badge caps
  // at 999+% so it never squeezes the title out; the accessibility
  // label below still speaks the real percent.
  const badgePercent = percent > 999 ? '999+%' : `${percent}%`;
  const gradientId = useMemo(() => `stepsRing${messageId.replace(/[^a-zA-Z0-9]/g, '').slice(-18)}`, [messageId]);
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);
  // Once per message in this app session. A remount after scrolling or
  // a tab return starts at the final card, with no replay.
  const [shouldAnimate] = useState(() => !stepsCardAnimationClaimed(messageId));
  const animationStartedRef = useRef(false);
  const still = reducedMotion || !shouldAnimate;
  const progress = useSharedValue(still ? ratio : 0);
  const entrance = useSharedValue(still ? 1 : 0);
  const glow = useSharedValue(still ? 0.45 : 0.2);
  const shimmer = useSharedValue(still ? 1 : -1);
  const burst = useSharedValue(still ? 1 : 0);
  const [displaySteps, setDisplaySteps] = useState(still ? snapshot.steps : 0);
  const lastDisplaySteps = useSharedValue(still ? snapshot.steps : 0);
  const countStep = Math.max(1, Math.ceil(snapshot.steps / 90));
  const stepsText = NUMBER_FORMAT.format(displaySteps);
  const stepsFontSize = Math.round((stepsText.length >= 7 ? 19 : stepsText.length >= 6 ? 22 : 26) * ringSize / RING_SIZE);

  useAnimatedReaction(
    () => progress.value,
    value => {
      const raw = Math.round(snapshot.steps * (ratio > 0 ? value / ratio : 1));
      const next = raw >= snapshot.steps
        ? snapshot.steps
        : Math.min(snapshot.steps, Math.round(raw / countStep) * countStep);
      if (next !== lastDisplaySteps.value) { lastDisplaySteps.value = next; runOnJS(setDisplaySteps)(next); }
    },
    [countStep, lastDisplaySteps, ratio, snapshot.steps],
  );

  useEffect(() => {
    const settleFinal = () => {
      cancelAnimation(progress);
      cancelAnimation(entrance);
      cancelAnimation(glow);
      cancelAnimation(shimmer);
      cancelAnimation(burst);
      progress.value = ratio;
      entrance.value = 1;
      glow.value = 0.45;
      shimmer.value = 1;
      burst.value = 1;
      setDisplaySteps(current => (current === snapshot.steps ? current : snapshot.steps));
    };
    if (reducedMotion || !shouldAnimate) {
      settleFinal();
      return undefined;
    }
    if (!focused || !appActive) {
      // Hidden Social never animates. A card that already started
      // settles final instead of replaying when the tab returns. A
      // card that never started keeps its one animation for first view.
      if (animationStartedRef.current) settleFinal();
      return undefined;
    }
    if (animationStartedRef.current) return undefined;
    if (!claimStepsCardAnimation(messageId)) {
      settleFinal();
      return undefined;
    }
    animationStartedRef.current = true;
    entrance.value = 0;
    progress.value = 0;
    burst.value = 0;
    entrance.value = withSpring(1, { damping: 15, stiffness: 170, mass: 0.8 });
    progress.value = withDelay(90, withTiming(ratio, { duration: 1450, easing: Easing.out(Easing.cubic) }));
    glow.value = withRepeat(withSequence(
      withTiming(0.72, { duration: 1150, easing: Easing.inOut(Easing.quad) }),
      withTiming(0.24, { duration: 1150, easing: Easing.inOut(Easing.quad) }),
    ), 3, false);
    shimmer.value = -1;
    shimmer.value = withRepeat(withSequence(
      withDelay(650, withTiming(1, { duration: 1050, easing: Easing.inOut(Easing.quad) })),
      withDelay(2600, withTiming(-1, { duration: 0 })),
    ), 2, false);
    if (goalDone) {
      burst.value = withDelay(1180, withTiming(1, { duration: 1650, easing: Easing.out(Easing.quad) }));
    }
    return () => {
      cancelAnimation(progress);
      cancelAnimation(entrance);
      cancelAnimation(glow);
      cancelAnimation(shimmer);
      cancelAnimation(burst);
    };
  }, [appActive, burst, entrance, focused, glow, goalDone, messageId, progress, ratio, reducedMotion, shimmer, shouldAnimate, snapshot.steps]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: entrance.value,
    transform: [
      { translateY: (1 - entrance.value) * 16 },
      { scale: 0.94 + entrance.value * 0.06 },
    ],
    shadowOpacity: Platform.OS === 'android' ? 0 : glow.value * 0.42,
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: ringCircumference * (1 - progress.value),
  }));
  const glowProps = useAnimatedProps(() => ({
    opacity: glow.value * 0.34,
    strokeDashoffset: ringCircumference * (1 - progress.value),
  }));
  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.max(progress.value > 0 ? 0.03 : 0, progress.value) }],
  }));
  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0 : interpolate(shimmer.value, [-1, -0.25, 0.35, 1], [0, 0.2, 0.34, 0]),
    transform: [
      { translateX: shimmer.value * cardWidth * 0.72 },
      { rotate: '18deg' },
    ],
  }));
  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.82 + entrance.value * 0.18 }],
  }));

  const dateLabel = DATE_FORMAT.format(new Date(`${snapshot.date}T12:00:00`));
  const timeLabel = TIME_FORMAT.format(new Date(snapshot.capturedAt));
  // Formatted once and shared by the accessibility label and the card.
  const goalText = NUMBER_FORMAT.format(snapshot.goal);
  const burnText = NUMBER_FORMAT.format(snapshot.burnKcal);

  return (
    <Reanimated.View
      accessibilityLabel={`${senderName} shared ${NUMBER_FORMAT.format(snapshot.steps)} steps of ${goalText} goal. ${percent} percent complete. ${snapshot.distanceKm === null ? 'Estimated distance unknown' : `Estimated distance ${snapshot.distanceKm.toFixed(2)} kilometres`}. Estimated burn ${burnText} kilocalories. ${dateLabel} at ${timeLabel}.`}
      style={[{
        width: cardWidth,
        borderRadius: 26,
        overflow: 'hidden',
        backgroundColor: '#211609',
        borderWidth: 1,
        borderColor: 'rgba(245,158,11,0.45)',
        shadowColor: AMBER,
        shadowOffset: { width: 0, height: 8 },
        shadowRadius: 18,
        elevation: Platform.OS === 'android' ? 0 : 5,
      }, cardStyle]}
    >
      {Platform.OS !== 'android' && <ExpoLinearGradient pointerEvents="none" colors={['#1A120B', '#2B1A0E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />}
      <View pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, right: -58, top: -72, backgroundColor: AMBER, opacity: 0.14 }} />
      <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', top: -46, bottom: -46, left: cardWidth * 0.42, width: 54, backgroundColor: '#FFFFFF', zIndex: 4 }, shimmerStyle]} />
      {goalDone && Array.from({ length: Platform.OS === 'android' ? 12 : 30 }, (_, index) => (
        <ConfettiPiece key={index} index={index} burst={burst} reducedMotion={reducedMotion} />
      ))}

      <View style={{ paddingHorizontal: cardPadding, paddingTop: cardPadding, paddingBottom: compact ? 12 : 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 7 : 9 }}>
          <View style={{ width: compact ? 34 : 38, height: compact ? 34 : 38, flexShrink: 0, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: AMBER }}>
            <Footprints size={20} color="#1A120B" fill="#1A120B" strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={{ color: CREAM, fontSize: compact ? 15.5 : 17, lineHeight: 21, fontWeight: '900' }}>My steps today</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={{ color: CREAM_MUTED, fontSize: 11.5, lineHeight: 16, fontWeight: '700' }}>
              {dateLabel} · {timeLabel}
            </Text>
          </View>
          <Reanimated.View style={[{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999, backgroundColor: AMBER, flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0, maxWidth: 104 }, badgeStyle]}>
            {goalDone ? <Check size={13} color="#1A120B" strokeWidth={3.2} /> : <Sparkles size={13} color="#1A120B" strokeWidth={2.6} />}
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ color: '#1A120B', fontSize: 11, fontWeight: '900', flexShrink: 1, minWidth: 0 }}>{badgePercent}</Text>
          </Reanimated.View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 10 : 13, marginTop: compact ? 10 : 12 }}>
          <View style={{ width: ringSize, height: ringSize, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`} style={{ position: 'absolute' }}>
              <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#FBBF24" />
                  <Stop offset="0.55" stopColor={AMBER} />
                  <Stop offset="1" stopColor="#D97706" />
                </LinearGradient>
              </Defs>
              <Circle cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} fill="none" stroke="rgba(245,158,11,0.18)" strokeWidth={compact ? 10 : 11} />
              <G transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}>
                <AnimatedCircle cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} fill="none" stroke={AMBER} strokeWidth={compact ? 16 : 18} strokeLinecap="round" strokeDasharray={String(ringCircumference)} animatedProps={glowProps} />
                <AnimatedCircle cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} fill="none" stroke={`url(#${gradientId})`} strokeWidth={compact ? 10 : 11} strokeLinecap="round" strokeDasharray={String(ringCircumference)} animatedProps={ringProps} />
              </G>
            </Svg>
            <View style={{ width: ringSize - 28, alignItems: 'center' }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.1} style={{ width: '100%', textAlign: 'center', color: AMBER, fontSize: stepsFontSize, lineHeight: stepsFontSize + 4, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
                {stepsText}
              </Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1} style={{ width: '100%', textAlign: 'center', color: CREAM_MUTED, fontSize: 10, lineHeight: 14, fontWeight: '800' }}>
                of {goalText} steps
              </Text>
            </View>
          </View>

          <View style={{ flex: 1, minWidth: 0, gap: compact ? 7 : 8 }}>
            <View style={{ borderRadius: 15, paddingHorizontal: compact ? 8 : 10, paddingVertical: 8, backgroundColor: AMBER_SOFT }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Target size={14} color={'#22C55E'} strokeWidth={2.7} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ flex: 1, minWidth: 0, color: CREAM_MUTED, fontSize: 10, fontWeight: '900', letterSpacing: 0.7 }}>GOAL</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, minWidth: 0, color: '#22C55E', fontSize: compact ? 14 : 15, lineHeight: 20, fontWeight: '900', marginTop: 2 }}>
                {goalDone ? 'Goal complete' : `${NUMBER_FORMAT.format(remaining)} left`}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              <View style={{ flex: 1, minWidth: 0, borderRadius: 15, paddingHorizontal: compact ? 7 : 9, paddingVertical: 8, backgroundColor: AMBER_SOFT }}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ flexShrink: 1, minWidth: 0, color: CREAM_MUTED, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>EST. DISTANCE</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, minWidth: 0, color: CREAM, fontSize: compact ? 14 : 15.5, lineHeight: 20, fontWeight: '900', marginTop: 2, fontVariant: ['tabular-nums'] }}>
                  {snapshot.distanceKm === null ? 'Unknown' : `${snapshot.distanceKm.toFixed(1)} km`}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, borderRadius: 15, paddingHorizontal: compact ? 7 : 9, paddingVertical: 8, backgroundColor: AMBER_SOFT }}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={{ flexShrink: 1, minWidth: 0, color: CREAM_MUTED, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>EST. BURN</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, minWidth: 0, color: AMBER, fontSize: compact ? 14 : 15.5, lineHeight: 20, fontWeight: '900', marginTop: 2, fontVariant: ['tabular-nums'] }}>
                  {burnText} kcal
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View style={{ height: 7, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,247,232,0.12)', marginTop: 12 }}>
          <Reanimated.View style={[{ width: '100%', height: '100%', borderRadius: 999, overflow: 'hidden', flexDirection: 'row', transformOrigin: 'left center' }, barStyle]}>
            <View style={{ flex: 1, backgroundColor: AMBER }} />
          </Reanimated.View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 7 }}>
          <Text maxFontSizeMultiplier={1.15} style={{ flexShrink: 0, color: CREAM_MUTED, fontSize: 10.5, fontWeight: '700' }}>0%</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ flex: 1, minWidth: 0, color: CREAM_MUTED, fontSize: 10.5, lineHeight: 15, fontWeight: '700', textAlign: 'center' }}>
            Real steps from {snapshot.source}
          </Text>
          <Text maxFontSizeMultiplier={1.15} style={{ flexShrink: 0, color: CREAM_MUTED, fontSize: 10.5, fontWeight: '700' }}>100%</Text>
        </View>
      </View>
    </Reanimated.View>
  );
}

export default React.memo(StepsChatCard);
