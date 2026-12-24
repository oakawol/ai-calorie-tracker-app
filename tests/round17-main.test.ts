import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CoalescingPersistQueue } from '../shared/diaryPersist';
import { dropImpossibleOptionalNutrients, normalizeEstimateIngredients } from '../shared/ingredientEstimate';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import { claimStepsCardAnimation, stepsCardAnimationClaimed } from '../shared/stepsCard';
import { validateEstimate } from '../src/services/aiMealScanner';

const read = (path: string) => readFileSync(path, 'utf8');

const baseEstimate = {
  food_type: 'home_meal',
  food_name: 'Dal and Rice',
  serving_description: '1 plate',
  estimated_calories: 450,
  protein_g: 15,
  carbs_g: 60,
  fat_g: 12,
  confidence: 'high',
  ingredients: [
    { name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate', estimated_calories: 200, protein_g: 10, carbs_g: 25, fat_g: 6, fiber_g: 5, sugar_g: 2 },
    { name: 'Rice', quantity: '1 cup', source: 'typical recipe estimate', estimated_calories: 250, protein_g: 5, carbs_g: 35, fat_g: 6, fiber_g: 1, sugar_g: 0 },
  ],
};

describe('round seventeen scanner validation', () => {
  it('impossible sugar and saturated fat become unknown, never clamped or zero', () => {
    const result = validateEstimate({
      ...baseEstimate,
      fiber_g: 6,
      sugar_g: 90,
      saturated_fat_g: 40,
      sodium_mg: 300,
    }, { requireIngredients: true });
    // Sugar total comes from the ingredient cards, saturated fat above
    // total fat is dropped, and sodium stays.
    expect(result.sugar_g).toBe(2);
    expect(result.saturated_fat_g).toBeUndefined();
    expect(result.sodium_mg).toBe(300);

    const label = validateEstimate({
      food_type: 'back_label',
      food_name: 'Packet',
      serving_description: '30 g',
      estimated_calories: 150,
      protein_g: 2,
      carbs_g: 20,
      fat_g: 7,
      fiber_g: 25,
      sugar_g: 21,
      saturated_fat_g: 8,
      confidence: 'high',
    }, { stripIngredients: true });
    expect(label.fiber_g).toBeUndefined();
    expect(label.sugar_g).toBeUndefined();
    expect(label.saturated_fat_g).toBeUndefined();
    expect(label.unknown_nutrients).toEqual(expect.arrayContaining(['fiber', 'sugar']));

    const food = foodFromScannerEstimate(label, { readingLabel: true });
    expect(food.sugar).toBeUndefined();
    expect(food.saturatedFat).toBeUndefined();
    expect(food.missingNutrients).toEqual(expect.arrayContaining(['sugar', 'saturated fat']));
  });

  it('valid and rounding level optional nutrients are kept', () => {
    const kept = dropImpossibleOptionalNutrients({
      carbs_g: 20, fat_g: 7, fiber_g: 0, sugar_g: 20.2, saturated_fat_g: 7.2,
    });
    expect(kept).toMatchObject({ fiber_g: 0, sugar_g: 20.2, saturated_fat_g: 7.2 });
    const dropped = dropImpossibleOptionalNutrients({
      carbs_g: 20, fat_g: 7, sugar_g: 20.3, saturated_fat_g: 7.3,
    });
    expect(dropped.sugar_g).toBeUndefined();
    expect(dropped.saturated_fat_g).toBeUndefined();
  });

  it('saturated fat is checked against the ingredient fat total', () => {
    const result = normalizeEstimateIngredients({
      food_name: 'Meal',
      serving_description: '1 plate',
      estimated_calories: 450,
      protein_g: 15,
      carbs_g: 60,
      fat_g: 30,
      saturated_fat_g: 20,
      confidence: 'medium',
      ingredients: baseEstimate.ingredients,
    });
    expect(result.fat_g).toBe(12);
    expect(result.saturated_fat_g).toBeUndefined();
  });
});

describe('round seventeen food camera', () => {
  it('has no fake exposure control and gallery first skips camera permission', () => {
    const camera = read('client/FoodCamera.tsx');
    expect(camera.toLowerCase()).not.toContain('exposure');
    expect(camera).not.toContain("icons/sun");
    expect(camera).toContain('const [galleryFirst, setGalleryFirst] = useState(initialGallery);');
    expect(camera).toContain('!captured && !galleryFirst && !busy');
    expect(camera).toContain('permission && !permission.granted && permission.canAskAgain && !permissionRequested.current');
    expect(camera).toContain('captured ? capturePreview : galleryFirst ? galleryScreen : permission === null');
    // The web picker stays gallery first until it resolves or cancels.
    expect(camera).toContain('let webPickerOpen = false;');
    expect(camera).toContain('if (!webPickerOpen) finish();');
    expect(camera).toContain('if (session.finish(token)) {');
    expect(camera).toContain('input.oncancel = finish;');
  });
});

describe('round seventeen health sync reads', () => {
  it('reads opt in once from cache and primes sync reads in one batch', () => {
    const kit = read('src/services/healthKit.ts');
    const connect = read('src/services/healthConnect.ts');
    const store = read('src/store.tsx');
    expect(kit).toContain('const opted = await optedIn(accountId).catch(() => false);');
    expect(kit).not.toContain("await AsyncStorage.getItem(healthOptInKey(accountId))");
    expect(kit).toContain('export async function primeHealthSyncReads');
    expect(kit).toContain('await AsyncStorage.multiGet([');
    expect(store).toContain('await primeHealthSyncReads(owner).catch(() => undefined);');
    expect(store.indexOf('primeHealthSyncReads(owner)')).toBeLessThan(store.indexOf('await flushHealthDeletes(owner);'));
    expect(connect).toContain('export function healthConnectOptedIn');
  });

  it('tombstones and pending deletes load once and write only on change', () => {
    const kit = read('src/services/healthKit.ts');
    const connect = read('src/services/healthConnect.ts');
    expect(kit).toContain('const tombstoneCache = new Map<string, WeightTombstone[]>();');
    expect(kit).toContain('if (!current.some(item => item.date === date)) return;');
    expect(kit).toContain('const pendingDeleteCache = new Map<string, string[]>();');
    expect(connect).toContain('const pendingDeleteCache = new Map<string, string[]>();');
    expect(connect).toContain('if (!pending.includes(id)) return;');
    // Damaged pending delete lists are never seeded as empty.
    expect(kit).toContain('Damaged outbox still errors on read.');
    expect(connect).toContain('Damaged outbox still errors on read.');
  });

  it('health summary has a short owner and date cache on both platforms', () => {
    const kit = read('src/services/healthKit.ts');
    const connect = read('src/services/healthConnect.ts');
    for (const source of [kit, connect]) {
      expect(source).toContain('const SUMMARY_CACHE_MS = 30 * 1000;');
      expect(source).toContain('const key = `${scope(accountId)}:${date}`;');
      expect(source).toContain('Date.now() - cached.at < SUMMARY_CACHE_MS');
    }
    // Weight changes drop the cached summary for that date.
    expect(kit).toContain('summaryCache.delete(`${scope(accountId)}:${log.date}`);');
    expect(connect).toContain('summaryCache.delete(`${scope(accountId)}:${log.date}`);');
  });
});

describe('round seventeen diary persist coalescing', () => {
  it('superseded snapshots are never written or stringified', async () => {
    const writes: [string, string][] = [];
    let releaseReady: () => void = () => undefined;
    const ready = new Promise<void>(resolve => { releaseReady = resolve; });
    const queue = new CoalescingPersistQueue(async (key, payload) => { writes.push([key, payload]); });
    let stringified = 0;
    const first = queue.enqueue('diary', () => { stringified += 1; return 'old'; }, ready);
    const second = queue.enqueue('diary', () => { stringified += 1; return 'new'; });
    releaseReady();
    await Promise.all([first, second]);
    expect(writes).toEqual([['diary', 'new']]);
    expect(stringified).toBe(1);
  });

  it('dirty ready writes land before the cache for every coalesced edit', async () => {
    const order: string[] = [];
    const queue = new CoalescingPersistQueue(async (_key, payload) => { order.push(`cache:${payload}`); });
    const dirty = (label: string) => new Promise<void>(resolve => {
      setTimeout(() => { order.push(`dirty:${label}`); resolve(); }, 5);
    });
    await Promise.all([
      queue.enqueue('diary', () => 'old', dirty('first')),
      queue.enqueue('diary', () => 'new', dirty('second')),
    ]);
    expect(order).toEqual(['dirty:first', 'dirty:second', 'cache:new']);
  });

  it('different keys keep order and a running write is not superseded', async () => {
    const writes: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const queue = new CoalescingPersistQueue(async (key, payload) => {
      writes.push(`${key}:${payload}`);
      if (payload === 'first') await new Promise<void>(resolve => { releaseFirst = resolve; });
    });
    const first = queue.enqueue('diary', () => 'first');
    // Let the first write actually start before the later enqueues.
    await new Promise(resolve => setTimeout(resolve, 0));
    const ancestor = queue.enqueue('ancestor', () => 'base');
    const second = queue.enqueue('diary', () => 'second');
    releaseFirst();
    await Promise.all([first, ancestor, second]);
    expect(writes).toEqual(['diary:first', 'ancestor:base', 'diary:second']);
  });

  it('a failed coalesced write rejects every waiter and the queue continues', async () => {
    const writes: string[] = [];
    const queue = new CoalescingPersistQueue(async (key, payload) => {
      writes.push(`${key}:${payload}`);
      if (key === 'diary') throw new Error('disk full');
    });
    const first = queue.enqueue('diary', () => 'old');
    const second = queue.enqueue('diary', () => 'new');
    const other = queue.enqueue('ancestor', () => 'base');
    await expect(first).rejects.toThrow('disk full');
    await expect(second).rejects.toThrow('disk full');
    await expect(other).resolves.toBeUndefined();
    expect(writes).toEqual(['diary:new', 'ancestor:base']);
  });

  it('store keeps dirty, rollback and merge guards with coalescing', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('new CoalescingPersistQueue((key, payload) => AsyncStorage.setItem(key, payload))');
    expect(store).toContain('persist(dataToPersist, owner ? accountKey(owner) : GUEST_KEY, dirtyWrite)');
    expect(store).toContain('if (dataRef.current === next) apply(before);');
    expect(store).toContain('const rolledBack = withoutFailedMeals(dataRef.current, owner, turn);');
    // Merge still rechecks the local revision after persist and only
    // then moves the cloud base and ancestor.
    const merge = store.slice(store.indexOf('const mergeAndAdoptDiary'), store.indexOf('const adoptRemoteDiary'));
    expect(merge.indexOf('await persist(merged, accountKey(input.owner));'))
      .toBeLessThan(merge.indexOf('if (dataRevisionRef.current !== localRevision'));
    expect(merge.indexOf('apply(merged);')).toBeLessThan(merge.indexOf('diaryAncestorRef.current = input.remote;'));
  });
});

