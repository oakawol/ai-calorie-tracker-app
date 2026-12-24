import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Line, Path, Pattern, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { wallpaperDimOpacity, type ChatThemePatternKind, type ChatThemeSpec } from '../shared/chatThemes';
import PremiumWallpaperArt from './PremiumWallpaperArt';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from './Motion';

function PatternLayer({ pattern, opacity }: { pattern: ChatThemePatternKind; opacity: number }) {
  if (pattern === 'none' || opacity <= 0) return null;

  const tileSize = pattern === 'carbon' ? 44 : pattern === 'rain' ? 120 : pattern === 'songs' ? 150 : 160;
  const tileHeight = pattern === 'rain' ? 180 : tileSize;

  return (
    <Svg width="100%" height="100%" style={{ opacity }}>
      <Defs>
        <Pattern id={`pat-${pattern}`} width={tileSize} height={tileHeight} patternUnits="userSpaceOnUse">
          {pattern === 'stars' && (
            <>
              <Circle cx={28} cy={42} r={1.2} fill="#FFFFFF" opacity={0.65} />
              <Circle cx={110} cy={18} r={1.0} fill="#A5B4FC" opacity={0.55} />
              <Circle cx={140} cy={96} r={1.4} fill="#FFFFFF" opacity={0.5} />
              <Circle cx={62} cy={136} r={1.1} fill="#818CF8" opacity={0.55} />
              <Circle cx={95} cy={78} r={0.9} fill="#FFFFFF" opacity={0.4} />
            </>
          )}
          {pattern === 'rain' && (
            <>
              <Line x1={24} y1={10} x2={14} y2={42} stroke="#38BDF8" strokeWidth={1.2} strokeLinecap="round" opacity={0.6} />
              <Line x1={82} y1={55} x2={70} y2={95} stroke="#94A3B8" strokeWidth={1.1} strokeLinecap="round" opacity={0.45} />
              <Line x1={52} y1={115} x2={42} y2={150} stroke="#2DD4BF" strokeWidth={1.2} strokeLinecap="round" opacity={0.5} />
              <Line x1={108} y1={125} x2={100} y2={152} stroke="#38BDF8" strokeWidth={1.0} strokeLinecap="round" opacity={0.4} />
            </>
          )}
          {pattern === 'carbon' && (
            <>
              <Path d="M0 22h44M22 0v44" stroke="#FFFFFF" strokeWidth={0.6} opacity={0.24} />
              <Circle cx={22} cy={22} r={1.3} fill="#EF4444" opacity={0.7} />
            </>
          )}
          {pattern === 'terminal' && (
            <>
              <SvgText x={18} y={30} fill="#10B981" fontSize={11} fontWeight="700" opacity={0.65}>01</SvgText>
              <SvgText x={98} y={62} fill="#10B981" fontSize={11} fontWeight="700" opacity={0.5}>{'{}'}</SvgText>
              <SvgText x={42} y={112} fill="#10B981" fontSize={11} fontWeight="700" opacity={0.55}>&gt;_</SvgText>
              <SvgText x={124} y={140} fill="#10B981" fontSize={11} fontWeight="700" opacity={0.45}>{'//'}</SvgText>
              <Circle cx={76} cy={22} r={1.5} fill="#10B981" opacity={0.5} />
            </>
          )}
          {pattern === 'eclipse' && (
            <>
              <Circle cx={30} cy={38} r={1.5} fill="#F59E0B" opacity={0.65} />
              <Circle cx={112} cy={88} r={1.1} fill="#FBBF24" opacity={0.5} />
              <Circle cx={64} cy={135} r={1.3} fill="#EA580C" opacity={0.55} />
              <Circle cx={136} cy={28} r={1.0} fill="#FDE68A" opacity={0.45} />
            </>
          )}
          {pattern === 'pets' && (
            <>
              <Circle cx={36} cy={42} r={6} fill="#FBBF24" opacity={0.5} />
              <Circle cx={28} cy={32} r={2.4} fill="#FBBF24" opacity={0.5} />
              <Circle cx={36} cy={29} r={2.4} fill="#FBBF24" opacity={0.5} />
              <Circle cx={44} cy={32} r={2.4} fill="#FBBF24" opacity={0.5} />
              <Circle cx={116} cy={116} r={5.5} fill="#FB7185" opacity={0.45} />
              <Circle cx={109} cy={107} r={2.2} fill="#FB7185" opacity={0.45} />
              <Circle cx={116} cy={104} r={2.2} fill="#FB7185" opacity={0.45} />
              <Circle cx={123} cy={107} r={2.2} fill="#FB7185" opacity={0.45} />
            </>
          )}
          {pattern === 'anime' && (
            <>
              <Path d="M35 25c6-8 14-4 10 5-3 6-10 7-10-5z" fill="#FFB3C6" />
              <Path d="M120 95c7-7 15-2 9 7-4 5-10 4-9-7z" fill="#FF8FAB" />
              <Circle cx={90} cy={35} r={1.8} fill="#FFFFFF" />
              <Circle cx={25} cy={125} r={1.5} fill="#FFE5EC" />
            </>
          )}
          {pattern === 'movies' && (
            <>
              <Rect x={20} y={24} width={36} height={26} rx={4} fill="none" stroke="#4CC9F0" strokeWidth={1.8} />
              <Line x1={20} y1={32} x2={56} y2={32} stroke="#4CC9F0" strokeWidth={1.8} />
              <Circle cx={115} cy={110} r={16} fill="none" stroke="#4CC9F0" strokeWidth={1.8} />
              <Circle cx={115} cy={110} r={5} fill="none" stroke="#4CC9F0" strokeWidth={1.8} />
              <Polygon points="115,22 119,32 130,32 121,38 124,48 115,42 106,48 109,38 100,32 111,32" fill="none" stroke="#F72585" strokeWidth={1.6} />
            </>
          )}
          {pattern === 'songs' && (
            <>
              <Path d="M35 48V24l20-5v24" fill="none" stroke="#00F5D4" strokeWidth={2} />
              <Circle cx={30} cy={48} r={5} fill="none" stroke="#00F5D4" strokeWidth={2} />
              <Circle cx={50} cy={43} r={5} fill="none" stroke="#00F5D4" strokeWidth={2} />
              <Path d="M95 110a16 16 0 0 1 32 0" fill="none" stroke="#F72585" strokeWidth={2} />
              <Rect x={91} y={108} width={6} height={12} rx={3} fill="none" stroke="#F72585" strokeWidth={2} />
              <Rect x={125} y={108} width={6} height={12} rx={3} fill="none" stroke="#F72585" strokeWidth={2} />
            </>
          )}
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#pat-${pattern})`} />
    </Svg>
  );
}

