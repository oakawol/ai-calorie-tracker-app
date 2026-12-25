import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HEALTH_EXPORT_MAP_CAP, pruneHealthExportMap, trimHealthExportMap } from '../shared/healthExport';
import { parseScannerNumber } from '../shared/ingredientEstimate';
import { validateEstimate } from '../src/services/aiMealScanner';
import { searchIndianFoods } from '../src/utils/foodSearch';
import type { FoodHistoryEntry, IndianFood } from '../shared/types';

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when-unlocked-this-device-only',
  getItemAsync: vi.fn(async () => 'round18-token'),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

const read = (path: string) => readFileSync(path, 'utf8');

describe('round eighteen health fingerprint cap', () => {
  it('caps at 2500 so a ninety day window fits without eviction churn', () => {
    expect(HEALTH_EXPORT_MAP_CAP).toBe(2500);
    // Twenty records a day across the ninety day export window.
    const window: Record<string, string> = {};
    for (let day = 0; day < 90; day++) {
      for (let meal = 0; meal < 20; meal++) window[`meal:${day}-${meal}`] = 'fp';
    }
    expect(Object.keys(trimHealthExportMap(window))).toHaveLength(1800);
    expect(pruneHealthExportMap(window)).toBe(false);
    expect(Object.keys(window)).toHaveLength(1800);
  });

  it('prunes the live map in place, oldest first', () => {
    const map: Record<string, string> = {};
    for (let index = 0; index < 2600; index++) map[`meal:${index}`] = 'fp';
    expect(pruneHealthExportMap(map)).toBe(true);
    expect(Object.keys(map)).toHaveLength(2500);
    expect(map['meal:99']).toBeUndefined();
    expect(map['meal:100']).toBe('fp');
    expect(map['meal:2599']).toBe('fp');
    expect(Object.keys(trimHealthExportMap(map))).toHaveLength(2500);
  });

  it('health kit prunes on load and write and refreshes skipped records', () => {
    const health = read('src/services/healthKit.ts');
    expect(health).toContain('pruneHealthExportMap(map);');
    const write = health.slice(health.indexOf('async function writeWithFingerprint'));
    // A skipped record was seen in the window, so it moves to the
    // newest end and out of window records prune before it.
    const skip = write.slice(write.indexOf("if (!options?.force && map[key] === fingerprint) {"));
    expect(skip.indexOf('delete map[key];')).toBeLessThan(skip.indexOf('return;'));
    expect(skip.indexOf('return;')).toBeLessThan(skip.indexOf('await write();'));
  });
});

describe('round eighteen scanner thousands separators', () => {
  it('parses western and Indian grouped label numbers', () => {
    expect(parseScannerNumber('1,200')).toBe(1200);
    expect(parseScannerNumber('1,200 mg')).toBe(1200);
    expect(parseScannerNumber('1,234,567')).toBe(1234567);
    expect(parseScannerNumber('1,20,000')).toBe(120000);
    expect(parseScannerNumber('12,34,567')).toBe(1234567);
    expect(parseScannerNumber('1,200.5')).toBe(1200.5);
    expect(parseScannerNumber(1200)).toBe(1200);
  });

  it('keeps decimal commas and unknown strings honest', () => {
    expect(parseScannerNumber('2,5')).toBe(2.5);
    expect(parseScannerNumber('1,20')).toBe(1.2);
    expect(parseScannerNumber('1,2000')).toBe(1.2);
    expect(parseScannerNumber('10 g (20%)')).toBe(10);
    expect(parseScannerNumber('unknown')).toBeNaN();
    expect(parseScannerNumber('<1')).toBeNaN();
    expect(parseScannerNumber(null)).toBeNaN();
  });

  it('validateEstimate reads grouped calories, sodium and price', () => {
    const result = validateEstimate({
      food_type: 'back_label',
      food_name: 'Packet',
      serving_description: '100 g',
      estimated_calories: '1,200',
      protein_g: '60,5',
      carbs_g: 150,
      fat_g: 40,
      sodium_mg: '12,000',
      price_inr: '1,200',
      confidence: 'high',
    }, { stripIngredients: true });
    expect(result.estimated_calories).toBe(1200);
    expect(result.protein_g).toBe(60.5);
    expect(result.sodium_mg).toBe(12000);
    expect(result.price_inr).toBe(1200);
  });

  it('ingredient numbers use the same grouped parser', () => {
    const result = validateEstimate({
      food_type: 'home_meal',
      food_name: 'Big thali',
      serving_description: '1 plate',
      estimated_calories: '1,000',
      protein_g: 40,
      carbs_g: 120,
      fat_g: 35,
      confidence: 'high',
      ingredients: [
        { name: 'Dal', quantity: '2 bowls', source: 'typical recipe estimate', estimated_calories: '1,000', protein_g: 40, carbs_g: 120, fat_g: 35, fiber_g: 10, sugar_g: 5 },
      ],
    }, { requireIngredients: true });
    expect(result.estimated_calories).toBe(1000);
    expect(result.ingredients?.[0]?.estimated_calories).toBe(1000);
  });
});

