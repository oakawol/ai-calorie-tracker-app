import { useStableAnimatedValue } from '../useStableAnimatedValue';
import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import BicepsFlexed from 'lucide-react-native/icons/biceps-flexed';
import Boxes from 'lucide-react-native/icons/boxes';
import Droplet from 'lucide-react-native/icons/droplet';
import Leaf from 'lucide-react-native/icons/leaf';
import Soup from 'lucide-react-native/icons/soup';
import Svg, { Circle, Path } from 'react-native-svg';
import Camera from 'lucide-react-native/icons/camera';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import Heart from 'lucide-react-native/icons/heart';
import Images from 'lucide-react-native/icons/images';
import Minus from 'lucide-react-native/icons/minus';
import Plus from 'lucide-react-native/icons/plus';
import ScanBarcode from 'lucide-react-native/icons/scan-barcode';
import Search from 'lucide-react-native/icons/search';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Timer from 'lucide-react-native/icons/timer';
import Trash2 from 'lucide-react-native/icons/trash-2';
import UtensilsCrossed from 'lucide-react-native/icons/utensils-crossed';
import X from 'lucide-react-native/icons/x';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FoodCamera from '../FoodCamera';
import { FoodLibrary } from '../FoodLibrary';
import Deferred from '../Deferred';
import { useMotionAppState } from '../motionEnvironment';
import { waterIsFloor, waterTotalMl } from '../HydrationCard';
import { validWaterMl } from '../../shared/water';
import MicronutrientsCard, { microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import PrivateMealPhoto from '../PrivateMealPhoto';
import FastImage from '../FastImage';
import IngredientBreakdown from '../IngredientBreakdown';
import VoiceMealCard from '../VoiceMealCard';
import PhaseOneAnimation from '../PhaseOneAnimation';
import { useAiProcessing } from '../AiProcessing';
import { scanPhotoJobId, aiJobKey } from '../../shared/aiProcessing';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { chatKeyboardBehavior } from '../../shared/chatKeyboard';
import { combineFoods, createSavedFoodLookup, foodHistoryKey, savedFoodNeedsUpdate } from '../../shared/foodHistory';
import { scaleIngredientEstimates } from '../../shared/ingredientEstimate';
import { foodFromScannerEstimate } from '../../shared/scannerFood';
import { preferLocalFoodSprite } from '../../shared/foodSpritePolicy';
import { quantityBase, quantityForMultiplier, quantityMultiplier, type QuantityUnit } from '../../shared/quantityUnits';
import { changedExtraExceedsParent, estimateCapsForGrams, fiberExceedsCarbs, mealForNow, physicalNutritionError, resolveFiberGoalG, resolveWaterGoalMl, saturatedFatAfterFatEdit, scaleMacros, sumMacros } from '../../shared/nutrition';
import type { Food, FoodHistoryEntry, FoodLog, IndianFood, Macros, MealType, SavedFood, ScanSourceBadge, ScannerEstimate } from '../../shared/types';
import { identifyMealPhoto, pollMealPhotoRefinement, scanBarcodeLabelPhoto, scanMealPhoto, scanPacketPhotos } from '../../src/services/aiMealScanner';
import { loggedMealUnchanged, refinedMultiplier, refinementDraftEdited, refinementNutritionEdited, scaledRefinedFood, waitForScannerRefinementTick } from '../../shared/scannerRefinement';
import { getLoadedBundledFoods, loadIndianFoods, searchIndianFoods } from '../../src/services/indianFoods';
import { BarcodeNotFoundError, cacheBarcodeFood, getFoodByBarcode, normalizeBarcodeForLookup, searchFoods } from '../../src/services/openFoodFacts';
import { estimateVoiceMeal } from '../../src/services/voiceMealLogger';
import { oracleGenerateFoodSprite } from '../../src/lib/oracleAuth';
import { useNutritionPick } from '../../src/store';
import { applyCookingStyle, cookingStyleFatDeltaG, cookingStyleForTypedMacro, cookingStyleServingGrams, saturatedFatForCookingStyle, COOKING_STYLE_OPTIONS, type CookingStyle } from '../../src/utils/cookingModifiers';
import { normalizeFoodName } from '../../src/utils/foodSearch';
import { hapticButtonPress, hapticGoalCelebration, hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { Button, C, Card, Field, Page, Progress, s } from '../ui';
import { usePullRefresh } from '../usePullRefresh';
import { formatWaterMl } from '../../shared/appSettingsLogic';
import { formatMacroGrams } from '../../shared/macroFormat';
import { formatMicroValue } from '../../shared/microSummary';
import { fastingGapForDate, fastingHoursToday, fastingWindowLogs } from '../../shared/fasting';
import { FeedbackBanner, FeedbackPressable, type FeedbackKind } from '../Motion';
import { isTabletLandscape, TABLET_COLUMN_GAP } from '../../shared/tabletLayout';
import type { MealAddStatus } from '../../shared/instantMealAdd';
import { createTapGuard } from '../../shared/tapGuard';
import { isExternalAddParams, isWidgetAddUrl } from '../../shared/addEntryDate';


const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];
const mealLabel = (meal: MealType) => MEALS.find(m => m.id === meal)?.label ?? meal;
// Fixed English short names for the date strip. Building an Intl
// formatter for every one of the 14 cells on every render was waste;
// these match the en-US short weekday and month names exactly.
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
// Content surfaces stay still; animation is reserved for a meaningful
// change (progress, a press or a confirmed save), not a permanent glow.
function MealEmptyVisual() {
  useAppTheme();
  return (
    <View style={{
      width: 44,
      height: 44,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.cardInner,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: C.line,
    }}>
      <UtensilsCrossed color={C.text} size={21} strokeWidth={2} />
    </View>
  );
}

function MealAddStatusPill({ status, onDismiss }: { status: MealAddStatus | null; onDismiss: () => void }) {
  if (!status) return null;
  const color = status.state === 'saved' ? C.green : status.state === 'offline' ? C.coral : status.state === 'failed' ? C.danger : C.blue;
  return <View style={{ gap: 8 }}>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={status.message + '. Dismiss'} accessibilityLiveRegion="polite" onPress={onDismiss}
      style={{ alignSelf: 'center', maxWidth: '100%', minHeight: 42, borderRadius: 999, borderWidth: 1, borderColor: color, backgroundColor: C.cardInner, paddingHorizontal: 14, paddingVertical: 5, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' }}>
      {status.state === 'saved' && <PhaseOneAnimation kind="mealCheck" size={30} active loop={false} fallback={<Check color={color} size={17} strokeWidth={3} />} />}
      <Text numberOfLines={1} style={{ color, fontSize: 13, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{status.message}</Text>
    </FeedbackPressable>
    {status.state === 'failed' && <View accessibilityRole="alert" style={{ alignSelf: 'center', width: '100%', maxWidth: 420, borderRadius: 18, backgroundColor: C.text, paddingHorizontal: 18, paddingVertical: 13, alignItems: 'center', gap: 2 }}>
      <Text style={{ color: C.bg, fontSize: 15, lineHeight: 20, fontWeight: '900', textAlign: 'center' }}>Could not save</Text>
      <Text style={{ color: C.bg, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' }}>Food removed. Totals restored.</Text>
    </View>}
  </View>;
}

function autoMeal(): MealType { return mealForNow(); }

function parseDecimalInput(text: string): number {
  const trimmed = text.trim();
  if (!trimmed || trimmed === '.' || trimmed === ',') return Number.NaN;
  if (/^\d{1,3},\d{3}$/.test(trimmed)) return Number.NaN;
  if (!/^\d*(?:[.,]\d*)?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed.replace(',', '.'));
}

function baseGrams(serving: string): number | null {
  const match = serving.match(/(\d+(?:\.\d+)?)\s*g\b/i);
  const value = match ? Number(match[1]) : null;
  return value !== null && Number.isFinite(value) && value >= 1 && value <= 5000 ? value : null;
}

function foodBaseGrams(food: Food): number | null {
  const value = food.servingGrams;
  return value !== undefined && Number.isFinite(value) && value >= 1 && value <= 5000 ? value : baseGrams(food.serving);
}

function isPackagedFood(food: Food | null): boolean {
  return Boolean(food?.barcode || food?.category === 'Packaged food');
}

function canonicalMissingNutrients(keys: readonly string[] | undefined): Set<string> {
  return new Set((keys ?? []).map(key => key === 'sodiumMg' || key === 'sodium_mg' ? 'sodium'
    : key === 'saturatedFat' || key === 'saturated_fat' || key === 'saturated_fat_g' ? 'saturated fat'
      : key === 'transFat' || key === 'trans_fat' || key === 'trans_fat_g' ? 'trans fat'
        : key === 'addedSugar' || key === 'added_sugar' || key === 'added_sugar_g' ? 'added sugar'
          : key === 'fiber_g' ? 'fiber' : key === 'sugar_g' ? 'sugar' : key));
}

function missingNutrientsAfterEdit(food: Food, fiber: number | undefined, sugar: number | undefined, saturatedFat: number | undefined = food.saturatedFat, sodiumMg: number | undefined = food.sodiumMg, transFat: number | undefined = food.transFat, addedSugar: number | undefined = food.addedSugar): string[] | undefined {
  const missing = canonicalMissingNutrients(food.missingNutrients);
  const packaged = isPackagedFood(food);
  if (fiber === undefined && (packaged || food.fiber !== undefined || missing.has('fiber'))) missing.add('fiber');
  if (fiber !== undefined) missing.delete('fiber');
  if (sugar === undefined && (packaged || food.sugar !== undefined || missing.has('sugar'))) missing.add('sugar');
  if (sugar !== undefined) missing.delete('sugar');
  if (sodiumMg === undefined && (packaged || food.sodiumMg !== undefined || missing.has('sodium'))) missing.add('sodium');
  if (sodiumMg !== undefined) missing.delete('sodium');
  if (saturatedFat === undefined && (packaged || food.saturatedFat !== undefined || food.micronutrients?.saturated_fat_g !== undefined || missing.has('saturated fat'))) missing.add('saturated fat');
  if (saturatedFat !== undefined) missing.delete('saturated fat');
  if (transFat === undefined && (packaged || food.transFat !== undefined || food.micronutrients?.trans_fat_g !== undefined || missing.has('trans fat'))) missing.add('trans fat');
  if (transFat !== undefined) missing.delete('trans fat');
  if (addedSugar === undefined && (packaged || food.addedSugar !== undefined || food.micronutrients?.added_sugar_g !== undefined || missing.has('added sugar'))) missing.add('added sugar');
  if (addedSugar !== undefined) missing.delete('added sugar');
  return missing.size ? [...missing] : undefined;
}

function per100WithoutMissing(
  per100: Food['nutritionPer100g'],
  missing: readonly string[] | undefined,
): Food['nutritionPer100g'] {
  if (!per100) return undefined;
  const unknown = canonicalMissingNutrients(missing);
  if (!unknown.size) return per100;
  // Missing wins over a stale stored value. An unknown nutrient
  // must not reappear in the per 100 g line or the saved food.
  const next = { ...per100 };
  if (unknown.has('fiber')) delete next.fiber;
  if (unknown.has('sugar')) delete next.sugar;
  if (unknown.has('sodium')) delete next.sodiumMg;
  if (unknown.has('saturated fat')) delete next.saturatedFat;
  if (unknown.has('trans fat')) delete next.transFat;
  if (unknown.has('added sugar')) delete next.addedSugar;
  return next;
}

function recalculatedPer100g(
  macros: Macros,
  extras: { fiber?: number; sugar?: number; sodiumMg?: number; saturatedFat?: number; transFat?: number; addedSugar?: number },
  grams: number | null | undefined,
): Food['nutritionPer100g'] {
  if (!grams || !Number.isFinite(grams) || grams <= 0) return undefined;
  const factor = 100 / grams;
  const round1 = (value: number) => Math.round(value * factor * 10) / 10;
  return {
    calories: Math.round(macros.calories * factor),
    protein: round1(macros.protein),
    carbs: round1(macros.carbs),
    fat: round1(macros.fat),
    ...(extras.fiber !== undefined ? { fiber: round1(extras.fiber) } : {}),
    ...(extras.sugar !== undefined ? { sugar: round1(extras.sugar) } : {}),
    ...(extras.sodiumMg !== undefined ? { sodiumMg: Math.round(extras.sodiumMg * factor) } : {}),
    ...(extras.saturatedFat !== undefined ? { saturatedFat: round1(extras.saturatedFat) } : {}),
    ...(extras.transFat !== undefined ? { transFat: round1(extras.transFat) } : {}),
    ...(extras.addedSugar !== undefined ? { addedSugar: round1(extras.addedSugar) } : {}),
  };
}

function StampChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <FeedbackPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => { void hapticTabSelect(); onPress(); }}
    style={{ maxWidth: '100%', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: selected ? C.text : C.cardInner, borderColor: selected ? C.text : C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
    {selected && <View style={{ width: 17, height: 17, borderRadius: 5, backgroundColor: C.bg, borderColor: C.bg, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Check color={C.text} size={11} strokeWidth={3.6} />
    </View>}
    <Text style={{ flexShrink: 1, color: selected ? C.bg : C.text, fontSize: 12, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>{label}</Text>
  </FeedbackPressable>;
}

const FastingTrackerCard = React.memo(function FastingTrackerCard({
  active,
  dayCutoffHour,
  fastTarget,
  logs,
  selectedDate,
  today,
  onSetTarget,
}: {
  active: boolean;
  dayCutoffHour: number | undefined;
  fastTarget: number;
  logs: FoodLog[];
  selectedDate: string;
  today: string;
  onSetTarget: (target: number) => void;
}) {
  useAppTheme();
  const [fastTick, setFastTick] = useState(0);
  useEffect(() => {
    if (!active || selectedDate !== today) return undefined;
    // Refresh immediately on resume instead of waiting another minute.
    setFastTick(tick => tick + 1);
    const timer = setInterval(() => setFastTick(tick => tick + 1), 60000);
    return () => clearInterval(timer);
  }, [active, selectedDate, today]);
  const fastingLogs = useMemo(() => fastingWindowLogs(logs, selectedDate), [logs, selectedDate]);
  const { hours, note } = useMemo(() => {
    void fastTick;
    let nextHours: number | null = null;
    let nextNote = 'Log a meal to start the fasting clock from logged times. Backfilled meals do not move the clock.';
    if (selectedDate === today) {
      const result = fastingHoursToday(fastingLogs, today, Date.now(), dayCutoffHour);
      nextHours = result.hours;
      if (result.lastMealName) {
        nextNote = 'Since last logged meal: ' + result.lastMealName + '. Based on logged times. Backfilled meals do not move the clock.';
      }
    } else {
      nextHours = fastingGapForDate(fastingLogs, selectedDate, dayCutoffHour);
      if (nextHours !== null) {
        nextNote = 'Gap between the previous day last logged meal and this day first logged meal. Backfilled meals do not move the clock.';
      }
    }
    return { hours: nextHours, note: nextNote };
  }, [dayCutoffHour, fastTick, fastingLogs, selectedDate, today]);
  return <Card style={{ backgroundColor: C.card, borderColor: C.line }}>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Fasting tracker</Text>
        <Text style={s.sub}>{note}</Text>
      </View>
      <Timer color={C.yellow} size={22} />
    </View>
    <Text style={{ color: C.yellow, fontSize: 32, fontWeight: '900' }}>
      {hours === null ? 'Unknown' : hours.toFixed(1)}
      <Text style={{ color: C.muted, fontSize: 14, fontWeight: '700' }}> / {fastTarget} hours</Text>
    </Text>
    <Progress value={hours === null ? 0 : hours / fastTarget} color={C.yellow} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {[12, 14, 16].map(target => <StampChip key={target} label={target + ' hour goal'} selected={fastTarget === target} onPress={() => onSetTarget(target)} />)}
    </View>
  </Card>;
});

function QuantitySlider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const [width, setWidth] = useState(0);
  const fraction = Math.max(0, Math.min(1, max > min ? (value - min) / (max - min) : 0));
  const animatedFraction = useStableAnimatedValue(fraction);
  const stateRef = useRef({ value, min, max, step, onChange, width });
  stateRef.current = { value, min, max, step, onChange, width };
  const draggingRef = useRef(false);
  const pendingRef = useRef<number | null>(null);
  const lastCommitRef = useRef(0);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!draggingRef.current) animatedFraction.setValue(fraction);
  }, [animatedFraction, fraction]);
  useEffect(() => () => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
  }, []);

  const commit = (next: number, force = false) => {
    const st = stateRef.current;
    pendingRef.current = next;
    const now = Date.now();
    if (!force && now - lastCommitRef.current < 90) {
      if (!commitTimerRef.current) {
        commitTimerRef.current = setTimeout(() => {
          commitTimerRef.current = null;
          if (pendingRef.current !== null) commit(pendingRef.current, true);
        }, 90);
      }
      return;
    }
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    lastCommitRef.current = now;
    if (next !== st.value) {
      void hapticRingTick();
      st.onChange(next);
    }
  };

  const setFromX = (x: number) => {
    const st = stateRef.current;
    if (!st.width) return;
    const ratio = Math.max(0, Math.min(1, x / st.width));
    animatedFraction.setValue(ratio);
    const raw = st.min + ratio * (st.max - st.min);
    const stepped = Math.round(raw / st.step) * st.step;
    const next = Math.round(Math.max(st.min, Math.min(st.max, stepped)) * 100) / 100;
    commit(next);
  };
  const finish = () => {
    draggingRef.current = false;
    if (pendingRef.current !== null) commit(pendingRef.current, true);
  };
  const grantXRef = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => { draggingRef.current = true; grantXRef.current = event.nativeEvent.locationX; setFromX(event.nativeEvent.locationX); },
    onPanResponderMove: (_event, gesture) => setFromX(grantXRef.current + gesture.dx),
    onPanResponderRelease: finish,
    onPanResponderTerminate: finish,
  }), []);
  return <View {...pan.panHandlers} accessibilityRole="adjustable" accessibilityLabel="Quantity slider"
    accessibilityValue={{ min, max, now: value }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={event => {
      const st = stateRef.current;
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      const next = Math.round(Math.max(st.min, Math.min(st.max, st.value + direction * st.step)) * 100) / 100;
      animatedFraction.setValue(st.max > st.min ? (next - st.min) / (st.max - st.min) : 0);
      commit(next, true);
    }}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}
    style={{ height: 48, justifyContent: 'center' }}>
    <View pointerEvents="none" style={{ height: 10, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: 10, backgroundColor: C.text, transformOrigin: 'left center', transform: [{ scaleX: animatedFraction }] }} />
    </View>
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, width: 32, height: 32, borderRadius: 11, backgroundColor: C.text, borderColor: C.line, borderWidth: 1, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: animatedFraction.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, width - 32)], extrapolate: 'clamp' }) }] }}>
      <Check color={C.bg} size={15} strokeWidth={3.4} />
    </Animated.View>
  </View>;
}

type PacketPhotoState = { base64: string; dataUri: string };
type PacketPhotoTarget = 'front' | 'back';