function LegacyAnimatedWallpaper({ theme, paused = false, dimness = 0 }: { theme: ChatThemeSpec; paused?: boolean; dimness?: number }) {
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const drift = useStableAnimatedValue(0);
  const pulse = useStableAnimatedValue(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);

  const pulseDirection = useRef<1 | -1>(1);

  useEffect(() => {
    if (reducedMotion || paused || !focused || !appActive || (theme.pattern === 'none' && !theme.glowColor)) {
      // Freeze in place. Resetting drift/pulse to 0 here snapped the
      // pattern back to its start on every scroll pause and resume.
      return undefined;
    }

    let cancelled = false;
    let driftAnim: Animated.CompositeAnimation | null = null;
    let pulseAnim: Animated.CompositeAnimation | null = null;
    const duration = theme.pattern === 'rain' ? 4200 : 18000;

    const startDrift = (from: number) => {
      if (cancelled || theme.pattern === 'none') return;
      const phase = Math.min(1, Math.max(0, from));
      if (phase >= 1) {
        drift.setValue(0);
        startDrift(0);
        return;
      }
      // Resume from the frozen phase with only the remaining time, so
      // the pattern neither snaps nor changes speed after a pause.
      driftAnim = Animated.timing(drift, {
        toValue: 1,
        duration: Math.max(1, duration * (1 - phase)),
        easing: Easing.linear,
        useNativeDriver: true,
      });
      driftAnim.start(({ finished }) => {
        if (!finished || cancelled) return;
        drift.setValue(0);
        startDrift(0);
      });
    };

    const startPulse = (from: number) => {
      if (cancelled || !theme.glowColor) return;
      const phase = Math.min(1, Math.max(0, from));
      const target = pulseDirection.current === 1 ? 1 : 0;
      pulseAnim = Animated.timing(pulse, {
        toValue: target,
        duration: Math.max(1, 5000 * Math.abs(target - phase)),
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
      pulseAnim.start(({ finished }) => {
        if (!finished || cancelled) return;
        pulseDirection.current = pulseDirection.current === 1 ? -1 : 1;
        startPulse(target);
      });
    };

    drift.stopAnimation(value => { if (!cancelled) startDrift(value); });
    pulse.stopAnimation(value => { if (!cancelled) startPulse(value); });
    return () => {
      cancelled = true;
      driftAnim?.stop();
      pulseAnim?.stop();
    };
  }, [appActive, drift, focused, paused, pulse, reducedMotion, theme.glowColor, theme.id, theme.pattern]);

  const tileRange = theme.pattern === 'rain' ? 180 : theme.pattern === 'carbon' ? 44 : 160;
  const translateY = drift.interpolate({
    inputRange: [0, 1],
    outputRange: theme.pattern === 'rain' || theme.pattern === 'anime' ? [-tileRange, 0] : [0, -tileRange],
  });
  const translateX = drift.interpolate({
    inputRange: [0, 1],
    outputRange: theme.pattern === 'rain' ? [24, 0] : [0, 0],
  });

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={theme.bgColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {!!theme.glowColor && (
        <Animated.View
          style={{
            position: 'absolute',
            top: -80,
            right: -60,
            width: 300,
            height: 300,
            borderRadius: 150,
            backgroundColor: theme.glowColor,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) }],
          }}
        />
      )}

      {theme.pattern !== 'none' && (
        <Animated.View
          style={{
            position: 'absolute',
            top: -tileRange,
            bottom: -tileRange,
            left: -32,
            right: -32,
            transform: [{ translateY }, { translateX }],
          }}
        >
          <PatternLayer pattern={theme.pattern} opacity={theme.patternOpacity} />
        </Animated.View>
      )}
      <WallpaperDim theme={theme} dimness={dimness} />
    </View>
  );
}

