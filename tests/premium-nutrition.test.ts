import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const panel = screen.slice(screen.indexOf('const FoodSearchPanel'), screen.indexOf('export default function LogScreen'));
const row = screen.slice(screen.indexOf('const MemoFoodSearchRow'), screen.indexOf('type FoodSearchPanelProps'));

describe('nutrition premium polish and search responsiveness', () => {
  it('keeps the nutrition surfaces visible immediately, without perpetual or staggered animations', () => {
    expect(screen).not.toContain('Animated.loop(');
    expect(screen).not.toContain('StaggeredGlassBlock');
    expect(screen).not.toContain('NutritionBreathingAura');
    expect(screen).not.toContain('AppState.addEventListener');
    // Meaningful save/progress feedback is preserved.
    expect(screen).toContain('kind="mealCheck"');
    expect(screen).toContain("accessibilityValueText={value + ', ' + target}");
  });

  it('uses quiet opaque surfaces and inverse controls without losing semantic nutrient colors', () => {
    expect(screen).toContain('const nutritionSurface = C.card;');
    expect(screen).toContain('const nutritionBorder = C.line;');
    expect(screen).not.toContain('<LinearGradient');
    expect(screen).not.toContain('<AmbientGlowBackdrop');
    expect(screen).not.toContain('<GuardedBlurView');
    expect(screen).toContain('backgroundColor: mode === id ? C.text : C.cardInner');
    expect(screen).toContain('borderBottomColor: selected ? C.text : nutritionBorder');
    expect(screen).toContain("badge === 'unknown' ? C.coral : C.green");
    expect(screen).toContain('selectedGoals.protein ? total.protein / selectedGoals.protein : 0, C.peach)');
    expect(screen).toContain('selectedGoals.carbs ? total.carbs / selectedGoals.carbs : 0, C.blue)');
    expect(screen).toContain('selectedGoals.fat ? total.fat / selectedGoals.fat : 0, C.yellow)');
  });

  it('groups nutrient data and meal entries with thin dividers instead of repeated nested cards', () => {
    const summary = screen.slice(screen.indexOf('const nutrientCard ='), screen.indexOf('const fastingData ='));
    expect(summary).not.toContain('backgroundColor: nutritionSurface');
    expect(summary).toContain("flexBasis: '47%'");
    expect(summary).toContain('borderTopWidth: StyleSheet.hairlineWidth');
    expect(screen).toContain('const nutritionSummaryCards = mode === null ? <View style={{ backgroundColor: nutritionSurface');
    const meals = screen.slice(screen.indexOf('const nutritionMealCards'), screen.indexOf('const nutritionView'));
    expect(meals).not.toContain('<Card');
    expect(meals).toContain('borderBottomWidth: StyleSheet.hairlineWidth');
    expect(meals).toContain('borderTopWidth: StyleSheet.hairlineWidth');
    expect(meals).toContain("accessibilityLabel={'Add ' + m.label}");
    expect(meals).toContain("onPress={() => openPreview(entry, entry)}");
    expect(meals).toContain("accessibilityLabel={'Delete ' + entry.name}");
  });

  it('keeps clear and save controls accessible and lets memoized rows update on theme changes', () => {
    expect(panel).toContain('accessibilityLabel="Clear food search"');
    expect(panel).toContain("onPress={() => changeQuery('')}");
    expect(panel).toContain('width: 44, height: 44');
    expect(row).toContain('useAppTheme();');
    expect(row).toContain('minWidth: 44, minHeight: 44');
    expect(panel).toContain('value={query} onChangeText={changeQuery} onFocus={onSearchFocus}');
  });

  it('renders only results for the current normalized query and does not rerank local foods when packaged results arrive', () => {
    expect(panel).toContain('normalizeFoodName(query) === normalizeFoodName(debouncedQuery) ? results');
    expect(panel).toContain('setTimeout(() => setDebouncedQuery(query), 120)');
    const rank = panel.slice(panel.indexOf('const searchData = useMemo'), panel.indexOf('const packagedResults = useMemo'));
    expect(rank).toContain('searchIndianFoods(debouncedQuery, indianFoods, recentFoods, 20)');
    expect(rank).not.toContain('savedNames, packaged');
    expect(panel).toContain('if (!panelMountedRef.current) return;');
    expect(panel).toContain('if (queryRef.current.trim() === searched) setPackaged(found);');
  });

  it('allows controlled retry after catalogue load failure and observes shared successful loads', () => {
    expect(screen).toContain('const catalogueReady = useFoodCatalogueReady();');
    expect(screen).toContain('const indianFoods = getLoadedBundledFoods();');
    expect(screen).not.toContain('setIndianFoods');
    expect(panel).toContain('Retry offline catalogue');
    expect(panel).toContain('}, [indianFoods, catalogueRetry]);');
    expect(panel).toContain('if (active) setCatalogueError(true)');
    expect(panel).toContain('return () => { active = false; };');
    expect(panel).not.toContain('setInterval(');
  });

  it('avoids repeating meal totals and fasting ticks when adding food', () => {
    expect(screen).toContain('const caloriesByMeal = useMemo(');
    expect(screen).toContain('const entriesWaterFloor = useMemo(');
    expect(screen).toContain('if (!focused || !logForeground || mode !== null || !n.appSettings.fastingTracker');
    expect(screen).toContain('[focused, logForeground, mode, n.appSettings.fastingTracker, n.selectedDate, today]');
    expect(screen).toContain('caloriesByMeal.get(m.id)');
    expect(screen).toContain('setFastTick(tick => tick + 1);');
    expect(screen).toContain('return () => clearInterval(timer);');
  });
});
