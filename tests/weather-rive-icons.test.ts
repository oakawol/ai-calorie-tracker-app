import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Rive weather icons', () => {
  it('bundles the supplied Rive weather file', () => {
    const file = path.join(root, 'assets/rive/weather-icons.riv');
    const data = fs.readFileSync(file);
    expect(data.subarray(0, 4).toString('ascii')).toBe('RIVE');
    expect(data.length).toBeGreaterThan(100 * 1024);
  });

  it('maps sun partly cloud rain and thunder to Rive artboards', () => {
    const icon = read('client/AnimatedWeatherIcon.tsx');
    expect(icon).toContain("sun: 'Sunny'");
    expect(icon).toContain("return 'Partly_Cloudy'");
    expect(icon).toContain("cloud: 'Cloudy'");
    expect(icon).toContain("rain: 'Rainy'");
    expect(icon).toContain("thunderstorm: 'Thunderbolt'");
    expect(icon).toContain('stateMachineName="State Machine 1"');
  });

  it('clips the icon area so baked card values never show', () => {
    const icon = read('client/AnimatedWeatherIcon.tsx');
    expect(icon).toContain("overflow: 'hidden'");
    expect(icon).toContain('const inner = size * 1.8;');
    expect(icon).toContain('left: -size * 0.4');
    expect(icon).toContain('top: -size * 0.15');
  });

  it('keeps moon snow fog and haze on Lottie with older build fallback', () => {
    const icon = read('client/AnimatedWeatherIcon.tsx');
    expect(icon).toContain("moon: require('../assets/weather/moon.json')");
    expect(icon).toContain("snow: require('../assets/weather/snow.json')");
    expect(icon).toContain("fog: require('../assets/weather/fog.json')");
    expect(icon).toContain("haze: require('../assets/weather/haze.json')");
    expect(icon).toContain('if (!artboard || !hasRiveNativePlayer()) return lottie;');
    expect(icon).toContain('fallback={lottie}');
    expect(icon).toContain('speed={2.8}');
  });

  it('passes the real condition from the Indore pill and detail', () => {
    const weather = read('client/IndoreWeather.tsx');
    expect(weather).toContain('condition={weather.condition} size={27}');
    expect(weather).toContain('condition={weather.condition} size={68}');
  });
});
