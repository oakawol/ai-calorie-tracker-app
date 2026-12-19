import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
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
import { Check, Footprints, Sparkles, Target } from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { stepsPercent, stepsProgress, stepsRemaining, type StepsSnapshot } from '../shared/stepsCard';

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const RING_SIZE = 104;
const RING_RADIUS = 45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const CONFETTI_COLORS = ['#FF8A3D', '#FF4D6D', '#8B5CF6', '#38BDF8', '#34D399', '#FACC15'];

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

export default function StepsChatCard({ snapshot, messageId, senderName, maxWidthRatio = 0.82 }: {
  snapshot: StepsSnapshot;
  messageId: string;
  senderName: string;
  maxWidthRatio?: number;
}) {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const ratio = stepsProgress(snapshot);
  const percent = stepsPercent(snapshot);
  const remaining = stepsRemaining(snapshot);
  const goalDone = snapshot.steps >= snapshot.goal;
  const cardWidth = Math.max(232, Math.min(320, (width - 28) * maxWidthRatio));
  const gradientId = useMemo(() => `stepsRing${messageId.replace(/[^a-zA-Z0-9]/g, '').slice(-18)}`, [messageId]);
  const progress = useSharedValue(reducedMotion ? ratio : 0);
  const entrance = useSharedValue(reducedMotion ? 1 : 0);
  const glow = useSharedValue(reducedMotion ? 0.45 : 0.2);
  const shimmer = useSharedValue(reducedMotion ? 1 : -1);
  const burst = useSharedValue(reducedMotion ? 1 : 0);
  const [displaySteps, setDisplaySteps] = useState(reducedMotion ? snapshot.steps : 0);
  const countStep = Math.max(1, Math.ceil(snapshot.steps / 90));

  useAnimatedReaction(
    () => progress.value,
    value => {
      const raw = Math.round(snapshot.steps * (ratio > 0 ? value / ratio : 1));
      const next = raw >= snapshot.steps
        ? snapshot.steps
        : Math.min(snapshot.steps, Math.round(raw / countStep) * countStep);
      runOnJS(setDisplaySteps)(next);
    },
    [countStep, ratio, snapshot.steps],
  );

  useEffect(() => {
    if (reducedMotion) {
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
      setDisplaySteps(snapshot.steps);
      return;
    }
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
  }, [burst, entrance, glow, goalDone, progress, ratio, reducedMotion, shimmer, snapshot.steps]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: entrance.value,
    transform: [
      { translateY: (1 - entrance.value) * 16 },
      { scale: 0.94 + entrance.value * 0.06 },
    ],
    shadowOpacity: isDark ? glow.value * 0.42 : glow.value * 0.2,
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_CIRCUMFERENCE * (1 - progress.value),
  }));
  const glowProps = useAnimatedProps(() => ({
    opacity: glow.value * 0.34,
    strokeDashoffset: RING_CIRCUMFERENCE * (1 - progress.value),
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

  const date = new Date(`${snapshot.date}T12:00:00`);
  const dateLabel = date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const timeLabel = new Date(snapshot.capturedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <Reanimated.View
      accessibilityLabel={`${senderName} shared ${snapshot.steps.toLocaleString()} steps of ${snapshot.goal.toLocaleString()} goal. ${percent} percent complete. ${snapshot.distanceKm.toFixed(2)} kilometres. ${snapshot.burnKcal.toLocaleString()} kilocalories burned. ${dateLabel} at ${timeLabel}.`}
      style={[{
        width: cardWidth,
        borderRadius: 22,
        overflow: 'hidden',
        backgroundColor: isDark ? '#15151B' : '#FFFFFF',
        borderWidth: 1.5,
        borderColor: goalDone ? colors.green : colors.coral,
        shadowColor: goalDone ? colors.green : colors.coral,
        shadowOffset: { width: 0, height: 8 },
        shadowRadius: 18,
        elevation: Platform.OS === 'android' ? 0 : 5,
      }, cardStyle]}
    >
      <View pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, right: -58, top: -72, backgroundColor: colors.purple, opacity: isDark ? 0.2 : 0.13 }} />
      {Platform.OS !== 'android' && <View pointerEvents="none" style={{ position: 'absolute', width: 118, height: 118, borderRadius: 59, left: -52, bottom: -66, backgroundColor: colors.orange, opacity: isDark ? 0.18 : 0.12 }} />}
      <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', top: -46, bottom: -46, left: cardWidth * 0.42, width: 54, backgroundColor: '#FFFFFF', zIndex: 4 }, shimmerStyle]} />
      {goalDone && Array.from({ length: 30 }, (_, index) => (
        <ConfettiPiece key={index} index={index} burst={burst} reducedMotion={reducedMotion} />
      ))}

      <View style={{ paddingHorizontal: 14, paddingTop: 13, paddingBottom: 11 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral }}>
            <Footprints size={19} color="#FFFFFF" fill="#FFFFFF" strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900' }}>My steps today</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color: colors.muted, fontSize: 11.5, lineHeight: 16, fontWeight: '700' }}>
              {dateLabel} · {timeLabel}
            </Text>
          </View>
          <Reanimated.View style={[{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999, backgroundColor: goalDone ? colors.green : colors.orange, flexDirection: 'row', alignItems: 'center', gap: 4 }, badgeStyle]}>
            {goalDone ? <Check size={13} color="#FFFFFF" strokeWidth={3.2} /> : <Sparkles size={13} color="#FFFFFF" strokeWidth={2.6} />}
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{percent}%</Text>
          </Reanimated.View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, marginTop: 12 }}>
          <View style={{ width: RING_SIZE, height: RING_SIZE, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} style={{ position: 'absolute' }}>
              <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor={colors.orange} />
                  <Stop offset="0.36" stopColor={colors.coral} />
                  <Stop offset="0.68" stopColor={colors.purple} />
                  <Stop offset="1" stopColor={colors.blue} />
                </LinearGradient>
              </Defs>
              <Circle cx={52} cy={52} r={RING_RADIUS} fill="none" stroke={colors.cardInner} strokeWidth={10} />
              <G transform="rotate(-90 52 52)">
                <AnimatedCircle cx={52} cy={52} r={RING_RADIUS} fill="none" stroke={goalDone ? colors.green : colors.coral} strokeWidth={17} strokeLinecap="round" strokeDasharray={String(RING_CIRCUMFERENCE)} animatedProps={glowProps} />
                <AnimatedCircle cx={52} cy={52} r={RING_RADIUS} fill="none" stroke={`url(#${gradientId})`} strokeWidth={10} strokeLinecap="round" strokeDasharray={String(RING_CIRCUMFERENCE)} animatedProps={ringProps} />
              </G>
            </Svg>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: colors.coral, fontSize: 25, lineHeight: 28, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
              {displaySteps.toLocaleString()}
            </Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10.5, lineHeight: 14, fontWeight: '800' }}>
              of {snapshot.goal.toLocaleString()} steps
            </Text>
          </View>

          <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <View style={{ borderRadius: 15, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: isDark ? '#20202A' : '#F5F5F8' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Target size={14} color={colors.green} strokeWidth={2.7} />
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10, fontWeight: '900', letterSpacing: 0.7 }}>GOAL</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={{ color: colors.green, fontSize: 15, lineHeight: 20, fontWeight: '900', marginTop: 2 }}>
                {goalDone ? 'Goal complete' : `${remaining.toLocaleString()} left`}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              <View style={{ flex: 1, minWidth: 0, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: isDark ? '#20202A' : '#F5F5F8' }}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: colors.muted, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>DISTANCE</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: colors.blue, fontSize: 15.5, lineHeight: 20, fontWeight: '900', marginTop: 2, fontVariant: ['tabular-nums'] }}>
                  {snapshot.distanceKm.toFixed(1)} km
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: isDark ? '#20202A' : '#F5F5F8' }}>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>BURN</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: colors.orange, fontSize: 15.5, lineHeight: 20, fontWeight: '900', marginTop: 2, fontVariant: ['tabular-nums'] }}>
                  {snapshot.burnKcal.toLocaleString()} kcal
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View style={{ height: 7, borderRadius: 999, overflow: 'hidden', backgroundColor: isDark ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.07)', marginTop: 12 }}>
          <Reanimated.View style={[{ width: '100%', height: '100%', borderRadius: 999, overflow: 'hidden', flexDirection: 'row', transformOrigin: 'left center' }, barStyle]}>
            {[colors.blue, colors.purple, colors.orange].map(color => (
              <View key={color} style={{ flex: 1, backgroundColor: color }} />
            ))}
          </Reanimated.View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 7 }}>
          <Text style={{ color: colors.muted, fontSize: 10.5, fontWeight: '700' }}>0%</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flex: 1, color: colors.muted, fontSize: 10.5, lineHeight: 15, fontWeight: '700', textAlign: 'center' }}>
            Real steps from {snapshot.source}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 10.5, fontWeight: '700' }}>100%</Text>
        </View>
      </View>
    </Reanimated.View>
  );
}
