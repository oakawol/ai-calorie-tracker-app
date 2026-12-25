import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  map: new Map<string, string>(),
  getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
  removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
  multiGet: vi.fn(async (keys: string[]) => keys.map(key => [key, storage.map.get(key) ?? null])),
  multiSet: vi.fn(async (pairs: [string, string][]) => { pairs.forEach(([key, value]) => storage.map.set(key, value)); }),
  multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }));
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }));
vi.mock('expo-task-manager', () => ({ isTaskDefined: () => false, defineTask: () => undefined }));

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const weatherPayload = {
  city: 'Indore', temperature: 30, feelsLike: 31, condition: 'Clear', icon: 'sun',
  weatherCode: 0, isDay: true, high: 34, low: 22, humidity: 40, windKph: 10,
  rainChance: 0, sunrise: '2026-12-21T07:00', sunset: '2026-12-21T17:50',
  hourly: [], observedAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z',
  source: 'Open Meteo',
};

beforeEach(() => {
  vi.resetModules();
  storage.map.clear();
  vi.clearAllMocks();
});

describe('audit round 7 performance', () => {
  it('shares weather memory and writes storage only when changed', async () => {
    let payload = { ...weatherPayload };
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => payload }));
    vi.stubGlobal('fetch', fetchMock);
    const weather = await import('../src/services/weather');
    const [first, second] = await Promise.all([weather.getIndoreWeather(), weather.getIndoreWeather()]);
    expect(first).toBe(second);
    await weather.getIndoreWeather();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    await weather.getIndoreWeather(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toContain('refresh=1');
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    payload = { ...weatherPayload, temperature: 31 };
    await weather.getIndoreWeather(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('skips identical chat cache writes', async () => {
    const cache = await import('../src/lib/roomCache');
    const messages = [{ id: 'm1', roomId: 'room1', createdAt: 1, text: 'hello' }] as never[];
    await cache.saveCachedRoomMessages('user1', 'room1', messages, false, []);
    await cache.saveCachedRoomMessages('user1', 'room1', messages, false, []);
    const roomWrites = storage.setItem.mock.calls.filter(([key]) => String(key).includes('room.room1'));
    expect(roomWrites).toHaveLength(1);
    await cache.saveCachedRoomMessages('user1', 'room1', [{ id: 'm2', roomId: 'room1', createdAt: 2, text: 'new' }] as never[], false, []);
    expect(storage.setItem.mock.calls.filter(([key]) => String(key).includes('room.room1'))).toHaveLength(2);
  });

  it('reads app icon state once then serves tab switches from memory', async () => {
    storage.map.set('@oakawol/app-icon-winter-default/v1', '1');
    storage.map.set('@oakawol/app-icon-auto/v1', '1');
    storage.map.set('@oakawol/app-icon/v1', 'winter');
    storage.map.set('@oakawol/app-icon-current/v1', 'winter');
    const appIcon = await import('../src/services/appIcon');
    await appIcon.getAppIconState('2026-06-15');
    const readsAfterFirst = storage.getItem.mock.calls.length + storage.multiGet.mock.calls.length;
    await appIcon.getAppIconState('2026-06-15');
    await appIcon.getAppIconState('2026-06-15');
    await appIcon.getSplashAppIconSlug('2026-06-15');
    expect(storage.getItem.mock.calls.length + storage.multiGet.mock.calls.length).toBe(readsAfterFirst);
    await appIcon.chooseManualAppIcon('diwali');
    const state = await appIcon.getAppIconState('2026-06-15');
    expect(state).toEqual({ auto: false, base: 'diwali', current: 'diwali' });
    expect(storage.getItem.mock.calls.length + storage.multiGet.mock.calls.length).toBe(readsAfterFirst);
  });

  it('dedupes repeat profile and push writes with account keys', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain('lastRoomProfileKey');
    expect(roomChat).toContain("dedupeGet(`rooms:${key}`");
    expect(roomChat).toContain("dedupeGet(`messages:${key}:${roomId}${query}`");
    expect(roomChat).toContain("dedupeGet(`unread:${key}`");
    const push = read('src/services/chatNotifications.ts');
    expect(push).toContain('registrationKey === lastRegisteredKey');
    expect(push).toContain('lastRegisteredKey = null');
    const oracle = read('src/lib/oracleAuth.ts');
    expect(oracle).toContain('state.inFlight?.key === key && state.inFlight.generation === state.generation');
    expect(oracle).toContain('COACH_LIST_TTL_MS = 60_000');
  });

  it('dedupes health work and caches opt in and granted state', () => {
    const kit = read('src/services/healthKit.ts');
    const connect = read('src/services/healthConnect.ts');
    expect(kit).toContain('dedupeHealth(statusInFlight, scope(accountId)');
    expect(kit).toContain('`${scope(accountId)}:${date}`');
    expect(connect).toContain('dedupeHealth(summaryInFlight, key,');
    expect(connect).toContain('const key = `${scope(accountId)}:${date}`;');
    expect(connect).toContain('grantedPermissions(module)');
    expect(connect).toContain('invalidateHealthConnectCaches(accountId)');
    expect(kit).toContain('OPT_IN_CACHE_MS = 60 * 1000');
    expect(connect).toContain('OPT_IN_CACHE_MS = 60 * 1000');
  });

  it('caches micro summary and debounces onboarding and chat search', () => {
    expect(read('client/MicronutrientsCard.tsx')).toContain('new WeakMap<readonly FoodLog[], WeakMap<object, MicroSummary>>()');
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).toContain('setTimeout(flushDraft, 400)');
    expect(onboarding).toContain('useEffect(() => () => flushDraft(), [flushDraft])');
    expect(onboarding).toContain('draftStep.current !== step');
    const chat = read('client/screens/RoomChatScreen.tsx');
    expect(chat).toContain('function useDebouncedSearchText');
    expect(chat).toContain('resetKey={accountId}');
    expect(chat).toContain('resetKey={`${accountId}:${activeRoom.id}`}');
    expect(chat).not.toContain('value={search}\n            onChangeText={setSearch}');
    const layout = read('app/(tabs)/_layout.tsx');
    expect(layout).toContain('subscribeAppIconState(refreshIcon)');
    expect(layout).not.toContain('}, [pathname]);');
  });
});
