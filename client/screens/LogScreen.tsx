import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, AppState, Easing, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import {
  Camera, Check, ChevronDown, ChevronLeft, ChevronUp, Heart, Images, Minus, Plus, ScanBarcode, Search, Sparkles, Timer, Trash2, UtensilsCrossed, X, Zap,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FoodCamera from '../FoodCamera';
import { FoodLibrary } from '../FoodLibrary';
import Deferred from '../Deferred';
import { waterTotalMl } from '../HydrationCard';
import MicronutrientsCard, { microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import PrivateMealPhoto from '../PrivateMealPhoto';
import FastImage from '../FastImage';
import IngredientBreakdown from '../IngredientBreakdown';
import VoiceMealCard from '../VoiceMealCard';
import PhaseOneAnimation from '../PhaseOneAnimation';
import { useAiProcessing } from '../AiProcessing';
import { aiJobKey } from '../../shared/aiProcessing';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { chatKeyboardBehavior } from '../../shared/chatKeyboard';
import { combineFoods } from '../../shared/foodHistory';
import { scaleIngredientEstimates } from '../../shared/ingredientEstimate';
import { approxQuantityGrams, quantityBase, quantityForMultiplier, quantityMultiplier, type QuantityUnit } from '../../shared/quantityUnits';
import { fiberGoalG, mealForNow, scaleMacros, sumMacros, waterGoalMl } from '../../shared/nutrition';
import type { Food, FoodHistoryEntry, FoodLog, IndianFood, Macros, MealType, SavedFood, ScanSourceBadge, ScannerEstimate } from '../../shared/types';
import { identifyMealPhoto, scanBarcodeLabelPhoto, scanMealPhoto, scanPacketPhotos } from '../../src/services/aiMealScanner';
import { getLoadedBundledFoods, loadIndianFoods, searchIndianFoods } from '../../src/services/indianFoods';
import { BarcodeNotFoundError, cacheBarcodeFood, getFoodByBarcode, searchFoods } from '../../src/services/openFoodFacts';
import { estimateVoiceMeal } from '../../src/services/voiceMealLogger';
import { oracleGenerateFoodSprite } from '../../src/lib/oracleAuth';
import { useNutritionPick } from '../../src/store';
import { applyCookingStyle, COOKING_STYLE_OPTIONS, type CookingStyle } from '../../src/utils/cookingModifiers';
import { normalizeFoodName } from '../../src/utils/foodSearch';
import { hapticButtonPress, hapticGoalCelebration, hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { Button, C, Card, Field, Heading, Page, Progress, s } from '../ui';
import { usePullRefresh } from '../usePullRefresh';
import { formatWaterMl } from '../../shared/appSettingsLogic';
import { EmptyState, FeedbackBanner, FeedbackPressable, useReducedMotion } from '../Motion';
import GuardedBlurView from '../GuardedBlurView';
import AmbientGlowBackdrop from '../AmbientGlowBackdrop';
import { isTabletLandscape, TABLET_COLUMN_GAP } from '../../shared/tabletLayout';
import type { MealAddStatus } from '../../shared/instantMealAdd';

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];
const mealLabel = (meal: MealType) => MEALS.find(m => m.id === meal)?.label ?? meal;

function NutritionBreathingAura({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (reduced || !focused || !appActive) { pulse.setValue(0.4); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 2100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 2100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [appActive, focused, pulse, reduced]);
  return (
    <View style={{ position: 'relative', width: '100%' }}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          {
            borderRadius: 20,
            borderWidth: 1.5,
            borderColor: '#38BDF8',
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.20, 0.68] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.008] }) }],
          },
        ]}
      />
      {children}
    </View>
  );
}

function MealEmptyVisual() {
  useAppTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const bob = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduced || !focused || !appActive) {
      bob.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [appActive, bob, focused, reduced]);

  return (
    <Animated.View
      style={{
        width: 52,
        height: 52,
        borderRadius: 26,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.bg === '#000000' ? 'rgba(255,138,61,0.14)' : 'rgba(232,93,4,0.10)',
        borderWidth: 1,
        borderColor: C.bg === '#000000' ? 'rgba(255,138,61,0.32)' : 'rgba(232,93,4,0.24)',
        transform: [
          { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) },
          { scale: bob.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) },
        ],
      }}
    >
      <UtensilsCrossed color={C.coral} size={22} strokeWidth={2.2} />
    </Animated.View>
  );
}

