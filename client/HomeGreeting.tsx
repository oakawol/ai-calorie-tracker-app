import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Text, View, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { nextHomeGreeting } from '../src/services/homeGreetingSession';
import { homeGreetingGender, homeGreetingPeriod, neutralGreetingFallback, type HomeGreetingDraw, type GreetingPose } from '../shared/homeGreeting';
import { useReducedMotion } from './motionEnvironment';
import { useStableAnimatedValue } from './useStableAnimatedValue';

const PHONE_SPRITE = require('../assets/sprites/greeting-phone.webp');
const HOME_POSES = require('../assets/sprites/greeting-poses.webp');
const TYPING_MS = 660;
const REVEAL_MS = 180;
const REVEAL_WATCHDOG_MS = TYPING_MS + REVEAL_MS + 250;
const MASCOT_SIZE = 44;
type GreetingSelection = { scope: string; sequence: number; draw: HomeGreetingDraw };

// Compact Home-only atlas is cropped from the existing companion's art.
// Loading the full 1152x3456 texture for a subsecond hello would decode
// ~15 MiB on cold Home. The 512x640 atlas decodes to ~1.25 MiB instead.
// Phone is a separate small sprite so that pose does not need the atlas.
const POSE_CELLS: Record<Exclude<GreetingPose, 'phone'>, readonly number[]> = {
  waving: [0], stretching: [1], drinking: [2], reading: [3], watering: [4],
  cooking: [5], gaming: [6], yoga: [7],
  laptop: [8, 9, 10, 11], eating: [12, 13, 14, 15], sleeping: [16, 17, 18, 19],
};
const FRAME_RANGE = [0, 0.249, 0.25, 0.499, 0.5, 0.749, 0.75, 1];

const HomeMascot = memo(function HomeMascot({ pose, progress }: { pose: GreetingPose; progress: Animated.Value }) {
  if (pose === 'phone') return <Image source={PHONE_SPRITE} style={{ width: MASCOT_SIZE, height: MASCOT_SIZE }} resizeMode="contain" fadeDuration={0} />;
  const cells = POSE_CELLS[pose];
  const x = (cell: number) => -(cell % 4) * MASCOT_SIZE;
  const y = (cell: number) => -Math.floor(cell / 4) * MASCOT_SIZE;
  const offset = (axis: (cell: number) => number) => cells.length === 1
    ? axis(cells[0]!)
    : progress.interpolate({ inputRange: FRAME_RANGE,
      outputRange: cells.flatMap(cell => [axis(cell), axis(cell)]), extrapolate: 'clamp' });
  return (
    <View style={{ width: MASCOT_SIZE, height: MASCOT_SIZE, overflow: 'hidden' }}>
      <Animated.Image source={HOME_POSES} fadeDuration={0} resizeMode="stretch"
        style={{ position: 'absolute', top: 0, left: 0, width: MASCOT_SIZE * 4, height: MASCOT_SIZE * 5,
          transform: [{ translateX: offset(x) }, { translateY: offset(y) }] }} />
    </View>
  );
});

function GreetingText({ headline, subtitle, muted }: { headline: string; subtitle: string; muted: string }) {
  return (
    <View style={{ gap: 3, justifyContent: 'center', minWidth: 0 }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.6}
        style={{ color: muted, fontSize: 14, lineHeight: 20, includeFontPadding: false }}>{headline}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.6}
        style={{ color: muted, fontSize: 12.5, lineHeight: 17, includeFontPadding: false }}>{subtitle}</Text>
    </View>
  );
}

