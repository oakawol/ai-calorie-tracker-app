import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import type { CoachVoiceState } from '../shared/coachVoice';
import RivePlayer from './RivePlayer';

// AI bot supplied by the app owner. The file has no state input and its
// baked face cycles through many colours. The wrapper recolours the face
// so only one state colour shows at a time. Idle is soft blue grey.
// Listening is green. Thinking is amber. Speaking is blue.
const AI_BOT = require('../assets/rive/ai-bot.riv');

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
const INNER = TILE * 1.65;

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
  const previous = useRef<AiBotStage>(stage);
  const blink = useRef(new Animated.Value(1)).current;
  const ringA = useRef(new Animated.Value(0)).current;
  const ringB = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (previous.current === stage) return undefined;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: reducedMotion ? 0 : 450,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) previous.current = stage;
    });
    return () => animation.stop();
  }, [stage, progress, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) return undefined;
    const blinkLoop = Animated.loop(Animated.sequence([
      Animated.delay(2600),
      Animated.timing(blink, { toValue: 0.12, duration: 90, useNativeDriver: true }),
      Animated.timing(blink, { toValue: 1, duration: 130, useNativeDriver: true }),
    ]));
    const makeRing = (value: Animated.Value, duration: number) => Animated.loop(
      Animated.timing(value, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    const loopA = makeRing(ringA, 2200);
    const loopB = makeRing(ringB, 2200);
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

  const from = AI_BOT_COLOURS[previous.current];
  const to = AI_BOT_COLOURS[stage];
  const faceColour = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [from.face, to.face],
  });
  const tileColour = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [from.tile, to.tile],
  });
  const ring = (value: Animated.Value) => ({
    position: 'absolute' as const,
    width: 272,
    height: 272,
    borderRadius: 136,
    borderWidth: 2,
    borderColor: faceColour,
    opacity: reducedMotion
      ? 0.35
      : value.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
    transform: [{
      scale: reducedMotion
        ? 1
        : value.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.14] }),
    }],
  });
  const botScale = Animated.add(1, Animated.multiply(volume, 0.04));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 320, height: 348, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View style={ring(ringA)} />
      <Animated.View style={ring(ringB)} />
      <Animated.View style={{ transform: [{ scale: botScale }] }}>
        <View
          style={{
            width: TILE,
            height: TILE,
            borderRadius: 64,
            overflow: 'hidden',
            backgroundColor: to.tile,
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -(INNER - TILE) / 2,
              top: -(INNER - TILE) / 2,
              width: INNER,
              height: INNER,
            }}
          >
            <RivePlayer
              source={AI_BOT}
              width={INNER}
              height={INNER}
              active={!reducedMotion}
              artboardName="Artboard 1"
              stateMachineName="State Machine 1"
              fallback={null}
            />
          </View>
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              backgroundColor: tileColour,
              opacity: 0.88,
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
          <Animated.View
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 60,
              width: 130,
              height: 130,
              borderRadius: 65,
              backgroundColor: faceColour,
              alignItems: 'center',
            }}
          >
            <Animated.View
              style={{
                position: 'absolute',
                top: 42,
                left: 26,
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
                top: 42,
                right: 26,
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
                bottom: 26,
                width: 54,
                height: 28,
                borderBottomWidth: 5,
                borderColor: '#FFFFFF',
                borderRadius: 27,
              }}
            />
          </Animated.View>
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 22, alignItems: 'center' }}>
        {STAGES.map(item => (
          <Animated.View
            key={item}
            style={{
              width: item === stage ? 11 : 8,
              height: item === stage ? 11 : 8,
              borderRadius: 6,
              backgroundColor: item === stage ? faceColour : 'rgba(148,163,184,0.55)',
            }}
          />
        ))}
      </View>
    </View>
  );
});
