import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, AppState, Easing, PanResponder, useColorScheme, View } from 'react-native';
import { dmChatTheme } from '../shared/chatContrast';
import { useReducedMotion } from './Motion';

export default React.memo(function WaveformScrub({ bars, progress, playing = false, own, onSeek }: {
  bars: number[];
  progress: number;
  playing?: boolean;
  own: boolean;
  onSeek: (fraction: number) => void;
}) {
  const dm = dmChatTheme(useColorScheme());
  const reducedMotion = useReducedMotion();
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const widthRef = useRef(1);
  const pulse = useStableAnimatedValue(0);
  const clamped = Math.min(1, Math.max(0, progress));
  const playedCount = Math.min(bars.length, Math.max(0, Math.round(clamped * bars.length)));
  // The native interpolation nodes depend on the waveform, not the
  // playback position that updates ten times a second.
  const geometry = useMemo(() => bars.map((rawLevel, i) => {
    const level = Math.min(1, Math.max(0, Number.isFinite(rawLevel) ? rawLevel : 0));
    const even = i % 2 === 0;
    return {
      height: 5 + Math.round(level * 16),
      scaleY: pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [1, even ? 1 + 0.14 * (0.4 + level) : 1 - 0.1 * (0.4 + level)],
      }),
    };
  }), [bars, pulse]);

  useEffect(() => {
    if (!playing || reducedMotion) {
      pulse.stopAnimation();
      Animated.timing(pulse, {
        toValue: 0,
        duration: 140,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
      return;
    }
    let loop: Animated.CompositeAnimation | null = null;
    const startLoop = () => {
      if (loop) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 280, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 280, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
      loop.start();
    };
    const stopLoop = () => { loop?.stop(); loop = null; };
    if (AppState.currentState === 'active') startLoop();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') startLoop();
      else stopLoop();
    });
    return () => { sub.remove(); stopLoop(); };
  }, [playing, pulse, reducedMotion]);

  const pan = useMemo(() => {
    const seekFromX = (x: number) => onSeekRef.current(Math.min(1, Math.max(0, x / Math.max(1, widthRef.current))));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: event => seekFromX(event.nativeEvent.locationX),
      onPanResponderMove: event => seekFromX(event.nativeEvent.locationX),
    });
  }, []);

  return (
    <View
      accessibilityLabel="Seek voice note"
      accessibilityRole="adjustable"
      accessibilityActions={[{ name: 'increment', label: 'Seek forward' }, { name: 'decrement', label: 'Seek back' }]}
      onAccessibilityAction={event => {
        const step = event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1;
        onSeekRef.current(Math.min(1, Math.max(0, clamped + step)));
      }}
      onLayout={event => { widthRef.current = event.nativeEvent.layout.width; }}
      {...pan.panHandlers}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flex: 1, minWidth: 0, height: 30, overflow: 'hidden' }}
    >
      {geometry.map(({ height, scaleY }, i) => {
        const played = i < playedCount;
        return (
          <Animated.View
            key={i}
            pointerEvents="none"
            style={{
              // Bars share the real row width. A fixed bar width clipped
              // the tail in narrow bubbles and left wide previews short,
              // so the seek fraction never matched the bars on screen.
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 0,
              minWidth: 1,
              maxWidth: 3,
              height,
              borderRadius: 2,
              backgroundColor: played ? (own ? '#FFFFFF' : dm.accent) : own ? 'rgba(255,255,255,0.55)' : dm.muted,
              transform: [{ scaleY }],
            }}
          />
        );
      })}
    </View>
  );
});
