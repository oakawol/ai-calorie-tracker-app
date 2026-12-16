import React from 'react';
import type { WeatherIconKind } from '../shared/weather';
import LottiePlayer, { hasLottieNativeView, type LottieMotion } from './LottiePlayer';

// Meteocons loops run six seconds, far too subtle at pill size. Play them
// fast and add strong wrapper motion so the icon clearly reads as animated.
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

export function hasAnimatedWeatherPlayer(): boolean {
  return hasLottieNativeView();
}

export default React.memo(function AnimatedWeatherIcon({
  kind,
  size = 22,
  active = true,
  fallback,
}: {
  kind: WeatherIconKind;
  size?: number;
  active?: boolean;
  fallback: React.ReactNode;
}) {
  return (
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
});