// Memoized and isolated from the dashboard. The one-shot dots and
// crossfade run on the native driver. The sprite is removed at finish,
// so no sprite loop or texture remains mounted after the reveal.
const GreetingPresentation = memo(function GreetingPresentation({ draw, active, muted, reduced }: {
  draw: HomeGreetingDraw; active: boolean; muted: string; reduced: boolean;
}) {
  const [typing, setTyping] = useState(() => active && !reduced);
  const dots = useStableAnimatedValue(0);
  const reveal = useStableAnimatedValue(active && !reduced ? 0 : 1);
  const animated = typing && active && !reduced;
  useEffect(() => {
    if (!animated) {
      dots.stopAnimation();
      reveal.stopAnimation();
      reveal.setValue(1);
      if (typing) setTyping(false);
      return;
    }
    dots.setValue(0);
    reveal.setValue(0);
    let alive = true;
    const animation = Animated.sequence([
      Animated.timing(dots, { toValue: 1, duration: TYPING_MS, easing: Easing.linear, useNativeDriver: true, isInteraction: false }),
      Animated.timing(reveal, { toValue: 1, duration: REVEAL_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
    ]);
    // A native animation can be interrupted or fail to deliver completion.
    // Never leave the mascot covering the greeting indefinitely. Cleanup
    // disarms the old visit before stop() can invoke its callback.
    let settled = false;
    const finish = () => {
      if (!alive || settled) return;
      settled = true;
      clearTimeout(watchdog);
      setTyping(false);
    };
    const watchdog = setTimeout(finish, REVEAL_WATCHDOG_MS);
    animation.start(finish);
    return () => { alive = false; clearTimeout(watchdog); animation.stop(); dots.stopAnimation(); reveal.stopAnimation(); };
  }, [animated, dots, reveal, typing]);

  return (
    <View accessible accessibilityLabel={`${draw.pair[0]} ${draw.pair[1]}`} style={{ flex: 1, justifyContent: 'center' }}>
      <Animated.View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
        style={{ opacity: animated ? reveal : 1, justifyContent: 'center' }}>
        <GreetingText headline={draw.pair[0]} subtitle={draw.pair[1]} muted={muted} />
      </Animated.View>
      {animated && (
        <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10,
            opacity: reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}>
          <HomeMascot pose={draw.pose} progress={dots} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {[0, 1, 2].map(index => <Animated.View key={index}
              style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: muted,
                opacity: dots.interpolate({ inputRange: [0, 0.18 + index * 0.17, 0.36 + index * 0.17, 1], outputRange: [0.35, 1, 0.45, 0.35], extrapolate: 'clamp' }) }} />)}
          </View>
        </Animated.View>
      )}
    </View>
  );
});

export default memo(function HomeGreeting({ owner, sex, hour, ready, active }: {
  owner?: string; sex?: unknown; hour: number; ready: boolean; active: boolean;
}) {
  const { colors } = useAppTheme();
  const { fontScale } = useWindowDimensions();
  // Stay at a fixed two-line height while typing, revealing or changing
  // messages. Larger system fonts still get proportionally more space.
  const height = Math.max(46, Math.ceil(37 * Math.max(1, Math.min(1.6, fontScale)) + 5));
  const reduced = useReducedMotion(true);
  const gender = homeGreetingGender(sex);
  const period = homeGreetingPeriod(hour);
  const scope = JSON.stringify([owner ?? null, gender, period]);
  const seq = useRef(0);
  const [selection, setSelection] = useState<GreetingSelection | null>(null);
  const [unavailableScope, setUnavailableScope] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!active || !ready) return;
    // The existing focus-gated dashboard clock catches up on entry.
    // Avoid drawing an old time bucket during that first focus render.
    if (homeGreetingPeriod(new Date().getHours()) !== period) return;
    const sequence = ++seq.current;
    let alive = true;
    const current = () => alive && seq.current === sequence;
    setSelection(null);
    setUnavailableScope(null);
    void nextHomeGreeting(owner, gender, period, current).then(draw => {
      if (draw && current()) setSelection({ scope, sequence, draw });
      else if (current()) setUnavailableScope(scope);
    }).catch(() => {
      // Storage failure must never block the dashboard.
      if (current()) setUnavailableScope(scope);
    });
    return () => { alive = false; };
  }, [active, gender, owner, period, ready, scope]);

  const selectionCurrent = ready && selection?.scope === scope;
  const fallback = neutralGreetingFallback(period);
  const waiting = active && ready && !reduced && !selectionCurrent && unavailableScope !== scope;
  return (
    <View style={{ height, justifyContent: 'center', minWidth: 0 }}>
      {selectionCurrent && selection
        ? <GreetingPresentation key={selection.sequence} draw={selection.draw} active={active} muted={colors.muted} reduced={reduced} />
        : waiting ? <View accessible accessibilityLabel="Loading greeting" style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
          {[0, 1, 2].map(dot => <View key={dot} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.muted, opacity: 0.45 }} />)}
        </View> : <GreetingText headline={fallback[0]} subtitle={fallback[1]} muted={colors.muted} />}
    </View>
  );
});
