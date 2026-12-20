import AsyncStorage from '@react-native-async-storage/async-storage';
import { isIndoreWeather, type IndoreWeather as WeatherData } from '../../shared/weather';
import { CALORIE_API_URL } from '../lib/oracleAuth';

const CACHE_KEY = 'oakawol.indoreWeather.v1';
export const WEATHER_MEMORY_MS = 10 * 60 * 1000;

let memory: { weather: WeatherData; fetchedAt: number } | null = null;
let storedJson: string | null | undefined;
let storedRead: Promise<string | null> | null = null;
let inFlight: { force: boolean; job: Promise<WeatherData> } | null = null;

export function peekIndoreWeather(): WeatherData | null {
  return memory?.weather ?? null;
}

async function readStoredJson(): Promise<string | null> {
  if (storedJson !== undefined) return storedJson;
  storedRead ??= AsyncStorage.getItem(CACHE_KEY)
    .then(raw => { storedJson = raw; return raw; })
    .catch(() => { storedJson = null; return null; })
    .finally(() => { storedRead = null; });
  return storedRead;
}

export async function loadCachedIndoreWeather(): Promise<WeatherData | null> {
  if (memory) return memory.weather;
  const raw = await readStoredJson();
  if (!raw) return null;
  try {
    const cached = JSON.parse(raw) as unknown;
    return isIndoreWeather(cached) ? cached : null;
  } catch {
    return null;
  }
}

async function fetchIndoreWeather(force: boolean): Promise<WeatherData> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(CALORIE_API_URL + '/weather/indore' + (force ? '?refresh=1' : ''), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok || !isIndoreWeather(body)) throw new Error('Weather unavailable.');
    memory = { weather: body, fetchedAt: Date.now() };
    const json = JSON.stringify(body);
    if (json !== await readStoredJson()) {
      await AsyncStorage.setItem(CACHE_KEY, json)
        .then(() => { storedJson = json; })
        .catch(() => undefined);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export function getIndoreWeather(force = false): Promise<WeatherData> {
  if (!force && memory && Date.now() - memory.fetchedAt < WEATHER_MEMORY_MS) {
    return Promise.resolve(memory.weather);
  }
  if (inFlight && (!force || inFlight.force)) return inFlight.job;
  const prior = inFlight?.job;
  const job = prior
    ? prior.catch(() => null).then(() => fetchIndoreWeather(true))
    : fetchIndoreWeather(force);
  const entry = { force, job };
  inFlight = entry;
  const clear = () => { if (inFlight === entry) inFlight = null; };
  void job.then(clear, clear);
  return job;
}