function WallpaperDim({ theme, dimness = 0, thumbnail = false }: { theme: ChatThemeSpec; dimness?: number; thumbnail?: boolean }) {
  const opacity = wallpaperDimOpacity(theme, dimness, thumbnail);
  return opacity > 0 ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity }]} /> : null;
}

/** Static picker tiles: no animation values, AppState listeners, or
 * navigation subscriptions. The same artwork fills the live chat. */
export const ChatWallpaperArtwork = memo(function ChatWallpaperArtwork({ theme, dimness = 0, thumbnail = false }: {
  theme: ChatThemeSpec; dimness?: number; thumbnail?: boolean;
}) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {theme.premiumArt ? <PremiumWallpaperArt theme={theme} /> : <>
        <LinearGradient colors={theme.bgColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <PatternLayer pattern={theme.pattern} opacity={theme.patternOpacity} />
      </>}
      <WallpaperDim theme={theme} dimness={dimness} thumbnail={thumbnail} />
    </View>
  );
});

/** One composited SVG surface, one native-driven value. Stop in place
 * when covered/scrolling/blurred/backgrounded or motion is reduced. */
function PremiumAnimatedWallpaper({ theme, paused = false, dimness = 0 }: {
  theme: ChatThemeSpec; paused?: boolean; dimness?: number;
}) {
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const phase = useStableAnimatedValue(0);
  const direction = useRef<1 | -1>(1);
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (reducedMotion || paused || !focused || !appActive) return undefined;
    let cancelled = false;
    let animation: Animated.CompositeAnimation | null = null;
    const duration = theme.premiumArt === 'rain' ? 7500 : 14000;
    const start = (from: number) => {
      if (cancelled) return;
      const target = direction.current === 1 ? 1 : 0;
      const remaining = Math.max(0, Math.min(1, Math.abs(target - from)));
      if (remaining < 0.001) {
        direction.current = direction.current === 1 ? -1 : 1;
        start(target);
        return;
      }
      animation = Animated.timing(phase, {
        toValue: target, duration: Math.max(1, duration * remaining),
        easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false,
      });
      animation.start(({ finished }) => {
        if (!finished || cancelled) return;
        direction.current = direction.current === 1 ? -1 : 1;
        start(target);
      });
    };
    phase.stopAnimation(value => { if (!cancelled) start(value); });
    return () => {
      cancelled = true;
      animation?.stop();
      phase.stopAnimation();
    };
  }, [appActive, focused, paused, phase, reducedMotion, theme.premiumArt]);
  const transform = React.useMemo(() => [
    { scale: phase.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1.11] }) },
    { translateX: phase.interpolate({ inputRange: [0, 1], outputRange: [-3, 3] }) },
    { translateY: phase.interpolate({ inputRange: [0, 1], outputRange: [theme.premiumArt === 'rain' ? -5 : 3, theme.premiumArt === 'rain' ? 5 : -3] }) },
  ], [phase, theme.premiumArt]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform }]}><PremiumWallpaperArt theme={theme} /></Animated.View>
      <WallpaperDim theme={theme} dimness={dimness} />
    </View>
  );
}

export default memo(function AnimatedChatWallpaper({ theme, paused = false, dimness = 0, staticOnly = false }: {
  theme: ChatThemeSpec; paused?: boolean; dimness?: number; staticOnly?: boolean;
}) {
  if (staticOnly || (theme.premiumArt && !theme.animated)) return <ChatWallpaperArtwork theme={theme} dimness={dimness} />;
  if (theme.premiumArt) return <PremiumAnimatedWallpaper key={theme.id} theme={theme} paused={paused} dimness={dimness} />;
  return <LegacyAnimatedWallpaper theme={theme} paused={paused} dimness={dimness} />;
});
