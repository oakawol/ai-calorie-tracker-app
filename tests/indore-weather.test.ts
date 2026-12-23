import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIndoreWeather, weatherPresentation } from '../shared/weather';

const root = process.cwd();
const component = fs.readFileSync(path.join(root, 'client/IndoreWeather.tsx'), 'utf8');
const today = fs.readFileSync(path.join(root, 'client/screens/TodayScreen.tsx'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server/calorie-api/server.mjs'), 'utf8');
const animated = fs.readFileSync(path.join(root, 'client/AnimatedWeatherIcon.tsx'), 'utf8');
const player = fs.readFileSync(path.join(root, 'client/LottiePlayer.tsx'), 'utf8');
const notices = fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');

describe('Indore compact weather', () => {
  it('maps every approved weather icon', () => {
    expect(weatherPresentation(0, true).icon).toBe('sun');
    expect(weatherPresentation(0, false).icon).toBe('moon');
    expect(weatherPresentation(3, true).icon).toBe('cloud');
    expect(weatherPresentation(61, true).icon).toBe('rain');
    expect(weatherPresentation(95, true).icon).toBe('thunderstorm');
    expect(weatherPresentation(71, true).icon).toBe('snow');
    expect(weatherPresentation(45, true).icon).toBe('fog');
    expect(weatherPresentation(2, true, 3000).icon).toBe('haze');
  });

  it('keeps compact state to icon city and temperature', () => {
    expect(today).toContain('<IndoreWeather />');
    expect(component).toContain('>Indore</Text>');
    expect(component).toContain('rounded(weather.temperature)');
    expect(component).toContain('Loading weather');
    expect(component).toContain('Last known');
    expect(component).toContain('Next hours');
    expect(component).toContain('Rain chance');
    expect(component).toContain('Tap to refresh');
    expect(component).not.toContain('requestForegroundPermissions');
    expect(component).not.toContain('getCurrentPosition');
  });

  it('uses selected Meteocons Lottie icons with a safe old build fallback', () => {
    for (const name of ['sun', 'moon', 'cloud', 'rain', 'thunderstorm', 'snow', 'fog', 'haze']) {
      const file = path.join(root, 'assets/weather', name + '.json');
      expect(fs.existsSync(file)).toBe(true);
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { layers?: unknown[] };
      expect(Array.isArray(data.layers)).toBe(true);
    }
    expect(component).toContain('AnimatedWeatherIcon');
    expect(player).toContain("hasViewManagerConfig('LottieAnimationView')");
    expect(player).toContain('onAnimationLoaded');
    expect(player).toContain('onLayout');
    expect(player).toContain('renderMode="AUTOMATIC"');
    expect(animated).toContain('speed={2.8}');
    expect(animated).not.toContain('motion=');
    expect(animated).not.toContain('Animated.View');
    expect(player).toContain('useReducedMotion');
    expect(player).toContain('ExpoBattery');
    expect(player).toContain('useMotionAppState');
    expect(notices).toContain('Bas Milius');
    expect(notices).toContain('MIT License');
    expect(today).not.toContain("replace(', ', ',\\n')");
  });

  it('uses fixed Indore server weather with cache', () => {
    expect(server).toContain("url.pathname === '/weather/indore'");
    expect(server).toContain('INDORE_WEATHER.status()');
    expect(isIndoreWeather({ city: 'Indore' })).toBe(false);
  });
});