function PacketPhotoCard({ photo, number, label, onAdd, onReplace, onRemove }: {
  photo?: PacketPhotoState;
  number: 1 | 2;
  label: string;
  onAdd: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const scale = useStableAnimatedValue(1);
  const translateX = useStableAnimatedValue(0);
  const translateY = useStableAnimatedValue(0);
  const scaleValue = useRef(1);
  const translateValue = useRef({ x: 0, y: 0 });
  const pinchDistance = useRef<number | null>(null);
  const pinchScale = useRef(1);
  const panStart = useRef({ x: 0, y: 0 });
  const lastTap = useRef(0);
  const reset = () => {
    scaleValue.current = 1;
    translateValue.current = { x: 0, y: 0 };
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(translateX, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
    ]).start();
  };
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: event => event.nativeEvent.touches.length === 2 || scaleValue.current > 1.01,
    onPanResponderGrant: (event: GestureResponderEvent) => {
      const [first, second] = event.nativeEvent.touches;
      panStart.current = { ...translateValue.current };
      if (first && second) {
        pinchDistance.current = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
        pinchScale.current = scaleValue.current;
      } else {
        pinchDistance.current = null;
      }
    },
    onPanResponderMove: (event: GestureResponderEvent, gesture) => {
      const [first, second] = event.nativeEvent.touches;
      if (first && second) {
        const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
        if (!pinchDistance.current) {
          pinchDistance.current = distance;
          pinchScale.current = scaleValue.current;
          return;
        }
        const next = Math.max(1, Math.min(3, pinchScale.current * (distance / pinchDistance.current)));
        scaleValue.current = next;
        scale.setValue(next);
        if (next <= 1.01) {
          translateValue.current = { x: 0, y: 0 };
          translateX.setValue(0);
          translateY.setValue(0);
        }
        return;
      }
      if (scaleValue.current > 1.01) {
        const limit = 110 * (scaleValue.current - 1);
        const next = {
          x: Math.max(-limit, Math.min(limit, panStart.current.x + gesture.dx)),
          y: Math.max(-limit, Math.min(limit, panStart.current.y + gesture.dy)),
        };
        translateValue.current = next;
        translateX.setValue(next.x);
        translateY.setValue(next.y);
      }
    },
    onPanResponderRelease: (_event, gesture) => {
      const wasPinching = pinchDistance.current !== null;
      pinchDistance.current = null;
      if (wasPinching) {
        if (scaleValue.current <= 1.01) reset();
        return;
      }
      if (Math.abs(gesture.dx) > 8 || Math.abs(gesture.dy) > 8) return;
      const now = Date.now();
      if (now - lastTap.current < 320) {
        lastTap.current = 0;
        void hapticTabSelect();
        reset();
      } else {
        lastTap.current = now;
      }
    },
    onPanResponderTerminate: () => { pinchDistance.current = null; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  return <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
    <View style={{ position: 'relative', paddingTop: 8, paddingLeft: 8 }}>
      {photo ? <View
        accessibilityLabel={`${label} photo. Whole photo fit. Pinch to inspect. Double tap to reset.`}
        style={{ aspectRatio: 0.78, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, overflow: 'hidden' }}
        {...responder.panHandlers}>
        <Animated.View style={{ width: '100%', height: '100%', transform: [{ translateX }, { translateY }, { scale }] }}>
          <FastImage uri={photo.dataUri} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
        </Animated.View>
      </View> : <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Add ${label.toLowerCase()} photo`} onPress={onAdd}
        style={{ aspectRatio: 0.78, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 }}>
        <Plus color={C.text} size={30} />
        <Text style={{ color: C.text, fontSize: 13, lineHeight: 18, fontWeight: '900', textAlign: 'center' }}>{number === 1 ? 'Add front photo' : 'Add back label'}</Text>
        <Text style={{ color: C.muted, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' }}>Camera or gallery</Text>
      </FeedbackPressable>}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width: 28, height: 28, borderRadius: 999, backgroundColor: C.text, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
        <Text style={{ color: C.bg, fontSize: 13, fontWeight: '700' }}>{number}</Text>
      </View>
    </View>
    <View style={{ minHeight: 38, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
      <Text numberOfLines={1} style={{ color: C.text, fontSize: 12.5, fontWeight: '900' }}>{label}</Text>
    </View>
    {!!photo && <View style={{ flexDirection: 'row', gap: 7 }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Replace ${label.toLowerCase()} photo`} onPress={onReplace}
        style={{ flex: 1, minHeight: 38, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
        <Text style={{ color: C.text, fontSize: 12, fontWeight: '800' }}>Replace</Text>
      </FeedbackPressable>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Remove ${label.toLowerCase()} photo`} onPress={onRemove}
        style={{ flex: 1, minHeight: 38, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
        <Text style={{ color: C.text, fontSize: 12, fontWeight: '800' }}>Remove</Text>
      </FeedbackPressable>
    </View>}
  </View>;
}

type AddMode = 'Photo' | 'Voice' | 'Search' | 'Barcode' | 'QuickAdd';
type Unit = QuantityUnit;
type PendingScannerRefinement = {
  controller: AbortController;
  owner: string;
  original: Food;
  target: { date: string; meal: MealType };
  photo: { base64: string; dataUri: string };
  adding?: { snapshot: Food; multiplier: number; edited: boolean; promise: Promise<FoodLog> };
};


/**
 * Memoised food search row. Typing in the search box rerenders the panel
 * only. Rows already on screen stay untouched while their food is unchanged.
 */
const MemoFoodSearchRow = React.memo(function MemoFoodSearchRow({ item, note, liked, onPreview, onToggleLike }: {
  item: Food;
  note?: string;
  liked: boolean;
  onPreview: (item: Food) => void;
  onToggleLike: (item: Food) => void;
}) {
  useAppTheme(); // Memoized rows must also refresh their own text on a palette change.
  return (
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Preview ' + item.name} onPress={() => onPreview(item)} onLongPress={() => onToggleLike(item)}>
      <Card style={{ paddingHorizontal: 12, paddingVertical: 12, gap: 6, borderRadius: 18 }}>
        <View style={[s.row, { alignItems: 'center', gap: 10 }]}>
          <PrivateMealPhoto food={item} size={44} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text style={[s.label, { lineHeight: 20, fontWeight: '700' }]}>{item.name}</Text>
            {!!item.brand && <Text style={[s.sub, { fontSize: 12 }]}>{item.brand}{item.quantity ? ' · Pack ' + item.quantity : ''}</Text>}
            <Text style={s.sub}>{item.serving} · {Math.round(item.macros.calories)} kcal{note ? ' · ' + note : ''}</Text>
            {!!item.nutritionPer100g && <Text style={[s.sub, { fontSize: 11 }]}>Per 100 g: {item.nutritionPer100g.calories} kcal · P {item.nutritionPer100g.protein}g · C {item.nutritionPer100g.carbs}g · F {item.nutritionPer100g.fat}g{item.nutritionPer100g.fiber !== undefined ? ' · Fiber ' + item.nutritionPer100g.fiber + 'g' : ''}</Text>}
            <Text style={{ fontSize: 11, color: C.muted }}>
              <Text style={{ color: C.green, fontWeight: '800' }}>P {formatMacroGrams(item.macros.protein)}</Text>{'   '}
              <Text style={{ color: C.blue, fontWeight: '800' }}>C {formatMacroGrams(item.macros.carbs)}</Text>{'   '}
              <Text style={{ color: C.yellow, fontWeight: '800' }}>F {formatMacroGrams(item.macros.fat)}</Text>
            </Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${item.name}` : `Like and save ${item.name}`}
            onPress={() => onToggleLike(item)} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Heart size={22} color={liked ? '#FF4D6D' : C.muted} fill={liked ? '#FF4D6D' : 'transparent'} />
          </FeedbackPressable>
          <ChevronRight size={17} color={C.muted} />
        </View>
      </Card>
    </FeedbackPressable>
  );
});

type FoodSearchPanelProps = {
  indianFoods: readonly IndianFood[];
  // Aggregated food history feeds both the recent list and the search
  // personal boost index. The raw logs no longer enter this panel, so
  // a diary edit that does not change history cannot rerender search.
  recentFoods: FoodHistoryEntry[];
  savedFoods: SavedFood[];
  busy: boolean;
  renderFoodRow: (item: Food, note?: string) => React.ReactNode;
  onAddSaved: (routine: SavedFood) => void;
  savedAddingIds: ReadonlySet<string>;
  onManual: () => void;
  onPackagedSearch: (text: string, onFound: (found: Food[]) => void, isCurrent: () => boolean) => void;
  onAiLog: (text: string) => void;
  emptyContent: React.ReactNode;
  onSearchLayout: (y: number) => void;
  onSearchFocus: () => void;
};

/**
 * Owns the search text so a keystroke rerenders only this panel.
 * The AI log label follows every keystroke instantly, while the expensive
 * catalogue search runs on a short debounce and its list stays memoized.
 */
const FoodSearchPanel = React.memo(function FoodSearchPanel({
  indianFoods, recentFoods, savedFoods, busy,
  renderFoodRow, onAddSaved, savedAddingIds, onManual, onPackagedSearch, onAiLog, emptyContent, onSearchLayout, onSearchFocus,
}: FoodSearchPanelProps) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [packaged, setPackaged] = useState<Food[]>([]);
  const [showAllResults, setShowAllResults] = useState(false);
  const queryRef = useRef('');
  const packagedRequestRef = useRef<string | null>(null);
  const panelMountedRef = useRef(false);
  useEffect(() => {
    panelMountedRef.current = true;
    return () => { panelMountedRef.current = false; };
  }, []);
  const [catalogueError, setCatalogueError] = useState(false);
  const [catalogueRetry, setCatalogueRetry] = useState(0);
  useEffect(() => {
    if (indianFoods.length) return;
    let active = true;
    void loadIndianFoods().catch(() => { if (active) setCatalogueError(true); });
    return () => { active = false; };
  }, [indianFoods, catalogueRetry]);

  useEffect(() => { setShowAllResults(false); }, [debouncedQuery]);
  useEffect(() => {
    if (!query) { setDebouncedQuery(''); return; }
    const timer = setTimeout(() => setDebouncedQuery(query), 120);
    return () => clearTimeout(timer);
  }, [query]);

  const changeQuery = (value: string) => {
    if (value.trim() !== queryRef.current.trim()) {
      packagedRequestRef.current = null;
      setPackaged(current => current.length ? [] : current);
    }
    queryRef.current = value;
    setQuery(value);
  };

  const hasSearch = Boolean(normalizeFoodName(debouncedQuery));
  const recentNames = useMemo(
    () => hasSearch ? recentFoods.map(food => normalizeFoodName(food.name)) : [],
    [hasSearch, recentFoods],
  );
  const savedNames = useMemo(
    () => hasSearch ? savedFoods.map(routine => normalizeFoodName(routine.name)) : [],
    [hasSearch, savedFoods],
  );

  const searchData = useMemo(() => {
    const normalized = normalizeFoodName(debouncedQuery);
    if (!normalized) return null;
    const words = normalized.split(' ').filter(word => word.length > 2);
    // These two lists show only the first eight/six matches. Stop at
    // the display cap rather than filtering an entire long history.
    const firstMatches = <T,>(items: readonly T[], names: readonly string[], limit: number): T[] => {
      const matches: T[] = [];
      for (let index = 0; index < items.length; index += 1) {
        const name = names[index]!;
        if (name.includes(normalized) || words.some(word => name.includes(word))) {
          matches.push(items[index]!);
          if (matches.length >= limit) break;
        }
      }
      return matches;
    };
    const recentMatches = firstMatches(recentFoods, recentNames, 8);
    const savedMatches = firstMatches(savedFoods, savedNames, 6);
    const indianResults = searchIndianFoods(debouncedQuery, indianFoods, recentFoods, 20);
    return { recentMatches, savedMatches, indianResults };
  }, [debouncedQuery, indianFoods, recentFoods, recentNames, savedFoods, savedNames]);
  // A packaged result does not rerun the expensive offline ranking.
  const packagedResults = useMemo(() => packaged.filter(item => !searchData?.indianResults.some(food => food.id === item.id)), [packaged, searchData]);

  const results = useMemo(() => {
    if (!searchData) return null;
    const { recentMatches, savedMatches, indianResults } = searchData;
    return <>
      {!!recentMatches.length && <><Text style={[s.label, { color: colors.text }]}>Recent meals with this name</Text>{recentMatches.map(item => renderFoodRow(item, 'quantity 1.0 · ' + item.logCount + ' logs'))}</>}
      {!!savedMatches.length && <><Text style={s.label}>Saved meals</Text>{savedMatches.map(routine => {
        const routineMacros = sumMacros(routine.foods);
        return <Card key={routine.id} style={{ padding: 16 }}>
        <View style={s.row}>
          {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={52} />}
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>{routine.name}</Text>
            <Text style={s.sub}>{Math.round(routineMacros.calories)} kcal · P {formatMacroGrams(routineMacros.protein)} · quantity 1.0</Text>
          </View>
        </View>
        <Button title={'Add ' + routine.name} disabled={busy || savedAddingIds.has(routine.id)} onPress={() => onAddSaved(routine)} />
      </Card>;
      })}</>}
      <Text style={s.label}>Indian foods</Text>
      {indianResults.length ? (showAllResults ? indianResults : indianResults.slice(0, 12)).map(item => renderFoodRow(item)) : <Text style={s.sub}>{!indianFoods.length ? (catalogueError ? 'Offline foods are unavailable. Retry above or use AI log.' : 'Loading offline foods…') : normalizeFoodName(debouncedQuery).length === 1 ? 'Type one more letter to search Indian foods.' : 'No close Indian food match. AI log above can still estimate it.'}</Text>}
      {!showAllResults && indianResults.length > 12 && <Button title={`Show all ${indianResults.length} foods`} secondary onPress={() => setShowAllResults(true)} />}
      {!!packagedResults.length && <><Text style={s.label}>Packaged foods</Text>{packagedResults.map(item => renderFoodRow(item))}</>}
    </>;
  }, [searchData, packagedResults, indianFoods.length, catalogueError, debouncedQuery, busy, renderFoodRow, onAddSaved, savedAddingIds, showAllResults, colors]);

  return <>
    <View collapsable={false} onLayout={event => onSearchLayout(event.nativeEvent.layout.y)}>
    <Card style={{ padding: 14, gap: 12, borderRadius: 20 }}>
      <Text accessibilityRole="header" style={[s.label, { fontSize: 17, fontWeight: '700' }]}>Search meals</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.cardInner, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, paddingLeft: 12 }}>
        <Search color={C.muted} size={19} />
        <TextInput accessibilityLabel="Search food" placeholder="Food, meal or ingredient" placeholderTextColor={C.muted}
          value={query} onChangeText={changeQuery} onFocus={onSearchFocus} maxLength={300} returnKeyType="search" autoCorrect={false}
          selectionColor={C.muted} cursorColor={C.text}
          style={[s.input, { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 10, backgroundColor: 'transparent', color: C.text, borderWidth: 0 }]} />
        {!!query && <FeedbackPressable accessibilityRole="button" accessibilityLabel="Clear food search" onPress={() => changeQuery('')}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <X size={18} color={C.muted} />
        </FeedbackPressable>}
      </View>
      <Text style={[s.sub, { fontSize: 12, lineHeight: 17 }]}>{indianFoods.length ? `${indianFoods.length.toLocaleString()} foods available offline · Recent and saved first` : catalogueError ? 'Offline foods unavailable · Recent and saved first' : 'Preparing offline foods · Recent and saved first'}</Text>
      {!indianFoods.length && catalogueError && <Button title="Retry offline catalogue" secondary onPress={() => { setCatalogueError(false); setCatalogueRetry(value => value + 1); }} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button style={{ flex: 1, minWidth: 132 }} title="Packaged foods" accessibilityLabel="Search India packaged foods" secondary disabled={busy || query.trim().length < 2}
          onPress={() => {
            const searched = queryRef.current.trim();
            // Background jobs can complete after search has been left.
            // Accept only a live panel showing the exact queried text.
            packagedRequestRef.current = searched;
            // Coalesced taps for the same outstanding job can still consume its
            // result. Merely editing away and back is not another request.
            const isCurrent = () => panelMountedRef.current && packagedRequestRef.current === searched;
            onPackagedSearch(searched, found => { if (isCurrent()) setPackaged(found); }, isCurrent);
          }} />
        <Button style={{ flex: 1, minWidth: 132 }} title="Enter manually" secondary onPress={onManual} />
      </View>
    </Card>
    </View>
    {normalizeFoodName(query) ? <>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={'AI log ' + query}
        onPress={() => onAiLog(queryRef.current.trim())}>
        <Card style={{ padding: 14, borderRadius: 18, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth }}>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>AI log “{query.trim()}”</Text>
              <Text style={{ color: C.muted, fontSize: 12, fontWeight: '600' }}>AI estimates the full meal. You confirm quantity before saving.</Text>
            </View>
            <Sparkles color={C.text} size={23} />
          </View>
        </Card>
      </FeedbackPressable>
      {normalizeFoodName(query) === normalizeFoodName(debouncedQuery) ? results : <Text accessibilityLiveRegion="polite" style={s.sub}>Searching foods…</Text>}
    </> : emptyContent}
  </>;
});