function StaggeredGlassBlock({ index, style, children }: { index: number; style?: object; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const anim = useRef(new Animated.Value(reduced || index >= 10 ? 1 : 0)).current;
  useEffect(() => {
    if (reduced || index >= 10) { anim.setValue(1); return; }
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      delay: Math.min(index, 9) * 36,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, index, reduced]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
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

function StampChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <FeedbackPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => { void hapticTabSelect(); onPress(); }}
    style={{ maxWidth: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: selected ? C.coral : C.cardInner, borderColor: selected ? C.coral : C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
    {selected && <View style={{ width: 17, height: 17, borderRadius: 5, backgroundColor: C.onAccent, borderColor: C.onAccent, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Check color={C.coral} size={11} strokeWidth={3.6} />
    </View>}
    <Text style={{ flexShrink: 1, color: selected ? C.onAccent : C.muted, fontSize: 12, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>{label}</Text>
  </FeedbackPressable>;
}

function QuantitySlider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const [width, setWidth] = useState(0);
  const fraction = Math.max(0, Math.min(1, max > min ? (value - min) / (max - min) : 0));
  const animatedFraction = useRef(new Animated.Value(fraction)).current;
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
    onLayout={event => setWidth(event.nativeEvent.layout.width)}
    style={{ height: 48, justifyContent: 'center' }}>
    <View pointerEvents="none" style={{ height: 10, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: 10, backgroundColor: C.coral, transformOrigin: 'left center', transform: [{ scaleX: animatedFraction }] }} />
    </View>
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, width: 32, height: 32, borderRadius: 11, backgroundColor: C.coral, borderColor: C.line, borderWidth: 1, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: animatedFraction.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, width - 32)], extrapolate: 'clamp' }) }] }}>
      <Check color={C.onAccent} size={15} strokeWidth={3.4} />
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
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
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
        style={{ aspectRatio: 0.78, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.coral, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 }}>
        <Plus color={C.coral} size={30} />
        <Text style={{ color: C.text, fontSize: 13, lineHeight: 18, fontWeight: '900', textAlign: 'center' }}>{number === 1 ? 'Add front photo' : 'Add back label'}</Text>
        <Text style={{ color: C.muted, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' }}>Camera or gallery</Text>
      </FeedbackPressable>}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width: 28, height: 28, borderRadius: 999, backgroundColor: C.coral, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
        <Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '900' }}>{number}</Text>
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
  return (
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Preview ' + item.name} onPress={() => onPreview(item)} onLongPress={() => onToggleLike(item)}>
      <Card>
        <View style={[s.row, { alignItems: 'flex-start', gap: 10 }]}>
          <PrivateMealPhoto food={item} size={48} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text style={s.label}>{item.name}</Text>
            {!!item.brand && <Text style={[s.sub, { fontSize: 12 }]}>{item.brand}{item.quantity ? ' · Pack ' + item.quantity : ''}</Text>}
            <Text style={s.sub}>{item.serving} · {Math.round(item.macros.calories)} kcal{note ? ' · ' + note : ''}</Text>
            {!!item.nutritionPer100g && <Text style={[s.sub, { fontSize: 11 }]}>Per 100 g: {item.nutritionPer100g.calories} kcal · P {item.nutritionPer100g.protein}g · C {item.nutritionPer100g.carbs}g · F {item.nutritionPer100g.fat}g{item.nutritionPer100g.fiber !== undefined ? ' · Fiber ' + item.nutritionPer100g.fiber + 'g' : ''}</Text>}
            <Text style={{ fontSize: 11, color: C.muted }}>
              <Text style={{ color: C.green, fontWeight: '800' }}>P {item.macros.protein}g</Text>{'   '}
              <Text style={{ color: C.blue, fontWeight: '800' }}>C {item.macros.carbs}g</Text>{'   '}
              <Text style={{ color: C.yellow, fontWeight: '800' }}>F {item.macros.fat}g</Text>
            </Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${item.name}` : `Like and save ${item.name}`}
            onPress={() => onToggleLike(item)} style={{ padding: 6, flexShrink: 0 }}>
            <Heart size={22} color={liked ? '#FF4D6D' : C.muted} fill={liked ? '#FF4D6D' : 'transparent'} />
          </FeedbackPressable>
          <View style={{ backgroundColor: C.cardInner, width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, flexShrink: 0 }}><Plus size={19} color={C.coral} /></View>
        </View>
      </Card>
    </FeedbackPressable>
  );
});

type FoodSearchPanelProps = {
  indianFoods: IndianFood[];
  logs: Parameters<typeof searchIndianFoods>[2];
  recentFoods: FoodHistoryEntry[];
  savedFoods: SavedFood[];
  busy: boolean;
  renderFoodRow: (item: Food, note?: string) => React.ReactNode;
  onAddSaved: (routine: SavedFood) => void;
  onManual: () => void;
  onPackagedSearch: (text: string, onFound: (found: Food[]) => void) => void;
  onAiLog: (text: string) => void;
  emptyContent: React.ReactNode;
};

/**
 * Owns the search text so a keystroke rerenders only this panel.
 * The AI log label follows every keystroke instantly, while the expensive
 * catalogue search runs on a short debounce and its list stays memoized.
 */
const FoodSearchPanel = React.memo(function FoodSearchPanel({
  indianFoods, logs, recentFoods, savedFoods, busy,
  renderFoodRow, onAddSaved, onManual, onPackagedSearch, onAiLog, emptyContent,
}: FoodSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [packaged, setPackaged] = useState<Food[]>([]);
  const [showAllResults, setShowAllResults] = useState(false);
  const queryRef = useRef('');

  useEffect(() => { setShowAllResults(false); }, [debouncedQuery]);
  useEffect(() => {
    if (!query) { setDebouncedQuery(''); return; }
    const timer = setTimeout(() => setDebouncedQuery(query), 120);
    return () => clearTimeout(timer);
  }, [query]);

  const changeQuery = (value: string) => {
    queryRef.current = value;
    setQuery(value);
    setPackaged(current => current.length ? [] : current);
  };

  const recentNames = useMemo(
    () => recentFoods.map(food => normalizeFoodName(food.name)),
    [recentFoods],
  );
  const savedNames = useMemo(
    () => savedFoods.map(routine => normalizeFoodName(routine.name)),
    [savedFoods],
  );

  const results = useMemo(() => {
    const normalized = normalizeFoodName(debouncedQuery);
    if (!normalized) return null;
    const words = normalized.split(' ').filter(word => word.length > 2);
    const recentMatches = recentFoods
      .filter((_, index) => recentNames[index]!.includes(normalized) || words.some(word => recentNames[index]!.includes(word)))
      .slice(0, 8);
    const savedMatches = savedFoods
      .filter((_, index) => savedNames[index]!.includes(normalized) || words.some(word => savedNames[index]!.includes(word)))
      .slice(0, 6);
    const indianResults = searchIndianFoods(debouncedQuery, indianFoods, logs, 20);
    const packagedResults = packaged.filter(item => !indianResults.some(food => food.id === item.id));
    return <>
      {!!recentMatches.length && <><Text style={s.label}>Recent meals with this name</Text>{recentMatches.map(item => renderFoodRow(item, 'quantity 1.0 · ' + item.logCount + ' logs'))}</>}
      {!!savedMatches.length && <><Text style={s.label}>Saved meals</Text>{savedMatches.map(routine => <Card key={routine.id} style={{ padding: 16 }}>
        <View style={s.row}>
          {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={52} />}
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>{routine.name}</Text>
            <Text style={s.sub}>{Math.round(sumMacros(routine.foods).calories)} kcal · P {Math.round(sumMacros(routine.foods).protein)} g · quantity 1.0</Text>
          </View>
        </View>
        <Button title={'Add ' + routine.name} disabled={busy} onPress={() => onAddSaved(routine)} />
      </Card>)}</>}
      <Text style={s.label}>Indian foods</Text>
      {indianResults.length ? (showAllResults ? indianResults : indianResults.slice(0, 12)).map(item => renderFoodRow(item)) : <Text style={s.sub}>No close Indian food match. AI log above can still estimate it.</Text>}
      {!showAllResults && indianResults.length > 12 && <Button title={`Show all ${indianResults.length} foods`} secondary onPress={() => setShowAllResults(true)} />}
      {!!packagedResults.length && <><Text style={s.label}>Packaged foods</Text>{packagedResults.map(item => renderFoodRow(item))}</>}
    </>;
  }, [debouncedQuery, indianFoods, logs, recentFoods, recentNames, savedFoods, savedNames, packaged, busy, renderFoodRow, onAddSaved, showAllResults]);

  return <>
    <Card>
      <Text style={s.label}>Search meals</Text>
      <TextInput accessibilityLabel="Search food" placeholder="Try rice, paneer sabzi, 2 roti and dal…" placeholderTextColor={C.muted}
        value={query} onChangeText={changeQuery} maxLength={300} returnKeyType="search" autoCorrect={false}
        style={[s.input, { backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
      <Text style={s.sub}>Recent and saved come first. {indianFoods.length.toLocaleString()} foods are saved in the app. Spelling mistakes are okay.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Button style={{ flex: 1, minWidth: 0 }} title="Search India packaged foods" secondary disabled={busy || query.trim().length < 2}
          onPress={() => {
            const searched = queryRef.current.trim();
            // A slow packaged search must not land under a newer query.
            onPackagedSearch(searched, found => {
              if (queryRef.current.trim() === searched) setPackaged(found);
            });
          }} />
        <Button style={{ flex: 1, minWidth: 0 }} title="Enter manually" secondary onPress={onManual} />
      </View>
    </Card>
    {normalizeFoodName(query) ? <>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={'AI log ' + query}
        onPress={() => onAiLog(queryRef.current.trim())}>
        <Card style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1 }}>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>AI log “{query.trim()}”</Text>
              <Text style={{ color: C.muted, fontSize: 12, fontWeight: '600' }}>AI estimates the full meal. You confirm quantity before saving.</Text>
            </View>
            <Sparkles color={C.text} size={23} />
          </View>
        </Card>
      </FeedbackPressable>
      {results}
    </> : emptyContent}
  </>;
});

export default function LogScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutritionPick(['addFood', 'addSavedFood', 'appSettings', 'attachGeneratedFoodImage', 'baseGoals', 'deleteFood', 'dismissMealAddStatus', 'goalsForDate', 'logs', 'mealAddStatus', 'profile', 'recentFoods', 'removeSavedFood', 'saveRoutine', 'savedFoods', 'selectedDate', 'setSelectedDate', 'todayDate', 'updateFoodLog', 'uploadMealPhoto', 'user', 'waterLogs']);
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
  const [indianFoods, setIndianFoods] = useState(getLoadedBundledFoods);
  const [food, setFood] = useState<Food | null>(null);
  const [editName, setEditName] = useState('');
  const [baseMacros, setBaseMacros] = useState<Macros>({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  const [unit, setUnit] = useState<Unit>('gram');
  const [qty, setQty] = useState(1);
  const [macroInputs, setMacroInputs] = useState({ calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '' });
  const [baseExtras, setBaseExtras] = useState<{ fiber?: number; sugar?: number }>({});
  const [cookingStyle, setCookingStyle] = useState<CookingStyle>('normal');
  const [favorite, setFavorite] = useState(false);
  const [correction, setCorrection] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const addingRef = useRef(false);
  const [focused, setFocused] = useState(true);
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const latch = useRef(false);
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
  const [fastTarget, setFastTarget] = useState(14);
  const [editingLog, setEditingLog] = useState<{ id: string; meal: MealType; date: string } | null>(null);
  const [fastTick, setFastTick] = useState(0);
  const dateStripRef = useRef<ScrollView>(null);

  useEffect(() => {
    let active = true;
    void loadIndianFoods().then(foods => { if (active) setIndianFoods(foods); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (params.mode) {
      const mapped: AddMode = params.mode === 'AI Photo' ? 'Photo' : params.mode === 'Describe' ? 'Voice' : params.mode === 'Quick Add' ? 'QuickAdd' : (params.mode as AddMode);
      if (['Photo', 'Voice', 'Search', 'Barcode', 'QuickAdd'].includes(mapped)) {
        setMode(mapped);
        if (mapped === 'Photo') openFoodCamera(false);
        setMeal(['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '') ? params.meal as MealType : autoMeal());
      }
    } else if (['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '')) {
      setMeal(params.meal as MealType);
    }
  }, [openFoodCamera, params.mode, params.meal, params.t]);
  useFocusEffect(React.useCallback(() => { setFocused(true); setMeal(current => mode === null ? autoMeal() : current); return () => setFocused(false); }, [mode]));
  // The fasting clock keeps moving while this screen stays open.
  useEffect(() => {
    if (!focused || !n.appSettings.fastingTracker || n.selectedDate !== today) return undefined;
    const timer = setInterval(() => setFastTick(tick => tick + 1), 60000);
    return () => clearInterval(timer);
  }, [focused, n.appSettings.fastingTracker, n.selectedDate, today]);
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

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage('');
    try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };

  const entries = useMemo(() => n.logs.filter(l => l.date === n.selectedDate), [n.logs, n.selectedDate]);
  const total = useMemo(() => sumMacros(entries), [entries]);
  const catalogueReady = useFoodCatalogueReady();
  const micros = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  const waterTotal = useMemo(() => waterTotalMl(n.waterLogs, entries, n.selectedDate), [entries, n.selectedDate, n.waterLogs]);
  const waterGoal = useMemo(() => {
    if (n.baseGoals.waterMl) return n.baseGoals.waterMl;
    try { return waterGoalMl(n.profile); } catch { return 2500; }
  }, [n.baseGoals.waterMl, n.profile]);
  const selectedGoals = n.goalsForDate(n.selectedDate);
  const fiberGoal = useMemo(() => {
    if (selectedGoals.fiber) return selectedGoals.fiber;
    try { return fiberGoalG(n.profile); } catch { return 30; }
  }, [selectedGoals.fiber, n.profile]);
  const entriesByMeal = useMemo(() => {
    const grouped = new Map<MealType, typeof entries>();
    for (const mealOption of MEALS) grouped.set(mealOption.id, []);
    for (const entry of entries) grouped.get(entry.meal)?.push(entry);
    return grouped;
  }, [entries]);
  const yesterday = shiftDate(n.selectedDate, -1);
  const yesterdayEntries = useMemo(() => n.logs.filter(l => l.date === yesterday), [n.logs, yesterday]);

  const baseQuantity = food ? quantityBase(food) : { grams: null, pieces: null, plates: 1, plateLabel: 'Plate' as const };
  const knownBaseGrams = baseQuantity.grams;
  const multiplier = food ? quantityMultiplier(unit, qty, baseQuantity) : 1;
  const effectiveCookingStyle: CookingStyle = isPackagedFood(food) ? 'normal' : cookingStyle;
  const scaled = food ? applyCookingStyle(scaleMacros(baseMacros, Math.max(0.01, multiplier)), effectiveCookingStyle, Math.max(0.01, multiplier)) : null;

  const syncInputs = (base: Macros, mult: number, style: CookingStyle, extras: { fiber?: number; sugar?: number } = baseExtras) => {
    const values = applyCookingStyle(scaleMacros(base, Math.max(0.01, mult)), isPackagedFood(food) ? 'normal' : style, Math.max(0.01, mult));
    setMacroInputs({
      calories: String(Math.round(values.calories)),
      protein: String(Math.round(values.protein * 10) / 10),
      carbs: String(Math.round(values.carbs * 10) / 10),
      fat: String(Math.round(values.fat * 10) / 10),
      fiber: extras.fiber === undefined ? '' : String(Math.round(extras.fiber * Math.max(0.01, mult) * 10) / 10),
      sugar: extras.sugar === undefined ? '' : String(Math.round(extras.sugar * Math.max(0.01, mult) * 10) / 10),
    });
  };
  const openPreview = (item: Food, editLog?: FoodLog, keepEditing = false) => {
    if (editLog) {
      setEditingLog({ id: editLog.id, meal: editLog.meal, date: editLog.date });
      setMeal(editLog.meal);
    } else if (!keepEditing) {
      setEditingLog(null);
    }
    // Photos belong to one estimate only. A stale photo must never attach
    // to a different food opened later.
    if (pendingPhotoOwnerRef.current !== item.id) { setPendingPhoto(null); pendingPhotoOwnerRef.current = null; }
    if (packetPhotosOwnerRef.current !== item.id) { setPacketPhotos({}); packetPhotosOwnerRef.current = null; }
    setFood(item);
    setEditName(item.name);
    setBaseMacros(item.macros);
    const itemBaseQuantity = quantityBase(item);
    setUnit(itemBaseQuantity.grams ? 'gram' : 'plate');
    setQty(quantityForMultiplier(itemBaseQuantity.grams ? 'gram' : 'plate', 1, itemBaseQuantity));
    setCookingStyle('normal');
    setFavorite(Boolean(item.favorite));
    setPackWeightChecked(!item.needsPackWeight);
    setCorrection('');
    setEditTranscript(item.transcript ?? '');
    const extras = {
      ...(item.fiber !== undefined && Number.isFinite(item.fiber) && item.fiber >= 0 ? { fiber: item.fiber } : {}),
      ...(item.sugar !== undefined && Number.isFinite(item.sugar) && item.sugar >= 0 ? { sugar: item.sugar } : {}),
    };
    setBaseExtras(extras);
    syncInputs(item.macros, 1, 'normal', extras);
  };
  const changeQty = (next: number) => {
    setQty(next);
    if (food) syncInputs(baseMacros, quantityMultiplier(unit, next, baseQuantity), effectiveCookingStyle);
  };
  const changeUnit = (next: Unit) => {
    if (!food || next === unit) return;
    if (next === 'gram' && !knownBaseGrams) return;
    if (next === 'piece' && !baseQuantity.pieces) return;
    const nextQty = quantityForMultiplier(next, multiplier, baseQuantity);
    setUnit(next);
    setQty(nextQty);
    syncInputs(baseMacros, quantityMultiplier(next, nextQty, baseQuantity), effectiveCookingStyle);
  };
  const changeStyle = (next: CookingStyle) => {
    setCookingStyle(next);
    syncInputs(baseMacros, multiplier, next);
  };
  const editMacro = (key: keyof Macros, text: string) => {
    setMacroInputs(prev => ({ ...prev, [key]: text }));
    const value = Number(text);
    if (!text.trim() || !Number.isFinite(value) || value < 0) return;
    const option = COOKING_STYLE_OPTIONS.find(o => o.id === effectiveCookingStyle);
    const delta = (key === 'calories' ? option?.calorieDelta ?? 0 : key === 'fat' ? option?.fatDeltaG ?? 0 : 0) * Math.max(0.01, multiplier);
    setBaseMacros(prev => ({ ...prev, [key]: Math.max(0, (value - delta) / Math.max(0.01, multiplier)) }));
  };
  const editExtra = (key: 'fiber' | 'sugar', text: string) => {
    setMacroInputs(prev => ({ ...prev, [key]: text }));
    if (!text.trim()) {
      setBaseExtras(prev => ({ ...prev, [key]: undefined }));
      return;
    }
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0) return;
    setBaseExtras(prev => ({ ...prev, [key]: value / Math.max(0.01, multiplier) }));
  };

  const resolvePhoto = async (item: Food): Promise<Food> => {
    if (!pendingPhoto || pendingPhotoOwnerRef.current !== item.id || item.source !== 'ai_scan') return item;
    const photoId = await n.uploadMealPhoto(pendingPhoto.base64);
    return photoId ? { ...item, image: undefined, photoId } : { ...item, image: pendingPhoto.dataUri };
  };
  const queueGeneratedFoodImage = React.useCallback((item: Food, addPromise: Promise<FoodLog>) => {
    if (item.source !== 'ai_scan' || item.image || item.photoId || item.generatedSpriteKey || item.barcode) return;
    void addPromise.then(async log => {
      try {
        const ingredientQuantity = item.ingredients?.length
          ? item.ingredients.map(ingredient => ingredient.quantity + ' ' + ingredient.name).join(' and ')
          : '';
        const key = await oracleGenerateFoodSprite(item.name, ingredientQuantity || item.quantity || item.serving);
        await n.attachGeneratedFoodImage(log.id, key);
      } catch {
        await n.attachGeneratedFoodImage(log.id, null).catch(() => undefined);
      }
    }).catch(() => undefined);
  }, [n]);
  const foodImageRetryStartedAt = React.useRef(Date.now());
  const foodImageRetryIds = React.useRef(new Set<string>());
  useEffect(() => {
    for (const log of n.logs) {
      if (!log.generatedImagePending || log.generatedSpriteKey || log.image || log.photoId) continue;
      if (Date.parse(log.createdAt) >= foodImageRetryStartedAt.current) continue;
      if (foodImageRetryIds.current.has(log.id)) continue;
      foodImageRetryIds.current.add(log.id);
      queueGeneratedFoodImage(log, Promise.resolve(log));
    }
  }, [n.logs, queueGeneratedFoodImage]);
  const correctedBarcodeFood = (): Food | null => {
    if (!food?.barcode || !editName.trim()) return null;
    const grams = food.servingGrams;
    const per100 = grams && grams > 0 ? 100 / grams : null;
    const per100Extras = { ...(food.nutritionPer100g ?? {}) };
    if (baseExtras.fiber === undefined) delete per100Extras.fiber;
    if (baseExtras.sugar === undefined) delete per100Extras.sugar;
    return {
      ...food,
      name: editName.trim(),
      macros: baseMacros,
      fiber: baseExtras.fiber,
      sugar: baseExtras.sugar,
      source: 'barcode',
      ...(per100 ? { nutritionPer100g: {
        ...per100Extras,
        calories: Math.round(baseMacros.calories * per100),
        protein: Math.round(baseMacros.protein * per100 * 10) / 10,
        carbs: Math.round(baseMacros.carbs * per100 * 10) / 10,
        fat: Math.round(baseMacros.fat * per100 * 10) / 10,
        ...(baseExtras.fiber !== undefined ? { fiber: Math.round(baseExtras.fiber * per100 * 10) / 10 } : {}),
        ...(baseExtras.sugar !== undefined ? { sugar: Math.round(baseExtras.sugar * per100 * 10) / 10 } : {}),
        ...(food.sodiumMg !== undefined ? { sodiumMg: Math.round(food.sodiumMg * per100) } : {}),
        ...(food.saturatedFat !== undefined ? { saturatedFat: Math.round(food.saturatedFat * per100 * 10) / 10 } : {}),
      } } : {}),
    };
  };
  const saveBarcodeCorrection = async () => {
    const corrected = correctedBarcodeFood();
    if (!corrected) return;
    await cacheBarcodeFood(corrected, true);
    setMissingBarcode('');
  };
  // A cleared or invalid macro box must not silently save the old value.
  // Fiber and sugar may stay blank, which means unknown.
  const macroInputsValid = () =>
    (['calories', 'protein', 'carbs', 'fat'] as const).every(key =>
      macroInputs[key].trim() !== '' && Number.isFinite(Number(macroInputs[key])) && Number(macroInputs[key]) >= 0) &&
    (['fiber', 'sugar'] as const).every(key =>
      macroInputs[key].trim() === '' || (Number.isFinite(Number(macroInputs[key])) && Number(macroInputs[key]) >= 0));
  const finalFood = (): Food | null => {
    if (!food || !scaled || !editName.trim()) return null;
    const unitText = unit === 'gram' ? qty + ' gram' : unit === 'piece' ? qty + (qty === 1 ? ' piece' : ' pieces') : qty + ' ' + baseQuantity.plateLabel.toLowerCase() + (qty === 1 ? '' : 's');
    const corrected = correctedBarcodeFood();
    const fiber = baseExtras.fiber === undefined ? undefined : Math.round(baseExtras.fiber * multiplier * 10) / 10;
    const sugar = baseExtras.sugar === undefined ? undefined : Math.round(baseExtras.sugar * multiplier * 10) / 10;
    const micronutrients = Object.fromEntries(Object.entries(food.micronutrients ?? {})
      .filter(([key, value]) => key !== 'fiber_g' && key !== 'sugar_g' && Number.isFinite(value) && value >= 0)
      .map(([key, value]) => [key, Math.round(value * multiplier * 1000) / 1000]));
    if (fiber !== undefined) micronutrients.fiber_g = fiber;
    if (sugar !== undefined) micronutrients.sugar_g = sugar;
    const baseGrams = baseQuantity.grams;
    const per100 = corrected?.nutritionPer100g ?? (food.nutritionPer100g ? {
      ...food.nutritionPer100g,
      ...(baseExtras.fiber !== undefined && baseGrams ? { fiber: Math.round(baseExtras.fiber * 100 / baseGrams * 10) / 10 } : {}),
      ...(baseExtras.sugar !== undefined && baseGrams ? { sugar: Math.round(baseExtras.sugar * 100 / baseGrams * 10) / 10 } : {}),
    } : undefined);
    if (per100) {
      if (baseExtras.fiber === undefined) delete per100.fiber;
      if (baseExtras.sugar === undefined) delete per100.sugar;
    }
    const missingNutrients = (food.missingNutrients ?? []).filter(key =>
      !(key === 'fiber' && fiber !== undefined) && !(key === 'sugar' && sugar !== undefined));
    const nutritionWarnings = packWeightChecked
      ? food.nutritionWarnings?.filter(warning => !/pack weight/i.test(warning))
      : food.nutritionWarnings;
    return {
      ...food,
      ...(per100 ? { nutritionPer100g: per100 } : {}),
      ...(packWeightChecked ? { needsPackWeight: undefined, nutritionWarnings } : {}),
      name: editName.trim(),
      serving: multiplier === 1
        ? food.serving
        : Math.round(multiplier * 100) / 100 + ' × ' + food.serving.replace(/^\s*[\d.]+\s*×\s*/, '').replace(/\s*\([^)]*\)\s*$/, '') + ' (' + unitText + ')',
      ...(baseGrams ? { servingGrams: Math.round(baseGrams * multiplier * 10) / 10 } : { servingGrams: undefined }),
      macros: scaled,
      ingredients: scaleIngredientEstimates(food.ingredients, multiplier),
      fiber,
      sugar,
      ...(food.sodiumMg !== undefined ? { sodiumMg: Math.round(food.sodiumMg * multiplier) } : {}),
      ...(food.saturatedFat !== undefined ? { saturatedFat: Math.round(food.saturatedFat * multiplier * 10) / 10 } : {}),
      ...(Object.keys(micronutrients).length ? { micronutrients } : { micronutrients: undefined }),
      ...(missingNutrients.length ? { missingNutrients } : { missingNutrients: undefined }),
      ...(food.waterMl !== undefined ? { waterMl: Math.round(food.waterMl * multiplier) } : { waterMl: undefined }),
      favorite,
    };
  };
  const closePreview = () => { setFood(null); setEditingLog(null); setPendingPhoto(null); pendingPhotoOwnerRef.current = null; packetPhotosOwnerRef.current = null; setPacketPhotos({}); setPacketPhotoTarget(null); setMissingBarcode(''); latch.current = false; };

  const lookup = (code: string) => {
    if (latch.current) return;
    latch.current = true;
    setMissingBarcode('');
    setMessage('');
    aiProcessing.startAiJob({
      key: aiJobKey('barcode', code),
      title: 'Checking the barcode',
      detail: code,
      statuses: [
        'Hang tight. Finding the product.',
        'Checking the label macros.',
        'Almost there. Bringing you the numbers.',
      ],
      readyLabel: 'Barcode product is ready',
      resultRoute: '/log',
      task: signal => getFoodByBarcode(code, signal),
      onResult: item => {
        openPreview(item);
        setMessage('Barcode product found. Check label numbers before saving.');
      },
      onError: error => {
        if (error instanceof BarcodeNotFoundError) {
          setMissingBarcode(error.code);
          setBarcode(error.code);
        }
        setMessage(error.message);
      },
      onCancel: () => setMessage('Barcode check cancelled.'),
    });
  };


  const foodFromEstimate = (estimate: ScannerEstimate, options: {
    barcodeCode?: string;
    readingLabel?: boolean;
    packet?: boolean;
    dataUri?: string;
  }): Food => {
    const macros = { calories: estimate.estimated_calories, protein: estimate.protein_g, carbs: estimate.carbs_g, fat: estimate.fat_g };
    const needsPackWeight = estimate.needs_pack_weight === true;
    const searchedForGrams = estimate.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts');
    const wholePackBasis = Boolean(options.packet || searchedForGrams || estimate.brand);
    const servingGrams = needsPackWeight ? undefined
      : options.readingLabel
        ? (estimate.serving_grams && estimate.serving_grams > 0 ? estimate.serving_grams : undefined)
        : wholePackBasis && estimate.pack_weight_grams && estimate.pack_weight_grams > 0 &&
            !(estimate.serving_grams && estimate.serving_grams > estimate.pack_weight_grams * 1.01)
          ? estimate.pack_weight_grams
          : estimate.serving_grams && estimate.serving_grams > 0
            ? estimate.serving_grams
            : estimate.pack_weight_grams && estimate.pack_weight_grams > 0
              ? estimate.pack_weight_grams
              : undefined;
    const per100 = servingGrams ? 100 / servingGrams : undefined;
    const round1 = (value: number) => Math.round(value * 10) / 10;
    const searchedPacket = estimate.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts');
    const missingNutrients = options.readingLabel || options.packet || needsPackWeight || searchedPacket ? [
      ...(estimate.fiber_g === undefined ? ['fiber'] : []),
      ...(estimate.sugar_g === undefined ? ['sugar'] : []),
      ...(estimate.sodium_mg === undefined ? ['sodium'] : []),
      ...(estimate.saturated_fat_g === undefined ? ['saturated fat'] : []),
    ] : [...(estimate.unknown_nutrients ?? [])];
    const badges = new Set<ScanSourceBadge>(estimate.source_badges ?? []);
    if (options.packet) {
      badges.add('front');
      badges.add('back_label');
    } else if (options.readingLabel) {
      badges.add('back_label');
    } else if (needsPackWeight) {
      badges.add('front');
    }
    if (needsPackWeight || missingNutrients.length) badges.add('unknown');
    const quantity = needsPackWeight
      ? undefined
      : wholePackBasis && estimate.pack_weight_grams && servingGrams === estimate.pack_weight_grams
        ? `${estimate.pack_weight_grams} g`
        : estimate.quantity ?? (estimate.pack_weight_grams ? `${estimate.pack_weight_grams} g` : undefined);
    return {
      id: options.barcodeCode ? 'off-' + options.barcodeCode : 'ai-' + Date.now(),
      name: estimate.food_name,
      serving: needsPackWeight ? '1 pack' : estimate.serving_description,
      source: options.barcodeCode ? 'barcode' : 'ai_scan',
      ...(options.dataUri ? { image: options.dataUri } : {}),
      ...(estimate.transcript ? { transcript: estimate.transcript } : {}),
      ...(!needsPackWeight && !searchedPacket && !options.packet && !options.readingLabel && estimate.ingredients?.length
        ? { ingredients: estimate.ingredients.map(item => ({ ...item })) }
        : {}),
      ...(estimate.brand ? { brand: estimate.brand } : {}),
      ...(quantity ? { quantity } : {}),
      ...(servingGrams ? { servingGrams } : {}),
      ...(!needsPackWeight && estimate.fiber_g !== undefined ? { fiber: estimate.fiber_g } : {}),
      ...(!needsPackWeight && estimate.sugar_g !== undefined ? { sugar: estimate.sugar_g } : {}),
      ...(!needsPackWeight && estimate.sodium_mg !== undefined ? { sodiumMg: estimate.sodium_mg } : {}),
      ...(!needsPackWeight && estimate.saturated_fat_g !== undefined ? { saturatedFat: estimate.saturated_fat_g } : {}),
      ...(options.packet
        ? { category: 'Packaged food', sourceName: estimate.source_name ? 'Printed label plus ' + estimate.source_name : 'AI read front and back label' }
        : options.readingLabel
          ? { category: 'Packaged food', sourceName: estimate.source_name ? 'Printed label plus ' + estimate.source_name : 'AI read your packet label' }
          : searchedPacket
            ? { category: 'Packaged food', sourceName: estimate.source_name || 'Exact product search' }
            : {}),
      ...(estimate.source_url ? { sourceUrl: estimate.source_url } : {}),
      ...(estimate.source_confidence ? { scanSourceConfidence: estimate.source_confidence } : {}),
      ...(options.barcodeCode ? { barcode: options.barcodeCode } : {}),
      ...(needsPackWeight ? {
        needsPackWeight: true,
        nutritionWarnings: [options.packet
          ? 'Pack weight or exact nutrition is still not readable from the two photos. Replace the back label with a clearer photo or check the printed numbers before saving.'
          : 'Pack weight and exact nutrition are not visible in this photo. Scan the back label or check the pack weight and label numbers before saving.'],
      } : {}),
      ...(missingNutrients.length ? { missingNutrients } : {}),
      ...(badges.size ? { scanSourceBadges: [...badges] } : {}),
      ...(per100 ? { nutritionPer100g: {
        calories: Math.round(macros.calories * per100),
        protein: round1(macros.protein * per100),
        carbs: round1(macros.carbs * per100),
        fat: round1(macros.fat * per100),
        ...(!needsPackWeight && estimate.fiber_g !== undefined ? { fiber: round1(estimate.fiber_g * per100) } : {}),
        ...(!needsPackWeight && estimate.sugar_g !== undefined ? { sugar: round1(estimate.sugar_g * per100) } : {}),
        ...(!needsPackWeight && estimate.sodium_mg !== undefined ? { sodiumMg: Math.round(estimate.sodium_mg * per100) } : {}),
        ...(!needsPackWeight && estimate.saturated_fat_g !== undefined ? { saturatedFat: round1(estimate.saturated_fat_g * per100) } : {}),
      } } : {}),
      macros,
    };
  };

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
      needsPackWeight: next.needsPackWeight,
      nutritionWarnings: next.nutritionWarnings,
      ingredients: next.ingredients,
      missingNutrients: next.missingNutrients,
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
      : 'Take a clear photo of the front of the pack.');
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
    setPacketPhotos(current => {
      const next = { ...current };
      delete next[target];
      return next;
    });
    setMessage(target === 'front' ? 'Front photo removed.' : 'Back label removed.');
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
    void identifyMealPhoto(base64, 'image/jpeg', signal)
      .then(identity => { if (identity) reportIdentity(identity); })
      .catch(() => undefined);
    return task(signal);
  };

  const analyzePacketPhotos = () => {
    const front = packetPhotos.front;
    const back = packetPhotos.back;
    if (!front || !back) return;
    void hapticStrongSelection();
    const hint = aiHint;
    const previousFood = food;
    setFood(null);
    setMessage('');
    aiProcessing.startAiJob({
      key: aiJobKey('packet-photo', `${front.base64.length}:${back.base64.length}:${front.base64.slice(0, 16)}:${back.base64.slice(0, 16)}`),
      title: 'Reading front & back + Google',
      detail: 'Matching label numbers with product nutrition.',
      statuses: [
        'Hang tight. Reading the front pack.',
        'Searching Google & reading back nutrition label.',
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
        const item = foodFromEstimate(estimate, { packet: true, dataUri: front.dataUri });
        setPendingPhoto(front); pendingPhotoOwnerRef.current = item.id;
        setPacketPhotos({ front, back }); packetPhotosOwnerRef.current = item.id;
        openPreview(item, undefined, true);
        setMessage(estimate.needs_pack_weight
          ? 'Pack weight or exact nutrition is still not readable. Replace the back label with a clearer photo or check the printed numbers before saving.'
          : '');
      },
      onError: error => {
        if (previousFood) setFood(previousFood);
        setMessage(error.message);
      },
      onCancel: () => {
        if (previousFood) setFood(previousFood);
        setMessage('Two photo packet check cancelled.');
      },
    });
  };

  const analyzePhoto = (base64: string, dataUri: string) => {
    const barcodeCode = missingBarcode;
    const readingLabel = Boolean(barcodeCode || labelScan);
    const hint = aiHint;
    setMessage('');
    aiProcessing.startAiJob({
      key: aiJobKey(readingLabel ? 'barcode-label' : 'food-photo', barcodeCode || `${base64.length}:${base64.slice(0, 24)}:${base64.slice(-24)}`),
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
      task: withFastIdentity(base64, signal => readingLabel
        ? scanBarcodeLabelPhoto(base64, barcodeCode, 'image/jpeg', signal)
        : scanMealPhoto(base64, 'image/jpeg', hint, signal)),
      onResult: estimate => {
        const item = foodFromEstimate(estimate, {
          barcodeCode: barcodeCode || undefined,
          readingLabel,
          dataUri,
        });
        setPendingPhoto({ base64, dataUri }); pendingPhotoOwnerRef.current = item.id;
        if ((estimate.needs_pack_weight || estimate.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts')) && !readingLabel) {
          setPacketPhotos({ front: { base64, dataUri } }); packetPhotosOwnerRef.current = item.id;
        } else {
          setPacketPhotos({}); packetPhotosOwnerRef.current = null;
        }
        openPreview(item);
        setLabelScan(false);
        setMessage(readingLabel
          ? 'AI read the packet label · ' + estimate.confidence + ' confidence. Check every number against the packet, then save.' + (barcodeCode ? ' This barcode will be remembered on this phone.' : '')
          : estimate.needs_pack_weight
            ? 'Exact pack could not be matched safely. Scan the back label or check the pack weight and label numbers before saving.'
            : estimate.source_name
              ? 'Exact pack matched from ' + estimate.source_name + ' · ' + (estimate.source_confidence || estimate.confidence) + ' confidence. Check quantity before saving.'
              : 'AI estimate · ' + estimate.confidence + ' confidence. Check quantity before saving.');
      },
      onError: error => setMessage(error.message),
      onCancel: () => setMessage('AI photo check cancelled.'),
    });
  };

  const mealSelector = <View style={{ gap: 8 }}>
    <Text style={s.sub}>Meal picked by time of day. Tap to change.</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {MEALS.map(m => <StampChip key={m.id} label={m.label} selected={meal === m.id} onPress={() => setMeal(m.id)} />)}
    </View>
  </View>;

  const isLiked = (item: Food) => n.savedFoods.some(routine => routine.name === item.name && routine.foods.length === 1 && (routine.foods[0]?.brand ?? '') === (item.brand ?? ''));
  const toggleLike = async (item: Food) => {
    void hapticButtonPress();
    const existing = n.savedFoods.find(routine => routine.name === item.name && routine.foods.length === 1 && (routine.foods[0]?.brand ?? '') === (item.brand ?? ''));
    try {
      if (existing) { await n.removeSavedFood(existing.id); setMessage(`${item.name} removed from Saved.`); }
      else { await n.saveRoutine(item.name, [item], meal); setMessage(`${item.name} added to Saved ❤️`); }
    } catch { setMessage('Could not save. Please try again.'); }
  };
  const heartButton = (item: Food) => (
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={isLiked(item) ? `Unlike ${item.name}` : `Like and save ${item.name}`}
      onPress={() => void toggleLike(item)} style={{ padding: 6, flexShrink: 0 }}>
      <Heart size={22} color={isLiked(item) ? '#FF4D6D' : C.muted} fill={isLiked(item) ? '#FF4D6D' : 'transparent'} />
    </FeedbackPressable>
  );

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
  ), [n.savedFoods, stablePreview, stableToggleLike]);

  const addFlow = mode !== null && <>
    <View style={[s.row, { flexWrap: 'wrap' }]}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Back to Nutrition" onPress={() => { void hapticTabSelect(); closeFoodCamera(); setMode(null); setMissingBarcode(''); setMessage(''); }}
        style={{ maxWidth: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
        <ChevronLeft color={C.text} size={17} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Nutrition</Text>
      </FeedbackPressable>
      <Text style={s.sub}>Adding to {mealLabel(meal)} · {n.selectedDate === today ? 'Today' : n.selectedDate}</Text>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {([['Photo', Camera], ['Voice', Sparkles], ['Search', Search], ['Barcode', ScanBarcode]] as const).map(([id, Icon]) =>
        <FeedbackPressable key={id} accessibilityRole="tab" accessibilityLabel={id} accessibilityState={{ selected: mode === id }}
          onPress={() => { void hapticTabSelect(); switchAddMode(id); setMissingBarcode(''); latch.current = false; setMessage(''); }}
          style={{ flexGrow: 1, flexBasis: compact ? '47%' : '22%', minWidth: 0, minHeight: 48, flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', paddingVertical: 12, borderRadius: 14, backgroundColor: mode === id ? C.coral : C.card, borderColor: mode === id ? C.coral : C.line, borderWidth: 1 }}>
          <Icon size={16} color={mode === id ? C.onAccent : C.muted} />
          <Text style={{ fontSize: 12, color: mode === id ? C.onAccent : C.muted, fontWeight: '800' }}>{id}</Text>
        </FeedbackPressable>)}
    </View>
    {mealSelector}
    {!!message && <FeedbackBanner kind={(message.startsWith('Added') || message.startsWith('AI') || message.startsWith('Food') || message.includes('repeated') || message.includes('added.')) ? 'success' : 'error'} message={message} />}
    <MealAddStatusPill status={n.mealAddStatus} onDismiss={n.dismissMealAddStatus} />

    {modeTransitioning && <View style={{ minHeight: 240 }} />}
    {!modeTransitioning && mode === 'Search' && <FoodSearchPanel
      indianFoods={indianFoods}
      logs={n.logs}
      recentFoods={n.recentFoods}
      savedFoods={n.savedFoods}
      busy={busy}
      renderFoodRow={foodRow}
      onAddSaved={routine => { void hapticStrongSelection(); setMessage(''); void n.addSavedFood(routine.id, n.selectedDate, { meal }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save. Food removed. Totals restored.')); }}
      onManual={() => setMode('QuickAdd')}
      onPackagedSearch={(searchText, onFound) => {
        setMessage('');
        aiProcessing.startAiJob({
          key: aiJobKey('packaged-search', searchText),
          title: 'Finding packaged food',
          detail: searchText,
          statuses: ['Hang tight. Checking products in India.', 'Matching the label macros.', 'Almost there.'],
          readyLabel: 'Packaged food results are ready',
          resultRoute: '/log',
          task: signal => searchFoods(searchText, signal),
          onResult: found => { onFound(found); if (!found.length) setMessage('No packaged products found. Try another name.'); },
          onError: error => setMessage(error.message),
          onCancel: () => setMessage('Packaged food search cancelled.'),
        });
      }}
      onAiLog={mealText => {
        setMessage('');
        aiProcessing.startAiJob({
          key: aiJobKey('food-text', mealText),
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
          task: signal => estimateVoiceMeal({ text: mealText }, signal),
          onResult: estimate => openPreview(foodFromEstimate(estimate, {})),
          onError: error => setMessage(error.message),
          onCancel: () => setMessage('AI meal check cancelled.'),
        });
      }}
      emptyContent={<Deferred cacheKey="log-search-library" minHeight={640}>
        {!!n.savedFoods.length && <><Text style={s.label}>Saved meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.savedFoods.slice(0, 10).map(routine => <FeedbackPressable key={routine.id} accessibilityRole="button" accessibilityLabel={'Preview saved ' + routine.name}
              onPress={() => openPreview(combineFoods(routine.name, routine.foods))}
              onLongPress={() => Alert.alert('Remove from Saved?', routine.name, [{ text: 'Keep it', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void n.removeSavedFood(routine.id) }])}
              style={{ width: 138, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={54} />}
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{routine.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(sumMacros(routine.foods).calories)} kcal · P {Math.round(sumMacros(routine.foods).protein)} g</Text>
            </FeedbackPressable>)}
          </ScrollView></>}
        {!!n.recentFoods.length && <><Text style={s.label}>Recent meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.recentFoods.slice(0, 10).map(item => <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityLabel={'Preview recent ' + item.name}
              onPress={() => openPreview(item)} onLongPress={() => void toggleLike(item)}
              style={{ width: 138, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              <PrivateMealPhoto food={item} size={54} />
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{item.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(item.macros.calories)} kcal · P {item.macros.protein} g · quantity 1.0</Text>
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
        const item = { ...foodToAdd, generatedImagePending: foodToAdd.source === 'ai_scan' && !foodToAdd.image && !foodToAdd.photoId && !foodToAdd.generatedSpriteKey && !foodToAdd.barcode };
        const addPromise = n.addFood(item, mealAtTap, n.selectedDate);
        queueGeneratedFoodImage(item, addPromise);
        void addPromise
          .then(() => setMessage(`Added to ${mealLabel(mealAtTap)}.`))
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
        const optional = [quick.servingGrams, quick.fiber, quick.sugar, quick.sodium, quick.saturatedFat];
        if (!quick.name.trim() || quick.name.trim().length > 300 ||
          vals.some(v => !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0) ||
          Number(quick.calories) > 20000 ||
          [quick.protein, quick.carbs, quick.fat].some(v => Number(v) > 3000) ||
          vals.every(v => Number(v) === 0) ||
          (quick.servingGrams.trim() && (!Number.isFinite(Number(quick.servingGrams)) || Number(quick.servingGrams) <= 0)) ||
          optional.some(v => v.trim() && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
          setMessage('Add a food name and valid nonnegative nutrition values.'); return;
        }
        const servingGrams = quick.servingGrams.trim() ? Number(quick.servingGrams) : undefined;
        const macros = { calories: Number(quick.calories), protein: Number(quick.protein), carbs: Number(quick.carbs), fat: Number(quick.fat) };
        // Blank fiber or sugar stays unknown. A same-name catalogue entry
        // is a different portion and must not fill these numbers.
        const manualFiber = quick.fiber.trim() ? Number(quick.fiber) : undefined;
        const manualSugar = quick.sugar.trim() ? Number(quick.sugar) : undefined;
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
          ...(quick.sodium.trim() ? { sodiumMg: Number(quick.sodium) } : {}),
          ...(quick.saturatedFat.trim() ? { saturatedFat: Number(quick.saturatedFat) } : {}),
          ...(per100 ? { nutritionPer100g: {
            calories: Math.round(macros.calories * per100),
            protein: Math.round(macros.protein * per100 * 10) / 10,
            carbs: Math.round(macros.carbs * per100 * 10) / 10,
            fat: Math.round(macros.fat * per100 * 10) / 10,
            ...(manualFiber !== undefined ? { fiber: Math.round(manualFiber * per100 * 10) / 10 } : {}),
            ...(manualSugar !== undefined ? { sugar: Math.round(manualSugar * per100 * 10) / 10 } : {}),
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
              onBarcodeScanned={!busy ? e => lookup(e.data) : undefined} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <StampChip label={facing === 'back' ? 'Back camera' : 'Front camera'} selected={facing === 'front'} onPress={() => setFacing(f => f === 'back' ? 'front' : 'back')} />
        </View>
      </>}
      {mode === 'Barcode' && latch.current && !busy && <Button title="Scan another barcode" secondary onPress={() => { latch.current = false; setMessage('Point your camera at a barcode to try again.'); }} />}
      {mode === 'Barcode' && <>
        <Field label="Or enter barcode manually" value={barcode} onChange={setBarcode} />
        <Button title="Look up barcode" disabled={!barcode.trim() || busy} onPress={() => { latch.current = false; lookup(barcode); }} />
        <Text style={[s.sub, { fontSize: 12 }]}>Product data: Open Food Facts contributors, Open Database License. Always check the packet label.</Text>
        {!!missingBarcode && <View style={{ gap: 10, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 16 }}>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>Product not found yet</Text>
          <Text style={{ color: C.muted, fontSize: 13, fontWeight: '600' }}>Not found in your saved list or Open Food Facts. Last step: AI will read the nutrition label on the packet. Barcode {missingBarcode} will be remembered on this phone.</Text>
          <Button title="AI read nutrition label photo" onPress={() => {
            setAiHint('');
            setLabelScan(true);
            setMode('Photo');
            openFoodCamera(false);
            setMessage('Take a clear photo of the nutrition table on the packet. AI will read the printed numbers.');
          }} />
          <Button title="Enter label numbers manually" secondary onPress={() => setMode('QuickAdd')} />
          <Button title="Search product by name" secondary onPress={() => setMode('Search')} />
        </View>}
      </>}
    </Card>}
    {busy && <ActivityIndicator color={C.coral} />}
  </>;

  const isOled = C.bg === '#000000';
  const glassCardBg = Platform.OS === 'android' ? (isOled ? 'rgba(22,24,34,0.94)' : 'rgba(255,255,255,0.94)') : isOled ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.74)';
  const glassBorder = isOled ? 'rgba(255,255,255,0.13)' : 'rgba(15,23,42,0.10)';

  const nutrientCard = (label: string, value: string, target: string, fraction: number, color: string, hero = false, index = 0) => {
    const inner = (
      <View
        style={{
          width: '100%',
          minWidth: 0,
          backgroundColor: glassCardBg,
          borderColor: hero ? (isOled ? 'rgba(255,255,255,0.18)' : 'rgba(56,189,248,0.28)') : glassBorder,
          borderWidth: 1,
          borderRadius: 18,
          overflow: 'hidden',
          padding: hero ? 0 : 11,
          gap: hero ? 0 : 4,
          height: hero ? undefined : 108,
        }}
      >
        <GuardedBlurView tier="card" intensity={hero ? 58 : 46} tint={isOled ? 'dark' : 'light'} fallbackColor={C.card} />
        {hero ? (
          <LinearGradient
            colors={Platform.OS === 'android' ? (isOled ? ['#1B2A3D', '#1D1F29', '#342428'] : ['#E0F2FE', '#FFFFFF', '#FFEDD5']) : isOled ? ['rgba(56,189,248,0.16)', 'rgba(255,255,255,0.03)', 'rgba(255,107,74,0.14)'] : ['rgba(224,242,254,0.85)', 'rgba(255,255,255,0.75)', 'rgba(255,237,213,0.82)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ padding: 16, gap: 8 }}
          >
            <View style={s.row}>
              <Text style={[s.sub, { fontSize: 12, fontWeight: '700' }]}>{label}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{target}</Text>
            </View>
            <Text style={{ color, fontSize: 28, lineHeight: 33, includeFontPadding: true, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{value}</Text>
            <Progress value={fraction} color={color} />
          </LinearGradient>
        ) : (
          <>
            <Text numberOfLines={1} style={[s.sub, { fontSize: 12, lineHeight: 15, fontWeight: '700' }]}>{label}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color, fontSize: 21, lineHeight: 24, includeFontPadding: true, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{value}</Text>
            <Text numberOfLines={1} style={[s.sub, { fontSize: 11.5, lineHeight: 15 }]}>{target}</Text>
            <Progress value={fraction} color={color} />
          </>
        )}
      </View>
    );
    if (hero) {
      return (
        <View key={label} style={{ flexGrow: 1, flexBasis: '100%', minWidth: 0 }}>
          <NutritionBreathingAura>{inner}</NutritionBreathingAura>
        </View>
      );
    }
    return (
      <StaggeredGlassBlock key={label} index={index} style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0 }}>
        {inner}
      </StaggeredGlassBlock>
    );
  };

  const fasting = (() => {
    void fastTick;
    if (!n.appSettings.fastingTracker) return null;
    let hours: number | null = null;
    let note = 'Log a meal to start the fasting clock from logged times.';
    if (n.selectedDate === today) {
      const last = n.logs.reduce<typeof n.logs[number] | undefined>((latest, log) => !latest || log.createdAt > latest.createdAt ? log : latest, undefined);
      if (last) {
        hours = Math.max(0, (Date.now() - Date.parse(last.createdAt)) / 3600000);
        note = 'Since last logged meal: ' + last.name + '. Based on logged times.';
      }
    } else {
      const first = entries.reduce<typeof entries[number] | undefined>((earliest, log) => !earliest || log.createdAt < earliest.createdAt ? log : earliest, undefined);
      const prev = yesterdayEntries.reduce<typeof yesterdayEntries[number] | undefined>((latest, log) => !latest || log.createdAt > latest.createdAt ? log : latest, undefined);
      if (first && prev) {
        hours = Math.max(0, (Date.parse(first.createdAt) - Date.parse(prev.createdAt)) / 3600000);
        note = 'Gap between the previous day last logged meal and this day first logged meal.';
      }
    }
    return <Card style={{ backgroundColor: glassCardBg, borderColor: glassBorder }}>
      <GuardedBlurView tier="card" intensity={48} tint={isOled ? 'dark' : 'light'} fallbackColor={C.card} />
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
        {[12, 14, 16].map(target => <StampChip key={target} label={target + ' hour goal'} selected={fastTarget === target} onPress={() => setFastTarget(target)} />)}
      </View>
    </Card>;
  })();

  const nutritionDateStrip = <ScrollView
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
        style={{ flex: tabletLandscape ? 1 : undefined, width: tabletLandscape ? undefined : 54, minWidth: tabletLandscape ? 64 : undefined, alignItems: 'center', gap: 2, paddingVertical: tabletLandscape ? 8 : 10, borderRadius: 14, overflow: 'hidden', backgroundColor: selected ? (isOled ? 'rgba(255,107,74,0.20)' : 'rgba(232,93,4,0.12)') : glassCardBg, borderColor: selected ? C.coral : glassBorder, borderWidth: selected ? 1.5 : 1 }}>
        <Text style={{ color: selected ? C.coral : C.muted, fontSize: 10, fontWeight: '700' }}>{date === today ? 'Today' : day.toLocaleDateString('en-US', { weekday: 'short' })}</Text>
        <Text style={{ color: selected ? C.text : C.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{day.getDate()}</Text>
        <Text style={{ color: selected ? C.coral : C.muted, fontSize: 10, fontWeight: '600' }}>{day.toLocaleDateString('en-US', { month: 'short' })}</Text>
      </FeedbackPressable>;
    })}
  </ScrollView>;

  const nutritionSummaryCards = <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
    {nutrientCard('Calories', Math.round(total.calories).toLocaleString() + ' kcal', 'of ' + selectedGoals.calories.toLocaleString() + ' kcal · ' + (total.calories > selectedGoals.calories ? Math.round(total.calories - selectedGoals.calories).toLocaleString() + ' over' : Math.round(selectedGoals.calories - total.calories).toLocaleString() + ' left'), selectedGoals.calories ? total.calories / selectedGoals.calories : 0, C.blue, true, 0)}
    {nutrientCard('Protein', Math.round(total.protein) + ' g', 'of ' + selectedGoals.protein + ' g', selectedGoals.protein ? total.protein / selectedGoals.protein : 0, C.peach, false, 1)}
    {nutrientCard('Fiber', micros.rows.find(row => row.key === 'fiber_g')?.known ? Math.round(micros.fiberG) + ' g' : 'Unknown', micros.rows.find(row => row.key === 'fiber_g')?.known ? 'of ' + fiberGoal + ' g · ' + micros.rows.find(row => row.key === 'fiber_g')!.coveragePct + '% known' : 'not enough data', fiberGoal ? micros.fiberG / fiberGoal : 0, C.green, false, 2)}
    {nutrientCard('Carbs', Math.round(total.carbs) + ' g', 'of ' + selectedGoals.carbs + ' g', selectedGoals.carbs ? total.carbs / selectedGoals.carbs : 0, C.blue, false, 3)}
    {nutrientCard('Fats', Math.round(total.fat) + ' g', 'of ' + selectedGoals.fat + ' g', selectedGoals.fat ? total.fat / selectedGoals.fat : 0, C.yellow, false, 4)}
    {nutrientCard('Sugar', micros.rows.find(row => row.key === 'sugar_g')?.known ? Math.round(micros.sugarG) + ' g' : 'Unknown', micros.rows.find(row => row.key === 'sugar_g')?.known ? 'of 50 g guide · ' + micros.rows.find(row => row.key === 'sugar_g')!.coveragePct + '% known' : 'not enough data', micros.sugarG / 50, C.pink, false, 5)}
    {nutrientCard('Water', formatWaterMl(waterTotal, n.appSettings.waterUnit, 'compact'), 'of ' + formatWaterMl(waterGoal, n.appSettings.waterUnit, 'compact') + ' total', waterGoal ? waterTotal / waterGoal : 0, C.blue, false, 6)}
  </View>;

  const nutritionMealCards = MEALS.map((m, mealIndex) => {
    const foods = entriesByMeal.get(m.id) ?? [];
    const sectionKey = n.selectedDate + ':' + m.id;
    const sectionOpen = mealSectionOpen[sectionKey] ?? foods.length > 0;
    return <StaggeredGlassBlock key={m.id} index={mealIndex + 5}>
    <Card style={{ backgroundColor: glassCardBg, borderColor: glassBorder, ...(tabletLandscape ? { padding: 16, gap: 10 } : {}) }}>
      <GuardedBlurView tier="card" intensity={48} tint={isOled ? 'dark' : 'light'} fallbackColor={C.card} />
      <View style={s.row}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={(sectionOpen ? 'Collapse ' : 'Expand ') + m.label} accessibilityState={{ expanded: sectionOpen }} onPress={() => { void hapticTabSelect(); setMealSectionOpen(current => ({ ...current, [sectionKey]: !sectionOpen })); }} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34 }}>
          <Text style={[s.label, { flexShrink: 1, minWidth: 0 }]}>{m.label} · {Math.round(sumMacros(foods).calories).toLocaleString()} kcal</Text>
          {sectionOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Add ' + m.label}
          onPress={() => { void hapticStrongSelection(); setMeal(m.id); setMode('Search'); setMessage(''); }}
          style={({ pressed }) => ({ minHeight: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg === '#000000' ? 'rgba(255,138,61,0.14)' : 'rgba(232,93,4,0.10)', borderWidth: 1, borderColor: C.bg === '#000000' ? 'rgba(255,138,61,0.34)' : 'rgba(232,93,4,0.26)', paddingHorizontal: 13, opacity: pressed ? 0.82 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
          <Text style={{ color: C.coral, fontSize: 12.5, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>{'+ Add'}</Text>
        </FeedbackPressable>
      </View>
      {sectionOpen && foods.map(entry => <FeedbackPressable key={entry.id} accessibilityLabel={'Edit ' + entry.name} accessibilityHint='Long press to save or unsave' onPress={() => openPreview(entry, entry)} onLongPress={() => void toggleLike(entry)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 72, width: '100%', minWidth: 0 }, n.mealAddStatus?.logId === entry.id && n.mealAddStatus.state !== 'failed' && { backgroundColor: C.cardInner, borderColor: C.green, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 7 }]}>
        <View style={{ width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
          <PrivateMealPhoto food={entry} size={48} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text numberOfLines={2} style={s.label}>{entry.name}</Text>
          <Text numberOfLines={2} style={s.sub}>{entry.serving} · P {entry.macros.protein} · C {entry.macros.carbs} · F {entry.macros.fat}</Text>
          {!!entry.generatedImagePending && !entry.generatedSpriteKey && <Text numberOfLines={1} style={{ color: C.coral, fontSize: 11, fontWeight: '800' }}>Creating food image…</Text>}
        </View>
        <View style={{ minWidth: 76, flexShrink: 0, alignItems: 'flex-end', gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {n.mealAddStatus?.logId === entry.id && n.mealAddStatus.state === 'saved' && <PhaseOneAnimation kind="mealCheck" size={24} active loop={false} fallback={<Check color={C.green} size={16} strokeWidth={3} />} />}
            <Text numberOfLines={1} style={{ color: C.text, fontWeight: '800' }}>{Math.round(entry.macros.calories)} kcal</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {heartButton(entry)}
            <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Delete ' + entry.name}
              onPress={() => {
                const remove = () => void run(() => n.deleteFood(entry.id));
                if (Platform.OS === 'web') { if (window.confirm(`Remove ${entry.name}? This food will be removed from your diary.`)) remove(); return; }
                Alert.alert(`Remove ${entry.name}? 🐣`, 'This food will be removed from your diary.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Yes, remove it', style: 'destructive', onPress: remove }]);
              }} style={{ padding: 6 }}>
              <Trash2 size={17} color={C.muted} />
            </FeedbackPressable>
          </View>
        </View>
      </FeedbackPressable>)}
      {sectionOpen && !foods.length && <EmptyState visual={<MealEmptyVisual />} title={`Nothing logged for ${m.label.toLowerCase()} yet`} message="Tap Add one to start this meal." />}
    </Card>
    </StaggeredGlassBlock>;
  });

  const nutritionView = mode === null && <>
    {tabletLandscape
      ? <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 24 }}>
          <View style={{ gap: 5, flex: 1, minWidth: 0 }}>
            <Text style={[s.eyebrow, { color: C.coral }]}>NUTRITION</Text>
            <Text maxFontSizeMultiplier={1.18} style={[s.title, { color: C.text, fontSize: 38, lineHeight: 46 }]}>{n.selectedDate === today ? 'Today on your plate' : 'Your plate that day'}</Text>
          </View>
          <Text style={[s.sub, { textAlign: 'right', paddingBottom: 5 }]}>{entries.length} foods logged · {Math.round(total.calories).toLocaleString()} kcal eaten</Text>
        </View>
      : <Heading eyebrow="NUTRITION" title={n.selectedDate === today ? 'Today on your plate' : 'Your plate that day'}
          subtitle={(n.selectedDate === today ? '' : n.selectedDate + ' · ') + entries.length + ' foods logged · ' + Math.round(total.calories).toLocaleString() + ' kcal eaten'} />}
    {!!message && <Text accessibilityRole="alert" style={{ color: C.green, fontSize: 13, fontWeight: '700' }}>{message}</Text>}
    <MealAddStatusPill status={n.mealAddStatus} onDismiss={n.dismissMealAddStatus} />
    {nutritionDateStrip}
    {tabletLandscape
      ? <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: TABLET_COLUMN_GAP }}>
          <View style={{ flex: 1.08, minWidth: 0, gap: 12 }}>
            <Text style={{ color: C.text, fontSize: 21, lineHeight: 28, fontWeight: '900' }}>Nutrition summary</Text>
            {nutritionSummaryCards}
            {fasting}
            <Deferred cacheKey="log-micronutrients" minHeight={320}>
            <MicronutrientsCard entries={entries} />
            </Deferred>
          </View>
          <View style={{ flex: 0.92, minWidth: 0, gap: 12 }}>
            <Text style={{ color: C.text, fontSize: 21, lineHeight: 28, fontWeight: '900' }}>Meals</Text>
            <Deferred cacheKey="log-meals" minHeight={760}>
            {nutritionMealCards}
            </Deferred>
          </View>
        </View>
      : <>
          {nutritionSummaryCards}
          <Deferred cacheKey="log-below-fold" minHeight={1150} delayMs={80}>
          {fasting}
          {nutritionMealCards}
          <MicronutrientsCard entries={entries} />
          </Deferred>
        </>}
  </>;

  const sliderRange = unit === 'gram'
    ? { min: Math.min(10, knownBaseGrams ?? 10), max: Math.max(500, Math.ceil((knownBaseGrams ?? 250) * 2 / 50) * 50), step: (knownBaseGrams ?? 250) < 20 ? 1 : 5 }
    : unit === 'piece'
      ? { min: Math.min(1, baseQuantity.pieces ?? 1), max: Math.max(20, (baseQuantity.pieces ?? 8) * 3), step: 1 }
      : { min: 0.25, max: Math.max(4, baseQuantity.plates * 2), step: 0.25 };
  const approxGrams = approxQuantityGrams(multiplier, baseQuantity);


  const packetPhotoCount = Number(Boolean(packetPhotos.front)) + Number(Boolean(packetPhotos.back));
  const showPacketPhotos = Boolean(food && (packetPhotoCount > 0 || food.needsPackWeight || food.scanSourceBadges?.some(badge => badge === 'back_label' || badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts')));
  const packetSourceBadges = food?.scanSourceBadges ?? [];
  const packetPhotoSection = showPacketPhotos && food ? <View style={{ gap: 12 }}>
    <View style={s.row}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>Photos for AI</Text>
      <Text style={{ color: C.coral, fontSize: 13, fontWeight: '900' }}>{packetPhotoCount} {packetPhotoCount === 1 ? 'photo' : 'photos'}</Text>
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
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Analyze both photos" onPress={analyzePacketPhotos}
        style={({ pressed }) => ({
          minHeight: 54,
          borderRadius: 16,
          backgroundColor: C.coral,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.84 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        })}>
        <Text style={{ color: C.onAccent, fontSize: 16, fontWeight: '800' }}>Analyze both photos</Text>
      </FeedbackPressable>
    </>}
  </View> : null;
  const packetSecondaryButton = (title: string, onPress: () => void, disabled = false) => <FeedbackPressable
    accessibilityRole="button"
    accessibilityLabel={title}
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={() => { void hapticStrongSelection(); onPress(); }}
    style={({ pressed }) => ({
      minHeight: 50,
      borderRadius: 14,
      backgroundColor: C.cardInner,
      borderWidth: 1,
      borderColor: C.line,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
      opacity: disabled ? 0.55 : pressed ? 0.82 : 1,
    })}>
    <Text style={{ color: disabled ? C.muted : C.text, fontSize: 14, fontWeight: '800', textAlign: 'center' }}>{title}</Text>
  </FeedbackPressable>;

  const nutritionBackdrop = mode === null ? (
    <AmbientGlowBackdrop
      topLeftColor="#FF6B4A"
      midRightColor="#38BDF8"
      bottomLeftColor="#22C55E"
      isOled={isOled}
    />
  ) : undefined;

  return <>
    <Page refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh} backdrop={nutritionBackdrop} keyboardShouldPersistTaps="handled">
      {nutritionView}
      {addFlow}
      <View style={{ height: 18 }} />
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
          setMessage(target === 'back'
            ? 'Back label added. Analyze both photos when ready.'
            : 'Front photo added. Analyze both photos when ready.');
          return;
        }
        analyzePhoto(base64, dataUri);
      }}
    />}
    <Modal visible={!!food && !foodCamera.open} transparent statusBarTranslucent animationType="fade" onRequestClose={closePreview}>
      <KeyboardAvoidingView behavior={chatKeyboardBehavior(Platform.OS)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.56)', justifyContent: 'center', paddingHorizontal: tiny ? 10 : 14, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 }}>
        <ScrollView style={{ maxHeight: '100%', width: '100%' }} contentContainerStyle={{ alignItems: 'center', paddingVertical: 4 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Card style={{ maxWidth: 500, width: '100%', gap: 13 }}>
            <View style={s.row}>
              <Text style={[s.eyebrow, { flex: 1, minWidth: 0 }]}>{editingLog ? 'EDIT LOGGED FOOD' : 'CONFIRM BEFORE YOU LOG'}</Text>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={closePreview} style={{ width: 38, height: 38, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: C.cardInner }}>
                <X color={C.muted} size={20} />
              </FeedbackPressable>
            </View>
            {!!food && <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
              <PrivateMealPhoto food={food} size={tiny ? 50 : 56} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text maxFontSizeMultiplier={1.18} style={[s.title, { fontSize: tiny ? 19 : 21, lineHeight: tiny ? 26 : 28, letterSpacing: -0.25 }]}>{editName || food.name}</Text>
                {!!food.brand && <Text style={s.sub}>{food.brand}{food.quantity ? ' · Pack ' + food.quantity : ''}</Text>}
                <Text style={s.sub}>{food.serving}{food.barcode ? ' · Barcode ' + food.barcode : ''}</Text>
              </View>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel={favorite ? 'Remove favourite' : 'Save as favourite'} accessibilityState={{ selected: favorite }}
                onPress={() => { void hapticTabSelect(); setFavorite(v => !v); }}
                style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: favorite ? 'rgba(255,77,109,0.16)' : C.cardInner, borderColor: favorite ? '#FF4D6D' : C.line, borderWidth: 1 }}>
                <Heart color={favorite ? '#FF4D6D' : C.muted} fill={favorite ? '#FF4D6D' : 'transparent'} size={21} />
              </FeedbackPressable>
            </View>}
            {packetPhotoSection}
            {!!food?.ingredients?.length && !!scaled && <IngredientBreakdown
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
            <Field label="Food name" value={editName} onChange={setEditName} />
            {!!editTranscript && <View style={{ gap: 8 }}>
              <Text style={s.sub}>What AI heard. Fix it if wrong, then check again.</Text>
              <TextInput accessibilityLabel="Voice transcript" multiline maxLength={2000} value={editTranscript} onChangeText={setEditTranscript}
                style={[s.input, { minHeight: 64, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
              <Button title="Check transcript again" secondary disabled={busy || !editTranscript.trim()} onPress={() => {
                if (!food) return;
                const snapshot = food;
                const transcriptText = editTranscript.trim();
                setFood(null);
                setMessage('');
                aiProcessing.startAiJob({
                  key: aiJobKey('voice-transcript', transcriptText),
                  title: 'Checking the transcript',
                  detail: transcriptText,
                  statuses: ['Hang tight. Loading the macros.', 'Checking the food I heard again.', 'Almost there. Bringing you the numbers.'],
                  readyLabel: 'Transcript result is ready',
                  resultRoute: '/log',
                  task: signal => estimateVoiceMeal({ text: transcriptText }, signal),
                  onResult: estimate => {
                    const corrected = correctedFoodFromEstimate(snapshot, estimate);
                    openPreview(corrected, undefined, true);
                    setMessage('Checked from your transcript. Confirm the numbers before saving.');
                  },
                  onError: error => { setFood(snapshot); setMessage(error.message); },
                  onCancel: () => { setFood(snapshot); setMessage('Transcript check cancelled.'); },
                });
              }} />
            </View>}
            {!!food && (food.nutritionPer100g || food.fiber !== undefined || food.sugar !== undefined || food.sodiumMg !== undefined || food.saturatedFat !== undefined || food.sourceName) && <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 13, gap: 7 }}>
              {!!food.nutritionPer100g && <Text style={[s.sub, { color: C.text, fontWeight: '700', fontSize: 12.5, lineHeight: 19 }]}>Per 100 g: {food.nutritionPer100g.calories} kcal · Protein {food.nutritionPer100g.protein} g · Carbs {food.nutritionPer100g.carbs} g · Fat {food.nutritionPer100g.fat} g{food.nutritionPer100g.fiber !== undefined ? ' · Fiber ' + food.nutritionPer100g.fiber + ' g' : ''}{food.nutritionPer100g.sugar !== undefined ? ' · Sugar ' + food.nutritionPer100g.sugar + ' g' : ''}{food.nutritionPer100g.sodiumMg !== undefined ? ' · Sodium ' + food.nutritionPer100g.sodiumMg + ' mg' : ''}{food.nutritionPer100g.saturatedFat !== undefined ? ' · Saturated fat ' + food.nutritionPer100g.saturatedFat + ' g' : ''}</Text>}
              {(food.sodiumMg !== undefined || food.saturatedFat !== undefined) && <Text style={s.sub}>This quantity:{food.sodiumMg !== undefined ? ' Sodium ' + Math.round(food.sodiumMg * multiplier) + ' mg' : ''}{food.sodiumMg !== undefined && food.saturatedFat !== undefined ? ' ·' : ''}{food.saturatedFat !== undefined ? ' Saturated fat ' + Math.round(food.saturatedFat * multiplier * 10) / 10 + ' g' : ''}</Text>}
              {!!food.sourceName && <Text style={[s.sub, { fontSize: 12 }]}>Source: {food.sourceName}{food.scanSourceConfidence ? ' · ' + food.scanSourceConfidence + ' confidence' : ''}{food.completeness !== undefined ? ' · Label completeness ' + Math.round(food.completeness * 100) + '%' : ''}</Text>}
              {!!food.sourceUrl && <Text style={[s.sub, { fontSize: 11 }]}>{food.sourceUrl}</Text>}
              {!!food.missingNutrients?.length && <Text style={[s.sub, { fontSize: 12 }]}>Unknown: {food.missingNutrients.join(', ')}. These stay blank, not zero.</Text>}
              {food.nutritionWarnings?.map(warning => <Text key={warning} style={[s.sub, { color: C.coral, fontSize: 12, fontWeight: '700' }]}>{warning}</Text>)}
            </View>}
            {!!food?.needsPackWeight && (!packetPhotos.back || food.scanSourceBadges?.includes('back_label')) && <View style={{ backgroundColor: C.cardInner, borderColor: C.coral, borderWidth: 1, borderRadius: 16, padding: 13, gap: 9 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>Confirm pack weight</Text>
              <Text style={s.sub}>{food.scanSourceBadges?.includes('back_label')
                ? 'The back label still does not prove pack weight or exact nutrition. Replace it with a clearer photo, or check the pack weight and edit the numbers below from the printed label.'
                : 'The front photo does not prove pack weight or exact nutrition. Scan the back label for printed numbers, or check the pack weight and edit the numbers below from the label.'}</Text>
              {packetSecondaryButton(packetPhotos.back ? 'Scan back label again' : 'Scan back label', () => openPacketPhotoPicker('back', false))}
              {packetSecondaryButton('Choose back label from gallery', () => openPacketPhotoPicker('back', true))}
              {packetSecondaryButton(packWeightChecked ? 'Back label checked' : 'I checked the back label', () => setPackWeightChecked(true), packWeightChecked)}
            </View>}
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Quantity</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {([
                  ...(knownBaseGrams ? [['gram', 'Gram']] as const : []),
                  ...(baseQuantity.pieces ? [['piece', 'Piece']] as const : []),
                  ['plate', baseQuantity.plateLabel],
                ] as const).map(([id, label]) =>
                  <StampChip key={id} label={label} selected={unit === id} onPress={() => changeUnit(id)} />)}
              </View>
              <View style={s.row}>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel="Decrease quantity"
                  onPress={() => changeQty(Math.max(sliderRange.min, Math.round((qty - sliderRange.step) * 100) / 100))}
                  style={{ width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Minus color={C.text} size={18} />
                </FeedbackPressable>
                <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 1 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ textAlign: 'center', color: C.text, fontSize: 24, lineHeight: 30, fontWeight: '900', includeFontPadding: true }}>{qty} <Text style={{ color: C.muted, fontSize: 13, fontWeight: '700' }}>{unit === 'gram' ? 'gram' : unit === 'piece' ? (qty === 1 ? 'piece' : 'pieces') : baseQuantity.plateLabel.toLowerCase() + (qty === 1 ? '' : 's')}</Text></Text>
                  <Text style={[s.sub, { fontSize: 12 }]}>
                    {unit === 'gram'
                      ? `${Math.round(multiplier * 100) / 100} ${baseQuantity.plateLabel.toLowerCase()}${multiplier === 1 ? '' : 's'}`
                      : approxGrams
                        ? `approx ${approxGrams} g`
                        : 'Approx gram weight unknown'}
                  </Text>
                </View>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel="Increase quantity"
                  onPress={() => changeQty(Math.min(sliderRange.max, Math.round((qty + sliderRange.step) * 100) / 100))}
                  style={{ width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Plus color={C.text} size={18} />
                </FeedbackPressable>
              </View>
              <QuantitySlider value={qty} min={sliderRange.min} max={sliderRange.max} step={sliderRange.step} onChange={changeQty} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {(['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar'] as const).map((key, i) => <View key={key} style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, gap: 6 }}>
                <Text style={[s.sub, { fontSize: 12 }]}>{{ calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)', fiber: 'Fiber (g)', sugar: 'Sugar (g)' }[key]}</Text>
                <TextInput accessibilityLabel={'Edit ' + key} keyboardType="decimal-pad" selectTextOnFocus value={macroInputs[key]}
                  onFocus={() => { void hapticStrongSelection(); }}
                  onChangeText={text => key === 'fiber' || key === 'sugar' ? editExtra(key, text) : editMacro(key, text)}
                  style={[s.input, { minWidth: 0, backgroundColor: C.cardInner, color: [C.coral, C.green, C.blue, C.yellow, C.green, C.pink][i], borderColor: C.line, fontSize: 19, fontWeight: '900' }]} />
              </View>)}
            </View>
            <Text style={[s.sub, { fontSize: 12 }]}>Every number is editable. Quantity changes recalculate instantly.</Text>
            {!isPackagedFood(food) && <View style={{ gap: 8 }}>
              <Text style={s.sub}>Cooking oil / ghee</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {COOKING_STYLE_OPTIONS.map(opt => <StampChip key={opt.id} label={opt.label} selected={cookingStyle === opt.id} onPress={() => changeStyle(opt.id)} />)}
              </View>
            </View>}
            {isPackagedFood(food) && <Text style={[s.sub, { fontSize: 12 }]}>Packaged label numbers are used as written. Cooking oil or ghee is not added on top.</Text>}
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Tell AI what is wrong</Text>
              <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
                <TextInput accessibilityLabel="AI correction" placeholder="Example: only half eaten, no ghee" placeholderTextColor={C.muted}
                  value={correction} onChangeText={setCorrection}
                  style={[s.input, { flex: compact ? undefined : 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
                <Button style={compact ? { width: '100%' } : undefined} title="AI fix" secondary disabled={busy || !correction.trim()} onPress={() => {
                  if (!food) return;
                  const snapshot = food;
                  const correctionText = correction.trim();
                  const photo = pendingPhotoOwnerRef.current === snapshot.id ? pendingPhoto : null;
                  const packetFront = packetPhotosOwnerRef.current === snapshot.id ? packetPhotos.front : undefined;
                  const packetBack = packetPhotosOwnerRef.current === snapshot.id ? packetPhotos.back : undefined;
                  const currentName = editName;
                  setFood(null);
                  setMessage('');
                  aiProcessing.startAiJob({
                    key: aiJobKey('food-correction', `${snapshot.id}:${correctionText}`),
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
                        : estimateVoiceMeal({ correction: true, text: 'Correct this food estimate. Current food: ' + currentName + ', serving: ' + snapshot.serving + '. Correction: ' + correctionText + '. Return the corrected total for one serving.' }, signal),
                    onResult: estimate => {
                      if (packetFront && packetBack) {
                        const item = foodFromEstimate(estimate, { packet: true, dataUri: packetFront.dataUri });
                        setPendingPhoto(packetFront); pendingPhotoOwnerRef.current = item.id;
                        setPacketPhotos({ front: packetFront, back: packetBack }); packetPhotosOwnerRef.current = item.id;
                        openPreview(item, undefined, true);
                      } else {
                        const corrected = correctedFoodFromEstimate(snapshot, estimate);
                        openPreview(corrected, undefined, true);
                      }
                      setCorrection('');
                      setMessage('AI corrected it. Check the numbers before saving.');
                    },
                    onError: error => { setFood(snapshot); setMessage(error.message); },
                    onCancel: () => { setFood(snapshot); setMessage('AI correction cancelled.'); },
                  });
                }} />
              </View>
            </View>
            {editingLog
              ? <Text style={s.sub}>Editing {mealLabel(editingLog.meal)} · {editingLog.date === today ? 'Today' : editingLog.date}. Meal and date stay the same.</Text>
              : mealSelector}
            {!!message && <FeedbackBanner kind="error" message={message} />}
            <Button title={editingLog ? 'Save changes' : '+ Add one to ' + mealLabel(meal)} disabled={busy || !scaled || !editName.trim() || (!!food?.needsPackWeight && !packWeightChecked)} onPress={() => {
              if (addingRef.current) return;
              if (!macroInputsValid()) {
                setMessage('Fill calories, protein, carbs and fat with valid numbers. Fiber and sugar can stay blank if unknown.');
                return;
              }
              const item = finalFood();
              if (!item) return;
              if (!item.name.trim() || item.name.length > 300 || !item.serving.trim() || item.serving.length > 500 || !Object.values(item.macros).every(value => Number.isFinite(value) && value >= 0) || item.macros.calories > 20000 || Math.max(item.macros.protein, item.macros.carbs, item.macros.fat) > 3000) {
                setMessage('Enter a food name and valid nutrition values.');
                return;
              }
              addingRef.current = true;
              void hapticStrongSelection();
              if (editingLog) {
                const editingId = editingLog.id;
                const correctedBarcodeEdit = correctedBarcodeFood();
                closePreview();
                setMessage('');
                void n.updateFoodLog(editingId, item)
                  .then(() => setMessage('Changes saved.'))
                  .catch(error => setMessage(error instanceof Error ? error.message : 'Could not save changes. Please try again.'))
                  .finally(() => { addingRef.current = false; });
                if (correctedBarcodeEdit) {
                  void cacheBarcodeFood(correctedBarcodeEdit, true)
                    .then(() => setMissingBarcode(''))
                    .catch(() => setMessage('Changes saved. Barcode memory could not save yet.'));
                }
                return;
              }
              const mealAtTap = meal;
              const dateAtTap = n.selectedDate;
              const favoriteAtTap = favorite;
              const correctedBarcode = correctedBarcodeFood();
              const foodToAdd = pendingPhoto && pendingPhotoOwnerRef.current === item.id && item.source === 'ai_scan' && !item.photoId
                ? { ...item, image: pendingPhoto.dataUri, generatedImagePending: false }
                : { ...item, generatedImagePending: item.source === 'ai_scan' && !item.image && !item.photoId && !item.generatedSpriteKey && !item.barcode };
              closePreview();
              setMode(null);
              setQuick({ name: '', brand: '', quantity: '', servingGrams: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', saturatedFat: '' });
              setMessage('');
              const addPromise = n.addFood(foodToAdd, mealAtTap, dateAtTap);
              queueGeneratedFoodImage(foodToAdd, addPromise);
              void addPromise
                .catch(error => setMessage(error instanceof Error ? error.message : 'Could not save. Food removed. Totals restored.'))
                .finally(() => { addingRef.current = false; });
              if (correctedBarcode) {
                void cacheBarcodeFood(correctedBarcode, true)
                  .then(() => setMissingBarcode(''))
                  .catch(() => setMessage('Food added. Barcode memory could not save yet.'));
              }
              if (favoriteAtTap) {
                void n.saveRoutine(foodToAdd.name, [foodToAdd], mealAtTap)
                  .catch(() => setMessage('Food added. Favourite save did not finish.'));
              }
            }} />
            <Button title="Bookmark food" secondary disabled={busy || !scaled || !editName.trim() || (!!food?.needsPackWeight && !packWeightChecked)} onPress={() => void run(async () => {
              if (!macroInputsValid()) {
                setMessage('Fill calories, protein, carbs and fat with valid numbers. Fiber and sugar can stay blank if unknown.');
                return;
              }
              const item = finalFood();
              if (!item) return;
              await saveBarcodeCorrection();
              await n.saveRoutine(item.name, [await resolvePhoto(item)], meal);
              closePreview();
              setMessage('Food bookmarked in Saved.');
            })} />
            <Button title="Cancel" secondary onPress={() => { closePreview(); setMessage(''); }} />
            {busy && <ActivityIndicator color={C.coral} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Zap color={C.yellow} size={14} />
              <ScanBarcode color={C.muted} size={14} />
              <Text style={[s.sub, { fontSize: 11 }]}>Photo, voice, search and barcode all land here for one honest check.</Text>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}
