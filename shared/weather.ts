export type WeatherIconKind = 'sun' | 'moon' | 'cloud' | 'rain' | 'thunderstorm' | 'snow' | 'fog' | 'haze';

export interface IndoreWeatherHour {
  time: string;
  temperature: number;
  weatherCode: number;
  isDay: boolean;
  rainChance: number | null;
  icon: WeatherIconKind;
  condition: string;
}

export interface IndoreWeather {
  city: 'Indore';
  temperature: number;
  feelsLike: number;
  condition: string;
  icon: WeatherIconKind;
  weatherCode: number;
  isDay: boolean;
  high: number;
  low: number;
  humidity: number;
  windKph: number;
  rainChance: number | null;
  sunrise: string;
  sunset: string;
  hourly: IndoreWeatherHour[];
  observedAt: string;
  updatedAt: string;
  source: 'Open Meteo';
  stale?: boolean;
}

export function weatherPresentation(code: number, isDay: boolean, visibilityMeters?: number | null): { condition: string; icon: WeatherIconKind } {
  if (code === 45 || code === 48) return { condition: 'Fog', icon: 'fog' };
  if ([95, 96, 99].includes(code)) return { condition: 'Thunderstorm', icon: 'thunderstorm' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { condition: 'Snow', icon: 'snow' };
  if ([51, 53, 55, 56, 57].includes(code)) return { condition: 'Drizzle', icon: 'rain' };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { condition: code >= 80 ? 'Rain showers' : 'Rain', icon: 'rain' };
  if (typeof visibilityMeters === 'number' && visibilityMeters < 5000) return { condition: 'Haze', icon: 'haze' };
  if (code === 0) return { condition: 'Clear', icon: isDay ? 'sun' : 'moon' };
  if (code === 1) return { condition: 'Mostly clear', icon: isDay ? 'sun' : 'moon' };
  if (code === 2) return { condition: 'Partly cloudy', icon: 'cloud' };
  if (code === 3) return { condition: 'Cloudy', icon: 'cloud' };
  return { condition: 'Weather', icon: 'cloud' };
}

const WEATHER_ICONS = new Set<WeatherIconKind>(['sun', 'moon', 'cloud', 'rain', 'thunderstorm', 'snow', 'fog', 'haze']);
const isWeatherIcon = (value: unknown): value is WeatherIconKind => WEATHER_ICONS.has(value as WeatherIconKind);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const rain = (value: unknown) => value === null || finite(value);
function isWeatherHour(value: unknown): value is IndoreWeatherHour {
  if (!value || typeof value !== 'object') return false;
  const hour = value as Partial<IndoreWeatherHour>;
  return typeof hour.time === 'string' && finite(hour.temperature) && isWeatherIcon(hour.icon)
    && finite(hour.weatherCode) && typeof hour.isDay === 'boolean' && rain(hour.rainChance)
    && typeof hour.condition === 'string';
}

export function isIndoreWeather(value: unknown): value is IndoreWeather {
  if (!value || typeof value !== 'object') return false;
  const weather = value as Partial<IndoreWeather>;
  return weather.city === 'Indore' && finite(weather.temperature) && finite(weather.feelsLike)
    && typeof weather.condition === 'string' && isWeatherIcon(weather.icon)
    && finite(weather.high) && finite(weather.low) && finite(weather.humidity)
    && finite(weather.windKph) && rain(weather.rainChance)
    && typeof weather.sunrise === 'string' && typeof weather.sunset === 'string'
    && Array.isArray(weather.hourly) && weather.hourly.every(isWeatherHour)
    && typeof weather.updatedAt === 'string';
}