describe('round eighteen store refresh and load', () => {
  const store = read('src/store.tsx');

  it('checks the cloud version before normalizing on refresh', () => {
    const refresh = store.slice(
      store.indexOf('async function refreshDataInternal'),
      store.indexOf('async function syncHealthInternal'),
    );
    expect(refresh.indexOf('const unchanged')).toBeGreaterThan(-1);
    expect(refresh.indexOf('const unchanged')).toBeLessThan(refresh.indexOf('normalizeDiaryData(remoteResult.data)'));
    expect(refresh).toContain('remoteResult.updatedAt <= diaryUpdatedAtRef.current');
    expect(refresh).toContain('const parsed = unchanged ? null :');
    // Dirty or edited local still normalizes and merges.
    expect(refresh).toContain('mergeAndAdoptDiary');
  });

  it('loads each stored diary once instead of parse, prove, parse again', () => {
    expect(store).toContain('alreadyRead?: AccountData | null');
    expect(store).toContain('preserveCorruptRaw(accountKey(oracleUser.id), cachedRaw, cached)');
    expect(store).toContain('preserveCorruptRaw(GUEST_KEY, guestRaw, guest)');
    expect(store).toContain('preserveCorruptRaw(GUEST_KEY, guestRaw, guestData)');
    expect(store).not.toContain('corruptCached ? null : readData(cachedRaw)');
    expect(store).not.toContain('corruptGuest ? null : readData(guestRaw)');
  });
});

const makeFood = (id: string, name: string): IndianFood => ({
  id, name, local_names: [], category: 'Staples', serving_label: '1 serving',
  serving_grams: 100, calories: 200, protein_g: 10, carbs_g: 30, fat_g: 5, fiber_g: 3,
});
const historyEntry = (partial: Partial<FoodHistoryEntry>): FoodHistoryEntry => ({
  id: 'history:x', name: 'Masala Dosa', serving: '1 dosa', source: 'search',
  macros: { calories: 300, protein: 8, carbs: 45, fat: 10 },
  lastLoggedAt: '2026-12-20T12:00:00.000Z', logCount: 1, ...partial,
} as FoodHistoryEntry);

describe('round eighteen food search personal index', () => {
  const foods = [makeFood('dosa', 'Dosa'), makeFood('masala-dosa', 'Masala Dosa'), makeFood('apple', 'Apple')];
  const now = Date.parse('2026-12-20T12:00:00.000Z');

  it('boosts from foodHistory counts, including by name without a catalogue id', () => {
    const byName = [historyEntry({ logCount: 40 })];
    expect(searchIndianFoods('', foods, byName, 1, now)[0]?.id).toBe('masala-dosa');
    const byId = [historyEntry({ name: 'Renamed Plate', foodId: 'masala-dosa', logCount: 40 })];
    expect(searchIndianFoods('', foods, byId, 1, now)[0]?.id).toBe('masala-dosa');
    // Serving variants of one food sum like the old per log count.
    const variants = [
      historyEntry({ id: 'history:a', foodId: 'apple', name: 'Apple', logCount: 20 }),
      historyEntry({ id: 'history:b', foodId: 'apple', name: 'Apple', serving: '2 apples', logCount: 20 }),
      historyEntry({ id: 'history:c', foodId: 'masala-dosa', logCount: 30 }),
    ];
    expect(searchIndianFoods('', foods, variants, 1, now)[0]?.id).toBe('apple');
  });

  it('skips catalogue scoring for one character', () => {
    const history = [historyEntry({ logCount: 40 })];
    expect(searchIndianFoods('a', foods, history, 20, now)).toEqual([]);
    expect(searchIndianFoods('d', foods, history, 20, now)).toEqual([]);
    expect(searchIndianFoods('do', foods, history, 20, now).length).toBeGreaterThan(0);
    expect(searchIndianFoods('apple', foods, [], 20, now)[0]?.id).toBe('apple');
  });

  it('callers pass foodHistory, not raw logs', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('searchIndianFoods(debouncedQuery, indianFoods, recentFoods, 20)');
    expect(log).not.toContain('logs={n.logs}');
    expect(log).toContain('Type one more letter to search Indian foods.');
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain('searchIndianFoods(action.query, catalogue, diaryRef.current.recentFoods, 5)');
  });
});