describe('round seventeen coach weather and hidden animations', () => {
  it('coach weather uses the cached service, not a raw fetch', () => {
    const coach = read('client/screens/AiChatScreen.tsx');
    expect(coach).toContain("from '../../src/services/weather';");
    expect(coach).toContain('useState<IndoreWeather | null>(() => peekIndoreWeather())');
    expect(coach).toContain('void getIndoreWeather()');
    expect(coach).not.toContain('/weather/indore');
  });

  it('hidden Social loops gate on focus and app active', () => {
    const room = read('client/screens/RoomChatScreen.tsx');
    const wallpaper = read('client/AnimatedChatWallpaper.tsx');
    expect(room).toContain('function useSocialAnimationActive(): boolean {');
    expect(room).toContain('return focused && appActive;');
    expect(room.match(/useSocialAnimationActive\(\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(wallpaper).toContain('const focused = useIsFocused();');
    expect(wallpaper).toContain('paused || !focused || !appActive');
  });

  it('steps card animates once per message session', () => {
    expect(claimStepsCardAnimation('round17-message')).toBe(true);
    expect(claimStepsCardAnimation('round17-message')).toBe(false);
    expect(stepsCardAnimationClaimed('round17-message')).toBe(true);
    expect(claimStepsCardAnimation('')).toBe(false);
    const card = read('client/StepsChatCard.tsx');
    expect(card).toContain('useState(() => !stepsCardAnimationClaimed(messageId))');
    expect(card).toContain('if (!focused || !appActive) {');
    expect(card).toContain('claimStepsCardAnimation(messageId)');
  });

  it('avatar memory caches are bounded on every write path', () => {
    const avatar = read('src/lib/avatarCache.ts');
    expect(avatar).not.toContain('memory.set(');
    expect(avatar).not.toContain('fallbackMemory.set(');
    expect(avatar).toContain('setBounded(fallbackMemory, key, null);');
    expect(avatar).toContain('DIRECTORY_INDEX_ACCOUNT_LIMIT = 4');
  });

  it('theme dead keys are removed once with the marker written last', () => {
    const theme = read('src/theme/ThemeContext.tsx');
    expect(theme).toContain("const DEAD_THEME_KEYS_MIGRATION_KEY = 'reshape.themeDeadKeysRemoved.v1';");
    const migration = theme.slice(theme.indexOf('function removeDeadThemeKeysOnce'), theme.indexOf('export function ThemeProvider'));
    expect(migration.indexOf("AsyncStorage.multiRemove(['reshape.theme_id'])"))
      .toBeLessThan(migration.indexOf('SecureStore.deleteItemAsync'));
    expect(migration.indexOf('SecureStore.deleteItemAsync'))
      .toBeLessThan(migration.indexOf('AsyncStorage.setItem(DEAD_THEME_KEYS_MIGRATION_KEY'));
    expect(migration).toContain("if (done === 'true') return;");
  });

  it('today and progress clocks run only while focused', () => {
    const today = read('client/screens/TodayScreen.tsx');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(today).toContain('useFocusEffect(useCallback(() => {\n    if (!foreground) return undefined;\n    const tick = () => {');
    expect(today).toContain('const timer = setInterval(tick, 30000);');
    expect(progress).toContain('if (!focused) return undefined;\n    const next = createStepsRefreshClock(localDate());');
    expect(progress).toContain('const timer = setInterval(tick, 30000);');
  });
});
