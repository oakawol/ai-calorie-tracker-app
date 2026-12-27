import { cancelProviderBody, readProviderJson } from './server-round5.mjs';
export const INDORE_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=22.7196&longitude=75.8577&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,visibility&hourly=temperature_2m,weather_code,precipitation_probability,is_day,visibility&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=2';
export const WEATHER_CACHE_MS = 10 * 60 * 1000;
export const WEATHER_FORCE_MIN_MS = 60 * 1000;

export function weatherPresentation(code, isDay, visibilityMeters = null) {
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

function numberAt(values, index) {
  const value = Array.isArray(values) ? values[index] : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function requiredNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Weather response missing ${label}.`);
  return value;
}

export function parseOpenMeteoWeather(payload, fetchedAt = new Date()) {
  const current = payload?.current;
  const hourly = payload?.hourly;
  const daily = payload?.daily;
  if (!current || !hourly || !daily) throw new Error('Weather response is incomplete.');
  const weatherCode = requiredNumber(current.weather_code, 'weather code');
  const isDay = current.is_day === 1 || current.is_day === true;
  const presentation = weatherPresentation(weatherCode, isDay, current.visibility);
  const currentTime = typeof current.time === 'string' ? current.time : '';
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  let start = times.findIndex(time => typeof time === 'string' && time >= currentTime.slice(0, 13));
  if (start < 0) start = Math.max(0, times.length - 6);
  const nextHours = [];
  for (let index = start; index < Math.min(times.length, start + 6); index += 1) {
    const code = numberAt(hourly.weather_code, index);
    const temperature = numberAt(hourly.temperature_2m, index);
    if (code === null || temperature === null || typeof times[index] !== 'string') continue;
    const hourIsDay = hourly.is_day?.[index] === 1 || hourly.is_day?.[index] === true;
    const hourPresentation = weatherPresentation(code, hourIsDay, numberAt(hourly.visibility, index));
    nextHours.push({
      time: times[index],
      temperature,
      weatherCode: code,
      isDay: hourIsDay,
      rainChance: numberAt(hourly.precipitation_probability, index),
      icon: hourPresentation.icon,
      condition: hourPresentation.condition,
    });
  }
  const rainChance = numberAt(daily.precipitation_probability_max, 0)
    ?? nextHours[0]?.rainChance
    ?? null;
  return {
    city: 'Indore',
    temperature: requiredNumber(current.temperature_2m, 'temperature'),
    feelsLike: requiredNumber(current.apparent_temperature, 'feels like'),
    condition: presentation.condition,
    icon: presentation.icon,
    weatherCode,
    isDay,
    high: requiredNumber(numberAt(daily.temperature_2m_max, 0), 'high'),
    low: requiredNumber(numberAt(daily.temperature_2m_min, 0), 'low'),
    humidity: requiredNumber(current.relative_humidity_2m, 'humidity'),
    windKph: requiredNumber(current.wind_speed_10m, 'wind'),
    rainChance,
    sunrise: typeof daily.sunrise?.[0] === 'string' ? daily.sunrise[0] : '',
    sunset: typeof daily.sunset?.[0] === 'string' ? daily.sunset[0] : '',
    hourly: nextHours,
    observedAt: currentTime,
    updatedAt: fetchedAt.toISOString(),
    source: 'Open Meteo',
    stale: false,
  };
}

export function createIndoreWeatherCache({ fetchImpl = fetch, now = () => Date.now(), url = INDORE_WEATHER_URL } = {}) {
  let cached = null;
  let cachedAt = 0;
  let pending = null;
  let failures = 0;
  let retryAt = 0;
  let lastError = null;
  return {
    async get({ force = false } = {}) {
      const age = now() - cachedAt;
      if (cached && age < WEATHER_CACHE_MS && (!force || age < WEATHER_FORCE_MIN_MS)) return cached;
      if (pending) return pending;
      if (now() < retryAt) {
        if (cached) return { ...cached, stale: true };
        throw lastError || new Error('Weather source is resting.');
      }
      // Set pending before even a synchronously throwing transport can settle.
      pending = Promise.resolve().then(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const response = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
          if (!response.ok) { cancelProviderBody(response); throw new Error(`Weather source returned ${response.status}.`); }
          const payload = await readProviderJson(response, 262144);
          cached = parseOpenMeteoWeather(payload, new Date(now()));
          cachedAt = now();
          failures = 0;
          retryAt = 0;
          lastError = null;
          return cached;
        } catch (error) {
          failures += 1;
          lastError = error;
          retryAt = now() + Math.min(15 * 60 * 1000, 30000 * 2 ** Math.min(5, failures - 1));
          if (cached) return { ...cached, stale: true };
          throw error;
        } finally {
          clearTimeout(timer);
          pending = null;
        }
      });
      return pending;
    },
    status() {
      return { configured: true, city: 'Indore', source: 'Open Meteo', cached: Boolean(cached), updatedAt: cached?.updatedAt ?? null, failures, retryAt: retryAt || null };
    },
  };
}
