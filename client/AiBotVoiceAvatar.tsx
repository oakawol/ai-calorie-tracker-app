import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import type { CoachVoiceState } from '../shared/coachVoice';

// The visible bot is drawn with plain views. The supplied Rive file has no
// state input and a baked rainbow face, so the old wrapper covered the whole
// Rive view with recolour shapes. That native view added crash risk while
// showing nothing. Stage colours now crossfade with opacity only. Every
// animated value here uses the native driver. Colour itself is never
// animated, because JS driven colour on a native driven view can abort the
// app when the voice stage changes.
// Idle is soft blue grey. Listening is green. Thinking is amber.
// Speaking is blue. Only one colour shows at a time.
export type AiBotStage = 'idle' | 'listening' | 'thinking' | 'speaking';

export const AI_BOT_COLOURS: Record<AiBotStage, { face: string; tile: string }> = {
  idle: { face: '#94A3B8', tile: '#334155' },
  listening: { face: '#22C55E', tile: '#14532D' },
  thinking: { face: '#F59E0B', tile: '#78350F' },
  speaking: { face: '#2563EB', tile: '#1E3A8A' },
};

const STAGES: AiBotStage[] = ['idle', 'listening', 'thinking', 'speaking'];

export function aiBotStageForState(state: CoachVoiceState): AiBotStage {
  if (state === 'listening') return 'listening';
  if (state === 'thinking') return 'thinking';
  if (state === 'speaking') return 'speaking';
  return 'idle';
}

const TILE = 232;

export default React.memo(function AiBotVoiceAvatar({
  state,
  volume,
  reducedMotion,
}: {
  state: CoachVoiceState;
  volume: Animated.Value;
  reducedMotion: boolean;
}) {
  const stage = aiBotStageForState(state);
  const progress = useRef(new Animated.Value(1)).current;
  const blink = useRef(new Animated.Value(1)).current;
  const ringA = useRef(new Animated.Value(0)).current;
  const ringB = useRef(new Animated.Value(0)).current;
  const [transition, setTransition] = useState<{ from: AiBotStage; to: AiBotStage }>({
    from: stage,
    to: stage,
  });

  if (transition.to !== stage) {
    setTransition({ from: transition.to, to: stage });
  }

  useLayoutEffect(() => {
    if (transition.from === transition.to) return undefined;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: reducedMotion ? 0 : 450,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [transition, progress, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) return undefined;
    const blinkLoop = Animated.loop(Animated.sequence([
      Animated.delay(2600),
      Animated.timing(blink, { toValue: 0.12, duration: 90, useNativeDriver: true }),
      Animated.timing(blink, { toValue: 1, duration: 130, useNativeDriver: true }),
    ]));
    const makeRing = (value: Animated.Value) => Animated.loop(
      Animated.timing(value, {
        toValue: 1,
        duration: 2200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    const loopA = makeRing(ringA);
    const loopB = makeRing(ringB);
    blinkLoop.start();
    loopA.start();
    const timer = setTimeout(() => loopB.start(), 1100);
    return () => {
      clearTimeout(timer);
      blinkLoop.stop();
      loopA.stop();
      loopB.stop();
      ringA.setValue(0);
      ringB.setValue(0);
      blink.setValue(1);
    };
  }, [reducedMotion, blink, ringA, ringB]);

  const from = AI_BOT_COLOURS[transition.from];
  const to = AI_BOT_COLOURS[transition.to];
  const fadeOut = useMemo(
    () => progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [progress],
  );
  const botScale = useMemo(
    () => Animated.add(1, Animated.multiply(volume, 0.04)),
    [volume],
  );

  const ring = (value: Animated.Value, colour: string, fade: Animated.AnimatedInterpolation<number> | Animated.Value) => ({
    position: 'absolute' as const,
    width: 272,
    height: 272,
    borderRadius: 136,
    borderWidth: 2,
    borderColor: colour,
    opacity: reducedMotion
      ? Animated.multiply(0.35, fade)
      : Animated.multiply(
        value.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
        fade,
      ),
    transform: [{
      scale: reducedMotion
        ? 1
        : value.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.14] }),
    }],
  });

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 320, height: 348, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View style={ring(ringA, from.face, fadeOut)} />
      <Animated.View style={ring(ringB, from.face, fadeOut)} />
      <Animated.View style={ring(ringA, to.face, progress)} />
      <Animated.View style={ring(ringB, to.face, progress)} />
      <Animated.View style={{ transform: [{ scale: botScale }] }}>
        <View
          style={{
            width: TILE,
            height: TILE,
            borderRadius: 64,
            overflow: 'hidden',
            backgroundColor: from.tile,
          }}
        >
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              backgroundColor: to.tile,
              opacity: progress,
            }}
          />
          <View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              bottom: 24,
              width: 152,
              height: 74,
              borderRadius: 37,
              backgroundColor: '#FFFFFF',
            }}
          />
          <View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 28,
              width: 156,
              height: 162,
              borderTopLeftRadius: 78,
              borderTopRightRadius: 78,
              borderBottomLeftRadius: 38,
              borderBottomRightRadius: 38,
              backgroundColor: '#FFFFFF',
            }}
          />
          <View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 60,
              width: 130,
              height: 130,
              borderRadius: 65,
              backgroundColor: from.face,
            }}
          />
          <Animated.View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 60,
              width: 130,
              height: 130,
              borderRadius: 65,
              backgroundColor: to.face,
              opacity: progress,
            }}
          />
          <Animated.View
            style={{
              position: 'absolute',
              top: 102,
              left: 77,
              width: 20,
              height: 27,
              borderRadius: 10,
              backgroundColor: '#FFFFFF',
              transform: [{ scaleY: blink }],
            }}
          />
          <Animated.View
            style={{
              position: 'absolute',
              top: 102,
              right: 77,
              width: 20,
              height: 27,
              borderRadius: 10,
              backgroundColor: '#FFFFFF',
              transform: [{ scaleY: blink }],
            }}
          />
          <View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 136,
              width: 54,
              height: 28,
              borderBottomWidth: 5,
              borderColor: '#FFFFFF',
              borderRadius: 27,
            }}
          />
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 22, alignItems: 'center' }}>
        {STAGES.map(item => (
          <View
            key={item}
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: item === stage ? to.face : 'rgba(148,163,184,0.55)',
              transform: [{ scale: item === stage ? 1.375 : 1 }],
            }}
          />
        ))}
      </View>
    </View>
  );
});
