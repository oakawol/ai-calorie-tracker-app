import AsyncStorage from '@react-native-async-storage/async-storage';
import { isIndoreWeather, type IndoreWeather as WeatherData } from '../../shared/weather';
import { CALORIE_API_URL } from '../lib/oracleAuth';

const CACHE_KEY = 'oakawol.indoreWeather.v1';
export const WEATHER_MEMORY_MS = 10 * 60 * 1000;

let memory: { weather: WeatherData; fetchedAt: number } | null = null;
let storedJson: string | null | undefined;
let storedRead: Promise<string | null> | null = null;
type WeatherInFlight = {
  force: boolean;
  job: Promise<WeatherData>;
  controller: AbortController;
  supersededBy: Promise<WeatherData> | null;
};
let inFlight: WeatherInFlight | null = null;
let fetchSeq = 0;

export function peekIndoreWeather(): WeatherData | null {
  return memory?.weather ?? null;
}

async function readStoredJson(): Promise<string | null> {
  if (storedJson !== undefined) return storedJson;
  storedRead ??= AsyncStorage.getItem(CACHE_KEY)
    .then(raw => { storedJson = raw; return raw; })
    .catch(() => null) // A temporary storage failure does not mean the offline copy is missing.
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

async function fetchIndoreWeather(force: boolean, controller: AbortController, seq: number): Promise<WeatherData> {
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(CALORIE_API_URL + '/weather/indore' + (force ? '?refresh=1' : ''), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok || !isIndoreWeather(body)) throw new Error('Weather unavailable.');
    if (seq === fetchSeq) {
      memory = { weather: body, fetchedAt: Date.now() };
      const json = JSON.stringify(body);
      if (json !== await readStoredJson() && seq === fetchSeq) {
        await AsyncStorage.setItem(CACHE_KEY, json)
          .then(() => { if (seq === fetchSeq) storedJson = json; })
          .catch(() => undefined);
      }
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export function getIndoreWeather(force = false): Promise<WeatherData> {
  // A resume or timer tick during an explicit refresh shares that fresh
  // result instead of making an older cached reading look current again.
  if (inFlight && (!force || inFlight.force)) return inFlight.job;
  if (!force && memory && Date.now() - memory.fetchedAt < WEATHER_MEMORY_MS) {
    return Promise.resolve(memory.weather);
  }
  const previous = inFlight && force && !inFlight.force ? inFlight : null;
  const controller = new AbortController();
  const seq = ++fetchSeq;
  const entry: WeatherInFlight = { force, job: null as unknown as Promise<WeatherData>, controller, supersededBy: null };
  const job = fetchIndoreWeather(force, controller, seq).catch(error => {
    if (entry.supersededBy) return entry.supersededBy;
    throw error;
  });
  entry.job = job;
  inFlight = entry;
  if (previous) {
    previous.supersededBy = job;
    previous.controller.abort();
  }
  const clear = () => { if (inFlight === entry) inFlight = null; };
  void job.then(clear, clear);
  return job;
}
