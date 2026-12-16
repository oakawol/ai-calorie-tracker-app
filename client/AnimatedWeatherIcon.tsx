import React from 'react';
import { View } from 'react-native';
import type { WeatherIconKind } from '../shared/weather';
import LottiePlayer, { hasLottieNativeView } from './LottiePlayer';
import RivePlayer, { hasRiveNativePlayer } from './RivePlayer';

// The icon tile stays stable. Only the animation inside the Rive or Lottie
// file moves. No whole icon wrapper motion. Meteocons loops run six
// seconds so the Lottie fallback plays fast to read clearly at pill size.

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
      <View
        style={{
          position: 'absolute',
          left: -size * 0.4,
          top: -size * 0.15,
          width: inner,
          height: inner,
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
      </View>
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
      stillProgress={0.18}
      fallback={fallback}
    />
  );
  const artboard = riveWeatherArtboard(kind, condition);
  if (!artboard || !hasRiveNativePlayer()) return lottie;
  return <RiveWeatherTile artboard={artboard} size={size} active={active} fallback={lottie} />;
});
