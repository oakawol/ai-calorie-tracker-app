import test from 'node:test';
import assert from 'node:assert/strict';
import { createIndoreWeatherCache, parseOpenMeteoWeather, weatherPresentation } from './weather.mjs';

const payload = {
  current: {
    time: '2026-12-16T22:00', temperature_2m: 20.2, relative_humidity_2m: 58,
    apparent_temperature: 19.4, is_day: 0, weather_code: 61, wind_speed_10m: 8.8, visibility: 9000,
  },
  hourly: {
    time: ['2026-12-16T22:00', '2026-12-16T23:00', '2026-12-17T00:00', '2026-12-17T01:00', '2026-12-17T02:00', '2026-12-17T03:00'],
    temperature_2m: [20.2, 19.5, 18.5, 17.6, 16.9, 16.2],
    weather_code: [61, 95, 71, 45, 3, 0],
    precipitation_probability: [80, 70, 10, 0, 0, 0],
    is_day: [0, 0, 0, 0, 0, 0],
    visibility: [9000, 8000, 7000, 900, 3000, 11000],
  },
  daily: {
    weather_code: [61], temperature_2m_max: [27.3], temperature_2m_min: [14.2],
    sunrise: ['2026-12-16T06:59'], sunset: ['2026-12-16T17:44'], precipitation_probability_max: [80],
  },
};

test('weather presentation covers every approved icon', () => {
  assert.equal(weatherPresentation(0, true).icon, 'sun');
  assert.equal(weatherPresentation(0, false).icon, 'moon');
  assert.equal(weatherPresentation(3, true).icon, 'cloud');
  assert.equal(weatherPresentation(61, true).icon, 'rain');
  assert.equal(weatherPresentation(95, true).icon, 'thunderstorm');
  assert.equal(weatherPresentation(71, true).icon, 'snow');
  assert.equal(weatherPresentation(45, true).icon, 'fog');
  assert.equal(weatherPresentation(2, true, 3000).icon, 'haze');
});

test('Open Meteo payload becomes fixed Indore detail weather', () => {
  const weather = parseOpenMeteoWeather(payload, new Date('2026-12-16T16:30:00.000Z'));
  assert.equal(weather.city, 'Indore');
  assert.equal(weather.temperature, 20.2);
  assert.equal(weather.condition, 'Rain');
  assert.equal(weather.icon, 'rain');
  assert.equal(weather.high, 27.3);
  assert.equal(weather.low, 14.2);
  assert.equal(weather.rainChance, 80);
  assert.equal(weather.hourly.length, 6);
  assert.deepEqual(weather.hourly.map(hour => hour.icon), ['rain', 'thunderstorm', 'snow', 'fog', 'haze', 'moon']);
});

test('weather cache reuses fresh data and returns stale data on source failure', async () => {
  let calls = 0;
  let time = Date.parse('2026-12-16T16:30:00.000Z');
  const cache = createIndoreWeatherCache({
    now: () => time,
    fetchImpl: async () => {
      calls += 1;
      if (calls > 1) throw new Error('offline');
      return { ok: true, status: 200, json: async () => payload };
    },
  });
  assert.equal((await cache.get()).temperature, 20.2);
  assert.equal((await cache.get({ force: true })).temperature, 20.2);
  assert.equal(calls, 1);
  time += 11 * 60 * 1000;
  const stale = await cache.get();
  assert.equal(stale.temperature, 20.2);
  assert.equal(stale.stale, true);
  assert.equal(calls, 2);
});
