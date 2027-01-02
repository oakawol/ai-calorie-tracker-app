import React from 'react';
import { Text, View } from 'react-native';
import { ingredientTotals, macroCaloriesPlausible, scaleIngredientEstimates } from '../shared/ingredientEstimate';
import type { Food } from '../shared/types';
import { useAppTheme } from '../src/theme/ThemeContext';

export interface IngredientDraftTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function close(actual: number | undefined, expected: number, tolerance: number): boolean {
  return actual !== undefined && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;
}

function IngredientBreakdown({
  food,
  multiplier,
  draft,
  compact = false,
}: {
  food: Food;
  multiplier: number;
  draft: IngredientDraftTotals;
  compact?: boolean;
}) {
  const { colors, isDark } = useAppTheme();
  const ingredients = scaleIngredientEstimates(food.ingredients, multiplier);
  if (!ingredients?.length) return null;

  const totals = ingredientTotals(ingredients);
  const calorieTolerance = Math.max(3, ingredients.length);
  const macroTolerance = Math.max(0.25, ingredients.length * 0.11);
  const fiberMatches = totals.fiber_g !== undefined
    ? close(draft.fiber, totals.fiber_g, macroTolerance)
    : draft.fiber === undefined;
  const sugarMatches = totals.sugar_g !== undefined
    ? close(draft.sugar, totals.sugar_g, macroTolerance)
    : draft.sugar === undefined;
  const checked = close(draft.calories, totals.estimated_calories, calorieTolerance) &&
    close(draft.protein, totals.protein_g, macroTolerance) &&
    close(draft.carbs, totals.carbs_g, macroTolerance) &&
    close(draft.fat, totals.fat_g, macroTolerance) &&
    fiberMatches &&
    sugarMatches &&
    macroCaloriesPlausible(
      totals.estimated_calories,
      totals.protein_g,
      totals.carbs_g,
      totals.fat_g,
      totals.fiber_g,
    );

  // The confirmation sheet already has an editable nutrition total. A
  // disclosed ingredient list should show contributions, not repeat it.
  if (compact) {
    const amount = (value: number | undefined) => value === undefined ? '—' : formatNumber(value) + ' g';
    return <View style={{ gap: 9 }}>
      {ingredients.map((item, index) => <View key={index} style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 5, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>{item.name}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{item.quantity} · {item.source}</Text>
          </View>
          <Text style={{ color: colors.coral, fontSize: 15, fontWeight: '700', flexShrink: 0 }}>{item.estimated_calories} kcal</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 12, lineHeight: 19 }}>Protein {amount(item.protein_g)} · Carbs {amount(item.carbs_g)} · Fat {amount(item.fat_g)}</Text>
        {(item.fiber_g !== undefined || item.sugar_g !== undefined) && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Fiber {amount(item.fiber_g)} · Sugar {amount(item.sugar_g)}</Text>}
      </View>)}
      {!checked && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Ingredient values may differ from the edited total above.</Text>}
    </View>;
  }

  const unknownNames = (key: 'fiber_g' | 'sugar_g') => ingredients
    .filter(item => item[key] === undefined)
    .map(item => item.name.toLowerCase())
    .join(' and ');

  const extraTotal = (
    label: 'Fiber' | 'Sugar',
    key: 'fiber_g' | 'sugar_g',
    known: number,
    total: number | undefined,
    draftValue: number | undefined,
  ) => {
    if (total !== undefined) return `${label} ${formatNumber(draftValue ?? total)}g`;
    if (draftValue !== undefined) return `${label} ${formatNumber(draftValue)}g entered by you`;
    return `${label} ${formatNumber(known)}g + ${unknownNames(key)} unknown`;
  };

  const inputText = food.transcript?.trim() || food.serving;
  const totalBackground = isDark ? '#2A1608' : '#FFF3E8';
  const checkedBackground = isDark ? '#073B22' : '#E7F8EE';
  const editedBackground = isDark ? '#332106' : '#FFF4D6';
  const editedColor = isDark ? colors.yellow : '#8A5A00';

  return (
    <View style={{ gap: 10 }}>
      <Text
        maxFontSizeMultiplier={1.18}
        style={{ color: colors.text, fontSize: 21, lineHeight: 28, fontWeight: '900', includeFontPadding: true }}
      >
        Check ingredients
      </Text>
      <View style={{
        backgroundColor: colors.cardInner,
        borderColor: colors.line,
        borderWidth: 1,
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 12,
      }}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}
        >
          {inputText}
        </Text>
      </View>
      {ingredients.map((item, index) => (
        <View
          key={`${item.name}-${item.quantity}-${index}`}
          accessibilityLabel={`${item.name}, ${item.quantity}, ${item.estimated_calories} kilocalories. Protein ${formatNumber(item.protein_g)} grams. Carbs ${formatNumber(item.carbs_g)} grams. Fat ${formatNumber(item.fat_g)} grams. Fiber ${item.fiber_g === undefined ? 'unknown' : `${formatNumber(item.fiber_g)} grams`}. Sugar ${item.sugar_g === undefined ? 'unknown' : `${formatNumber(item.sugar_g)} grams`}. Source ${item.source}.`}
          style={{
            backgroundColor: colors.cardInner,
            borderColor: colors.line,
            borderWidth: 1,
            borderRadius: 18,
            paddingHorizontal: 14,
            paddingVertical: 12,
            gap: 4,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <Text
              maxFontSizeMultiplier={1.18}
              style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}
            >
              {item.name} · {item.quantity}
            </Text>
            <Text
              numberOfLines={1}
              style={{ flexShrink: 0, color: colors.coral, fontSize: 16, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}
            >
              {item.estimated_calories} kcal
            </Text>
          </View>
          <Text
            maxFontSizeMultiplier={1.2}
            style={{ color: colors.muted, fontSize: 12, lineHeight: 17, fontWeight: '600', includeFontPadding: true }}
          >
            {item.source}
          </Text>
          <Text
            maxFontSizeMultiplier={1.15}
            style={{ color: colors.green, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}
          >
            P {formatNumber(item.protein_g)}   C {formatNumber(item.carbs_g)}   F {formatNumber(item.fat_g)}
          </Text>
          <Text
            maxFontSizeMultiplier={1.15}
            style={{ color: colors.pink, fontSize: 12.5, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}
          >
            Fiber {item.fiber_g === undefined ? 'unknown' : `${formatNumber(item.fiber_g)}g`}   Sugar {item.sugar_g === undefined ? 'unknown' : `${formatNumber(item.sugar_g)}g`}
          </Text>
        </View>
      ))}

      <View style={{
        backgroundColor: totalBackground,
        borderColor: colors.coral,
        borderWidth: 1.5,
        borderRadius: 18,
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 5,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <Text
            maxFontSizeMultiplier={1.18}
            style={{ flex: 1, minWidth: 0, color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}
          >
            {checked ? 'Correct total · estimate' : 'Edited total · estimate'}
          </Text>
          <Text
            numberOfLines={1}
            style={{ flexShrink: 0, color: colors.coral, fontSize: 21, lineHeight: 27, fontWeight: '900', includeFontPadding: true }}
          >
            {Math.round(draft.calories)} kcal
          </Text>
        </View>
        <Text
          maxFontSizeMultiplier={1.15}
          style={{ color: colors.text, fontSize: 13.5, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}
        >
          Protein {formatNumber(draft.protein)}g   Carbs {formatNumber(draft.carbs)}g   Fat {formatNumber(draft.fat)}g
        </Text>
        <Text
          maxFontSizeMultiplier={1.15}
          style={{ color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700', includeFontPadding: true }}
        >
          {extraTotal('Fiber', 'fiber_g', totals.known_fiber_g, totals.fiber_g, draft.fiber)}   {extraTotal('Sugar', 'sugar_g', totals.known_sugar_g, totals.sugar_g, draft.sugar)}
        </Text>
      </View>

      <View style={{
        backgroundColor: checked ? checkedBackground : editedBackground,
        borderColor: checked ? colors.green : editedColor,
        borderWidth: 1,
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 11,
        alignItems: 'center',
      }}>
        <Text
          maxFontSizeMultiplier={1.15}
          style={{
            color: checked ? colors.green : editedColor,
            fontSize: 13,
            lineHeight: 19,
            fontWeight: '900',
            textAlign: 'center',
            includeFontPadding: true,
          }}
        >
          {checked ? '✓ Totals and macro math checked' : 'Total edited. Ingredient cards show the original estimate.'}
        </Text>
      </View>
    </View>
  );
}

export default React.memo(IngredientBreakdown);