export default function LogScreen() {
  const { mode: themeMode } = useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutritionPick(['addFood', 'addSavedFood', 'appSettings', 'attachGeneratedFoodImage', 'baseGoals', 'deleteFood', 'dismissMealAddStatus', 'goalsForDate', 'logs', 'mealAddStatus', 'profile', 'recentFoods', 'removeSavedFood', 'saveRoutine', 'savedFoods', 'selectedDate', 'setSelectedDate', 'todayDate', 'updateAppSettings', 'updateFoodLog', 'uploadMealPhoto', 'user', 'waterLogs']);
  const setSelectedDate = n.setSelectedDate;
  const pullRefresh = usePullRefresh();
  const aiProcessing = useAiProcessing();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const tabletLandscape = isTabletLandscape(windowWidth, windowHeight, Platform.OS);
  const insets = useSafeAreaInsets();
  const compact = windowWidth < 430;
  const tiny = windowWidth < 350;
  const params = useLocalSearchParams<{ meal?: string; mode?: string; t?: string }>();
  const today = n.todayDate;
  const [mode, setMode] = useState<AddMode | null>(null);
  const [meal, setMeal] = useState<MealType>(autoMeal);
  const [mealSectionOpen, setMealSectionOpen] = useState<Record<string, boolean>>({});
  const [libraryTab, setLibraryTab] = useState('Discover');
  const [food, setFood] = useState<Food | null>(null);
  const [editName, setEditName] = useState('');
  const [baseMacros, setBaseMacros] = useState<Macros>({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  const [unit, setUnit] = useState<Unit>('gram');
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState('1');
  const [saturatedTyped, setSaturatedTyped] = useState(false);
  const [macroInputs, setMacroInputs] = useState({ calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', saturated: '', trans: '', added: '' });
  type PreviewExtras = { fiber?: number; sugar?: number; sodiumMg?: number; saturatedFat?: number; transFat?: number; addedSugar?: number };
  const [baseExtras, setBaseExtras] = useState<PreviewExtras>({});
  const [cookingStyle, setCookingStyle] = useState<CookingStyle>('normal');
  const [favorite, setFavorite] = useState(false);
  const favoriteRoutineRef = useRef<SavedFood | null>(null);
  const [correction, setCorrection] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [message, setMessageText] = useState('');
  const [messageKind, setMessageKind] = useState<FeedbackKind>('error');
  // Kind is set at the call site, never guessed from the message text:
  // a success shown red or an error shown green reads as a bug.
  const setMessage = useCallback((text: string, kind: FeedbackKind = 'error') => {
    setMessageText(text);
    setMessageKind(kind);
  }, []);
  const [busy, setBusy] = useState(false);
  const addingRef = useRef(false);
  const addingSessionRef = useRef(0);
  const savedAddScope = useMemo(() => ({ owner: n.user?.id, guard: createTapGuard() }), [n.user?.id]);
  const savedAddView = useMemo(() => ({ scope: savedAddScope, date: n.selectedDate, meal, mode }), [savedAddScope, n.selectedDate, meal, mode]);
  const savedAddViewRef = useRef<typeof savedAddView | null>(null);
  useLayoutEffect(() => {
    savedAddViewRef.current = savedAddView;
    return () => { savedAddViewRef.current = null; };
  }, [savedAddView]);
  const [savedPending, setSavedPending] = useState<{ scope: typeof savedAddScope; keys: ReadonlySet<string> } | null>(null);
  const savedAddPrefix = n.selectedDate + ':' + meal + ':';
  const savedAddingIds = useMemo(() => {
    const ids = new Set<string>();
    if (savedPending?.scope === savedAddScope) {
      for (const key of savedPending.keys) if (key.startsWith(savedAddPrefix)) ids.add(key.slice(savedAddPrefix.length));
    }
    return ids;
  }, [savedPending, savedAddScope, savedAddPrefix]);
  const previewSessionRef = useRef(0);
  const busySessionRef = useRef(0);
  const previewFingerprintRef = useRef('');
  const scannerRefinementsRef = useRef(new Map<string, PendingScannerRefinement>());
  const cancelScannerRefinements = useCallback((keepPreviewId?: string, keepLogged = true) => {
    for (const [id, record] of scannerRefinementsRef.current) {
      if (id === keepPreviewId || (keepLogged && record.adding)) continue;
      // Revoke ownership before waking the wait/poll and any late response.
      scannerRefinementsRef.current.delete(id);
      record.controller.abort();
    }
  }, []);
  useEffect(() => () => cancelScannerRefinements(undefined, false), [cancelScannerRefinements]);
  const previewStateRef = useRef<{
    food: Food | null; editName: string; baseMacros: Macros; baseExtras: PreviewExtras;
    multiplier: number; unit: Unit; cookingStyle: CookingStyle; favorite: boolean;
    macroInputs: typeof macroInputs; correction: string; qty: number; qtyText: string;
  } | null>(null);
  const logsRef = useRef<FoodLog[]>([]);
  const updateFoodLogRef = useRef(n.updateFoodLog);
  const [focused, setFocused] = useState(true);
  const logForeground = useMotionAppState() === 'active';
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const latch = useRef(false);
  const [scanLatched, setScanLatched] = useState(false);
  const [barcodeLookupRunning, setBarcodeLookupRunning] = useState(false);
  const barcodeLookupSeqRef = useRef(0);
  const setScanLatch = React.useCallback((value: boolean) => {
    latch.current = value;
    setScanLatched(value);
  }, []);
  const [barcode, setBarcode] = useState('');
  const [aiHint, setAiHint] = useState('');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [foodCamera, setFoodCamera] = useState<{ open: boolean; gallery: boolean; session: number }>({ open: false, gallery: false, session: 0 });
  const foodCameraTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeTransitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [modeTransitioning, setModeTransitioning] = useState(false);
  const closeFoodCamera = React.useCallback(() => {
    if (foodCameraTimer.current) clearTimeout(foodCameraTimer.current);
    foodCameraTimer.current = null;
    setFoodCamera(current => current.open ? { open: false, gallery: false, session: current.session + 1 } : current);
  }, []);
  const openFoodCamera = React.useCallback((gallery: boolean) => {
    if (foodCameraTimer.current) clearTimeout(foodCameraTimer.current);
    setFoodCamera(current => ({ open: false, gallery, session: current.session + 1 }));
    foodCameraTimer.current = setTimeout(() => {
      setFoodCamera(current => ({ open: true, gallery, session: current.session + 1 }));
    }, 90);
  }, []);
  useEffect(() => () => {
    if (foodCameraTimer.current) clearTimeout(foodCameraTimer.current);
    if (modeTransitionTimer.current) clearTimeout(modeTransitionTimer.current);
  }, []);
  const switchAddMode = React.useCallback((nextMode: AddMode) => {
    closeFoodCamera();
    if (modeTransitionTimer.current) clearTimeout(modeTransitionTimer.current);
    const leavingCamera = mode === 'Barcode' || mode === 'Photo';
    setMode(nextMode);
    if (leavingCamera && nextMode !== mode) {
      setModeTransitioning(true);
      modeTransitionTimer.current = setTimeout(() => setModeTransitioning(false), 240);
    } else {
      setModeTransitioning(false);
    }
    if (nextMode !== mode) setAiHint('');
    if (nextMode === 'Photo') openFoodCamera(false);
  }, [closeFoodCamera, mode, openFoodCamera]);
  const [pendingPhoto, setPendingPhoto] = useState<PacketPhotoState | null>(null);
  const pendingPhotoOwnerRef = useRef<string | null>(null);
  const packetPhotosOwnerRef = useRef<string | null>(null);
  const [packetPhotos, setPacketPhotos] = useState<{ front?: PacketPhotoState; back?: PacketPhotoState }>({});
  const [packetPhotoTarget, setPacketPhotoTarget] = useState<PacketPhotoTarget | null>(null);
  const [quick, setQuick] = useState({ name: '', brand: '', quantity: '', servingGrams: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', saturatedFat: '' });
  const [missingBarcode, setMissingBarcode] = useState('');
  const [labelScan, setLabelScan] = useState(false);
  const [packWeightChecked, setPackWeightChecked] = useState(true);
  const [showPreviewDetails, setShowPreviewDetails] = useState(false);
  const fastTarget = n.appSettings.fastingTargetHours ?? 14;
  const [editingLog, setEditingLog] = useState<{ id: string; meal: MealType; date: string } | null>(null);
  const [scanTarget, setScanTarget] = useState<{ foodId: string; date: string; meal: MealType } | null>(null);
  const accountOwnerKey = n.user?.id ?? 'guest';
  const accountOwnerRef = useRef(accountOwnerKey);
  accountOwnerRef.current = accountOwnerKey;
  const previousOwnerRef = useRef(accountOwnerKey);
  const dateStripRef = useRef<ScrollView>(null);
  const nutritionScrollRef = useRef<ScrollView>(null);
  const searchCardYRef = useRef(0);
  const rememberSearchLayout = useCallback((y: number) => {
    searchCardYRef.current = Math.max(0, y);
  }, []);
  const revealSearchInput = useCallback(() => {
    // Android's resized viewport can otherwise put the focused field below
    // the keyboard. Move the search card into the visible scroll viewport.
    nutritionScrollRef.current?.scrollTo({ y: Math.max(0, searchCardYRef.current - 12), animated: false });
  }, []);

  // Page stays mounted for smooth tab switching. Its old offset belongs to
  // the diary (or a different add mode), not to a freshly opened add flow.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nutritionScrollRef.current?.scrollTo({ y: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, params.t]);
  const externalAddKeyRef = useRef<string | null>(null);
  const lastHandledDeepLinkRef = useRef<string | null>(null);

  useEffect(() => {
    aiProcessing.dropAiJobsExceptOwner(accountOwnerKey);
    if (previousOwnerRef.current === accountOwnerKey) return;
    previousOwnerRef.current = accountOwnerKey;
    previewSessionRef.current += 1;
    cancelScannerRefinements(undefined, false);
    busySessionRef.current = 0;
    closeFoodCamera();
    setMode(null);
    setFood(null);
    setFavorite(false);
    favoriteRoutineRef.current = null;
    setEditingLog(null);
    setScanTarget(null);
    setPendingPhoto(null);
    pendingPhotoOwnerRef.current = null;
    setPacketPhotos({});
    packetPhotosOwnerRef.current = null;
    setPacketPhotoTarget(null);
    setAiHint('');
    setMissingBarcode('');
    setBarcode('');
    setLabelScan(false);
    setCorrection('');
    setEditTranscript('');
    setQuick({ name: '', brand: '', quantity: '', servingGrams: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', saturatedFat: '' });
    setMessage('');
    latch.current = false;
    setScanLatched(false);
    barcodeLookupSeqRef.current += 1;
    setBarcodeLookupRunning(false);
    addingRef.current = false;
    setBusy(false);
  }, [accountOwnerKey, aiProcessing, cancelScannerRefinements, closeFoodCamera]);
  useEffect(() => {
    if (!params.mode && !['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '')) {
      lastHandledDeepLinkRef.current = null;
      return;
    }
    const deepLinkKey = `${params.mode ?? ''}|${params.meal ?? ''}|${params.t ?? ''}`;
    if (lastHandledDeepLinkRef.current === deepLinkKey) return;
    lastHandledDeepLinkRef.current = deepLinkKey;
    if (params.mode) {
      const mapped: AddMode = params.mode === 'AI Photo' ? 'Photo' : params.mode === 'Describe' ? 'Voice' : params.mode === 'Quick Add' ? 'QuickAdd' : (params.mode as AddMode);
      if (['Photo', 'Voice', 'Search', 'Barcode', 'QuickAdd'].includes(mapped)) {
        // Widget add links have no tap stamp and always mean today.
        // The global add button stamps its tap, so a past day chosen
        // inside Nutrition stays. Reset once per external link so a
        // later past day choice is never pulled back by stale params.
        if (isExternalAddParams(params.mode, params.t)) {
          const externalKey = params.mode + ':' + (params.meal ?? '');
          if (externalAddKeyRef.current !== externalKey) {
            externalAddKeyRef.current = externalKey;
            setSelectedDate(today);
          }
        } else {
          externalAddKeyRef.current = null;
        }
        setMode(mapped);
        if (mapped === 'Photo') openFoodCamera(false);
        else closeFoodCamera();
        setMeal(['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '') ? params.meal as MealType : autoMeal());
      }
    } else if (['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '')) {
      setMeal(params.meal as MealType);
    }
  }, [closeFoodCamera, openFoodCamera, params.mode, params.meal, params.t, setSelectedDate, today]);
  // A repeat widget tap with the same mode leaves route params
  // unchanged, so the link event itself resets the day to today.
  useEffect(() => {
    const subscription = Linking.addEventListener('url', (event) => {
      if (isWidgetAddUrl(event.url)) setSelectedDate(today);
    });
    return () => subscription.remove();
  }, [setSelectedDate, today]);
  useFocusEffect(React.useCallback(() => { setFocused(true); setMeal(current => mode === null ? autoMeal() : current); return () => setFocused(false); }, [mode]));
  // The strip ends at today, so open it scrolled to the selected day
  // instead of showing two weeks ago with today off screen.
  useEffect(() => {
    if (mode !== null || tabletLandscape) return undefined;
    const frame = requestAnimationFrame(() => {
      const dates = Array.from({ length: 14 }, (_, i) => shiftDate(today, i - 13));
      const index = dates.indexOf(n.selectedDate);
      const x = index >= 0 ? Math.max(0, index * 62 - 124) : 14 * 62;
      dateStripRef.current?.scrollTo({ x, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  // Runs on entering the Nutrition view, not on every date tap.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, tabletLandscape, today]);

  const run = async (fn: () => Promise<void>, session = previewSessionRef.current) => {
    busySessionRef.current = session;
    setBusy(true); setMessage('');
    try { await fn(); } catch (e) {
      if (session === previewSessionRef.current) setMessage(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (busySessionRef.current === session) { busySessionRef.current = 0; setBusy(false); }
    }
  };

  const entries = useMemo(() => n.logs.filter(l => l.date === n.selectedDate), [n.logs, n.selectedDate]);
  const total = useMemo(() => sumMacros(entries), [entries]);
  const catalogueReady = useFoodCatalogueReady();
  // Read the same subscribed snapshot used by micronutrients. An idle or
  // explicit retry now refreshes search too, even if the first load failed.
  const indianFoods = getLoadedBundledFoods();
  const micros = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === n.selectedDate), [n.selectedDate, n.waterLogs]);
  const waterTotal = useMemo(() => waterTotalMl(dayWaterLogs, entries, n.selectedDate), [dayWaterLogs, entries, n.selectedDate]);
  const waterGoal = useMemo(() => resolveWaterGoalMl(n.profile, n.baseGoals), [n.baseGoals, n.profile]);
  const selectedGoals = n.goalsForDate(n.selectedDate);
  const fiberGoal = useMemo(
    () => resolveFiberGoalG(n.profile, selectedGoals),
    [selectedGoals, n.profile],
  );
  const { entriesByMeal, caloriesByMeal } = useMemo(() => {
    const grouped = new Map<MealType, typeof entries>();
    const calories = new Map<MealType, number>();
    for (const mealOption of MEALS) {
      grouped.set(mealOption.id, []);
      calories.set(mealOption.id, 0);
    }
    for (const entry of entries) {
      const group = grouped.get(entry.meal);
      if (!group) continue;
      group.push(entry);
      // The section header only shows calories. Accumulate while grouping
      // instead of rescanning the same records and summing all four macros.
      calories.set(entry.meal, (calories.get(entry.meal) ?? 0) + entry.macros.calories);
    }
    return { entriesByMeal: grouped, caloriesByMeal: calories };
  }, [entries]);
  const entriesWaterFloor = useMemo(() => waterIsFloor(entries), [entries]);
  const waterUnavailable = useMemo(() => entriesWaterFloor && !dayWaterLogs.some(log => validWaterMl(log.amountMl)) && !entries.some(entry => validWaterMl(entry.waterMl)), [entriesWaterFloor, dayWaterLogs, entries]);

  const findSavedRoutine = useMemo(() => {
    // The diary does not need a saved-food search index until a food row or
    // preview actually asks whether a food is saved.
    let lookup: ReturnType<typeof createSavedFoodLookup> | undefined;
    return (item: Food) => {
      if (!lookup) {
        const combined = n.savedFoods.flatMap(routine => {
          if (routine.foods.length < 2) return [];
          try { return [{ routine, combined: combineFoods(routine.name, routine.foods) }]; } catch { return []; }
        });
        lookup = createSavedFoodLookup(n.savedFoods, combined);
      }
      return lookup(item);
    };
  }, [n.savedFoods]);
  // Quantity parsing reads serving text with many patterns.
  // Food identity keeps that work off every preview render.
  const baseQuantity = useMemo(
    () => food ? quantityBase(food) : { grams: null, pieces: null, plates: 1, plateLabel: 'Plate' as const },
    [food],
  );
  const knownBaseGrams = baseQuantity.grams;
  const validGramQuantity = Number.isFinite(qty) && qty > 0 && qty <= 5000 && qtyText.trim() !== ''
    && Math.abs(parseDecimalInput(qtyText) - qty) <= 0.000051;
  // Without a known gram basis, the entered weight identifies the original
  // estimated portion; do not multiply serving calories by a gram count.
  const previewBaseGrams = knownBaseGrams ?? (validGramQuantity ? qty : null);
  const multiplier = food && knownBaseGrams ? quantityMultiplier('gram', qty, baseQuantity) : 1;
  const effectiveCookingStyle: CookingStyle = isPackagedFood(food) ? 'normal' : cookingStyle;
  const scaled = food ? applyCookingStyle(scaleMacros(baseMacros, Math.max(0.000001, multiplier)), effectiveCookingStyle, Math.max(0.000001, multiplier)) : null;
  const previewFingerprint = useMemo(
    () => (food
      ? JSON.stringify({
        foodId: food.id, editName, baseMacros, baseExtras, unit, qty,
        cookingStyle: effectiveCookingStyle, favorite, saturatedTyped, packWeightChecked,
      })
      : ''),
    [food, editName, baseMacros, baseExtras, unit, qty, effectiveCookingStyle, favorite, saturatedTyped, packWeightChecked],
  );
  previewFingerprintRef.current = previewFingerprint;
  previewStateRef.current = {
    food, editName, baseMacros, baseExtras, multiplier, unit,
    cookingStyle: effectiveCookingStyle, favorite, macroInputs, correction, qty, qtyText,
  };
  logsRef.current = n.logs;
  updateFoodLogRef.current = n.updateFoodLog;

  const formatInputs = (base: Macros, mult: number, style: CookingStyle, extras: PreviewExtras, packaged: boolean) => {
    const values = applyCookingStyle(scaleMacros(base, Math.max(0.000001, mult)), packaged ? 'normal' : style, Math.max(0.000001, mult));
    const extraText = (value: number | undefined) => value === undefined
      ? ''
      : String(Math.round(value * Math.max(0.000001, mult) * 1000) / 1000);
    return {
      calories: String(Math.round(values.calories)),
      protein: String(Math.round(values.protein * 10) / 10),
      carbs: String(Math.round(values.carbs * 10) / 10),
      fat: String(Math.round(values.fat * 10) / 10),
      fiber: extraText(extras.fiber),
      sugar: extraText(extras.sugar),
      sodium: extraText(extras.sodiumMg),
      saturated: extraText(extras.saturatedFat),
      trans: extraText(extras.transFat),
      added: extraText(extras.addedSugar),
    };
  };
  const syncInputs = (base: Macros, mult: number, style: CookingStyle, extras: PreviewExtras = baseExtras, packaged = isPackagedFood(food)) => {
    setMacroInputs(formatInputs(base, mult, style, extras, packaged));
  };
  const captureScanTarget = () => ({ date: n.selectedDate, meal });
  const currentScanTarget = (item: Food | null) => scanTarget && item && scanTarget.foodId === item.id
    ? { date: scanTarget.date, meal: scanTarget.meal }
    : captureScanTarget();
  const findOriginalRoutine = (item: Food): SavedFood | undefined => findSavedRoutine(item);
  const syncFavoriteRoutine = async (item: Food, mealForRoutine: MealType, favoriteAtTap: boolean, original: SavedFood | null, replaceOriginal = false) => {
    const exact = findOriginalRoutine(item);
    if (!favoriteAtTap) {
      const removeId = original?.id ?? exact?.id;
      if (removeId) await n.removeSavedFood(removeId);
      return;
    }
    if (exact) {
      const savedItem = exact.foods.length === 1 ? exact.foods[0] : undefined;
      if (savedItem && savedFoodNeedsUpdate(savedItem, item)) {
        // Bookmark and heart replace the saved copy with
        // the edited barcode or catalogue values. Saving
        // first keeps the old copy if the save fails. A
        // reused routine id is the updated copy itself.
        const reusedRoutine = n.savedFoods.find(routine => {
          if (routine.name !== item.name.trim() || routine.foods.length !== 1 || !routine.foods[0]) return false;
          try { return foodHistoryKey(routine.foods[0]) === foodHistoryKey(item); } catch { return false; }
        });
        await n.saveRoutine(item.name, [item], exact.meal);
        const staleIds = new Set([exact.id, original?.id].filter((id): id is string => Boolean(id) && id !== reusedRoutine?.id));
        for (const staleId of staleIds) await n.removeSavedFood(staleId);
        return;
      }
      if (original && original.id !== exact.id) await n.removeSavedFood(original.id);
      return;
    }
    if (original && !replaceOriginal) return;
    await n.saveRoutine(item.name, [item], original?.meal ?? mealForRoutine);
    if (original) await n.removeSavedFood(original.id);
  };
  type PreviewDraft = {
    multiplier: number;
    unit: Unit;
    cookingStyle: CookingStyle;
    saturatedTyped?: boolean;
    editName?: string;
    favorite: boolean;
  };
  const capturePreviewDraft = (): PreviewDraft => ({
    multiplier,
    unit,
    cookingStyle: effectiveCookingStyle,
    saturatedTyped,
    editName: food && editName.trim() && editName.trim() !== food.name ? editName : undefined,
    favorite,
  });
  const openPreview = (item: Food, editLog?: Pick<FoodLog, 'id' | 'meal' | 'date'> | null, keepEditing = false, target?: { date: string; meal: MealType } | null, preserve?: PreviewDraft) => {
    // A new draft is a new session. A slow save or bookmark from
    // the old draft must never close or message over this one.
    previewSessionRef.current += 1;
    cancelScannerRefinements(item.id);
    if (busySessionRef.current !== previewSessionRef.current) setBusy(false);
    // Missing wins from the first paint. Clear every stale copy
    // of an unknown nutrient so preview, per 100 g and save all
    // agree that the value is unknown, not the old number.
    const missingAtOpen = canonicalMissingNutrients(item.missingNutrients);
    if (missingAtOpen.size) {
      const micros = { ...(item.micronutrients ?? {}) };
      if (missingAtOpen.has('fiber')) delete micros.fiber_g;
      if (missingAtOpen.has('sugar')) delete micros.sugar_g;
      if (missingAtOpen.has('sodium')) delete micros.sodium_mg;
      if (missingAtOpen.has('saturated fat')) delete micros.saturated_fat_g;
      if (missingAtOpen.has('trans fat')) delete micros.trans_fat_g;
      if (missingAtOpen.has('added sugar')) delete micros.added_sugar_g;
      item = {
        ...item,
        fiber: missingAtOpen.has('fiber') ? undefined : item.fiber,
        sugar: missingAtOpen.has('sugar') ? undefined : item.sugar,
        sodiumMg: missingAtOpen.has('sodium') ? undefined : item.sodiumMg,
        saturatedFat: missingAtOpen.has('saturated fat') ? undefined : item.saturatedFat,
        transFat: missingAtOpen.has('trans fat') ? undefined : item.transFat,
        addedSugar: missingAtOpen.has('added sugar') ? undefined : item.addedSugar,
        micronutrients: Object.keys(micros).length ? micros : undefined,
        nutritionPer100g: per100WithoutMissing(item.nutritionPer100g, item.missingNutrients),
      };
    }
    setScanTarget(target ? { foodId: item.id, date: target.date, meal: target.meal } : null);
    if (editLog) {
      setEditingLog({ id: editLog.id, meal: editLog.meal, date: editLog.date });
      setMeal(editLog.meal);
    } else if (editLog === null || !keepEditing) {
      setEditingLog(null);
    }
    // Photos belong to one estimate only. A stale photo must never attach
    // to a different food opened later.
    if (pendingPhotoOwnerRef.current !== item.id) { setPendingPhoto(null); pendingPhotoOwnerRef.current = null; }
    if (packetPhotosOwnerRef.current !== item.id) { setPacketPhotos({}); packetPhotosOwnerRef.current = null; }
    setFood(item);
    setEditName(preserve?.editName ?? item.name);
    setBaseMacros(item.macros);
    const itemBaseQuantity = quantityBase(item);
    const preserveMultiplier = preserve && Number.isFinite(preserve.multiplier) && preserve.multiplier > 0
      ? preserve.multiplier : 1;
    setUnit('gram');
    const nextQty = itemBaseQuantity.grams ? quantityForMultiplier('gram', preserveMultiplier, itemBaseQuantity) : 0;
    setQty(nextQty);
    setQtyText(nextQty ? String(Math.round(nextQty * 10000) / 10000) : '');
    setShowPreviewDetails(false);
    setSaturatedTyped(Boolean(preserve?.saturatedTyped));
    const nextStyle: CookingStyle = preserve && !isPackagedFood(item) ? preserve.cookingStyle : 'normal';
    setCookingStyle(nextStyle);
    const originalRoutine = findOriginalRoutine(item);
    if (originalRoutine) favoriteRoutineRef.current = originalRoutine;
    else if (!keepEditing) favoriteRoutineRef.current = null;
    setFavorite(preserve ? preserve.favorite : keepEditing ? favorite : Boolean(item.favorite || originalRoutine));
    // Logging a portion with a reliable nutrition basis does not require
    // proving the total retail pack weight.
    setPackWeightChecked(true);
    setCorrection('');
    setEditTranscript(item.transcript ?? '');
    const missing = canonicalMissingNutrients(item.missingNutrients);
    const knownExtra = (direct: number | undefined, micro: number | undefined, missingName: string) => {
      // Missing wins over both the direct field and the micro
      // copy. A stale value beside an unknown mark stays unknown
      // until the user types a real number in the preview.
      if (missing.has(missingName)) return undefined;
      const value = direct ?? micro;
      return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
    };
    const extras: PreviewExtras = {
      fiber: knownExtra(item.fiber, item.micronutrients?.fiber_g, 'fiber'),
      sugar: knownExtra(item.sugar, item.micronutrients?.sugar_g, 'sugar'),
      sodiumMg: knownExtra(item.sodiumMg, item.micronutrients?.sodium_mg, 'sodium'),
      saturatedFat: knownExtra(item.saturatedFat, item.micronutrients?.saturated_fat_g, 'saturated fat'),
      transFat: knownExtra(item.transFat, item.micronutrients?.trans_fat_g, 'trans fat'),
      addedSugar: knownExtra(item.addedSugar, item.micronutrients?.added_sugar_g, 'added sugar'),
    };
    setBaseExtras(extras);
    syncInputs(item.macros, itemBaseQuantity.grams ? preserveMultiplier : 1, nextStyle, extras, isPackagedFood(item));
  };
  const changeQty = (next: number) => {
    if (!Number.isFinite(next) || next <= 0) return;
    setQty(next);
    setQtyText(String(Math.round(next * 10000) / 10000));
    if (food) syncInputs(baseMacros, knownBaseGrams ? quantityMultiplier('gram', next, baseQuantity) : 1, effectiveCookingStyle);
  };
  // Typed quantity uses the same preview box. Small amounts and a
  // half piece are exact. An invalid or huge typed amount is
  // rejected with a plain message and the old quantity stays.
  const editQtyText = (text: string) => {
    setQtyText(text);
    const value = parseDecimalInput(text);
    if (!text.trim() || !Number.isFinite(value) || value <= 0) return;
    const cap = unit === 'gram' ? 5000 : unit === 'piece' ? 200 : 20;
    if (value > cap) {
      setMessage(`Quantity must be up to ${cap} ${unit === 'gram' ? 'gram' : unit === 'piece' ? 'pieces' : 'plates'}.`, 'error');
      return;
    }
    setQty(value);
    if (food) syncInputs(baseMacros, knownBaseGrams ? quantityMultiplier('gram', value, baseQuantity) : 1, effectiveCookingStyle);
  };
  const finishQtyText = () => {
    const value = parseDecimalInput(qtyText);
    const cap = unit === 'gram' ? 5000 : unit === 'piece' ? 200 : 20;
    if (!qtyText.trim() || !Number.isFinite(value) || value <= 0 || value > cap) {
      setQtyText(qty > 0 ? String(Math.round(qty * 10000) / 10000) : '');
      setMessage('Enter a valid quantity above zero. The old quantity stays.', 'error');
      return;
    }
    setQtyText(String(Math.round(value * 10000) / 10000));
  };
  const changeStyle = (next: CookingStyle) => {
    setCookingStyle(next);
    syncInputs(baseMacros, multiplier, next);
  };
  const editMacro = (key: keyof Macros, text: string) => {
    setMacroInputs(prev => ({ ...prev, [key]: text }));
    const value = parseDecimalInput(text);
    if (!text.trim() || !Number.isFinite(value) || value < 0) return;
    // Typed below a positive cooking extra: switch to Home Normal so the
    // typed total stays exact on Add, Save, Bookmark and quantity change
    // instead of clamping the base food to zero and losing the number.
    const nextStyle = cookingStyleForTypedMacro(effectiveCookingStyle, key, value, multiplier);
    if (nextStyle !== effectiveCookingStyle) {
      const nextBase = { ...baseMacros, [key]: value / Math.max(0.000001, multiplier) };
      setCookingStyle('normal');
      setBaseMacros(nextBase);
      syncInputs(nextBase, multiplier, 'normal');
      setMacroInputs(prev => ({ ...prev, [key]: text }));
      setMessage('Cooking style switched to Home Normal so your typed number stays exact.', 'info');
      return;
    }
    const option = COOKING_STYLE_OPTIONS.find(o => o.id === effectiveCookingStyle);
    // Less Oil is capped at the fat in the food, so a typed calorie
    // total backs out only the capped cut and stays exact.
    const fatDelta = cookingStyleFatDeltaG(effectiveCookingStyle, multiplier, baseMacros.fat * Math.max(0.000001, multiplier));
    const delta = key === 'fat' ? fatDelta
      : key === 'calories' && option?.fatDeltaG ? option.calorieDelta * (fatDelta / option.fatDeltaG)
      : 0;
    setBaseMacros(prev => ({ ...prev, [key]: Math.max(0, (value - delta) / Math.max(0.000001, multiplier)) }));
  };
  const editExtra = (key: 'fiber' | 'sugar' | 'sodium' | 'saturated' | 'trans' | 'added', text: string) => {
    setMacroInputs(prev => ({ ...prev, [key]: text }));
    const extraKey = {
      fiber: 'fiber', sugar: 'sugar', sodium: 'sodiumMg',
      saturated: 'saturatedFat', trans: 'transFat', added: 'addedSugar',
    }[key] as keyof PreviewExtras;
    if (!text.trim()) {
      // Blank means unknown. It never becomes zero.
      if (key === 'saturated') setSaturatedTyped(false);
      setBaseExtras(prev => ({ ...prev, [extraKey]: undefined }));
      return;
    }
    const value = parseDecimalInput(text);
    if (!Number.isFinite(value) || value < 0) return;
    // Typed saturated fat is the total as cooked. It wins over the
    // cooking style in preview, validation and the saved meal.
    if (key === 'saturated') setSaturatedTyped(true);
    setBaseExtras(prev => ({ ...prev, [extraKey]: value / Math.max(0.000001, multiplier) }));
  };

  const resolvePhoto = async (item: Food): Promise<Food> => {
    if (!pendingPhoto || pendingPhotoOwnerRef.current !== item.id || item.source !== 'ai_scan') return item;
    const photoId = await n.uploadMealPhoto(pendingPhoto.base64);
    return photoId ? { ...item, image: undefined, photoId } : { ...item, image: pendingPhoto.dataUri };
  };
  const attachGeneratedFoodImage = n.attachGeneratedFoodImage;
  const queueGeneratedFoodImage = React.useCallback((item: Food, addPromise: Promise<FoodLog>) => {
    if (item.source !== 'ai_scan' || item.image || item.photoId || item.generatedSpriteKey || preferLocalFoodSprite(item)) return;
    const jobOwner = accountOwnerRef.current;
    void addPromise.then(async log => {
      if (accountOwnerRef.current !== jobOwner) return;
      try {
        const ingredientQuantity = item.ingredients?.length
          ? item.ingredients.map(ingredient => ingredient.quantity + ' ' + ingredient.name).join(' and ')
          : '';
        const key = await oracleGenerateFoodSprite(item.name, ingredientQuantity || item.quantity || item.serving);
        if (accountOwnerRef.current !== jobOwner) return;
        await attachGeneratedFoodImage(log.id, key);
      } catch {
        if (accountOwnerRef.current === jobOwner) await attachGeneratedFoodImage(log.id, null).catch(() => undefined);
      }
    }).catch(() => undefined);
  }, [attachGeneratedFoodImage]);
  const foodImageRetryStartedAt = React.useRef(Date.now());
  const foodImageRetryIds = React.useRef(new Set<string>());
  useEffect(() => {
    for (const log of n.logs) {
      if (!log.generatedImagePending || log.generatedSpriteKey || log.image || log.photoId) continue;
      if (Date.parse(log.createdAt) >= foodImageRetryStartedAt.current) continue;
      if (foodImageRetryIds.current.has(log.id)) continue;
      foodImageRetryIds.current.add(log.id);
      if (preferLocalFoodSprite(log)) {
        void attachGeneratedFoodImage(log.id, null).catch(() => undefined);
        continue;
      }
      queueGeneratedFoodImage(log, Promise.resolve(log));
    }
  }, [n.logs, queueGeneratedFoodImage, attachGeneratedFoodImage]);
  const correctedBarcodeFood = (): Food | null => {
    if (!food?.barcode || !editName.trim()) return null;
    const unchanged = editName.trim() === food.name
      && baseMacros.calories === food.macros.calories
      && baseMacros.protein === food.macros.protein
      && baseMacros.carbs === food.macros.carbs
      && baseMacros.fat === food.macros.fat
      && baseExtras.fiber === food.fiber
      && baseExtras.sugar === food.sugar
      && baseExtras.sodiumMg === food.sodiumMg
      && baseExtras.saturatedFat === food.saturatedFat
      && baseExtras.transFat === food.transFat
      && baseExtras.addedSugar === food.addedSugar;
    if (unchanged && food.sourceName === 'Open Food Facts') return null;
    const nutritionChanged = baseMacros.calories !== food.macros.calories
      || baseMacros.protein !== food.macros.protein
      || baseMacros.carbs !== food.macros.carbs
      || baseMacros.fat !== food.macros.fat
      || baseExtras.fiber !== food.fiber
      || baseExtras.sugar !== food.sugar
      || baseExtras.sodiumMg !== food.sodiumMg
      || baseExtras.saturatedFat !== food.saturatedFat
      || baseExtras.transFat !== food.transFat
      || baseExtras.addedSugar !== food.addedSugar;
    const saturatedFat = baseExtras.saturatedFat !== undefined
      && baseExtras.saturatedFat !== food.saturatedFat
      ? baseExtras.saturatedFat
      : saturatedFatAfterFatEdit(baseExtras.saturatedFat, baseMacros.fat, baseMacros.fat !== food.macros.fat);
    const micronutrients = { ...(food.micronutrients ?? {}) };
    if (saturatedFat === undefined) delete micronutrients.saturated_fat_g;
    else micronutrients.saturated_fat_g = saturatedFat;
    if (baseExtras.sodiumMg === undefined) delete micronutrients.sodium_mg;
    else micronutrients.sodium_mg = baseExtras.sodiumMg;
    // Untouched trans fat and added sugar stay only while they still
    // fit the edited fat and sugar. Typed values are kept here and
    // validation blocks save when they do not fit.
    const transFat = baseExtras.transFat !== undefined
      && (baseExtras.transFat !== food.transFat || baseExtras.transFat <= baseMacros.fat + 0.2)
      ? baseExtras.transFat : undefined;
    const addedSugar = baseExtras.addedSugar !== undefined
      && (baseExtras.addedSugar !== food.addedSugar
        || baseExtras.addedSugar <= (baseExtras.sugar ?? baseMacros.carbs) + 0.2)
      ? baseExtras.addedSugar : undefined;
    if (transFat === undefined) delete micronutrients.trans_fat_g;
    else micronutrients.trans_fat_g = transFat;
    if (addedSugar === undefined) delete micronutrients.added_sugar_g;
    else micronutrients.added_sugar_g = addedSugar;
    const per100 = food.servingGrams
      ? recalculatedPer100g(baseMacros, {
        fiber: baseExtras.fiber,
        sugar: baseExtras.sugar,
        sodiumMg: baseExtras.sodiumMg,
        saturatedFat,
        transFat,
        addedSugar,
      }, food.servingGrams)
      : nutritionChanged ? undefined : food.nutritionPer100g;
    return {
      ...food,
      name: editName.trim(),
      macros: baseMacros,
      fiber: baseExtras.fiber,
      sugar: baseExtras.sugar,
      sodiumMg: baseExtras.sodiumMg,
      saturatedFat,
      transFat,
      addedSugar,
      ...(Object.keys(micronutrients).length ? { micronutrients } : { micronutrients: undefined }),
      missingNutrients: missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, saturatedFat, baseExtras.sodiumMg, transFat, addedSugar),
      source: 'barcode',
      nutritionPer100g: per100WithoutMissing(
        per100,
        missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, saturatedFat, baseExtras.sodiumMg, transFat, addedSugar),
      ),
    };
  };
  const saveBarcodeCorrection = async () => {
    const corrected = correctedBarcodeFood();
    if (!corrected) return;
    const ownerAtTap = n.user?.id;
    await cacheBarcodeFood(corrected, true, ownerAtTap);
    if (accountOwnerRef.current === (ownerAtTap ?? 'guest')) setMissingBarcode('');
  };
  // A cleared or invalid macro box must not silently save the old value.
  // Optional nutrients may stay blank, which means unknown, not zero.
  const macroInputsValid = () =>
    (['calories', 'protein', 'carbs', 'fat'] as const).every(key => {
      if (!macroInputs[key].trim()) return false;
      const value = parseDecimalInput(macroInputs[key]);
      return Number.isFinite(value) && value >= 0;
    }) &&
    (['fiber', 'sugar', 'sodium', 'saturated', 'trans', 'added'] as const).every(key => {
      if (!macroInputs[key].trim()) return true;
      const value = parseDecimalInput(macroInputs[key]);
      return Number.isFinite(value) && value >= 0;
    });
  const extraCapsError = (): string | null => {
    const finalGrams = previewBaseGrams
      ? cookingStyleServingGrams(previewBaseGrams * multiplier, effectiveCookingStyle, multiplier, baseMacros.fat * Math.max(0.000001, multiplier))
      : null;
    // The old 3000 g cap stays for unknown weight and only grows
    // with a known serving weight, so fiber or sugar in an honest
    // 5 kg pack is not rejected here. The food weight check below
    // still blocks a value heavier than the food itself.
    const extraCap = Math.max(3000, estimateCapsForGrams(finalGrams).optional);
    for (const key of ['fiber', 'sugar'] as const) {
      if (!macroInputs[key].trim()) continue;
      const value = parseDecimalInput(macroInputs[key]);
      const label = key === 'fiber' ? 'Fiber' : 'Sugar';
      if (!Number.isFinite(value) || value < 0) return label + ' must be a valid number or stay blank if unknown.';
      if (value > extraCap) return label + ' must be up to ' + Math.round(extraCap) + ' g. Lower ' + key + ' or leave it blank if unknown.';
      if (finalGrams && value > finalGrams + 0.05) {
        return label + ' cannot be more than the food weight (' + finalGrams + ' g). Lower ' + key + ' or increase quantity.';
      }
    }
    const fiberValue = macroInputs.fiber.trim() ? parseDecimalInput(macroInputs.fiber) : undefined;
    if (scaled && fiberExceedsCarbs(fiberValue, scaled.carbs)) {
      return 'Fiber cannot be more than total carbs (' + Math.round(scaled.carbs * 10) / 10 + ' g). Lower fiber or raise carbs.';
    }
    const sugarValue = macroInputs.sugar.trim() ? parseDecimalInput(macroInputs.sugar) : undefined;
    if (sugarValue !== undefined && scaled && sugarValue > scaled.carbs + 0.5) {
      return 'Sugar cannot be more than total carbs (' + Math.round(scaled.carbs * 10) / 10 + ' g). Lower sugar or raise carbs.';
    }
    const optionalValue = (key: 'sodium' | 'saturated' | 'trans' | 'added') =>
      macroInputs[key].trim() ? parseDecimalInput(macroInputs[key]) : undefined;
    const sodiumValue = optionalValue('sodium');
    const saturatedValue = optionalValue('saturated');
    const transValue = optionalValue('trans');
    const addedValue = optionalValue('added');
    // Untouched extras never block a macro edit here.
    // Final save drops them to unknown when they no longer fit.
    const saturatedChanged = saturatedTyped || (food !== null && baseExtras.saturatedFat !== food.saturatedFat);
    const transChanged = food !== null && baseExtras.transFat !== food.transFat;
    const addedChanged = food !== null && baseExtras.addedSugar !== food.addedSugar;
    if (scaled && changedExtraExceedsParent(saturatedChanged, saturatedValue, scaled.fat, 0.2)) {
      return 'Saturated fat cannot be more than total fat (' + Math.round(scaled.fat * 10) / 10 + ' g). Lower saturated fat or raise fat.';
    }
    if (scaled && changedExtraExceedsParent(transChanged, transValue, scaled.fat, 0.2)) {
      return 'Trans fat cannot be more than total fat (' + Math.round(scaled.fat * 10) / 10 + ' g). Lower trans fat or raise fat.';
    }
    if (scaled && changedExtraExceedsParent(addedChanged, addedValue, sugarValue ?? scaled.carbs, 0.5)) {
      return 'Added sugar cannot be more than total sugar. Lower added sugar or raise sugar.';
    }
    if (sodiumValue !== undefined && sodiumValue > estimateCapsForGrams(finalGrams).sodiumMg) {
      return 'Sodium is too high for this quantity. Lower sodium or leave it blank if unknown.';
    }
    if (!scaled || !food) return null;
    // Shared physical check: fiber plus sugar inside carbs, macros inside
    // the serving weight, and calories near nine kilocalories per gram
    // at most, with label rounding room. Blank fiber or sugar stays
    // unknown and is never checked as zero.
    const rawSaturatedFat = baseExtras.saturatedFat === undefined
      ? undefined
      : Math.round(baseExtras.saturatedFat * multiplier * 1000) / 1000;
    const saturatedEdited = baseExtras.saturatedFat !== food.saturatedFat;
    return physicalNutritionError({
      calories: scaled.calories,
      protein: scaled.protein,
      carbs: scaled.carbs,
      fat: scaled.fat,
      fiber: fiberValue,
      sugar: sugarValue,
      saturatedFat: saturatedFatForCookingStyle(
        (saturatedTyped || saturatedEdited) ? rawSaturatedFat
          : saturatedFatAfterFatEdit(rawSaturatedFat, scaled.fat, baseMacros.fat !== food.macros.fat),
        effectiveCookingStyle,
        saturatedTyped,
      ),
      sodiumMg: sodiumValue,
      servingGrams: finalGrams ?? undefined,
    }, { saturatedFatToleranceG: 0.2 });
  };
  const finalFood = (): Food | null => {
    if (!food || !scaled || !editName.trim() || !validGramQuantity || !previewBaseGrams) return null;
    const qtyText = String(Math.round(qty * 10000) / 10000);
    const unitText = unit === 'gram' ? qtyText + ' gram' : unit === 'piece' ? qtyText + (qty === 1 ? ' piece' : ' pieces') : qtyText + ' ' + baseQuantity.plateLabel.toLowerCase() + (qty === 1 ? '' : 's');
    const corrected = correctedBarcodeFood();
    const exactUntouched = multiplier === 1 && effectiveCookingStyle === 'normal';
    const fiber = baseExtras.fiber === undefined ? undefined
      : exactUntouched && baseExtras.fiber === food.fiber ? food.fiber
      : Math.round(baseExtras.fiber * multiplier * 10) / 10;
    const sugar = baseExtras.sugar === undefined ? undefined
      : exactUntouched && baseExtras.sugar === food.sugar ? food.sugar
      : Math.round(baseExtras.sugar * multiplier * 10) / 10;
    const micronutrients = Object.fromEntries(Object.entries(food.micronutrients ?? {})
      .filter(([key, value]) => !['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g'].includes(key)
        && Number.isFinite(value) && value >= 0)
      .map(([key, value]) => [key, exactUntouched ? value : Math.round(value * multiplier * 1000) / 1000]));
    if (fiber !== undefined) micronutrients.fiber_g = fiber;
    if (sugar !== undefined) micronutrients.sugar_g = sugar;
    const baseGrams = previewBaseGrams;
    const finalGrams = baseGrams
      ? exactUntouched && food.servingGrams !== undefined
        ? food.servingGrams
        : cookingStyleServingGrams(baseGrams * multiplier, effectiveCookingStyle, multiplier, baseMacros.fat * Math.max(0.000001, multiplier))
      : undefined;
    const scaledExtra = (value: number | undefined, original: number | undefined) => value === undefined
      ? undefined
      : exactUntouched && value === original ? original
        : Math.round(value * multiplier * 1000) / 1000;
    const sodiumMg = scaledExtra(baseExtras.sodiumMg, food.sodiumMg);
    if (sodiumMg !== undefined) micronutrients.sodium_mg = sodiumMg;
    const rawSaturatedFat = scaledExtra(baseExtras.saturatedFat, food.saturatedFat);
    const saturatedEdited = baseExtras.saturatedFat !== food.saturatedFat;
    const saturatedFat = saturatedFatForCookingStyle(
      (saturatedTyped || saturatedEdited) ? rawSaturatedFat
        : saturatedFatAfterFatEdit(rawSaturatedFat, scaled.fat, baseMacros.fat !== food.macros.fat),
      effectiveCookingStyle,
      saturatedTyped,
    );
    if (saturatedFat === undefined) delete micronutrients.saturated_fat_g;
    else micronutrients.saturated_fat_g = saturatedFat;
    const rawTransFat = scaledExtra(baseExtras.transFat, food.transFat);
    const transFat = rawTransFat !== undefined
      && (baseExtras.transFat !== food.transFat || rawTransFat <= scaled.fat + 0.2)
      ? rawTransFat : undefined;
    const rawAddedSugar = scaledExtra(baseExtras.addedSugar, food.addedSugar);
    const addedSugar = rawAddedSugar !== undefined
      && (baseExtras.addedSugar !== food.addedSugar || rawAddedSugar <= (sugar ?? scaled.carbs) + 0.2)
      ? rawAddedSugar : undefined;
    if (transFat === undefined) delete micronutrients.trans_fat_g;
    else micronutrients.trans_fat_g = transFat;
    if (addedSugar === undefined) delete micronutrients.added_sugar_g;
    else micronutrients.added_sugar_g = addedSugar;
    const exactMacros = exactUntouched ? {
      calories: baseMacros.calories === food.macros.calories ? food.macros.calories : scaled.calories,
      protein: baseMacros.protein === food.macros.protein ? food.macros.protein : scaled.protein,
      carbs: baseMacros.carbs === food.macros.carbs ? food.macros.carbs : scaled.carbs,
      fat: baseMacros.fat === food.macros.fat ? food.macros.fat : scaled.fat,
    } : scaled;
    const nutritionChanged = baseMacros.calories !== food.macros.calories
      || baseMacros.protein !== food.macros.protein
      || baseMacros.carbs !== food.macros.carbs
      || baseMacros.fat !== food.macros.fat
      || baseExtras.fiber !== food.fiber
      || baseExtras.sugar !== food.sugar
      || baseExtras.sodiumMg !== food.sodiumMg
      || baseExtras.saturatedFat !== food.saturatedFat
      || baseExtras.transFat !== food.transFat
      || baseExtras.addedSugar !== food.addedSugar
      || effectiveCookingStyle !== 'normal';
    const missingNutrients = missingNutrientsAfterEdit(food, fiber, sugar, saturatedFat, sodiumMg, transFat, addedSugar);
    const per100 = per100WithoutMissing(
      exactUntouched && !nutritionChanged && food.nutritionPer100g
        ? food.nutritionPer100g
        : finalGrams
        ? recalculatedPer100g(exactMacros, { fiber, sugar, sodiumMg, saturatedFat, transFat, addedSugar }, finalGrams)
        : corrected
          ? corrected.nutritionPer100g
          : nutritionChanged ? undefined : food.nutritionPer100g,
      missingNutrients,
    );
    const nutritionWarnings = packWeightChecked
      ? food.nutritionWarnings?.filter(warning => !/pack weight/i.test(warning))
      : food.nutritionWarnings;
    return {
      ...food,
      nutritionPer100g: per100,
      ...(packWeightChecked ? { needsPackWeight: undefined, nutritionWarnings, ...(food.needsPackWeight && !food.scanSourceBadges?.includes('back_label') ? { sourceName: 'AI estimate' } : {}) } : {}),
      name: editName.trim(),
      serving: !knownBaseGrams ? `${Math.round(qty * 10000) / 10000} g` : multiplier === 1
        ? food.serving
        : Math.round(multiplier * 10000) / 10000 + ' × ' + food.serving.replace(/^\s*[\d.]+\s*×\s*/, '').replace(/\s*\([^)]*\)\s*$/, '') + ' (' + unitText + ')',
      ...(baseGrams ? { servingGrams: finalGrams } : { servingGrams: undefined }),
      macros: exactMacros,
      ingredients: exactUntouched ? food.ingredients : scaleIngredientEstimates(food.ingredients, multiplier),
      fiber,
      sugar,
      sodiumMg,
      saturatedFat,
      transFat,
      addedSugar,
      ...(Object.keys(micronutrients).length ? { micronutrients } : { micronutrients: undefined }),
      missingNutrients,
      ...(food.waterMl !== undefined ? { waterMl: exactUntouched ? food.waterMl : Math.round(food.waterMl * multiplier) } : { waterMl: undefined }),
      favorite,
    };
  };
  const closePreview = (keepRefinementId?: string) => {
    previewSessionRef.current += 1;
    cancelScannerRefinements(keepRefinementId);
    if (busySessionRef.current !== 0 && busySessionRef.current !== previewSessionRef.current) {
      busySessionRef.current = 0;
      setBusy(false);
    }
    setFood(null); setEditingLog(null); setScanTarget(null); setAiHint(''); setPendingPhoto(null); pendingPhotoOwnerRef.current = null; packetPhotosOwnerRef.current = null; setPacketPhotos({}); setPacketPhotoTarget(null); setMissingBarcode(''); setFavorite(false); favoriteRoutineRef.current = null; setScanLatch(false); };

  const lookup = (code: string, barcodeType?: string) => {
    if (latch.current) return;
    let lookupCode = code;
    try {
      lookupCode = normalizeBarcodeForLookup(code, barcodeType);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'This barcode type is not supported for food lookup.');
      return;
    }
    setScanLatch(true);
    setMissingBarcode('');
    setMessage('');
    const jobOwner = accountOwnerKey;
    const target = captureScanTarget();
    const lookupSeq = ++barcodeLookupSeqRef.current;
    setBarcodeLookupRunning(true);
    const finishLookup = () => {
      if (barcodeLookupSeqRef.current === lookupSeq) setBarcodeLookupRunning(false);
    };
    const started = aiProcessing.startAiJob({
      ownerKey: jobOwner,
      key: aiJobKey('barcode', lookupCode, [`${target.date}:${target.meal}`]),
      title: 'Checking the barcode',
      detail: lookupCode,
      statuses: [
        'Hang tight. Finding the product.',
        'Checking the label macros.',
        'Almost there. Bringing you the numbers.',
      ],
      readyLabel: 'Barcode product is ready',
      resultRoute: '/log',
      task: signal => getFoodByBarcode(lookupCode, signal, { accountId: n.user?.id }),
      onResult: item => {
        finishLookup();
        if (accountOwnerRef.current !== jobOwner) return;
        openPreview(item, undefined, false, target);
        setMessage('Barcode product found. Check label numbers before saving.', 'success');
      },
      onError: error => {
        finishLookup();
        if (accountOwnerRef.current !== jobOwner) return;
        if (error instanceof BarcodeNotFoundError) {
          setMissingBarcode(error.code);
          setBarcode(error.code);
        }
        setMessage(error.message);
      },
      onCancel: () => {
        finishLookup();
        if (accountOwnerRef.current === jobOwner) setMessage('Barcode check cancelled.', 'info');
      },
    });
    if (!started) {
      finishLookup();
      setScanLatch(false);
    }
  };


  const foodFromEstimate = (estimate: ScannerEstimate, options: {
    barcodeCode?: string;
    readingLabel?: boolean;
    packet?: boolean;
    dataUri?: string;
    kind?: 'photo' | 'voice' | 'text';
  }): Food => foodFromScannerEstimate(estimate, options);

  const correctedFoodFromEstimate = (snapshot: Food, estimate: ScannerEstimate): Food => {
    const next = foodFromEstimate(estimate, {});
    return {
      ...snapshot,
      ...next,
      id: snapshot.id,
      image: snapshot.image,
      photoId: snapshot.photoId,
      generatedSpriteKey: snapshot.generatedSpriteKey,
      favorite: snapshot.favorite,
      category: snapshot.category,
      sourceName: snapshot.sourceName,
      scanSourceBadges: snapshot.scanSourceBadges,
      scanSourceConfidence: snapshot.scanSourceConfidence,
      sourceUrl: snapshot.sourceUrl,
      transcript: estimate.transcript ?? snapshot.transcript,
      fiber: next.fiber,
      sugar: next.sugar,
      sodiumMg: next.sodiumMg,
      saturatedFat: next.saturatedFat,
      transFat: next.transFat,
      addedSugar: next.addedSugar,
      needsPackWeight: next.needsPackWeight,
      nutritionWarnings: next.nutritionWarnings,
      ingredients: next.ingredients,
      missingNutrients: missingNutrientsAfterEdit({ ...snapshot, ...next, category: snapshot.category }, next.fiber, next.sugar, next.saturatedFat, next.sodiumMg, next.transFat, next.addedSugar),
      nutritionPer100g: next.nutritionPer100g,
      servingGrams: next.servingGrams,
      brand: next.brand ?? snapshot.brand,
      quantity: next.quantity,
    };
  };

  const openPacketPhotoPicker = (target: PacketPhotoTarget, gallery = false) => {
    void hapticStrongSelection();
    setPacketPhotoTarget(target);
    setLabelScan(false);
    openFoodCamera(gallery);
    setMessage(target === 'back'
      ? 'Take a clear photo of the nutrition table and pack weight on the back label.'
      : 'Take a clear photo of the front of the pack.', 'info');
  };
  const choosePacketPhotoSource = (target: PacketPhotoTarget) => {
    void hapticStrongSelection();
    Alert.alert(
      target === 'front' ? 'Replace front photo' : 'Replace back label',
      'Choose where the new photo should come from.',
      [
        { text: 'Camera', onPress: () => openPacketPhotoPicker(target, false) },
        { text: 'Gallery', onPress: () => openPacketPhotoPicker(target, true) },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };
  const removePacketPhoto = (target: PacketPhotoTarget) => {
    void hapticStrongSelection();
    const removedFrontUri = target === 'front' ? packetPhotos.front?.dataUri : undefined;
    setPacketPhotos(current => {
      const next = { ...current };
      delete next[target];
      return next;
    });
    if (target === 'front') {
      if (pendingPhotoOwnerRef.current === food?.id) {
        setPendingPhoto(null);
        pendingPhotoOwnerRef.current = null;
      }
      if (removedFrontUri) {
        setFood(current => current && current.image === removedFrontUri ? { ...current, image: undefined } : current);
      }
    }
    setMessage(target === 'front' ? 'Front photo removed.' : 'Back label removed.', 'success');
  };
  const macroPreviewFromEstimate = (estimate: ScannerEstimate) => ({
    foodName: estimate.food_name,
    serving: estimate.serving_description,
    calories: estimate.estimated_calories,
    protein: estimate.protein_g,
    carbs: estimate.carbs_g,
    fat: estimate.fat_g,
    ...(estimate.fiber_g !== undefined ? { fiber: estimate.fiber_g } : {}),
    ...(estimate.sugar_g !== undefined ? { sugar: estimate.sugar_g } : {}),
  });
  const withFastIdentity = <T,>(
    base64: string,
    task: (signal: AbortSignal) => Promise<T>,
  ) => async (signal: AbortSignal, reportIdentity: (identity: { foodName: string; description: string }) => void): Promise<T> => {
    // Stage one names the food on this same screen. Stage two keeps running
    // behind it for OCR, exact search and macros. Identity failure is silent.
    // The identity is only a temporary label while macros are pending.
    // Give it its own child signal so finishing the meal cannot leave an
    // optional image request running (or dispatch one after a slow key read).
    const identityController = new AbortController();
    const stopIdentity = () => identityController.abort();
    if (signal.aborted) stopIdentity();
    else signal.addEventListener('abort', stopIdentity, { once: true });
    try {
      void identifyMealPhoto(base64, 'image/jpeg', identityController.signal)
        .then(identity => { if (identity && !identityController.signal.aborted) reportIdentity(identity); })
        .catch(() => undefined);
      return await task(signal);
    } finally {
      signal.removeEventListener('abort', stopIdentity);
      stopIdentity();
    }
  };

  const analyzePacketPhotos = (front = packetPhotos.front, back = packetPhotos.back) => {
    if (!front || !back) return;
    void hapticStrongSelection();
    const hint = aiHint;
    setAiHint('');
    const previousFood = food;
    const sessionAtStart = previewSessionRef.current;
    const editingLogAtStart = editingLog;
    const jobOwner = accountOwnerKey;
    const target = currentScanTarget(previousFood);
    cancelScannerRefinements();
    setFood(null);
    setMessage('');
    aiProcessing.startAiJob({
      ownerKey: jobOwner,
      key: aiJobKey('packet-photo', `${scanPhotoJobId(front)}:${scanPhotoJobId(back)}`, [`${target.date}:${target.meal}`, hint, previousFood?.id]),
      title: 'Reading front and back label',
      detail: 'Matching label numbers with product nutrition.',
      statuses: [
        'Hang tight. Reading the front pack.',
        'Searching the web and reading the back label.',
        'Checking sodium, fiber, sugar and pack weight.',
      ],
      readyLabel: 'Packet result is ready',
      resultRoute: '/log',
      stayOnScreen: true,
      macroPreview: macroPreviewFromEstimate,
      task: withFastIdentity(front.base64, signal => scanPacketPhotos(
        { base64: front.base64, role: 'front' },
        { base64: back.base64, role: 'back_label' },
        hint,
        signal,
      )),
      onResult: estimate => {
        if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return;
        const item = foodFromEstimate(estimate, { packet: true, dataUri: front.dataUri });
        setPendingPhoto(front); pendingPhotoOwnerRef.current = item.id;
        setPacketPhotos({ front, back }); packetPhotosOwnerRef.current = item.id;
        openPreview(item, editingLogAtStart, true, target);
        setMessage('', 'info');
      },
      onError: error => {
        if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return;
        if (previousFood) { setFood(previousFood); setEditingLog(editingLogAtStart); setScanTarget({ foodId: previousFood.id, date: target.date, meal: target.meal }); }
        setMessage(error.message);
      },
      onCancel: () => {
        if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return;
        if (previousFood) { setFood(previousFood); setEditingLog(editingLogAtStart); setScanTarget({ foodId: previousFood.id, date: target.date, meal: target.meal }); }
        setMessage('Two photo packet check cancelled.', 'info');
      },
    });
  };

  // Background Luna refinement. The fast Gemini numbers are
  // already in the preview. Poll quietly for Luna exact
  // numbers, then update only when the user has not edited
  // nutrition, name or cooking style. A quantity change is
  // respected by scaling. A meal logged in the meantime is
  // updated only while it still carries the snapshot numbers.
  const startScannerRefinement = (
    estimate: ScannerEstimate,
    item: Food,
    target: { date: string; meal: MealType },
    photo: { base64: string; dataUri: string },
    owner: string,
  ) => {
    const refinementId = estimate.refinement_id;
    if (!refinementId) return;
    scannerRefinementsRef.current.get(item.id)?.controller.abort();
    const record: PendingScannerRefinement = { controller: new AbortController(), owner, original: item, target, photo };
    scannerRefinementsRef.current.set(item.id, record);
    const current = () => accountOwnerRef.current === owner && scannerRefinementsRef.current.get(item.id) === record;
    void (async () => {
      try {
        const deadline = Date.now() + 35000;
        while (Date.now() < deadline) {
          await waitForScannerRefinementTick(record.controller.signal);
          if (!current() || Date.now() >= deadline
            || (!record.adding && previewStateRef.current?.food?.id !== item.id)) return;
          const result = await pollMealPhotoRefinement(refinementId, record.controller.signal);
          if (!current() || Date.now() >= deadline) return;
          if (result.status === 'pending') continue;
          if (result.status !== 'done') return;
          const refinedBase = { ...foodFromEstimate(result.estimate, { dataUri: photo.dataUri }), name: item.name };
          if (record.adding) {
            if (record.adding.edited) return;
            let log: FoodLog;
            try { log = await record.adding.promise; } catch { return; }
            if (!current()) return;
            const logged = logsRef.current.find(entry => entry.id === log.id);
            if (!logged || !loggedMealUnchanged(record.adding.snapshot, logged)) return;
            const mult = refinedMultiplier(item, refinedBase, record.adding.multiplier);
            await updateFoodLogRef.current(log.id, scaledRefinedFood(logged, refinedBase, mult));
            if (current()) {
              setMessage('Meal numbers updated with the slower exact check.', 'info');
            }
            return;
          }
          const state = previewStateRef.current;
          if (!state || state.food?.id !== item.id) return;
          const edited = refinementNutritionEdited(item, {
            name: state.editName,
            baseMacros: state.baseMacros,
            ...state.baseExtras,
            cookingStyle: state.cookingStyle,
          });
          if (edited) return;
          // Reopening the form also changes its session, which would
          // invalidate an in-flight correction or bookmark.
          if (busySessionRef.current === previewSessionRef.current) return;
          const expected = formatInputs(state.baseMacros, state.multiplier, state.cookingStyle, state.baseExtras, isPackagedFood(state.food));
          if (refinementDraftEdited(state.macroInputs, expected, state.qtyText, state.qty)) return;
          const refinedItem = { ...refinedBase, id: item.id, favorite: state.favorite };
          setPendingPhoto(photo);
          pendingPhotoOwnerRef.current = refinedItem.id;
          if (packetPhotosOwnerRef.current === item.id) packetPhotosOwnerRef.current = refinedItem.id;
          openPreview(refinedItem, undefined, true, target, {
            multiplier: refinedMultiplier(item, refinedBase, state.multiplier),
            unit: state.unit,
            cookingStyle: state.cookingStyle,
            favorite: state.favorite,
          });
          if (state.correction) setCorrection(state.correction);
          setMessage('Numbers updated with the slower exact check. Check quantity before saving.', 'info');
          return;
        }
      } catch {
        // Refinement is silent. Fast numbers stay.
      } finally {
        if (scannerRefinementsRef.current.get(item.id) === record) {
          scannerRefinementsRef.current.delete(item.id);
        }
      }
    })();
  };

  const analyzePhoto = (base64: string, dataUri: string) => {
    const barcodeCode = missingBarcode;
    const readingLabel = Boolean(barcodeCode || labelScan);
    const hint = aiHint;
    setAiHint('');
    const jobOwner = accountOwnerKey;
    const target = captureScanTarget();
    setMessage('');
    aiProcessing.startAiJob({
      ownerKey: jobOwner,
      key: aiJobKey(readingLabel ? 'barcode-label' : 'food-photo', `${barcodeCode}:${scanPhotoJobId(foodCamera)}`, [`${target.date}:${target.meal}`, readingLabel ? undefined : hint]),
      title: readingLabel ? 'Reading the packet label' : 'Understanding your meal',
      detail: barcodeCode ? `Barcode ${barcodeCode}` : readingLabel ? 'Reading the printed nutrition table.' : 'Estimating the portion and macros from your photo.',
      statuses: readingLabel ? [
        'Hang tight. Reading the label numbers.',
        'Matching the serving and macros.',
        'Almost there. Bringing you the printed numbers.',
      ] : [
        'Hang tight. Loading the macros.',
        'Identifying everything on the plate.',
        'Estimating the portion and calories.',
        'Almost there. Bringing you protein, carbs and fat.',
      ],
      readyLabel: readingLabel ? 'Label result is ready' : 'Meal macros are ready',
      resultRoute: '/log',
      stayOnScreen: true,
      macroPreview: macroPreviewFromEstimate,
      // AI label reading is the last barcode fallback. It runs only after the
      // saved list and Open Food Facts had no usable record for this barcode.
      // A back label gets one model call only. Fast identity stays for a
      // meal photo and for the front photo of a packet.
      task: readingLabel
        ? (signal: AbortSignal) => scanBarcodeLabelPhoto(base64, barcodeCode, 'image/jpeg', signal)
        : withFastIdentity(base64, signal => scanMealPhoto(base64, 'image/jpeg', hint, signal)),
      onResult: estimate => {
        if (accountOwnerRef.current !== jobOwner) return;
        const item = foodFromEstimate(estimate, {
          barcodeCode: barcodeCode || undefined,
          readingLabel,
          dataUri,
        });
        setPendingPhoto({ base64, dataUri }); pendingPhotoOwnerRef.current = item.id;
        const isBackLabel = readingLabel || item.scanFoodType === 'back_label' || item.scanSourceBadges?.includes('back_label');
        if (isBackLabel) {
          setPacketPhotos({ back: { base64, dataUri } }); packetPhotosOwnerRef.current = item.id;
        } else if (item.scanFoodType !== 'mixed' && (estimate.needs_pack_weight || estimate.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts'))) {
          setPacketPhotos({ front: { base64, dataUri } }); packetPhotosOwnerRef.current = item.id;
        } else {
          setPacketPhotos({}); packetPhotosOwnerRef.current = null;
        }
        openPreview(item, undefined, false, target);
        if (!isBackLabel) startScannerRefinement(estimate, item, target, { base64, dataUri }, jobOwner);
        setLabelScan(false);
        setMessage('', 'info');
      },
      onError: error => { if (accountOwnerRef.current === jobOwner) setMessage(error.message); },
      onCancel: () => { if (accountOwnerRef.current === jobOwner) setMessage('AI photo check cancelled.', 'info'); },
    });
  };

  const mealSelector = <View style={{ gap: 8 }}>
    <Text style={s.sub}>Meal picked by time of day. Tap to change.</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {MEALS.map(m => <StampChip key={m.id} label={m.label} selected={meal === m.id} onPress={() => setMeal(m.id)} />)}
    </View>
  </View>;

  const isLiked = (item: Food) => Boolean(findOriginalRoutine(item));
  const toggleLike = async (item: Food) => {
    void hapticButtonPress();
    const existing = findOriginalRoutine(item);
    try {
      if (existing) { await n.removeSavedFood(existing.id); setMessage(`${item.name} removed from Saved.`, 'success'); }
      else { await n.saveRoutine(item.name, [item], meal); setMessage(`${item.name} added to Saved ❤️`, 'success'); }
    } catch { setMessage('Could not save. Please try again.'); }
  };
  const heartButton = (item: Food) => {
    const liked = isLiked(item);
    return (
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${item.name}` : `Like and save ${item.name}`}
      onPress={() => void toggleLike(item)} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Heart size={22} color={liked ? '#FF4D6D' : C.muted} fill={liked ? '#FF4D6D' : 'transparent'} />
    </FeedbackPressable>
    );
  };

  const openPreviewRef = useRef(openPreview);
  openPreviewRef.current = openPreview;
  const toggleLikeRef = useRef(toggleLike);
  toggleLikeRef.current = toggleLike;
  const stablePreview = useCallback((item: Food) => openPreviewRef.current(item), []);
  const stableToggleLike = useCallback((item: Food) => { void toggleLikeRef.current(item); }, []);
  const foodRow = useCallback((item: Food, note?: string) => (
    <MemoFoodSearchRow
      key={item.id + item.name}
      item={item}
      note={note}
      liked={isLiked(item)}
      onPreview={stablePreview}
      onToggleLike={stableToggleLike}
    />
  // isLiked reads the current saved foods.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [findSavedRoutine, stablePreview, stableToggleLike]);

  const addFlow = mode !== null && <>
    <View style={[s.row, { flexWrap: 'wrap' }]}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Back to Nutrition" onPress={() => { void hapticTabSelect(); previewSessionRef.current += 1; closeFoodCamera(); setMode(null); setMissingBarcode(''); setMessage(''); }}
        style={{ maxWidth: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
        <ChevronLeft color={C.text} size={17} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Nutrition</Text>
      </FeedbackPressable>
      <Text style={s.sub}>Adding to {mealLabel(meal)} · {n.selectedDate === today ? 'Today' : n.selectedDate}</Text>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {([['Photo', Camera], ['Voice', Sparkles], ['Search', Search], ['Barcode', ScanBarcode]] as const).map(([id, Icon]) =>
        <FeedbackPressable key={id} accessibilityRole="tab" accessibilityLabel={id} accessibilityState={{ selected: mode === id }}
          onPress={() => { void hapticTabSelect(); switchAddMode(id); setMissingBarcode(''); setScanLatch(false); setMessage(''); }}
          style={{ flexGrow: 1, flexBasis: compact ? '47%' : '22%', minWidth: 0, minHeight: 48, flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', paddingVertical: 12, borderRadius: 14, backgroundColor: mode === id ? C.text : C.cardInner, borderColor: mode === id ? C.text : C.line, borderWidth: 1 }}>
          <Icon size={16} color={mode === id ? C.bg : C.text} />
          <Text style={{ fontSize: 12, color: mode === id ? C.bg : C.text, fontWeight: '600' }}>{id}</Text>
        </FeedbackPressable>)}
    </View>
    {mealSelector}
    {!!message && <FeedbackBanner kind={messageKind} message={message} />}
    <MealAddStatusPill status={n.mealAddStatus} onDismiss={n.dismissMealAddStatus} />

    {modeTransitioning && <View style={{ minHeight: 240 }} />}
    {!modeTransitioning && mode === 'Search' && <FoodSearchPanel
      key={accountOwnerKey}
      onSearchLayout={rememberSearchLayout}
      onSearchFocus={revealSearchInput}
      indianFoods={indianFoods}
      recentFoods={n.recentFoods}
      savedFoods={n.savedFoods}
      busy={busy}
      renderFoodRow={foodRow}
      savedAddingIds={savedAddingIds}
      onAddSaved={routine => {
        const key = savedAddPrefix + routine.id;
        if (savedAddViewRef.current !== savedAddView || !savedAddScope.guard.tryStart(key)) return;
        void hapticStrongSelection(); setMessage('');
        setSavedPending(current => {
          if (savedAddViewRef.current?.scope !== savedAddScope) return current;
          return { scope: savedAddScope, keys: new Set(current?.scope === savedAddScope ? current.keys : []).add(key) };
        });
        void n.addSavedFood(routine.id, n.selectedDate, { meal })
          .catch(error => {
            if (savedAddViewRef.current === savedAddView) setMessage(error instanceof Error ? error.message : 'Could not save. Food removed. Totals restored.');
          })
          .finally(() => {
            savedAddScope.guard.finish(key);
            if (savedAddViewRef.current?.scope !== savedAddScope) return;
            setSavedPending(current => {
              if (savedAddViewRef.current?.scope !== savedAddScope || current?.scope !== savedAddScope || !current.keys.has(key)) return current;
              const keys = new Set(current.keys); keys.delete(key);
              return keys.size ? { scope: savedAddScope, keys } : null;
            });
          });
      }}
      onManual={() => setMode('QuickAdd')}
      onPackagedSearch={(searchText, onFound, isCurrent) => {
        Keyboard.dismiss();
        setMessage('');
        const jobOwner = accountOwnerKey;
        aiProcessing.startAiJob({
          ownerKey: jobOwner,
          key: aiJobKey('packaged-search', searchText),
          title: 'Finding packaged food',
          detail: searchText,
          statuses: ['Hang tight. Checking products in India.', 'Matching the label macros.', 'Almost there.'],
          readyLabel: 'Packaged food results are ready',
          resultRoute: '/log',
          task: signal => searchFoods(searchText, signal, n.user?.id),
          onResult: found => { if (accountOwnerRef.current !== jobOwner || !isCurrent()) return; onFound(found); if (!found.length) setMessage('No packaged products found. Try another name.', 'info'); },
          onError: error => { if (accountOwnerRef.current === jobOwner && isCurrent()) setMessage(error.message); },
          onCancel: () => { if (accountOwnerRef.current === jobOwner && isCurrent()) setMessage('Packaged food search cancelled.', 'info'); },
        });
      }}
      onAiLog={mealText => {
        // The diary deliberately persists taps while typing. Blur the search
        // field before presenting the foreground AI processing sheet.
        Keyboard.dismiss();
        setMessage('');
        const jobOwner = accountOwnerKey;
        const target = captureScanTarget();
        aiProcessing.startAiJob({
          ownerKey: jobOwner,
          key: aiJobKey('food-text', mealText, [`${target.date}:${target.meal}`]),
          title: 'Understanding your meal',
          detail: mealText,
          statuses: [
            'Hang tight. Loading the macros.',
            'Identifying the food and quantity.',
            'Working out calories, protein, carbs and fat.',
            'Almost there. Bringing you the result.',
          ],
          readyLabel: 'Meal macros are ready',
          resultRoute: '/log',
          task: signal => estimateVoiceMeal({ text: mealText, typedMeal: true }, signal),
          onResult: estimate => { if (accountOwnerRef.current === jobOwner) openPreview(foodFromEstimate(estimate, { kind: 'text' }), undefined, false, target); },
          onError: error => { if (accountOwnerRef.current === jobOwner) setMessage(error.message); },
          onCancel: () => { if (accountOwnerRef.current === jobOwner) setMessage('AI meal check cancelled.', 'info'); },
        });
      }}
      emptyContent={<Deferred cacheKey="log-search-library" minHeight={640}>
        {!!n.savedFoods.length && <><Text style={s.label}>Saved meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.savedFoods.slice(0, 10).map(routine => {
              const routineMacros = sumMacros(routine.foods);
              return <FeedbackPressable key={routine.id} accessibilityRole="button" accessibilityLabel={'Preview saved ' + routine.name}
              onPress={() => openPreview(combineFoods(routine.name, routine.foods))}
              onLongPress={() => Alert.alert('Remove from Saved?', routine.name, [{ text: 'Keep it', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void n.removeSavedFood(routine.id).catch(error => setMessage(error instanceof Error ? error.message : 'Could not remove from Saved. Please try again.')) }])}
              style={{ width: 138, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={54} />}
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{routine.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(routineMacros.calories)} kcal · P {formatMacroGrams(routineMacros.protein)}</Text>
            </FeedbackPressable>;
            })}
          </ScrollView></>}
        {!!n.recentFoods.length && <><Text style={s.label}>Recent meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.recentFoods.slice(0, 10).map(item => <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityLabel={'Preview recent ' + item.name}
              onPress={() => openPreview(item)} onLongPress={() => void toggleLike(item)}
              style={{ width: 138, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              <PrivateMealPhoto food={item} size={54} />
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{item.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(item.macros.calories)} kcal · P {formatMacroGrams(item.macros.protein)} · quantity 1.0</Text>
            </FeedbackPressable>)}
          </ScrollView></>}
        <FoodLibrary meal={meal} onPreview={openPreview} onTabChange={setLibraryTab} />
        {libraryTab === 'Discover' && <Text style={s.sub}>Long press a food or tap the heart to add it to Saved ❤️</Text>}

      </Deferred>}
    />}

    {!modeTransitioning && mode === 'Voice' && <VoiceMealCard
      key={n.user?.id ?? 'guest'}
      meal={meal}
      onMealChange={setMeal}
      onPreview={openPreview}
      onAdd={(foodToAdd, mealAtTap) => {
        setMessage('');
        const item = { ...foodToAdd, generatedImagePending: foodToAdd.source === 'ai_scan' && !foodToAdd.image && !foodToAdd.photoId && !foodToAdd.generatedSpriteKey && !preferLocalFoodSprite(foodToAdd) };
        const addPromise = n.addFood(item, mealAtTap, n.selectedDate);
        queueGeneratedFoodImage(item, addPromise);
        void addPromise
          .then(() => setMessage(`Added to ${mealLabel(mealAtTap)}.`, 'success'))
          .catch(error => setMessage(error instanceof Error ? error.message : 'Could not save. Food removed. Totals restored.'));
      }}
    />}

    {mode === 'QuickAdd' && <Card>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Back to search" onPress={() => {
        const typed = Object.values(quick).some(value => value.trim().length > 0);
        const leave = () => { void hapticTabSelect(); setMode('Search'); setMessage(''); };
        if (!typed) { leave(); return; }
        if (Platform.OS === 'web') { if (window.confirm('Discard what you typed?')) leave(); return; }
        Alert.alert('Discard typed food?', 'What you typed will be removed.', [
          { text: 'Keep typing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: leave },
        ]);
      }} style={{ maxWidth: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
        <ChevronLeft color={C.text} size={17} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Back</Text>
      </FeedbackPressable>
      <Text style={s.label}>{missingBarcode ? 'Add this product from its label' : 'Enter manually'}</Text>
      <Text style={s.sub}>{missingBarcode ? 'Barcode ' + missingBarcode + ' will be saved on this phone. Next scan will find it instantly.' : 'Nutrition for one serving. You can edit every number again in the preview.'}</Text>
      {(['name', 'brand', 'quantity', 'servingGrams', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'saturatedFat'] as const).map(k =>
        <Field key={k} label={{ name: 'Food name', brand: 'Brand (optional)', quantity: 'Pack quantity (optional)', servingGrams: 'Serving grams', calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)', fiber: 'Fiber (g, optional)', sugar: 'Sugar (g, optional)', sodium: 'Sodium (mg, optional)', saturatedFat: 'Saturated fat (g, optional)' }[k]}
          value={quick[k]} onChange={v => setQuick({ ...quick, [k]: v })} keyboard={!['name', 'brand', 'quantity'].includes(k)} />)}
      <Button title="Preview nutrition" onPress={() => {
        const vals = [quick.calories, quick.protein, quick.carbs, quick.fat];
        if (!quick.name.trim() || quick.name.trim().length > 300 || quick.brand.trim().length > 300 || quick.quantity.trim().length > 200) {
          setMessage('Add a food name up to 300 characters. Brand and pack quantity must stay short.'); return;
        }
        // Caps scale with the typed serving grams when they are a
        // valid known weight, so an honest 5 kg pack typed by hand
        // passes. Blank or invalid serving grams keeps the old caps
        // here and still gets its own message below.
        const typedServingGrams = quick.servingGrams.trim() ? parseDecimalInput(quick.servingGrams) : undefined;
        const quickCalories = parseDecimalInput(quick.calories);
        const quickProtein = parseDecimalInput(quick.protein);
        const quickCarbs = parseDecimalInput(quick.carbs);
        const quickFat = parseDecimalInput(quick.fat);
        const quickCaps = estimateCapsForGrams(
          typedServingGrams !== undefined && Number.isFinite(typedServingGrams)
            && typedServingGrams >= 1 && typedServingGrams <= 5000
            ? typedServingGrams : 0,
        );
        if (vals.some(v => !v.trim() || !Number.isFinite(parseDecimalInput(v)) || parseDecimalInput(v) < 0) ||
          quickCalories > quickCaps.calories ||
          [quickProtein, quickCarbs, quickFat].some(v => v > quickCaps.macro)) {
          // True zero is valid for water and black coffee. Blank and
          // invalid values above still fail.
          setMessage('Calories must be up to ' + Math.round(quickCaps.calories) + ' kcal. Protein and carbs and fat must each be up to ' + Math.round(quickCaps.macro) + ' g.'); return;
        }
        const servingGrams = typedServingGrams;
        if (servingGrams !== undefined && (!Number.isFinite(servingGrams) || servingGrams < 1 || servingGrams > 5000)) {
          setMessage('Serving grams must be between 1 and 5000. Leave it blank if unknown.'); return;
        }
        const optionalValues = {
          fiber: quick.fiber.trim() ? parseDecimalInput(quick.fiber) : undefined,
          sugar: quick.sugar.trim() ? parseDecimalInput(quick.sugar) : undefined,
          sodium: quick.sodium.trim() ? parseDecimalInput(quick.sodium) : undefined,
          saturatedFat: quick.saturatedFat.trim() ? parseDecimalInput(quick.saturatedFat) : undefined,
        };
        if (Object.values(optionalValues).some(v => v !== undefined && (!Number.isFinite(v) || v < 0))) {
          setMessage('Optional nutrients must be valid numbers or left blank if unknown.'); return;
        }
        const gramLimit = servingGrams ?? 3000;
        const overGramLimit = ([
          ['Fiber', optionalValues.fiber],
          ['Sugar', optionalValues.sugar],
          ['Saturated fat', optionalValues.saturatedFat],
        ] as const).find(([, value]) => value !== undefined && value > gramLimit);
        if (overGramLimit) {
          setMessage(servingGrams
            ? overGramLimit[0] + ' cannot be more than the serving weight (' + servingGrams + ' g). Lower it or raise serving grams.'
            : overGramLimit[0] + ' must be up to 3000 g. Lower it or leave it blank if unknown.');
          return;
        }
        if (optionalValues.saturatedFat !== undefined && optionalValues.saturatedFat > quickFat + 0.1) {
          setMessage('Saturated fat cannot be more than total fat.'); return;
        }
        if (fiberExceedsCarbs(optionalValues.fiber, quickCarbs)) {
          setMessage('Fiber cannot be more than total carbs (' + quick.carbs + ' g). Lower fiber or raise carbs.'); return;
        }
        if (optionalValues.sugar !== undefined && optionalValues.sugar > quickCarbs + 0.5) {
          setMessage('Sugar cannot be more than total carbs (' + quick.carbs + ' g). Lower sugar or raise carbs.'); return;
        }
        const sodiumLimit = servingGrams ? servingGrams * 1000 : 100000;
        if (optionalValues.sodium !== undefined && optionalValues.sodium > sodiumLimit) {
          setMessage(servingGrams ? 'Sodium cannot be more than the serving weight.' : 'Sodium must be up to 100000 mg.'); return;
        }
        // Shared physical check with the preview and scanner. Blank
        // optional nutrients stay unknown and are never checked as zero.
        const physicalError = physicalNutritionError({
          calories: quickCalories,
          protein: quickProtein,
          carbs: quickCarbs,
          fat: quickFat,
          fiber: optionalValues.fiber,
          sugar: optionalValues.sugar,
          saturatedFat: optionalValues.saturatedFat,
          sodiumMg: optionalValues.sodium,
          servingGrams,
        });
        if (physicalError) { setMessage(physicalError); return; }
        const macros = { calories: quickCalories, protein: quickProtein, carbs: quickCarbs, fat: quickFat };
        // Blank fiber or sugar stays unknown. A same-name catalogue entry
        // is a different portion and must not fill these numbers.
        const manualFiber = optionalValues.fiber;
        const manualSugar = optionalValues.sugar;
        const per100 = servingGrams ? 100 / servingGrams : undefined;
        openPreview({
          id: missingBarcode ? 'off-' + missingBarcode : 'manual-' + Date.now(),
          name: quick.name.trim(),
          ...(quick.brand.trim() ? { brand: quick.brand.trim() } : {}),
          ...(quick.quantity.trim() ? { quantity: quick.quantity.trim() } : {}),
          ...(missingBarcode ? { barcode: missingBarcode, category: 'Packaged food', sourceName: 'Your packet label' } : {}),
          serving: servingGrams ? servingGrams + ' g' : '1 serving',
          ...(servingGrams ? { servingGrams } : {}),
          source: missingBarcode ? 'barcode' : 'manual',
          macros,
          ...(manualFiber !== undefined ? { fiber: manualFiber } : {}),
          ...(manualSugar !== undefined ? { sugar: manualSugar } : {}),
          ...(optionalValues.sodium !== undefined ? { sodiumMg: optionalValues.sodium } : {}),
          ...(optionalValues.saturatedFat !== undefined ? { saturatedFat: optionalValues.saturatedFat } : {}),
          ...(() => {
            const missing = [
              ...(manualFiber === undefined ? ['fiber'] : []),
              ...(manualSugar === undefined ? ['sugar'] : []),
              ...(optionalValues.sodium === undefined ? ['sodium'] : []),
              ...(optionalValues.saturatedFat === undefined ? ['saturated fat'] : []),
            ];
            return missing.length ? { missingNutrients: missing } : {};
          })(),
          ...(per100 ? { nutritionPer100g: {
            calories: Math.round(macros.calories * per100),
            protein: Math.round(macros.protein * per100 * 10) / 10,
            carbs: Math.round(macros.carbs * per100 * 10) / 10,
            fat: Math.round(macros.fat * per100 * 10) / 10,
            ...(manualFiber !== undefined ? { fiber: Math.round(manualFiber * per100 * 10) / 10 } : {}),
            ...(manualSugar !== undefined ? { sugar: Math.round(manualSugar * per100 * 10) / 10 } : {}),
            ...(optionalValues.sodium !== undefined ? { sodiumMg: Math.round(optionalValues.sodium * per100) } : {}),
            ...(optionalValues.saturatedFat !== undefined ? { saturatedFat: Math.round(optionalValues.saturatedFat * per100 * 10) / 10 } : {}),
          } } : {}),
        });
      }} />
    </Card>}

    {!modeTransitioning && (mode === 'Photo' || mode === 'Barcode') && <Card>
      <Text style={s.label}>{mode === 'Barcode' ? 'Scan. Check. Enjoy.' : 'Photo meal'}</Text>
      <Text style={s.sub}>{mode === 'Barcode' ? 'Point your camera at a product barcode.' : 'Take a photo or pick one from your gallery. AI recognizes the food, then you confirm quantity.'}</Text>
      {mode === 'Photo' && <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['Gallery', Images, 'Pick a meal photo'], ['Camera', Camera, 'Take a fresh photo']] as const).map(([label, Icon, note]) =>
          <FeedbackPressable key={label} accessibilityRole="button" accessibilityLabel={'Choose ' + label.toLowerCase()}
            onPress={() => { void hapticTabSelect(); setMissingBarcode(''); setLabelScan(false); openFoodCamera(label === 'Gallery'); }}
            style={{ flex: 1, minWidth: 0, minHeight: 112, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 14, gap: 8 }}>
            <Icon color={C.text} size={27} />
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '900' }}>{label}</Text>
            <Text style={{ color: C.muted, fontSize: 12, fontWeight: '600' }}>{note}</Text>
          </FeedbackPressable>)}
      </View>}
      {mode === 'Barcode' && <>
        {!permission?.granted
          ? <Button title="Enable camera" onPress={() => void requestPermission().then(p => { if (!p.granted) setMessage('Camera access is disabled. Enable it in device settings, or use search.'); })} />
          : focused && !food ? <CameraView ref={camera} style={{ height: tiny ? 292 : 340, width: '100%', borderRadius: 18, overflow: 'hidden' }} facing={facing}
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'] }}
              onBarcodeScanned={!busy ? e => lookup(e.data, e.type) : undefined} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <StampChip label={facing === 'back' ? 'Back camera' : 'Front camera'} selected={facing === 'front'} onPress={() => setFacing(f => f === 'back' ? 'front' : 'back')} />
        </View>
      </>}
      {mode === 'Barcode' && scanLatched && !busy && !barcodeLookupRunning && <Button title="Scan another barcode" secondary onPress={() => { setScanLatch(false); setMessage('Point your camera at a barcode to try again.', 'info'); }} />}
      {mode === 'Barcode' && <>
        <Field label="Or enter barcode manually" value={barcode} onChange={setBarcode} keyboardType="number-pad" />
        <Button title="Look up barcode" disabled={!barcode.trim() || busy} onPress={() => { setScanLatch(false); lookup(barcode); }} />
        <Text style={[s.sub, { fontSize: 12 }]}>Product data: Open Food Facts contributors, Open Database License. Always check the packet label.</Text>
        {!!missingBarcode && <View style={{ gap: 10, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 16 }}>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>Product not found yet</Text>
          <Text style={{ color: C.muted, fontSize: 13, fontWeight: '600' }}>Not found in your saved list or Open Food Facts. Last step: AI will read the nutrition label on the packet. Barcode {missingBarcode} will be remembered on this phone.</Text>
          <Button title="AI read nutrition label photo" onPress={() => {
            setAiHint('');
            setLabelScan(true);
            setMode('Photo');
            openFoodCamera(false);
            setMessage('Take a clear photo of the nutrition table on the packet. AI will read the printed numbers.', 'info');
          }} />
          <Button title="Enter label numbers manually" secondary onPress={() => setMode('QuickAdd')} />
          <Button title="Search product by name" secondary onPress={() => setMode('Search')} />
        </View>}
      </>}
    </Card>}
    {busy && <ActivityIndicator color={C.text} />}
  </>;

  const nutritionBorder = C.line;

  // Flat, static progress tracks: no per-nutrient Animated.Value or timer.
  const nutritionTrack = (label: string, fraction: number, color: string, spoken: string, missing = false) => {
    const fill = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    return <View
      accessible
      accessibilityRole={missing ? undefined : 'progressbar'}
      accessibilityLabel={label}
      accessibilityValue={missing ? { text: spoken } : { min: 0, max: 100, now: Math.round(fill * 100), text: spoken }}
      style={{ height: 5, backgroundColor: C.cardInner, borderRadius: 4, overflow: 'hidden' }}>
      {!missing && fill > 0 && <View style={{ height: 5, borderRadius: 4, backgroundColor: color, width: `${fill * 100}%` }} />}
    </View>;
  };
  const nutrientCard = (label: string, value: string, target: string, fraction: number, color: string, icon: React.ReactNode, status: 'complete' | 'partial' | 'missing' = 'complete', estimated = false) => {
    const display = status === 'missing' ? '—' : (estimated ? '≈' : '') + value + (status === 'partial' ? '*' : '');
    const spoken = status === 'missing' ? 'Not available' : (estimated ? status === 'partial' ? 'Estimated partial total ' : 'Estimated ' : status === 'partial' ? 'At least ' : '') + value;
    return <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minWidth: 0, paddingVertical: 9, borderBottomColor: nutritionBorder, borderBottomWidth: StyleSheet.hairlineWidth }}>
      <View style={{ width: 28, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{icon}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 8, rowGap: 3 }}>
          <Text style={{ color: C.text, fontWeight: '700', fontSize: 14, lineHeight: 20, flexShrink: 1 }}>{label}</Text>
          <Text style={{ color: status === 'missing' ? C.muted : color, fontWeight: '700', fontSize: 15, lineHeight: 20, fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' }}>{display}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '500' }}> / {target}</Text></Text>
        </View>
        <View style={{ width: '48%', minWidth: 70 }}>{nutritionTrack(label, fraction, color, spoken + ', ' + target, status === 'missing')}</View>
      </View>
    </View>;
  };

  const runRef = useRef(run);
  runRef.current = run;
  const setFastingTarget = useCallback((target: number) => {
    void n.updateAppSettings({ fastingTargetHours: target });
  }, [n.updateAppSettings]);
  const fasting = mode === null && n.appSettings.fastingTracker ? (
    <FastingTrackerCard
      active={focused && logForeground}
      dayCutoffHour={n.appSettings.dayCutoffHour}
      fastTarget={fastTarget}
      logs={n.logs}
      selectedDate={n.selectedDate}
      today={today}
      onSetTarget={setFastingTarget}
    />
  ) : null;

  const nutritionDateStrip = useMemo(() => (mode === null ? <ScrollView
    ref={dateStripRef}
    horizontal
    showsHorizontalScrollIndicator={false}
    style={tabletLandscape ? { width: '100%' } : undefined}
    contentContainerStyle={{ gap: tabletLandscape ? 6 : 8, paddingRight: tabletLandscape ? 0 : 8, width: tabletLandscape ? '100%' : undefined }}>
    {Array.from({ length: 14 }, (_, i) => shiftDate(today, i - 13)).map(date => {
      const selected = date === n.selectedDate;
      const day = parseLocalDate(date);
      return <FeedbackPressable key={date} accessibilityRole="button" accessibilityLabel={'Select ' + date} accessibilityState={{ selected }}
        onPress={() => { void (tabletLandscape ? hapticStrongSelection() : hapticRingTick()); n.setSelectedDate(date); setMessage(''); }}
        style={{ flex: tabletLandscape ? 1 : undefined, width: tabletLandscape ? undefined : 54, minWidth: tabletLandscape ? 64 : undefined, alignItems: 'center', justifyContent: 'center', minHeight: 52, gap: 3, paddingVertical: 6, borderBottomWidth: selected ? 2 : StyleSheet.hairlineWidth, borderBottomColor: selected ? C.text : nutritionBorder }}>
        <Text style={{ color: selected ? C.text : C.muted, fontSize: 11, fontWeight: selected ? '700' : '500' }}>{date === today ? 'Today' : WEEKDAY_SHORT[day.getDay()]}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: selected ? C.text : C.muted, fontSize: 13, fontWeight: selected ? '700' : '600', fontVariant: ['tabular-nums'] }}>{day.getDate()} {MONTH_SHORT[day.getMonth()]}</Text>
      </FeedbackPressable>;
    })}
  </ScrollView> : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [mode, n.selectedDate, n.setSelectedDate, nutritionBorder, setMessage, tabletLandscape, themeMode, today]);

  const fiberRow = micros.rows.find(row => row.key === 'fiber_g');
  const sugarRow = micros.rows.find(row => row.key === 'sugar_g');
  const sodiumRow = micros.rows.find(row => row.key === 'sodium_mg');
  const fiberStatus = !fiberRow?.known ? 'missing' : fiberRow.coveragePct < 100 ? 'partial' : 'complete';
  const sugarStatus = !sugarRow?.known ? 'missing' : sugarRow.coveragePct < 100 ? 'partial' : 'complete';
  const waterStatus = waterUnavailable ? 'missing' : entriesWaterFloor ? 'partial' : 'complete';
  const sodiumStatus = !sodiumRow?.known ? 'missing' : sodiumRow.coveragePct < 100 ? 'partial' : 'complete';
  const sodiumLimit = sodiumRow?.rda ?? 2300;
  const sodiumTotal = sodiumRow?.value ?? 0;
  const hasPartialNutrition = [fiberStatus, sugarStatus, waterStatus, sodiumStatus].includes('partial');
  const hasMissingNutrition = [fiberStatus, sugarStatus, waterStatus, sodiumStatus].includes('missing');
  const hasEstimatedNutrition = Boolean(fiberRow?.estimated || sugarRow?.estimated || sodiumRow?.estimated);
  const caloriesTarget = 'of ' + selectedGoals.calories.toLocaleString() + ' kcal · ' + (total.calories > selectedGoals.calories ? Math.round(total.calories - selectedGoals.calories).toLocaleString() + ' over' : Math.round(selectedGoals.calories - total.calories).toLocaleString() + ' left');
  const caloriesDisplay = Math.round(total.calories).toLocaleString() + ' kcal';
  const saltColor = sodiumRow?.known && sodiumTotal >= sodiumLimit ? C.coral : C.lavender;
  const nutritionSummaryCards = mode === null ? <View style={{ gap: 2 }}>
    <View style={{ gap: 5, paddingBottom: 14 }}>
      <Text style={[s.sub, { fontSize: 13, fontWeight: '600' }]}>Calories</Text>
      <Text style={{ color: C.text, fontSize: 34, lineHeight: 41, letterSpacing: -1.4, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{caloriesDisplay}</Text>
      <Text style={[s.sub, { fontSize: 13, lineHeight: 18 }]}>{caloriesTarget}</Text>
      <View style={{ paddingTop: 4 }}>{nutritionTrack('Calories', selectedGoals.calories ? total.calories / selectedGoals.calories : 0, C.blue, caloriesDisplay + ', ' + caloriesTarget)}</View>
    </View>
    {nutrientCard('Protein', formatMacroGrams(total.protein), formatMacroGrams(selectedGoals.protein), selectedGoals.protein ? total.protein / selectedGoals.protein : 0, C.peach, <BicepsFlexed size={25} color={C.peach} strokeWidth={1.8} />)}
    {nutrientCard('Carbs', formatMacroGrams(total.carbs), formatMacroGrams(selectedGoals.carbs), selectedGoals.carbs ? total.carbs / selectedGoals.carbs : 0, C.blue, <Soup size={25} color={C.blue} strokeWidth={1.8} />)}
    {nutrientCard('Fat', formatMacroGrams(total.fat), formatMacroGrams(selectedGoals.fat), selectedGoals.fat ? total.fat / selectedGoals.fat : 0, C.yellow, <Droplet size={25} color={C.yellow} strokeWidth={1.8} />)}
    {nutrientCard('Fiber', formatMacroGrams(micros.fiberG), formatMacroGrams(fiberGoal), fiberGoal ? micros.fiberG / fiberGoal : 0, C.green, <Leaf size={25} color={C.green} strokeWidth={1.8} />, fiberStatus, Boolean(fiberRow?.estimated))}
    {nutrientCard('Sugar', formatMacroGrams(micros.sugarG), '50 g guide', micros.sugarG / 50, C.pink, <Boxes size={25} color={C.pink} strokeWidth={1.8} />, sugarStatus, Boolean(sugarRow?.estimated))}
    {nutrientCard('Water', formatWaterMl(waterTotal, n.appSettings.waterUnit, 'compact'), formatWaterMl(waterGoal, n.appSettings.waterUnit, 'compact'), waterGoal ? waterTotal / waterGoal : 0, C.blue, <Droplet size={25} color={C.blue} strokeWidth={1.8} />, waterStatus)}
    {nutrientCard('Sodium', Number(formatMicroValue(sodiumTotal)).toLocaleString(undefined, { maximumFractionDigits: 6 }) + ' mg', sodiumLimit.toLocaleString() + ' mg limit', sodiumLimit ? sodiumTotal / sodiumLimit : 0, saltColor,
      <Svg width={25} height={25} viewBox="0 0 24 24">
        <Path d="M8 6h8l3 13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M7 11h10" stroke={saltColor} strokeWidth={1.7} strokeLinejoin="round" fill="none" />
        <Circle cx={10} cy={15} r={0.8} fill={saltColor} /><Circle cx={14} cy={17} r={0.8} fill={saltColor} />
      </Svg>, sodiumStatus, Boolean(sodiumRow?.estimated))}
    {(hasPartialNutrition || hasMissingNutrition || hasEstimatedNutrition) && <Text style={[s.sub, { fontSize: 11, lineHeight: 15, paddingTop: 7 }]}>{[hasEstimatedNutrition ? '≈ Estimated.' : '', hasPartialNutrition ? hasEstimatedNutrition ? '* Partial total.' : '* Recorded minimum.' : '', hasMissingNutrition ? '— Not available.' : ''].filter(Boolean).join(' ')}</Text>}
  </View> : null;

  const isLikedRef = useRef(isLiked);
  isLikedRef.current = isLiked;
  const nutritionMealCards = useMemo(() => (mode === null ? MEALS.map((m) => {
    const foods = entriesByMeal.get(m.id) ?? [];
    const sectionKey = n.selectedDate + ':' + m.id;
    const sectionOpen = mealSectionOpen[sectionKey] ?? foods.length > 0;
    return <View key={m.id} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: nutritionBorder, paddingVertical: 10, gap: 6 }}>
      <View style={s.row}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={(sectionOpen ? 'Collapse ' : 'Expand ') + m.label} accessibilityState={{ expanded: sectionOpen }} onPress={() => { void hapticTabSelect(); setMealSectionOpen(current => ({ ...current, [sectionKey]: !sectionOpen })); }} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text style={[s.label, { fontWeight: '700', lineHeight: 21 }]}>{m.label}</Text>
            <Text style={[s.sub, { fontSize: 12, lineHeight: 17, fontVariant: ['tabular-nums'] }]}>{Math.round(caloriesByMeal.get(m.id) ?? 0).toLocaleString()} kcal · {foods.length} {foods.length === 1 ? 'food' : 'foods'}</Text>
          </View>
          {sectionOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Add ' + m.label}
          onPress={() => { void hapticStrongSelection(); setMeal(m.id); setMode('Search'); setMessage(''); }}
          style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.65 : 1 })}>
          <Plus size={17} color={C.text} strokeWidth={2} />
          <Text style={{ color: C.text, fontSize: 13, lineHeight: 17, fontWeight: '700', includeFontPadding: true }}>Add</Text>
        </FeedbackPressable>
      </View>
      {sectionOpen && foods.map(entry => {
        const liked = isLikedRef.current(entry);
        return <FeedbackPressable key={entry.id} accessibilityLabel={'Edit ' + entry.name} accessibilityHint='Long press to save or unsave' onPress={() => openPreviewRef.current(entry, entry)} onLongPress={() => void toggleLikeRef.current(entry)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 72, width: '100%', minWidth: 0, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: nutritionBorder }, n.mealAddStatus?.logId === entry.id && n.mealAddStatus.state !== 'failed' && { backgroundColor: C.cardInner, borderColor: C.green, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 7 }]}>
          <View style={{ width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
            <PrivateMealPhoto food={entry} size={48} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text numberOfLines={2} style={s.label}>{entry.name}</Text>
            <Text numberOfLines={2} style={s.sub}>{entry.serving} · P {formatMacroGrams(entry.macros.protein)} · C {formatMacroGrams(entry.macros.carbs)} · F {formatMacroGrams(entry.macros.fat)}</Text>
            {!!entry.generatedImagePending && !preferLocalFoodSprite(entry) && !entry.generatedSpriteKey && <Text numberOfLines={1} style={{ color: C.muted, fontSize: 11, fontWeight: '600' }}>Creating food image…</Text>}
          </View>
          <View style={{ minWidth: 76, flexShrink: 0, alignItems: 'flex-end', gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {n.mealAddStatus?.logId === entry.id && n.mealAddStatus.state === 'saved' && <PhaseOneAnimation kind="mealCheck" size={24} active loop={false} fallback={<Check color={C.green} size={16} strokeWidth={3} />} />}
              <Text numberOfLines={1} style={{ color: C.text, fontWeight: '800' }}>{Math.round(entry.macros.calories)} kcal</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${entry.name}` : `Like and save ${entry.name}`}
                onPress={() => void toggleLikeRef.current(entry)} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Heart size={22} color={liked ? '#FF4D6D' : C.muted} fill={liked ? '#FF4D6D' : 'transparent'} />
              </FeedbackPressable>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Delete ' + entry.name}
                onPress={() => {
                  const remove = () => void runRef.current(() => n.deleteFood(entry.id));
                  if (Platform.OS === 'web') { if (window.confirm(`Remove ${entry.name}? This food will be removed from your diary.`)) remove(); return; }
                  Alert.alert(`Remove ${entry.name}? 🐣`, 'This food will be removed from your diary.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Yes, remove it', style: 'destructive', onPress: remove }]);
                }} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Trash2 size={17} color={C.muted} />
              </FeedbackPressable>
            </View>
          </View>
        </FeedbackPressable>;
      })}
      {sectionOpen && !foods.length && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}><MealEmptyVisual /><Text style={[s.sub, { flex: 1 }]}>Nothing logged for {m.label.toLowerCase()} yet. Tap Add to start.</Text></View>}
    </View>;
  }) : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [caloriesByMeal, entriesByMeal, mealSectionOpen, mode, n.deleteFood, n.mealAddStatus, n.savedFoods, n.selectedDate, nutritionBorder, setMessage, themeMode]);

  const nutritionView = mode === null && <>
    {nutritionDateStrip}
    <View style={{ flexDirection: tabletLandscape ? 'row' : 'column', alignItems: tabletLandscape ? 'flex-end' : 'flex-start', justifyContent: 'space-between', gap: 4 }}>
      <Text accessibilityRole="header" style={[s.title, { color: C.text, fontSize: tiny ? 27 : 30, lineHeight: tiny ? 35 : 38, letterSpacing: -0.8 }]}>Nutrition</Text>
      <Text style={[s.sub, { fontSize: 13.5 }]}>{entries.length} {entries.length === 1 ? 'food' : 'foods'} logged</Text>
    </View>
    {!!message && <FeedbackBanner kind={messageKind} message={message} />}
    <MealAddStatusPill status={n.mealAddStatus} onDismiss={n.dismissMealAddStatus} />
    {tabletLandscape
      ? <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: TABLET_COLUMN_GAP }}>
          <View style={{ flex: 1.08, minWidth: 0, gap: 12 }}>
            {nutritionSummaryCards}
            {fasting}
            <Deferred cacheKey="log-micronutrients" minHeight={320}>
            <MicronutrientsCard entries={entries} />
            </Deferred>
          </View>
          <View style={{ flex: 0.92, minWidth: 0, gap: 12 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 21, lineHeight: 28, letterSpacing: -0.45, fontWeight: '700' }}>Meals</Text>
            <Deferred cacheKey="log-meals" minHeight={760}>
              <View style={{ gap: 2 }}>{nutritionMealCards}</View>
            </Deferred>
          </View>
        </View>
      : <>
          {nutritionSummaryCards}
          <Deferred cacheKey="log-below-fold" minHeight={1150}>
          {fasting}
          <View style={{ gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 21, lineHeight: 28, letterSpacing: -0.45, fontWeight: '700', marginBottom: 4 }}>Meals</Text>
            {nutritionMealCards}
          </View>
          <MicronutrientsCard entries={entries} />
          </Deferred>
        </>}
  </>;

  const sliderRange = unit === 'gram'
    ? { min: Math.min(1, knownBaseGrams ?? 1), max: Math.max(500, Math.ceil((knownBaseGrams ?? 250) * 2 / 50) * 50), step: 1 }
    : unit === 'piece'
      ? { min: 0.5, max: Math.max(20, (baseQuantity.pieces ?? 8) * 3), step: 0.5 }
      : { min: 0.1, max: Math.max(4, baseQuantity.plates * 2), step: 0.1 };
  const lockedScanTarget = food && scanTarget?.foodId === food.id ? scanTarget : null;
  const confirmMeal = lockedScanTarget?.meal ?? meal;
  const confirmDate = lockedScanTarget?.date ?? n.selectedDate;
  const previewSaturatedFat = food && scaled
    ? saturatedFatForCookingStyle(
      (saturatedTyped || baseExtras.saturatedFat !== food.saturatedFat)
        ? baseExtras.saturatedFat === undefined ? undefined : Math.round(baseExtras.saturatedFat * multiplier * 1000) / 1000
        : saturatedFatAfterFatEdit(
          baseExtras.saturatedFat === undefined ? undefined : Math.round(baseExtras.saturatedFat * multiplier * 1000) / 1000,
          scaled.fat,
          baseMacros.fat !== food.macros.fat,
        ),
      effectiveCookingStyle,
      saturatedTyped,
    )
    : undefined;
  // Preview unknown list must use the typed trans fat and added
  // sugar values, not the original food values. Typing a value
  // removes it from unknown. Clearing a value makes it unknown.
  // Untouched values that no longer fit edited fat or sugar drop
  // to unknown, same as final save.
  const previewTransFat = food && scaled && baseExtras.transFat !== undefined
    && (baseExtras.transFat !== food.transFat
      || Math.round(baseExtras.transFat * multiplier * 1000) / 1000 <= scaled.fat + 0.2)
    ? Math.round(baseExtras.transFat * multiplier * 1000) / 1000
    : undefined;
  const previewAddedSugar = food && scaled && baseExtras.addedSugar !== undefined
    && (baseExtras.addedSugar !== food.addedSugar
      || Math.round(baseExtras.addedSugar * multiplier * 1000) / 1000
        <= (baseExtras.sugar === undefined ? scaled.carbs : baseExtras.sugar * multiplier) + 0.2)
    ? Math.round(baseExtras.addedSugar * multiplier * 1000) / 1000
    : undefined;
  const displayMissingNutrients = showPreviewDetails && food?.scanInputKind !== 'text' && food
    ? missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, previewSaturatedFat, baseExtras.sodiumMg, previewTransFat, previewAddedSugar)
    : undefined;
  const displayPer100 = showPreviewDetails && food?.scanInputKind !== 'text' && food && scaled
    ? baseQuantity.grams
      ? recalculatedPer100g(scaled, {
        fiber: baseExtras.fiber === undefined ? undefined : Math.round(baseExtras.fiber * multiplier * 10) / 10,
        sugar: baseExtras.sugar === undefined ? undefined : Math.round(baseExtras.sugar * multiplier * 10) / 10,
        sodiumMg: baseExtras.sodiumMg === undefined ? undefined : Math.round(baseExtras.sodiumMg * multiplier * 1000) / 1000,
        saturatedFat: previewSaturatedFat,
        transFat: previewTransFat,
        addedSugar: previewAddedSugar,
      }, cookingStyleServingGrams(baseQuantity.grams * multiplier, effectiveCookingStyle, multiplier, baseMacros.fat * Math.max(0.000001, multiplier)))
      : baseMacros.calories === food.macros.calories && baseMacros.protein === food.macros.protein
          && baseMacros.carbs === food.macros.carbs && baseMacros.fat === food.macros.fat
          && baseExtras.fiber === food.fiber && baseExtras.sugar === food.sugar
          && baseExtras.sodiumMg === food.sodiumMg && baseExtras.saturatedFat === food.saturatedFat
          && baseExtras.transFat === food.transFat && baseExtras.addedSugar === food.addedSugar
        ? per100WithoutMissing(food.nutritionPer100g, displayMissingNutrients)
        : undefined
    : undefined;


  const packetPhotoCount = Number(Boolean(packetPhotos.front)) + Number(Boolean(packetPhotos.back));
  const typedPreview = food?.scanInputKind === 'text';
  // Keep originally available fields mounted while the user edits/clears a
  // value, but don't render a wall of unavailable nutrient placeholders.
  const typedKnownExtras = { fiber: food?.fiber, sugar: food?.sugar,
    sodium: food?.sodiumMg, saturated: food?.saturatedFat,
    trans: food?.transFat, added: food?.addedSugar };
  const previewNutrientTile = (key: keyof typeof macroInputs) => {
    const label = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber', sugar: 'Sugar', sodium: 'Sodium', saturated: 'Saturated fat', trans: 'Trans fat', added: 'Added sugar' }[key];
    const unitLabel = key === 'calories' ? 'kcal' : key === 'sodium' ? 'mg' : 'g';
    const core = key === 'calories' || key === 'protein' || key === 'carbs' || key === 'fat';
    const color = key === 'calories' ? C.coral : key === 'protein' ? C.green : key === 'carbs' ? C.blue : key === 'fat' ? C.yellow : C.text;
    const value = macroInputs[key];
    return <View key={key} style={{ flex: 1, minWidth: 0, minHeight: 76, paddingHorizontal: 11, paddingVertical: 10, gap: 3, justifyContent: 'center', backgroundColor: C.cardInner, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, minWidth: 0 }}>
        <TextInput accessibilityLabel={'Edit ' + label.toLowerCase()} accessibilityHint={'In ' + unitLabel} keyboardType="decimal-pad" selectTextOnFocus value={value}
          placeholder={core ? '' : '—'} placeholderTextColor={C.muted}
          onFocus={() => { void hapticStrongSelection(); }}
          onChangeText={text => core ? editMacro(key, text) : editExtra(key, text)}
          style={{ flexShrink: 1, minWidth: 20, padding: 0, margin: 0, color, fontSize: tiny ? 21 : 24, lineHeight: 30, fontWeight: '800', includeFontPadding: false, fontVariant: ['tabular-nums'] }} />
        {!!value && <Text style={{ color, fontSize: 15, fontWeight: '700', flexShrink: 0 }}>{unitLabel}</Text>}
      </View>
      <Text style={{ color: C.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>{label}</Text>
    </View>;
  };
  const showPacketPhotos = Boolean(showPreviewDetails && !typedPreview && food?.needsPackWeight && food.scanFoodType !== 'mixed' && !knownBaseGrams && !food.scanSourceBadges?.includes('back_label'));
  const packetSourceBadges = food?.scanSourceBadges ?? [];
  const packetPhotoSection = showPacketPhotos && food ? <View style={{ gap: 12 }}>
    <View style={s.row}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>Photos for AI</Text>
      <Text style={{ color: C.muted, fontSize: 13, fontWeight: '600' }}>{packetPhotoCount} {packetPhotoCount === 1 ? 'photo' : 'photos'}</Text>
    </View>
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
      <PacketPhotoCard
        photo={packetPhotos.front}
        number={1}
        label="1 · Front"
        onAdd={() => choosePacketPhotoSource('front')}
        onReplace={() => choosePacketPhotoSource('front')}
        onRemove={() => removePacketPhoto('front')}
      />
      <PacketPhotoCard
        photo={packetPhotos.back}
        number={2}
        label="2 · Back label"
        onAdd={() => choosePacketPhotoSource('back')}
        onReplace={() => choosePacketPhotoSource('back')}
        onRemove={() => removePacketPhoto('back')}
      />
    </View>
    {!!packetSourceBadges.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
      {packetSourceBadges.map(badge => <View key={badge} style={{
        borderRadius: 999,
        borderWidth: 1,
        borderColor: badge === 'unknown' ? C.coral : C.green,
        backgroundColor: C.cardInner,
        paddingHorizontal: 10,
        paddingVertical: 6,
      }}>
        <Text style={{ color: badge === 'unknown' ? C.coral : C.green, fontSize: 11, fontWeight: '900' }}>
          {badge === 'front' ? 'Front' : badge === 'back_label' ? 'Back label' : badge === 'google_search' ? 'Google matched' : badge === 'web_search' ? 'Web matched' : badge === 'open_food_facts' ? 'Open Food Facts' : 'Unknown · Not invented'}
        </Text>
      </View>)}
    </View>}
    {!!packetPhotos.front && !!packetPhotos.back && <>
      <View style={{
        backgroundColor: C.bg === '#FFFFFF' ? '#E7F8EE' : '#073B22',
        borderColor: C.green,
        borderWidth: 1,
        borderRadius: 18,
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 3,
      }}>
        <Text style={{ color: C.green, fontSize: 16, fontWeight: '900' }}>Both photos go together</Text>
        <Text style={{ color: C.text, fontSize: 12.5, fontWeight: '700' }}>One AI request · More context</Text>
      </View>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Analyze both photos" onPress={() => analyzePacketPhotos()}
        style={({ pressed }) => ({
          minHeight: 54,
          borderRadius: 16,
          backgroundColor: C.text,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.84 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        })}>
        <Text style={{ color: C.bg, fontSize: 16, fontWeight: '700' }}>Analyze both photos</Text>
      </FeedbackPressable>
    </>}
  </View> : null;


  return <>
    <Page scrollRef={nutritionScrollRef} refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh} keyboardShouldPersistTaps="handled">
      {nutritionView}
      {addFlow}
    </Page>
    {foodCamera.open && <FoodCamera
      key={foodCamera.session}
      visible
      initialGallery={foodCamera.gallery}
      chipLabel={packetPhotoTarget === 'front' ? '1 · Front' : packetPhotoTarget === 'back' ? '2 · Back label' : missingBarcode || labelScan ? 'Nutrition label' : mealLabel(meal) + ' · ' + (n.selectedDate === today ? 'Today' : n.selectedDate)}
      hint={aiHint}
      onHintChange={setAiHint}
      actionLabel={packetPhotoTarget === 'front' ? 'Add front photo' : packetPhotoTarget === 'back' ? 'Add back label' : 'Analyze meal'}
      showHint={!packetPhotoTarget}
      onClose={() => {
        setFoodCamera(current => ({ open: false, gallery: false, session: current.session + 1 }));
        if (!packetPhotoTarget) { setMissingBarcode(''); setLabelScan(false); }
        setPacketPhotoTarget(null);
      }}
      onAnalyze={(base64, dataUri) => {
        const target = packetPhotoTarget;
        setFoodCamera(current => ({ open: false, gallery: false, session: current.session + 1 }));
        if (target) {
          void hapticStrongSelection();
          setPacketPhotos(current => ({ ...current, [target]: { base64, dataUri } }));
          packetPhotosOwnerRef.current = food?.id ?? null;
          if (target === 'front') {
            setPendingPhoto({ base64, dataUri });
            pendingPhotoOwnerRef.current = food?.id ?? null;
          }
          setPacketPhotoTarget(null);
          const next = { ...packetPhotos, [target]: { base64, dataUri } };
          if (next.front && next.back) analyzePacketPhotos(next.front, next.back);
          else analyzePhoto(base64, dataUri);
          return;
        }
        analyzePhoto(base64, dataUri);
      }}
    />}
    <Modal visible={!!food && !foodCamera.open} transparent statusBarTranslucent animationType="fade" onRequestClose={() => closePreview()}>
      <KeyboardAvoidingView behavior={chatKeyboardBehavior(Platform.OS)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.56)', justifyContent: 'center', paddingHorizontal: tiny ? 10 : 14, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 }}>
        <ScrollView style={{ maxHeight: '100%', width: '100%' }} contentContainerStyle={{ alignItems: 'center', paddingVertical: 4 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Card style={{ maxWidth: 500, width: '100%', gap: 13, backgroundColor: C.card, borderColor: C.line }}>
            <View style={s.row}>
              <Text style={[s.eyebrow, { flex: 1, minWidth: 0 }]}>{editingLog ? 'EDIT LOGGED FOOD' : 'CONFIRM BEFORE YOU LOG'}</Text>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={() => closePreview()} style={{ width: 38, height: 38, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: C.cardInner }}>
                <X color={C.muted} size={20} />
              </FeedbackPressable>
            </View>
            {!!food && <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
              <PrivateMealPhoto food={food} size={tiny ? 50 : 56} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <TextInput accessibilityLabel="Edit food name" value={editName} onChangeText={setEditName} multiline maxFontSizeMultiplier={1.18}
                  style={[s.title, { padding: 0, color: C.text, fontSize: tiny ? 19 : 21, lineHeight: tiny ? 26 : 28, letterSpacing: -0.25 }]} />
                <Text style={s.sub}>{typedPreview ? food.serving + ' · AI estimate' : food.scanSourceBadges?.includes('back_label') && knownBaseGrams ? 'Nutrition label' : food.source === 'ai_scan' ? 'AI estimate' : (food.brand || food.sourceName || '')}</Text>
              </View>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel={favorite ? 'Remove favourite' : 'Save as favourite'} accessibilityState={{ selected: favorite }}
                onPress={() => { void hapticTabSelect(); setFavorite(v => !v); }}
                style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: favorite ? 'rgba(255,77,109,0.16)' : C.cardInner, borderColor: favorite ? '#FF4D6D' : C.line, borderWidth: 1 }}>
                <Heart color={favorite ? '#FF4D6D' : C.muted} fill={favorite ? '#FF4D6D' : 'transparent'} size={21} />
              </FeedbackPressable>
            </View>}
            {!typedPreview && !!food?.needsPackWeight && !knownBaseGrams && food.scanFoodType !== 'mixed' && <Button title={food.scanSourceBadges?.includes('back_label') ? 'Retake unreadable label' : 'Read nutrition label'} secondary onPress={() => choosePacketPhotoSource('back')} />}
            <View style={{ gap: 8 }}>
              {([['calories', 'protein'], ['carbs', 'fat'], ['fiber', 'sugar']] as const).map(pair => <View key={pair[0]} style={{ flexDirection: 'row', gap: 9, alignItems: 'stretch' }}>
                {pair.map(key => previewNutrientTile(key))}
              </View>)}
            </View>
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Quantity (g)</Text>
              <View style={s.row}>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel="Decrease quantity" disabled={!knownBaseGrams}
                  onPress={() => changeQty(Math.min(qty, Math.max(Math.min(sliderRange.min, qty), Math.round((qty - sliderRange.step) * 100) / 100)))}
                  style={{ width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Minus color={C.text} size={18} />
                </FeedbackPressable>
                <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <TextInput accessibilityLabel="Type quantity" keyboardType="decimal-pad" selectTextOnFocus value={qtyText} placeholder="Enter grams" placeholderTextColor={C.muted} onChangeText={editQtyText} onBlur={finishQtyText} onEndEditing={finishQtyText} style={{ minWidth: 72, textAlign: 'center', color: C.text, fontSize: 24, lineHeight: 30, fontWeight: '900', includeFontPadding: true, paddingVertical: 0 }} />
                    <Text style={{ color: C.muted, fontSize: 13, fontWeight: '700' }}>g</Text>
                  </View>
                  {!knownBaseGrams && <Text style={[s.sub, { fontSize: 12 }]}>Enter the weight of this portion.</Text>}
                </View>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel="Increase quantity" disabled={!knownBaseGrams}
                  onPress={() => changeQty(Math.max(qty, Math.min(Math.max(sliderRange.max, qty), Math.round((qty + sliderRange.step) * 100) / 100)))}
                  style={{ width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Plus color={C.text} size={18} />
                </FeedbackPressable>
              </View>
              {showPreviewDetails && !!knownBaseGrams && <QuantitySlider value={qty} min={sliderRange.min} max={sliderRange.max} step={sliderRange.step} onChange={changeQty} />}
            </View>
            <FeedbackPressable accessibilityRole="button" accessibilityLabel={showPreviewDetails ? 'Hide ingredients and nutrition details' : 'Show ingredients and nutrition details'} accessibilityState={{ expanded: showPreviewDetails }}
              onPress={() => setShowPreviewDetails(current => !current)}
              style={{ minHeight: 48, paddingHorizontal: 13, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, borderRadius: 14, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flex: 1, minWidth: 0 }}>{food?.ingredients?.length || food?.ingredientsText ? 'Ingredients' : 'Nutrition details'}</Text>
              {showPreviewDetails ? <ChevronUp size={19} color={C.muted} /> : <ChevronRight size={19} color={C.muted} />}
            </FeedbackPressable>
            {packetPhotoSection}
            {showPreviewDetails && !!food?.ingredients?.length && !!scaled && <IngredientBreakdown
              compact
              food={food}
              multiplier={multiplier}
              draft={{
                calories: scaled.calories,
                protein: scaled.protein,
                carbs: scaled.carbs,
                fat: scaled.fat,
                fiber: baseExtras.fiber === undefined ? undefined : Math.round(baseExtras.fiber * multiplier * 10) / 10,
                sugar: baseExtras.sugar === undefined ? undefined : Math.round(baseExtras.sugar * multiplier * 10) / 10,
              }}
            />}
            {showPreviewDetails && !typedPreview && !!editTranscript && <View style={{ gap: 8 }}>
              <Text style={s.sub}>What AI heard. Fix it if wrong, then check again.</Text>
              <TextInput accessibilityLabel="Voice transcript" multiline maxLength={2000} value={editTranscript} onChangeText={setEditTranscript}
                style={[s.input, { minHeight: 64, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
              <Button title="Check transcript again" secondary disabled={busy || !editTranscript.trim()} onPress={() => {
                if (!food) return;
                Keyboard.dismiss();
                const snapshot = food;
                const sessionAtStart = previewSessionRef.current;
                const editingLogAtStart = editingLog;
                const draft = capturePreviewDraft();
                const transcriptText = editTranscript.trim();
                const jobOwner = accountOwnerKey;
                const target = lockedScanTarget ? { date: lockedScanTarget.date, meal: lockedScanTarget.meal } : null;
                cancelScannerRefinements();
                setFood(null);
                setMessage('');
                aiProcessing.startAiJob({
                  ownerKey: jobOwner,
                  key: aiJobKey('voice-transcript', transcriptText, [target ? `${target.date}:${target.meal}` : 'no-target', snapshot.id]),
                  title: 'Checking the transcript',
                  detail: transcriptText,
                  statuses: ['Hang tight. Loading the macros.', 'Checking the food I heard again.', 'Almost there. Bringing you the numbers.'],
                  readyLabel: 'Transcript result is ready',
                  resultRoute: '/log',
                  task: signal => estimateVoiceMeal({ text: transcriptText }, signal),
                  onResult: estimate => {
                    if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return;
                    const corrected = correctedFoodFromEstimate(snapshot, estimate);
                    openPreview(corrected, editingLogAtStart, true, target, draft);
                    setMessage('Checked from your transcript. Your quantity and edits stayed. Confirm the numbers before saving.', 'success');
                  },
                  onError: error => { if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return; setFood(snapshot); setEditingLog(editingLogAtStart); if (target) setScanTarget({ foodId: snapshot.id, date: target.date, meal: target.meal }); setMessage(error.message); },
                  onCancel: () => { if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return; setFood(snapshot); setEditingLog(editingLogAtStart); if (target) setScanTarget({ foodId: snapshot.id, date: target.date, meal: target.meal }); setMessage('Transcript check cancelled.', 'info'); },
                });
              }} />
            </View>}
            {showPreviewDetails && !typedPreview && !!food && (displayPer100 || baseExtras.fiber !== undefined || baseExtras.sugar !== undefined || baseExtras.sodiumMg !== undefined || previewSaturatedFat !== undefined || displayMissingNutrients?.length || food.sourceName) && <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 13, gap: 7 }}>
              {!!displayPer100 && <Text style={[s.sub, { color: C.text, fontWeight: '700', fontSize: 12.5, lineHeight: 19 }]}>Per 100 g: {displayPer100.calories} kcal · Protein {displayPer100.protein} g · Carbs {displayPer100.carbs} g · Fat {displayPer100.fat} g{displayPer100.fiber !== undefined ? ' · Fiber ' + displayPer100.fiber + ' g' : ''}{displayPer100.sugar !== undefined ? ' · Sugar ' + displayPer100.sugar + ' g' : ''}{displayPer100.sodiumMg !== undefined ? ' · Sodium ' + displayPer100.sodiumMg + ' mg' : ''}{displayPer100.saturatedFat !== undefined ? ' · Saturated fat ' + displayPer100.saturatedFat + ' g' : ''}{displayPer100.transFat !== undefined ? ' · Trans fat ' + displayPer100.transFat + ' g' : ''}{displayPer100.addedSugar !== undefined ? ' · Added sugar ' + displayPer100.addedSugar + ' g' : ''}</Text>}
              {(baseExtras.sodiumMg !== undefined || previewSaturatedFat !== undefined) && <Text style={s.sub}>This quantity:{baseExtras.sodiumMg !== undefined ? ' Sodium ' + Math.round(baseExtras.sodiumMg * multiplier) + ' mg' : ''}{baseExtras.sodiumMg !== undefined && previewSaturatedFat !== undefined ? ' ·' : ''}{previewSaturatedFat !== undefined ? ' Saturated fat ' + previewSaturatedFat + ' g' : ''}</Text>}
              {!!food.sourceName && <Text style={[s.sub, { fontSize: 12 }]}>Source: {food.sourceName}{food.scanSourceConfidence ? ' · ' + food.scanSourceConfidence + ' confidence' : ''}{food.completeness !== undefined ? ' · Label completeness ' + Math.round(food.completeness * 100) + '%' : ''}</Text>}
              {!!food.sourceUrl && <Text style={[s.sub, { fontSize: 11 }]}>{food.sourceUrl}</Text>}
              {!!displayMissingNutrients?.length && <Text style={[s.sub, { fontSize: 12 }]}>Unknown: {[...canonicalMissingNutrients(displayMissingNutrients)].join(', ')}. These stay blank, not zero.</Text>}
              {food.nutritionWarnings?.map(warning => <Text key={warning} style={[s.sub, { color: C.coral, fontSize: 12, fontWeight: '700' }]}>{warning}</Text>)}
              {!!food.packSizesG?.length && <Text style={[s.sub, { fontSize: 12 }]}>Pack sizes: {food.packSizesG.map(grams => grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`).join(', ')}. Nutrition is per serving, change grams above for your portion.</Text>}
              {!!food.ingredientsText && <Text style={[s.sub, { fontSize: 12 }]}>Ingredients: {food.ingredientsText}</Text>}
            </View>}
            {showPreviewDetails && <View style={{ gap: 8 }}>
              {([['sodium', 'saturated'], ['trans', 'added']] as const).map(pair => {
                const keys = pair.filter(key => !typedPreview || macroInputs[key] !== '' || typedKnownExtras[key] !== undefined);
                return keys.length ? <View key={pair[0]} style={{ flexDirection: 'row', gap: 9, alignItems: 'stretch' }}>
                  {keys.map(key => previewNutrientTile(key))}
                </View> : null;
              })}
            </View>}
            {showPreviewDetails && !typedPreview && <Text style={[s.sub, { fontSize: 12 }]}>Every shown number is editable. Blank optional numbers stay unknown, not zero. Quantity changes recalculate instantly.</Text>}
            {showPreviewDetails && !typedPreview && !isPackagedFood(food) && <View style={{ gap: 8 }}>
              <Text style={s.sub}>Cooking oil / ghee</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {COOKING_STYLE_OPTIONS.map(opt => <StampChip key={opt.id} label={opt.label} selected={cookingStyle === opt.id} onPress={() => changeStyle(opt.id)} />)}
              </View>
            </View>}
            {showPreviewDetails && !typedPreview && isPackagedFood(food) && <Text style={[s.sub, { fontSize: 12 }]}>Packaged label numbers are used as written. Cooking oil or ghee is not added on top.</Text>}
            {showPreviewDetails && !typedPreview && <View style={{ gap: 8 }}>
              <Text style={s.sub}>Tell AI what is wrong</Text>
              <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
                <TextInput accessibilityLabel="AI correction" placeholder="Example: only half eaten, no ghee" placeholderTextColor={C.muted}
                  value={correction} onChangeText={setCorrection}
                  style={[s.input, { flex: compact ? undefined : 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
                <Button style={compact ? { width: '100%' } : undefined} title="AI fix" secondary disabled={busy || !correction.trim()} onPress={() => {
                  if (!food) return;
                  Keyboard.dismiss();
                  const snapshot = food;
                  const sessionAtStart = previewSessionRef.current;
                  const editingLogAtStart = editingLog;
                  const correctionText = correction.trim();
                  const photo = pendingPhotoOwnerRef.current === snapshot.id ? pendingPhoto : null;
                  const packetFront = packetPhotosOwnerRef.current === snapshot.id ? packetPhotos.front : undefined;
                  const packetBack = packetPhotosOwnerRef.current === snapshot.id ? packetPhotos.back : undefined;
                  const currentName = editName;
                  const draft = capturePreviewDraft();
                  const draftContext = 'Current edited draft before correction: name ' + currentName
                    + ', quantity ' + qty + ' ' + unit
                    + ', multiplier ' + Math.round(multiplier * 1000) / 1000
                    + ', calories ' + macroInputs.calories
                    + ', protein ' + macroInputs.protein + ' g'
                    + ', carbs ' + macroInputs.carbs + ' g'
                    + ', fat ' + macroInputs.fat + ' g'
                    + (macroInputs.fiber ? ', fiber ' + macroInputs.fiber + ' g' : ', fiber unknown')
                    + (macroInputs.sugar ? ', sugar ' + macroInputs.sugar + ' g' : ', sugar unknown')
                    + (macroInputs.sodium ? ', sodium ' + macroInputs.sodium + ' mg' : ', sodium unknown')
                    + (macroInputs.saturated ? ', saturated fat ' + macroInputs.saturated + ' g' : ', saturated fat unknown')
                    + (macroInputs.trans ? ', trans fat ' + macroInputs.trans + ' g' : ', trans fat unknown')
                    + (macroInputs.added ? ', added sugar ' + macroInputs.added + ' g' : ', added sugar unknown')
                    + '. Preserve the edited quantity and manual edits unless the correction clearly changes them.';
                  const jobOwner = accountOwnerKey;
                  const target = lockedScanTarget ? { date: lockedScanTarget.date, meal: lockedScanTarget.meal } : null;
                  cancelScannerRefinements();
                  setFood(null);
                  setMessage('');
                  aiProcessing.startAiJob({
                    ownerKey: jobOwner,
                    key: aiJobKey('food-correction', `${snapshot.id}:${correctionText}`, [target ? `${target.date}:${target.meal}` : 'no-target']),
                    title: 'AI is making the correction',
                    detail: correctionText,
                    statuses: ['Hang tight. Loading the macros.', 'Updating the numbers from your correction.', 'Almost there. Bringing you the corrected result.'],
                    readyLabel: 'AI correction is ready',
                    resultRoute: '/log',
                    task: signal => packetFront && packetBack
                      ? scanPacketPhotos(
                        { base64: packetFront.base64, role: 'front' },
                        { base64: packetBack.base64, role: 'back_label' },
                        correctionText,
                        signal,
                      )
                      : photo
                        ? scanMealPhoto(photo.base64, 'image/jpeg', correctionText, signal)
                        : estimateVoiceMeal({ correction: true, text: 'Correct this food estimate. Current food: ' + currentName + ', serving: ' + snapshot.serving + '. ' + draftContext + ' Correction: ' + correctionText + '. Return the corrected total for one serving.' }, signal),
                    onResult: estimate => {
                      if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return;
                      if (packetFront && packetBack) {
                        const item = foodFromEstimate(estimate, { packet: true, dataUri: packetFront.dataUri });
                        setPendingPhoto(packetFront); pendingPhotoOwnerRef.current = item.id;
                        setPacketPhotos({ front: packetFront, back: packetBack }); packetPhotosOwnerRef.current = item.id;
                        openPreview(item, editingLogAtStart, true, target, draft);
                      } else {
                        const corrected = correctedFoodFromEstimate(snapshot, estimate);
                        openPreview(corrected, editingLogAtStart, true, target, draft);
                      }
                      setCorrection('');
                      setMessage('AI corrected it. Your quantity and edits stayed. Check the numbers before saving.', 'success');
                    },
                    onError: error => { if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return; setFood(snapshot); setEditingLog(editingLogAtStart); if (target) setScanTarget({ foodId: snapshot.id, date: target.date, meal: target.meal }); setMessage(error.message); },
                    onCancel: () => { if (accountOwnerRef.current !== jobOwner || previewSessionRef.current !== sessionAtStart) return; setFood(snapshot); setEditingLog(editingLogAtStart); if (target) setScanTarget({ foodId: snapshot.id, date: target.date, meal: target.meal }); setMessage('AI correction cancelled.', 'info'); },
                  });
                }} />
              </View>
            </View>}
            {editingLog
              ? <Text style={s.sub}>{mealLabel(editingLog.meal)} · {editingLog.date === today ? 'Today' : editingLog.date}</Text>
              : lockedScanTarget
                ? lockedScanTarget.date !== today && <Text style={s.sub}>{mealLabel(lockedScanTarget.meal)} · {lockedScanTarget.date}</Text>
                : mealSelector}
            {!!message && <FeedbackBanner kind={messageKind} message={message} />}
            <Button title={editingLog ? 'Save changes' : 'Add to ' + mealLabel(confirmMeal)} disabled={busy || !scaled || !editName.trim() || !validGramQuantity || !previewBaseGrams} onPress={() => {
              const sessionAtTap = previewSessionRef.current;
              const fingerprintAtTap = previewFingerprintRef.current;
              if (addingRef.current && addingSessionRef.current === sessionAtTap) return;
              if (!macroInputsValid()) {
                setMessage('Fill calories, protein, carbs and fat with valid numbers. Optional numbers can stay blank if unknown.');
                return;
              }
              const capsError = extraCapsError();
              if (capsError) { setMessage(capsError); return; }
              const ownerAtTap = accountOwnerKey;
              const item = finalFood();
              if (!item) return;
              const itemCaps = estimateCapsForGrams(item.servingGrams);
              if (!item.name.trim() || item.name.length > 300 || !item.serving.trim() || item.serving.length > 500 || !Object.values(item.macros).every(value => Number.isFinite(value) && value >= 0) || item.macros.calories > itemCaps.calories || Math.max(item.macros.protein, item.macros.carbs, item.macros.fat) > itemCaps.macro) {
                setMessage('Enter a food name and valid nutrition values.');
                return;
              }
              addingRef.current = true;
              addingSessionRef.current = sessionAtTap;
              void hapticStrongSelection();
              if (editingLog) {
                const editingId = editingLog.id;
                const editingMeal = editingLog.meal;
                const favoriteAtTap = favorite;
                const originalRoutine = favoriteRoutineRef.current;
                const correctedBarcodeEdit = correctedBarcodeFood();
                // Keep the draft open until the diary save succeeds.
                // On failure the same draft stays here for another try.
                // A slow save must not close a newer draft opened
                // after this one was closed, or edits made while
                // this save was still running.
                busySessionRef.current = sessionAtTap;
                setBusy(true);
                setMessage('');
                void n.updateFoodLog(editingId, item)
                  .then(async () => {
                    if (accountOwnerRef.current !== ownerAtTap) return;
                    const sameDraft = previewSessionRef.current === sessionAtTap;
                    const editedWhileSaving = sameDraft
                      && previewFingerprintRef.current !== fingerprintAtTap;
                    const closedBySave = sameDraft && !editedWhileSaving;
                    if (closedBySave) closePreview();
                    if (!editedWhileSaving) {
                      try {
                        await syncFavoriteRoutine(item, editingMeal, favoriteAtTap, originalRoutine);
                        if (accountOwnerRef.current === ownerAtTap
                          && previewSessionRef.current === sessionAtTap + (closedBySave ? 1 : 0)) {
                          setMessage('Changes saved.', 'success');
                        }
                      } catch {
                        if (accountOwnerRef.current === ownerAtTap && previewSessionRef.current === sessionAtTap + 1) {
                          setMessage(favoriteAtTap ? 'Changes saved. Favourite save did not finish.' : 'Changes saved. Favourite removal did not finish.', 'info');
                        }
                      }
                    } else if (accountOwnerRef.current === ownerAtTap) {
                      setMessage('Changes saved. Your newer edits are still here. Save again to keep them.', 'info');
                    }
                    if (correctedBarcodeEdit) {
                      void cacheBarcodeFood(correctedBarcodeEdit, true, n.user?.id)
                        .then(() => { if (accountOwnerRef.current === ownerAtTap && previewSessionRef.current <= sessionAtTap + 1) setMissingBarcode(''); })
                        .catch(() => { if (accountOwnerRef.current === ownerAtTap && previewSessionRef.current === sessionAtTap + 1) setMessage('Changes saved. Barcode memory could not save yet.', 'info'); });
                    }
                  })
                  .catch(error => {
                    if (accountOwnerRef.current === ownerAtTap && previewSessionRef.current === sessionAtTap) {
                      setMessage((error instanceof Error ? error.message : 'Could not save changes. Please try again.') + ' Your draft is still here.');
                    }
                  })
                  .finally(() => {
                    if (addingSessionRef.current === sessionAtTap) addingRef.current = false;
                    if (busySessionRef.current === sessionAtTap) { busySessionRef.current = 0; setBusy(false); }
                  });
                return;
              }
              const mealAtTap = confirmMeal;
              const dateAtTap = confirmDate;
              const favoriteAtTap = favorite;
              const originalRoutine = favoriteRoutineRef.current;
              const correctedBarcode = correctedBarcodeFood();
              const foodToAdd = pendingPhoto && pendingPhotoOwnerRef.current === item.id && item.source === 'ai_scan' && !item.photoId
                ? { ...item, image: pendingPhoto.dataUri, generatedImagePending: false }
                : { ...item, generatedImagePending: item.source === 'ai_scan' && !item.image && !item.photoId && !item.generatedSpriteKey && !preferLocalFoodSprite(item) };
              const refinementRecord = scannerRefinementsRef.current.get(item.id);
              const refinementEdited = refinementRecord
                ? refinementNutritionEdited(refinementRecord.original, {
                  name: editName, baseMacros, ...baseExtras, cookingStyle: effectiveCookingStyle,
                })
                : false;
              const refinementMultiplierAtTap = multiplier;
              // A logged, unchanged meal can still refine after the preview closes.
              closePreview(refinementRecord && !refinementEdited ? item.id : undefined);
              setMode(null);
              setQuick({ name: '', brand: '', quantity: '', servingGrams: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', saturatedFat: '' });
              setMessage('');
              const addPromise = n.addFood(foodToAdd, mealAtTap, dateAtTap);
              if (refinementRecord && !refinementEdited) {
                refinementRecord.adding = {
                  snapshot: foodToAdd,
                  multiplier: refinementMultiplierAtTap,
                  edited: refinementEdited,
                  promise: addPromise,
                };
              }
              queueGeneratedFoodImage(foodToAdd, addPromise);
              void addPromise
                .catch(error => { if (accountOwnerRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Could not save. Food removed. Totals restored.'); })
                .finally(() => { if (addingSessionRef.current === sessionAtTap) addingRef.current = false; });
              if (correctedBarcode) {
                void cacheBarcodeFood(correctedBarcode, true, n.user?.id)
                  .then(() => { if (accountOwnerRef.current === ownerAtTap) setMissingBarcode(''); })
                  .catch(() => { if (accountOwnerRef.current === ownerAtTap) setMessage('Food added. Barcode memory could not save yet.', 'info'); });
              }
              void syncFavoriteRoutine(foodToAdd, mealAtTap, favoriteAtTap, originalRoutine)
                .catch(() => { if (accountOwnerRef.current === ownerAtTap) setMessage(favoriteAtTap ? 'Food added. Favourite save did not finish.' : 'Food added. Favourite removal did not finish.', 'info'); });
            }} />
            {showPreviewDetails && <Button title="Bookmark food" secondary disabled={busy || !scaled || !editName.trim() || !validGramQuantity || !previewBaseGrams} onPress={() => {
              const sessionAtTap = previewSessionRef.current;
              const fingerprintAtTap = previewFingerprintRef.current;
              void run(async () => {
              if (!macroInputsValid()) {
                setMessage('Fill calories, protein, carbs and fat with valid numbers. Optional numbers can stay blank if unknown.');
                return;
              }
              const capsError = extraCapsError();
              if (capsError) { setMessage(capsError); return; }
              const ownerAtTap = accountOwnerKey;
              const mealAtTap = confirmMeal;
              const originalRoutine = favoriteRoutineRef.current;
              const item = finalFood();
              if (!item) return;
              await saveBarcodeCorrection();
              if (accountOwnerRef.current !== ownerAtTap) return;
              const resolved = await resolvePhoto(item);
              if (accountOwnerRef.current !== ownerAtTap) return;
              await syncFavoriteRoutine(resolved, mealAtTap, true, originalRoutine, true);
              if (accountOwnerRef.current !== ownerAtTap) return;
              // A slow bookmark must not close a newer draft, or
              // edits made to this draft while it was saving.
              if (previewSessionRef.current !== sessionAtTap) return;
              if (previewFingerprintRef.current !== fingerprintAtTap) {
                setMessage('Food bookmarked in Saved. Your newer edits are still here.', 'info');
                return;
              }
              closePreview();
              setMessage('Food bookmarked in Saved.', 'success');
              }, sessionAtTap);
            }} />}
            {busy && <ActivityIndicator color={C.text} />}

          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}
