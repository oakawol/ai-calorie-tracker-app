import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Text as SvgText } from 'react-native-svg';
import type { CoachVoiceState } from '../shared/coachVoice';

interface Props {
  state: CoachVoiceState;
  volume: Animated.Value;
  reducedMotion?: boolean;
  size?: number;
}

export default function OrbitCoachBot({ state, volume, reducedMotion = false, size = 300 }: Props) {
  const ring = useRef(new Animated.Value(0)).current;
  const sparkle = useRef(new Animated.Value(0)).current;
  const gaze = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) {
      ring.setValue(0.5);
      sparkle.setValue(0.7);
      gaze.setValue(state === 'thinking' ? 1 : 0);
      return;
    }
    const ringLoop = Animated.loop(Animated.sequence([
      Animated.timing(ring, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(ring, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    const sparkleLoop = Animated.loop(Animated.sequence([
      Animated.timing(sparkle, { toValue: 1, duration: 1150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(sparkle, { toValue: 0, duration: 1150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    ringLoop.start();
    sparkleLoop.start();
    return () => { ringLoop.stop(); sparkleLoop.stop(); };
  }, [gaze, reducedMotion, ring, sparkle, state]);

  useEffect(() => {
    Animated.timing(gaze, {
      toValue: state === 'thinking' ? 1 : state === 'listening' ? -0.45 : 0,
      duration: reducedMotion ? 0 : 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [gaze, reducedMotion, state]);

  const ringRotate = ring.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] });
  const ringY = ring.interpolate({ inputRange: [0, 1], outputRange: [-3, 3] });
  const eyeX = gaze.interpolate({ inputRange: [-1, 0, 1], outputRange: [-5, 0, 7] });
  const eyeY = gaze.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, -5] });
  const mouthScale = Animated.add(
    new Animated.Value(state === 'speaking' ? 0.72 : state === 'thinking' ? 0.42 : 0.55),
    Animated.multiply(volume, state === 'speaking' ? 0.9 : 0.18),
  );
  const sparkleOpacity = sparkle.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
  const sparkleScale = sparkle.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.12] });
  const bodyColor = state === 'error' || state === 'permission' ? '#C084FC' : '#F472B6';
  const deepColor = state === 'thinking' ? '#A855F7' : '#DB2777';

  return (
    <View
      accessibilityLabel="Orbit style AI Coach"
      style={{ width: size, height: size * 0.82, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size, backgroundColor: 'rgba(236,72,153,0.16)' }} />
      <Svg width={size} height={size * 0.82} viewBox="0 0 320 262">
        <Circle cx="160" cy="126" r="88" fill={bodyColor} />
        <Ellipse cx="126" cy="76" rx="25" ry="19" fill="rgba(255,255,255,0.72)" transform="rotate(-18 126 76)" />
        <Circle cx="214" cy="91" r="10" fill="rgba(255,255,255,0.24)" />
        <Circle cx="205" cy="174" r="15" fill="rgba(190,24,93,0.18)" />
        <Ellipse cx="103" cy="151" rx="17" ry="8" fill="rgba(255,105,135,0.72)" />
        <Ellipse cx="217" cy="151" rx="17" ry="8" fill="rgba(255,105,135,0.72)" />
        <Path d="M126 196 Q160 216 194 196" stroke={deepColor} strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.28" />
      </Svg>
      <Animated.View style={{ position: 'absolute', width: size, height: size * 0.82, transform: [{ translateY: ringY }, { rotate: ringRotate }] }}>
        <Svg width={size} height={size * 0.82} viewBox="0 0 320 262">
          <Ellipse cx="160" cy="139" rx="145" ry="42" fill="none" stroke="#FACC15" strokeWidth="8" transform="rotate(-8 160 139)" />
          <Ellipse cx="160" cy="139" rx="145" ry="42" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2" transform="rotate(-8 160 139)" />
        </Svg>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', width: size, height: size * 0.82, transform: [{ translateX: eyeX }, { translateY: eyeY }] }}>
        <Svg width={size} height={size * 0.82} viewBox="0 0 320 262">
          <G>
            <Ellipse cx="128" cy="128" rx="15" ry={state === 'thinking' ? 10 : 21} fill="#3B0764" />
            <Ellipse cx="192" cy="128" rx="15" ry={state === 'thinking' ? 10 : 21} fill="#3B0764" />
            <Circle cx="133" cy="119" r="5" fill="#FFFFFF" />
            <Circle cx="197" cy="119" r="5" fill="#FFFFFF" />
            {state === 'thinking' ? <Path d="M108 101 Q128 92 148 101 M172 101 Q192 92 212 101" stroke="#831843" strokeWidth="5" strokeLinecap="round" fill="none" /> : null}
          </G>
        </Svg>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', top: size * 0.535, width: 22, height: 22, borderRadius: 11, backgroundColor: '#581C87', transform: [{ scaleY: mouthScale }] }} />
      <Animated.View style={{ position: 'absolute', width: size, height: size * 0.82, opacity: sparkleOpacity, transform: [{ scale: sparkleScale }] }}>
        <Svg width={size} height={size * 0.82} viewBox="0 0 320 262">
          <SvgText x="34" y="76" fontSize="30" fontWeight="900" fill="#FACC15">+</SvgText>
          <SvgText x="272" y="88" fontSize="26" fontWeight="900" fill="#FACC15">+</SvgText>
          <SvgText x="52" y="205" fontSize="24" fontWeight="900" fill="#FACC15">+</SvgText>
          <SvgText x="258" y="214" fontSize="20" fontWeight="900" fill="#F9A8D4">+</SvgText>
        </Svg>
      </Animated.View>
    </View>
  );
}
