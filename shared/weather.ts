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

export function isIndoreWeather(value: unknown): value is IndoreWeather {
  if (!value || typeof value !== 'object') return false;
  const weather = value as Partial<IndoreWeather>;
  return weather.city === 'Indore'
    && typeof weather.temperature === 'number'
    && typeof weather.feelsLike === 'number'
    && typeof weather.condition === 'string'
    && typeof weather.icon === 'string'
    && typeof weather.high === 'number'
    && typeof weather.low === 'number'
    && typeof weather.humidity === 'number'
    && typeof weather.windKph === 'number'
    && typeof weather.sunrise === 'string'
    && typeof weather.sunset === 'string'
    && Array.isArray(weather.hourly)
    && typeof weather.updatedAt === 'string';
}
