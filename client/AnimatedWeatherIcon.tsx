import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import type { WeatherIconKind } from '../shared/weather';
import LottiePlayer, { hasLottieNativeView, type LottieMotion } from './LottiePlayer';
import RivePlayer, { hasRiveNativePlayer } from './RivePlayer';

// Meteocons loops run six seconds, far too subtle at pill size. Play them
// fast and add strong wrapper motion so the icon clearly reads as animated.
// Strong motion stays on weather only. Other app animations stay calm.
const MOTION: Record<WeatherIconKind, LottieMotion> = {
  sun: 'spinPulse',
  moon: 'sway',
  cloud: 'drift',
  rain: 'bob',
  thunderstorm: 'pulse',
  snow: 'sway',
  fog: 'drift',
  haze: 'pulse',
};

const SOURCES: Record<WeatherIconKind, unknown> = {
  sun: require('../assets/weather/sun.json'),
  moon: require('../assets/weather/moon.json'),
  cloud: require('../assets/weather/cloud.json'),
  rain: require('../assets/weather/rain.json'),
  thunderstorm: require('../assets/weather/thunderstorm.json'),
  snow: require('../assets/weather/snow.json'),
  fog: require('../assets/weather/fog.json'),
  haze: require('../assets/weather/haze.json'),
};

// Rive weather artboards supplied by the app owner. Each artboard is a full
// card with a baked temperature and label, so only the icon area is shown
// through a clipped square viewport. Baked values never appear. Real Indore
// data stays in app UI outside the Rive file. Moon, snow, fog and haze have
// no Rive artboard and stay on Lottie.
const RIVE_WEATHER = require('../assets/rive/weather-icons.riv');
const RIVE_ARTBOARDS: Partial<Record<WeatherIconKind, string>> = {
  sun: 'Sunny',
  cloud: 'Cloudy',
  rain: 'Rainy',
  thunderstorm: 'Thunderbolt',
};

export function riveWeatherArtboard(kind: WeatherIconKind, condition?: string): string | null {
  if (condition === 'Partly cloudy') return 'Partly_Cloudy';
  return RIVE_ARTBOARDS[kind] ?? null;
}

export function hasAnimatedWeatherPlayer(): boolean {
  return hasLottieNativeView();
}

function RiveWeatherTile({
  artboard,
  size,
  active,
  fallback,
}: {
  artboard: string;
  size: number;
  active: boolean;
  fallback: React.ReactNode;
}) {
  const motionValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      motionValue.stopAnimation();
      motionValue.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(motionValue, {
        toValue: 1, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true,
      }),
      Animated.timing(motionValue, {
        toValue: 0, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true,
      }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, motionValue]);

  // Clip to the icon area only. The artboard is scaled up and shifted so
  // the baked card temperature and label stay outside the viewport.
  const inner = size * 1.8;
  return (
    <View
      pointerEvents="none"
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(6, size * 0.24),
        overflow: 'hidden',
      }}
    >
      <Animated.View
        style={{
          position: 'absolute',
          left: -size * 0.4,
          top: -size * 0.15,
          width: inner,
          height: inner,
          transform: [
            { translateY: motionValue.interpolate({ inputRange: [0, 1], outputRange: [size * 0.05, -size * 0.05] }) },
            { scale: motionValue.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) },
            { rotate: motionValue.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] }) },
          ],
        }}
      >
        <RivePlayer
          source={RIVE_WEATHER}
          width={inner}
          height={inner}
          active={active}
          artboardName={artboard}
          stateMachineName="State Machine 1"
          fallback={fallback}
        />
      </Animated.View>
    </View>
  );
}

export default React.memo(function AnimatedWeatherIcon({
  kind,
  condition,
  size = 22,
  active = true,
  fallback,
}: {
  kind: WeatherIconKind;
  condition?: string;
  size?: number;
  active?: boolean;
  fallback: React.ReactNode;
}) {
  const lottie = (
    <LottiePlayer
      source={SOURCES[kind]}
      sourceKey={`weather:${kind}`}
      width={size}
      height={size}
      active={active}
      loop
      speed={2.8}
      motion={MOTION[kind]}
      stillProgress={0.18}
      fallback={fallback}
    />
  );
  const artboard = riveWeatherArtboard(kind, condition);
  if (!artboard || !hasRiveNativePlayer()) return lottie;
  return <RiveWeatherTile artboard={artboard} size={size} active={active} fallback={lottie} />;
});
