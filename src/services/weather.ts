import AsyncStorage from '@react-native-async-storage/async-storage';
import { isIndoreWeather, type IndoreWeather as WeatherData } from '../../shared/weather';
import { CALORIE_API_URL } from '../lib/oracleAuth';

const CACHE_KEY = 'oakawol.indoreWeather.v1';
export const WEATHER_MEMORY_MS = 10 * 60 * 1000;

let memory: { weather: WeatherData; fetchedAt: number } | null = null;
let storedJson: string | null | undefined;
let storedRead: Promise<string | null> | null = null;
let parsedStored: { raw: string; weather: WeatherData | null } | null = null;
let pendingWrite: { json: string; seq: number } | null = null;
let writing = false;
const CACHE_READ_DEADLINE_MS = 1000;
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
  if (storedRead) return storedRead;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const task = Promise.race([
    Promise.resolve().then(() => AsyncStorage.getItem(CACHE_KEY))
      .then(raw => ({ ok: true as const, raw }), () => ({ ok: false as const })),
    new Promise<{ ok: false }>(resolve => { timer = setTimeout(() => resolve({ ok: false }), CACHE_READ_DEADLINE_MS); }),
  ]).then(result => {
    if (result.ok && storedJson === undefined) storedJson = result.raw;
    return storedJson ?? null;
  }).finally(() => {
    if (timer) clearTimeout(timer);
    if (storedRead === task) storedRead = null;
  });
  storedRead = task;
  return task;
}

export async function loadCachedIndoreWeather(): Promise<WeatherData | null> {
  if (memory) return memory.weather;
  const raw = await readStoredJson();
  // A network response can arrive while the offline lookup was waiting.
  const current = peekIndoreWeather();
  if (current) return current;
  if (!raw) return null;
  if (parsedStored?.raw === raw) return parsedStored.weather;
  let weather: WeatherData | null = null;
  try {
    const cached = JSON.parse(raw) as unknown;
    if (isIndoreWeather(cached)) weather = cached;
  } catch { /* invalid cache */ }
  parsedStored = { raw, weather };
  return weather;
}

// A successful refresh should never wait for a slow storage bridge.
// Serialize writes, keeping only the newest pending snapshot. Even if
// an issued write stalls, the UI and future network requests stay usable.
function queueWeatherWrite(json: string, seq: number): void {
  pendingWrite = { json, seq };
  if (writing) return;
  writing = true;
  void (async () => {
    try {
      await readStoredJson();
      while (pendingWrite) {
        const next = pendingWrite;
        pendingWrite = null;
        if (next.seq !== fetchSeq || next.json === storedJson) continue;
        try {
          await AsyncStorage.setItem(CACHE_KEY, next.json);
          storedJson = next.json;
        } catch { /* offline cache is best effort */ }
      }
    } finally {
      writing = false;
      if (pendingWrite) queueWeatherWrite(pendingWrite.json, pendingWrite.seq);
    }
  })();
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
      queueWeatherWrite(JSON.stringify(body), seq);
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
  if (!force && memory) {
    const age = Date.now() - memory.fetchedAt;
    if (age >= 0 && age < WEATHER_MEMORY_MS) {
      return Promise.resolve(memory.weather);
    }
  }
  const previous = inFlight && force && !inFlight.force ? inFlight : null;
  const controller = new AbortController();
  const seq = ++fetchSeq;
  const entry: WeatherInFlight = { force, job: null as unknown as Promise<WeatherData>, controller, supersededBy: null };
  const job = fetchIndoreWeather(force, controller, seq).then(
    value => entry.supersededBy ?? value,
    error => {
      if (entry.supersededBy) return entry.supersededBy;
      throw error;
    },
  );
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
