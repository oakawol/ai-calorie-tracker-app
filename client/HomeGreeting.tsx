import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, View, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { nextHomeGreeting, peekHomeGreeting, claimHomeGreetingPresentation } from '../src/services/homeGreetingSession';
import { homeGreetingGender, homeGreetingPeriod, neutralGreetingFallback, type HomeGreetingDraw, type GreetingPose } from '../shared/homeGreeting';
import { useReducedMotion } from './motionEnvironment';
import { useStableAnimatedValue } from './useStableAnimatedValue';
import { HOME_GREETING_ASSETS } from './homeGreetingPoseAssets';

const TYPING_MS = 2700;
const REVEAL_MS = 220;
const REVEAL_WATCHDOG_MS = TYPING_MS + REVEAL_MS + 250;
const MASCOT_SIZE = 72;
type GreetingSelection = { scope: string; sequence: number; draw: HomeGreetingDraw; present: boolean };

// The 100 independent WebPs are registered by Metro, but the selected tile
// alone is mounted. Four original sprite sequences retain their real frames;
// other unique activities have a small, one-shot native-driver motion.
const MOTION_RANGE = [0, 0.18, 0.36, 0.54, 0.72, 0.90, 1];
const HomeMascot = memo(function HomeMascot({ pose, progress }: { pose: GreetingPose; progress: Animated.Value }) {
  const { source, frames, motion } = HOME_GREETING_ASSETS[pose];
  const animatedFrames = frames > 1;
  const offset = (() => {
    if (!animatedFrames) return 0;
    const count = frames * 3;
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let i = 0; i < count; i++) {
      inputRange.push(i / count, (i + 1) / count - 0.0001);
      const x = -(i % frames) * MASCOT_SIZE;
      outputRange.push(x, x);
    }
    inputRange.push(1);
    outputRange.push(outputRange[outputRange.length - 1]!);
    return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  })();
  const lift = animatedFrames ? 0 : motion === 'active' ? 2.5 : motion === 'quiet' ? 0.75 : 1.5;
  const tilt = animatedFrames ? 0 : motion === 'active' ? 2.5 : motion === 'quiet' ? 0.5 : 1;
  const translateY = progress.interpolate({ inputRange: MOTION_RANGE, outputRange: [0, -lift, 0, -lift, 0, -lift, 0] });
  const rotate = progress.interpolate({ inputRange: MOTION_RANGE,
    outputRange: ['0deg', `${-tilt}deg`, '0deg', `${tilt}deg`, '0deg', `${-tilt}deg`, '0deg'] });
  return (
    <Animated.View style={{ width: MASCOT_SIZE, height: MASCOT_SIZE, overflow: 'hidden', transform: [{ translateY }, { rotate }] }}>
      <Animated.Image source={source} fadeDuration={0} resizeMode="stretch"
        style={{ position: 'absolute', top: 0, left: 0, width: MASCOT_SIZE * frames, height: MASCOT_SIZE,
          transform: [{ translateX: offset }] }} />
    </Animated.View>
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
const GreetingPresentation = memo(function GreetingPresentation({ draw, active, muted, reduced, present }: {
  draw: HomeGreetingDraw; active: boolean; muted: string; reduced: boolean; present: boolean;
}) {
  const [typing, setTyping] = useState(() => present && active && !reduced);
  const dots = useStableAnimatedValue(0);
  const reveal = useStableAnimatedValue(present && active && !reduced ? 0 : 1);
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
                opacity: dots.interpolate({
                  inputRange: [0, 0.06 + index * 0.06, 0.18 + index * 0.04, 0.33, 0.39 + index * 0.06, 0.51 + index * 0.04, 0.66, 0.72 + index * 0.06, 0.84 + index * 0.04, 1],
                  outputRange: [0.35, 1, 0.45, 0.35, 1, 0.45, 0.35, 1, 0.45, 0.35],
                  extrapolate: 'clamp',
                }) }} />)}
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
  const height = Math.max(MASCOT_SIZE + 2, Math.ceil(37 * Math.max(1, Math.min(1.6, fontScale)) + 5));
  const reduced = useReducedMotion(true);
  const gender = homeGreetingGender(sex);
  const period = homeGreetingPeriod(hour);
  const scope = JSON.stringify([owner ?? null]);
  const seq = useRef(0);
  const [selection, setSelection] = useState<GreetingSelection | null>(null);
  const [unavailableScope, setUnavailableScope] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!active || !ready) return;
    const saved = peekHomeGreeting(owner);
    if (selection?.scope === scope && saved === selection.draw) return;
    // The focus-gated clock catches up only on entry. Never redraw a
    // session's already-selected greeting when hours or tabs change.
    if (!saved && homeGreetingPeriod(new Date().getHours()) !== period) return;
    const sequence = ++seq.current;
    let alive = true;
    const current = () => alive && seq.current === sequence;
    setUnavailableScope(null);
    if (saved) {
      setSelection({ scope, sequence, draw: saved, present: claimHomeGreetingPresentation(owner, saved) });
      return () => { alive = false; };
    }
    void nextHomeGreeting(owner, gender, period, current).then(draw => {
      if (draw && current()) setSelection({ scope, sequence, draw, present: claimHomeGreetingPresentation(owner, draw) });
      else if (current()) setUnavailableScope(scope);
    }).catch(() => {
      // Storage failure must never block the dashboard.
      if (current()) setUnavailableScope(scope);
    });
    return () => { alive = false; };
  }, [active, gender, owner, period, ready, scope, selection]);

  const cached = ready ? peekHomeGreeting(owner) : null;
  const selectionCurrent = ready && selection?.scope === scope && cached === selection.draw;
  // A warm remount renders the existing line even before its layout effect.
  const fallback = cached?.pair ?? neutralGreetingFallback(period);
  const waiting = active && ready && !reduced && !cached && !selectionCurrent && unavailableScope !== scope;
  return (
    <View style={{ height, justifyContent: 'center', minWidth: 0 }}>
      {selectionCurrent && selection
        ? <GreetingPresentation key={selection.sequence} draw={selection.draw} present={selection.present} active={active} muted={colors.muted} reduced={reduced} />
        : waiting ? <View accessible accessibilityLabel="Loading greeting" style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
          {[0, 1, 2].map(dot => <View key={dot} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.muted, opacity: 0.45 }} />)}
        </View> : <GreetingText headline={fallback[0]} subtitle={fallback[1]} muted={colors.muted} />}
    </View>
  );
});