interface FetchInit { method?: string; body?: string }
let responses: Record<string, unknown>[] = [];
const fetchMock = vi.fn(async (_url: string, _init?: FetchInit) => {
  const body = responses.shift();
  if (!body) throw new Error('No mocked response left.');
  return { ok: true, status: 200, json: async () => body } as Response;
});
const conversation = (id: string) => ({
  id, title: id, createdAt: 1, updatedAt: 1, messageCount: 1, lastMessage: null,
});

describe('round eighteen coach list cache', () => {
  let oracleChatConversations: typeof import('../src/lib/oracleAuth').oracleChatConversations;
  let oracleCreateChatConversation: typeof import('../src/lib/oracleAuth').oracleCreateChatConversation;
  let oracleCreateCoachMemory: typeof import('../src/lib/oracleAuth').oracleCreateCoachMemory;
  let oracleDeleteCoachMemory: typeof import('../src/lib/oracleAuth').oracleDeleteCoachMemory;
  let oracleListCoachMemories: typeof import('../src/lib/oracleAuth').oracleListCoachMemories;

  beforeEach(async () => {
    responses = [];
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    // Each case starts with a cold module-local TTL cache, regardless
    // of test order. All requests remain isolated to the mocked fetch.
    vi.resetModules();
    ({
      oracleChatConversations,
      oracleCreateChatConversation,
      oracleCreateCoachMemory,
      oracleDeleteCoachMemory,
      oracleListCoachMemories,
    } = await import('../src/lib/oracleAuth'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('conversations dedupe in flight, cache for sixty seconds, then force', async () => {
    responses.push({ conversations: [conversation('c1')], smartAvailable: true });
    const [first, second] = await Promise.all([oracleChatConversations(), oracleChatConversations()]);
    expect(first.conversations[0]?.id).toBe('c1');
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Inside the TTL a plain read is served from cache.
    await oracleChatConversations();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Force bypasses the TTL.
    responses.push({ conversations: [conversation('c2')], smartAvailable: true });
    const forced = await oracleChatConversations({ force: true });
    expect(forced.conversations[0]?.id).toBe('c2');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // After sixty seconds the cache is stale and refetches.
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 61_000);
    responses.push({ conversations: [conversation('c3')], smartAvailable: false });
    const stale = await oracleChatConversations();
    expect(stale.conversations[0]?.id).toBe('c3');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('a conversation change invalidates the cached list', async () => {
    responses.push({ conversation: conversation('c4') });
    await oracleCreateChatConversation();
    responses.push({ conversations: [conversation('c4')], smartAvailable: true });
    const list = await oracleChatConversations();
    expect(list.conversations[0]?.id).toBe('c4');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('memories dedupe, cache, and refetch after create and delete', async () => {
    responses.push({ memories: [{ id: 'm1', text: 'Vegetarian', createdAt: 1, updatedAt: 1 }] });
    const [first, second] = await Promise.all([oracleListCoachMemories(), oracleListCoachMemories()]);
    expect(first).toHaveLength(1);
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await oracleListCoachMemories();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    responses.push({ memory: { id: 'm2', text: 'Likes paneer', createdAt: 2, updatedAt: 2 } });
    await oracleCreateCoachMemory('Likes paneer');
    responses.push({
      memories: [
        { id: 'm1', text: 'Vegetarian', createdAt: 1, updatedAt: 1 },
        { id: 'm2', text: 'Likes paneer', createdAt: 2, updatedAt: 2 },
      ],
    });
    expect(await oracleListCoachMemories()).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    responses.push({ ok: true });
    await oracleDeleteCoachMemory('m2');
    responses.push({ memories: [{ id: 'm1', text: 'Vegetarian', createdAt: 1, updatedAt: 1 }] });
    expect(await oracleListCoachMemories()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    // Force after a change the client did not make itself.
    responses.push({ memories: [] });
    expect(await oracleListCoachMemories({ force: true })).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('screen forces refresh after sends and memory actions only', () => {
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain('oracleChatConversations({ force })');
    expect(chat).toContain('oracleListCoachMemories({ force })');
    expect(chat.match(/refreshConversations\(true\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(chat.match(/refreshMemories\(true\)/g)?.length).toBeGreaterThanOrEqual(5);
    // Focus and drawer reads stay on the TTL cache.
    expect(chat).toContain('void refreshMemories().catch');
    const auth = read('src/lib/oracleAuth.ts');
    expect(auth).toContain('const COACH_LIST_TTL_MS = 60_000;');
    expect(auth).toContain('invalidateCoachList(memoriesState);');
  });
});
