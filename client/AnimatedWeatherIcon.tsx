import React from 'react';
import type { WeatherIconKind } from '../shared/weather';
import LottiePlayer, { hasLottieNativeView } from './LottiePlayer';

// The icon tile stays stable. Only the animation inside the Lottie file
// moves. No whole icon wrapper motion. Meteocons loops run six seconds so
// playback is fast enough to read clearly at pill size.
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
  condition?: string;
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
      stillProgress={0.18}
      fallback={fallback}
    />
  );
});
