import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, PanResponder, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Camera, Check, ChevronLeft, Clock, Heart, Images, Minus, Plus, ScanBarcode, Search, Sparkles, Timer, Trash2, X, Zap,
} from 'lucide-react-native';
import FloatingAdd from '../FloatingAdd';
import { FoodLibrary } from '../FoodLibrary';
import { waterTotalMl } from '../HydrationCard';
import MicronutrientsCard, { microSummary } from '../MicronutrientsCard';
import PrivateMealPhoto from '../PrivateMealPhoto';
import VoiceMealCard from '../VoiceMealCard';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { combineFoods } from '../../shared/foodHistory';
import { MEAL_PHOTO_JPEG_QUALITY, mealPhotoResize } from '../../shared/mealPhoto';
import { fiberGoalG, foodWaterEstimateMl, scaleMacros, sumMacros, waterGoalMl } from '../../shared/nutrition';
import type { Food, Macros, MealType } from '../../shared/types';
import { scanMealPhoto } from '../../src/services/aiMealScanner';
import { getBundledIndianFoods, loadIndianFoods, searchIndianFoods } from '../../src/services/indianFoods';
import { getFoodByBarcode, searchFoods } from '../../src/services/openFoodFacts';
import { estimateVoiceMeal } from '../../src/services/voiceMealLogger';
import { useNutrition } from '../../src/store';
import { applyCookingStyle, COOKING_STYLE_OPTIONS, type CookingStyle } from '../../src/utils/cookingModifiers';
import { normalizeFoodName } from '../../src/utils/foodSearch';
import { hapticGoalCelebration, hapticRingTick, hapticTabSelect } from '../../src/utils/haptics';
import { Button, C, Card, Field, Heading, Page, Progress, s } from '../ui';

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];
const mealLabel = (meal: MealType) => MEALS.find(m => m.id === meal)?.label ?? meal;

function autoMeal(): MealType {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'snack';
}

function baseGrams(serving: string): number {
  const match = serving.match(/(\d+(?:\.\d+)?)\s*g\b/i);
  const value = match ? Number(match[1]) : 100;
  return Number.isFinite(value) && value >= 10 && value <= 2000 ? value : 100;
}

function StampChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => { void hapticTabSelect(); onPress(); }}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: selected ? '#FFF1CF' : C.cardInner, borderColor: selected ? '#8A5A2B' : C.line, borderWidth: selected ? 2 : 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
    {selected && <View style={{ width: 17, height: 17, borderRadius: 5, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-7deg' }] }}>
      <Check color="#8A5A2B" size={11} strokeWidth={3.6} />
    </View>}
    <Text style={{ color: selected ? '#4A2E18' : C.muted, fontSize: 12, fontWeight: '800' }}>{label}</Text>
  </Pressable>;
}

function QuantitySlider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const [width, setWidth] = useState(0);
  const stateRef = useRef({ value, min, max, step, onChange, width });
  stateRef.current = { value, min, max, step, onChange, width };
  const setFromX = (x: number) => {
    const st = stateRef.current;
    if (!st.width) return;
    const ratio = Math.max(0, Math.min(1, x / st.width));
    const raw = st.min + ratio * (st.max - st.min);
    const stepped = Math.round(raw / st.step) * st.step;
    const next = Math.round(Math.max(st.min, Math.min(st.max, stepped)) * 100) / 100;
    if (next !== st.value) { void hapticRingTick(); st.onChange(next); }
  };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: event => setFromX(event.nativeEvent.locationX),
    onPanResponderMove: event => setFromX(event.nativeEvent.locationX),
  }), []);
  const fraction = max > min ? (value - min) / (max - min) : 0;
  return <View {...pan.panHandlers} accessibilityRole="adjustable" accessibilityLabel="Quantity slider"
    accessibilityValue={{ min, max, now: value }}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}
    style={{ height: 44, justifyContent: 'center' }}>
    <View pointerEvents="none" style={{ height: 10, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }}>
      <View style={{ width: (Math.max(0, Math.min(100, fraction * 100)) + '%') as `${number}%`, height: 10, backgroundColor: C.coral }} />
    </View>
    <View pointerEvents="none" style={{ position: 'absolute', left: width ? Math.max(0, Math.min(width - 30, fraction * width - 15)) : 0, width: 30, height: 30, borderRadius: 10, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }] }}>
      <Check color="#8A5A2B" size={15} strokeWidth={3.4} />
    </View>
  </View>;
}

type AddMode = 'Photo' | 'Voice' | 'Search' | 'Barcode' | 'QuickAdd';
type Unit = 'serving' | 'gram' | 'piece' | 'katori';

export default function LogScreen() {
  const n = useNutrition();
  const params = useLocalSearchParams<{ meal?: string; mode?: string; t?: string }>();
  const today = localDate();
  const [mode, setMode] = useState<AddMode | null>(null);
  const [meal, setMeal] = useState<MealType>(autoMeal);
  const [basket, setBasket] = useState<Food[]>([]);
  const [libraryTab, setLibraryTab] = useState('Discover');
  const [query, setQuery] = useState('');
  const [indianFoods, setIndianFoods] = useState(getBundledIndianFoods);
  const [results, setResults] = useState<Food[]>([]);
  const [food, setFood] = useState<Food | null>(null);
  const [editName, setEditName] = useState('');
  const [baseMacros, setBaseMacros] = useState<Macros>({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  const [unit, setUnit] = useState<Unit>('serving');
  const [qty, setQty] = useState(1);
  const [macroInputs, setMacroInputs] = useState({ calories: '', protein: '', carbs: '', fat: '' });
  const [cookingStyle, setCookingStyle] = useState<CookingStyle>('normal');
  const [favorite, setFavorite] = useState(false);
  const [correction, setCorrection] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(true);
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const latch = useRef(false);
  const [barcode, setBarcode] = useState('');
  const [aiHint, setAiHint] = useState('');
  const [photoSource, setPhotoSource] = useState<'choose' | 'camera' | 'gallery'>('choose');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [pendingPhoto, setPendingPhoto] = useState<{ base64: string; dataUri: string } | null>(null);
  const [quick, setQuick] = useState({ name: '', calories: '', protein: '', carbs: '', fat: '' });
  const [fastTarget, setFastTarget] = useState(14);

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
        setPhotoSource('choose');
        setMeal(['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '') ? params.meal as MealType : autoMeal());
      }
    } else if (['breakfast', 'lunch', 'dinner', 'snack'].includes(params.meal ?? '')) {
      setMeal(params.meal as MealType);
    }
  }, [params.mode, params.meal, params.t]);
  useFocusEffect(React.useCallback(() => { setFocused(true); return () => setFocused(false); }, []));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage('');
    try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };

  const entries = n.logs.filter(l => l.date === n.selectedDate);
  const total = sumMacros(entries);
  const micros = useMemo(() => microSummary(entries), [entries]);
  const waterTotal = waterTotalMl(n.waterLogs, entries, n.selectedDate);
  let waterGoal = n.goals.waterMl ?? 0;
  if (!waterGoal) { try { waterGoal = waterGoalMl(n.profile); } catch { waterGoal = 2500; } }
  let fiberGoal = n.goals.fiber ?? 0;
  if (!fiberGoal) { try { fiberGoal = fiberGoalG(n.profile); } catch { fiberGoal = 30; } }
  const yesterday = shiftDate(n.selectedDate, -1);
  const yesterdayEntries = n.logs.filter(l => l.date === yesterday);

  const multiplier = food ? (unit === 'gram' ? qty / baseGrams(food.serving) : qty) : 1;
  const scaled = food ? applyCookingStyle(scaleMacros(baseMacros, Math.max(0.01, multiplier)), cookingStyle) : null;

  const syncInputs = (base: Macros, mult: number, style: CookingStyle) => {
    const values = applyCookingStyle(scaleMacros(base, Math.max(0.01, mult)), style);
    setMacroInputs({
      calories: String(Math.round(values.calories)),
      protein: String(Math.round(values.protein * 10) / 10),
      carbs: String(Math.round(values.carbs * 10) / 10),
      fat: String(Math.round(values.fat * 10) / 10),
    });
  };
  const openPreview = (item: Food) => {
    setFood(item);
    setEditName(item.name);
    setBaseMacros(item.macros);
    setUnit('serving');
    setQty(1);
    setCookingStyle('normal');
    setFavorite(Boolean(item.favorite));
    setCorrection('');
    syncInputs(item.macros, 1, 'normal');
  };
  const changeQty = (next: number) => {
    setQty(next);
    if (food) syncInputs(baseMacros, unit === 'gram' ? next / baseGrams(food.serving) : next, cookingStyle);
  };
  const changeUnit = (next: Unit) => {
    if (!food || next === unit) return;
    const nextQty = next === 'gram'
      ? Math.max(10, Math.round(baseGrams(food.serving) * multiplier / 10) * 10)
      : Math.max(0.25, Math.round(multiplier * 4) / 4);
    setUnit(next);
    setQty(nextQty);
    syncInputs(baseMacros, next === 'gram' ? nextQty / baseGrams(food.serving) : nextQty, cookingStyle);
  };
  const changeStyle = (next: CookingStyle) => {
    setCookingStyle(next);
    syncInputs(baseMacros, multiplier, next);
  };
  const editMacro = (key: keyof Macros, text: string) => {
    setMacroInputs(prev => ({ ...prev, [key]: text }));
    const value = Number(text);
    if (!text.trim() || !Number.isFinite(value) || value < 0) return;
    const option = COOKING_STYLE_OPTIONS.find(o => o.id === cookingStyle);
    const delta = key === 'calories' ? option?.calorieDelta ?? 0 : key === 'fat' ? option?.fatDeltaG ?? 0 : 0;
    setBaseMacros(prev => ({ ...prev, [key]: Math.max(0, (value - delta) / Math.max(0.01, multiplier)) }));
  };

  const resolvePhoto = async (item: Food): Promise<Food> => {
    if (!pendingPhoto || item.source !== 'ai_scan') return item;
    const photoId = await n.uploadMealPhoto(pendingPhoto.base64);
    return photoId ? { ...item, image: undefined, photoId } : { ...item, image: pendingPhoto.dataUri };
  };
  const finalFood = (): Food | null => {
    if (!food || !scaled || !editName.trim()) return null;
    const unitText = unit === 'gram' ? qty + ' gram' : unit === 'piece' ? qty + ' piece' : unit === 'katori' ? qty + ' katori or plate' : qty + ' serving';
    return {
      ...food,
      name: editName.trim(),
      serving: Math.round(multiplier * 100) / 100 + ' × ' + food.serving + ' (' + unitText + ')',
      macros: scaled,
      waterMl: Math.round(food.waterMl !== undefined ? food.waterMl * multiplier : foodWaterEstimateMl(editName, scaled.calories)),
      favorite,
    };
  };
  const closePreview = () => { setFood(null); setPendingPhoto(null); latch.current = false; };

  const lookup = (code: string) => {
    if (latch.current) return;
    latch.current = true;
    void run(async () => {
      const item = await getFoodByBarcode(code);
      if (!item) throw new Error('Product not found. Try search or quick add.');
      openPreview(item);
    });
  };

  const analyzePhoto = async (base64: string, dataUri: string) => {
    setPendingPhoto({ base64, dataUri });
    const estimate = await scanMealPhoto(base64, 'image/jpeg', aiHint);
    openPreview({
      id: 'ai-' + Date.now(), name: estimate.food_name, serving: estimate.serving_description,
      source: 'ai_scan', image: dataUri,
      macros: { calories: estimate.estimated_calories, protein: estimate.protein_g, carbs: estimate.carbs_g, fat: estimate.fat_g },
    });
    setMessage('AI estimate · ' + estimate.confidence + ' confidence. Check quantity before saving.');
  };
  const pickGallery = () => {
    if (Platform.OS !== 'web') {
      setPhotoSource('gallery');
      void run(async () => {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) { setMessage('Photo access is off. Allow it in system settings or use the camera.'); return; }
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 5, quality: 0.9 });
        const asset = picked.canceled ? undefined : picked.assets[0];
        if (!asset) return;
        const compressed = await manipulateAsync(asset.uri, [{ resize: { width: 1024 } }], { compress: MEAL_PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
        if (!compressed.base64) throw new Error('Unable to prepare photo. Try again.');
        await analyzePhoto(compressed.base64, 'data:image/jpeg;base64,' + compressed.base64);
      });
      return;
    }
    const doc = (globalThis as { document?: Document }).document;
    if (!doc) { setMessage('Gallery is not available here. Use camera instead.'); return; }
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void run(async () => {
        const dataUri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Could not read that photo.'));
          reader.readAsDataURL(file);
        });
        const compressed = await manipulateAsync(dataUri, [{ resize: { width: 1024 } }], { compress: MEAL_PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
        if (!compressed.base64) throw new Error('Unable to prepare photo. Try again.');
        await analyzePhoto(compressed.base64, 'data:image/jpeg;base64,' + compressed.base64);
      });
    };
    input.click();
  };

  const normalizedQuery = normalizeFoodName(query);
  const recentMatches = normalizedQuery
    ? n.recentFoods.filter(f => normalizeFoodName(f.name).includes(normalizedQuery) || normalizedQuery.split(' ').some(word => word.length > 2 && normalizeFoodName(f.name).includes(word))).slice(0, 8)
    : [];
  const savedMatches = normalizedQuery
    ? n.savedFoods.filter(r => normalizeFoodName(r.name).includes(normalizedQuery)).slice(0, 6)
    : [];
  const indianResults = useMemo(
    () => normalizedQuery ? searchIndianFoods(query, indianFoods, n.logs, 20) : [],
    [query, normalizedQuery, indianFoods, n.logs],
  );
  const packagedResults = results.filter(r => !indianResults.some(f => f.id === r.id));

  const repeatYesterday = async (onlyMeal?: MealType) => {
    const foods = yesterdayEntries.filter(e => !onlyMeal || e.meal === onlyMeal);
    if (!foods.length) return;
    await run(async () => {
      for (const entry of foods) {
        const { date: _date, meal: entryMeal, createdAt: _createdAt, ...rest } = entry;
        await n.addFood(rest, entryMeal, n.selectedDate);
      }
      void hapticGoalCelebration();
      setMessage('Yesterday ' + (onlyMeal ? mealLabel(onlyMeal).toLowerCase() : 'food') + ' repeated. ' + foods.length + ' foods added.');
    });
  };

  const mealSelector = <View style={{ gap: 8 }}>
    <Text style={s.sub}>Meal picked by time of day. Tap to change.</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {MEALS.map(m => <StampChip key={m.id} label={m.label} selected={meal === m.id} onPress={() => setMeal(m.id)} />)}
    </View>
  </View>;

  const foodRow = (item: Food, note?: string) => <Pressable key={item.id + item.name} accessibilityRole="button" accessibilityLabel={'Preview ' + item.name} onPress={() => openPreview(item)}>
    <Card style={{ padding: 16 }}>
      <View style={s.row}>
        <PrivateMealPhoto food={item} size={52} />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={s.label}>{item.name}</Text>
          <Text style={s.sub}>{item.serving} · {Math.round(item.macros.calories)} kcal{note ? ' · ' + note : ''}</Text>
          <Text style={{ fontSize: 11, color: C.muted }}>
            <Text style={{ color: C.green, fontWeight: '800' }}>P {item.macros.protein}g</Text>{'   '}
            <Text style={{ color: C.blue, fontWeight: '800' }}>C {item.macros.carbs}g</Text>{'   '}
            <Text style={{ color: C.yellow, fontWeight: '800' }}>F {item.macros.fat}g</Text>
          </Text>
        </View>
        <View style={{ backgroundColor: C.cardInner, padding: 10, borderRadius: 12 }}><Plus size={19} color={C.coral} /></View>
      </View>
    </Card>
  </Pressable>;

  const yesterdayCard = yesterdayEntries.length > 0 && <Card>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Repeat yesterday</Text>
        <Text style={s.sub}>{yesterdayEntries.length} foods · {Math.round(sumMacros(yesterdayEntries).calories).toLocaleString()} kcal. One tap adds them to {n.selectedDate === today ? 'today' : 'this day'}.</Text>
      </View>
      <Clock color={C.blue} size={21} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <StampChip label="Repeat all yesterday" selected={false} onPress={() => void repeatYesterday()} />
      {MEALS.filter(m => yesterdayEntries.some(e => e.meal === m.id)).map(m =>
        <StampChip key={m.id} label={'Repeat ' + m.label.toLowerCase()} selected={false} onPress={() => void repeatYesterday(m.id)} />)}
    </View>
  </Card>;

  const addFlow = mode !== null && <>
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to Nutrition" onPress={() => { void hapticTabSelect(); setMode(null); setMessage(''); }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
        <ChevronLeft color={C.text} size={17} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Nutrition</Text>
      </Pressable>
      <Text style={s.sub}>Adding to {mealLabel(meal)} · {n.selectedDate === today ? 'Today' : n.selectedDate}</Text>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {([['Photo', Camera], ['Voice', Sparkles], ['Search', Search], ['Barcode', ScanBarcode]] as const).map(([id, Icon]) =>
        <Pressable key={id} accessibilityRole="tab" accessibilityLabel={id} accessibilityState={{ selected: mode === id }}
          onPress={() => { void hapticTabSelect(); setMode(id); setPhotoSource('choose'); latch.current = false; setMessage(''); }}
          style={{ flex: 1, minWidth: 74, flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', paddingVertical: 12, borderRadius: 14, backgroundColor: mode === id ? '#FFF1CF' : C.card, borderColor: mode === id ? '#8A5A2B' : C.line, borderWidth: mode === id ? 2 : 1 }}>
          <Icon size={16} color={mode === id ? '#8A5A2B' : C.muted} />
          <Text style={{ fontSize: 12, color: mode === id ? '#4A2E18' : C.muted, fontWeight: '800' }}>{id}</Text>
        </Pressable>)}
    </View>
    {mealSelector}
    {!!message && <Text accessibilityRole="alert" style={[s.error, (message.startsWith('Added') || message.startsWith('AI') || message.startsWith('Food') || message.includes('repeated') || message.includes('added.')) && { color: C.green }]}>{message}</Text>}

    {mode === 'Search' && <>
      <Card>
        <Text style={s.label}>Search meals</Text>
        <TextInput accessibilityLabel="Search food" placeholder="Try rice, paneer sabzi, 2 roti and dal…" placeholderTextColor={C.muted}
          value={query} onChangeText={v => { setQuery(v); setResults([]); }}
          style={[s.input, { backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
        <Text style={s.sub}>Recent and saved come first. Spelling mistakes are okay.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Button title="Search packaged foods" secondary disabled={busy || query.trim().length < 2}
            onPress={() => void run(async () => { const found = await searchFoods(query); setResults(found); if (!found.length) setMessage('No packaged products found. Try another name.'); })} />
          <Button title="Enter manually" secondary onPress={() => setMode('QuickAdd')} />
        </View>
      </Card>
      {normalizedQuery ? <>
        <Pressable accessibilityRole="button" accessibilityLabel={'AI log ' + query} disabled={busy}
          onPress={() => void run(async () => {
            const estimate = await estimateVoiceMeal({ text: query });
            openPreview({ id: 'ai-text-' + Date.now(), name: estimate.food_name, serving: estimate.serving_description, source: 'ai_scan', macros: { calories: estimate.estimated_calories, protein: estimate.protein_g, carbs: estimate.carbs_g, fat: estimate.fat_g } });
          })}>
          <Card style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2 }}>
            <View style={s.row}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ color: '#4A2E18', fontSize: 16, fontWeight: '900' }}>AI log “{query.trim()}”</Text>
                <Text style={{ color: '#7C5846', fontSize: 12, fontWeight: '600' }}>AI estimates the full meal. You confirm quantity before saving.</Text>
              </View>
              <Sparkles color="#8A5A2B" size={23} />
            </View>
          </Card>
        </Pressable>
        {!!recentMatches.length && <><Text style={s.label}>Recent meals with this name</Text>{recentMatches.map(item => foodRow(item, 'quantity 1.0 · ' + item.logCount + ' logs'))}</>}
        {!!savedMatches.length && <><Text style={s.label}>Saved meals</Text>{savedMatches.map(routine => <Card key={routine.id} style={{ padding: 16 }}>
          <View style={s.row}>
            {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={52} />}
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>{routine.name}</Text>
              <Text style={s.sub}>{Math.round(sumMacros(routine.foods).calories)} kcal · P {Math.round(sumMacros(routine.foods).protein)} g · quantity 1.0</Text>
            </View>
          </View>
          <Button title={'Add ' + routine.name} disabled={busy} onPress={() => void run(async () => { await n.addSavedFood(routine.id, n.selectedDate); setMessage(routine.name + ' added.'); })} />
        </Card>)}</>}
        <Text style={s.label}>Indian foods</Text>
        {indianResults.length ? indianResults.map(item => foodRow(item)) : <Text style={s.sub}>No close Indian food match. AI log above can still estimate it.</Text>}
        {!!packagedResults.length && <><Text style={s.label}>Packaged foods</Text>{packagedResults.map(item => foodRow(item))}</>}
      </> : <>
        {yesterdayCard}
        {!!n.savedFoods.length && <><Text style={s.label}>Saved meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.savedFoods.slice(0, 10).map(routine => <Pressable key={routine.id} accessibilityRole="button" accessibilityLabel={'Preview saved ' + routine.name}
              onPress={() => openPreview(combineFoods(routine.name, routine.foods))}
              style={{ width: 150, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              {routine.foods[0] && <PrivateMealPhoto food={routine.foods[0]} size={54} />}
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{routine.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(sumMacros(routine.foods).calories)} kcal · P {Math.round(sumMacros(routine.foods).protein)} g</Text>
            </Pressable>)}
          </ScrollView></>}
        {!!n.recentFoods.length && <><Text style={s.label}>Recent meals</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
            {n.recentFoods.slice(0, 10).map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Preview recent ' + item.name}
              onPress={() => openPreview(item)}
              style={{ width: 150, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 8 }}>
              <PrivateMealPhoto food={item} size={54} />
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{item.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>{Math.round(item.macros.calories)} kcal · P {item.macros.protein} g · quantity 1.0</Text>
            </Pressable>)}
          </ScrollView></>}
        <FoodLibrary meal={meal} onPreview={openPreview} basket={basket} setBasket={setBasket} onTabChange={setLibraryTab} />
        {libraryTab === 'Discover' && <Text style={s.sub}>Search above for Indian dishes, recent meals and saved meals. Open Recent, Frequent or Saved for your library.</Text>}
      </>}
    </>}

    {mode === 'Voice' && <>
      <Card style={{ padding: 16, gap: 6 }}>
        <Text style={s.label}>Voice meal</Text>
        <Text style={s.sub}>Hindi, English or mix. Example: do roti, ek katori dal, thoda chawal. You confirm quantity before saving.</Text>
      </Card>
      <VoiceMealCard key={n.user?.id ?? 'guest'} onPreview={openPreview} />
    </>}

    {mode === 'QuickAdd' && <Card>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to search" onPress={() => {
        const typed = Object.values(quick).some(value => value.trim().length > 0);
        const leave = () => { void hapticTabSelect(); setMode('Search'); setMessage(''); };
        if (!typed) { leave(); return; }
        if (Platform.OS === 'web') { if (window.confirm('Discard what you typed?')) leave(); return; }
        Alert.alert('Discard typed food?', 'What you typed will be removed.', [
          { text: 'Keep typing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: leave },
        ]);
      }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
        <ChevronLeft color={C.text} size={17} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Back</Text>
      </Pressable>
      <Text style={s.label}>Enter manually</Text>
      <Text style={s.sub}>Nutrition for one serving. You can edit every number again in the preview.</Text>
      {(['name', 'calories', 'protein', 'carbs', 'fat'] as const).map(k =>
        <Field key={k} label={{ name: 'Food name', calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)' }[k]}
          value={quick[k]} onChange={v => setQuick({ ...quick, [k]: v })} keyboard={k !== 'name'} />)}
      <Button title="Preview nutrition" onPress={() => {
        const vals = [quick.calories, quick.protein, quick.carbs, quick.fat];
        if (!quick.name.trim() || vals.some(v => !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0)) { setMessage('Add a food name and valid nonnegative nutrition values.'); return; }
        openPreview({ id: 'manual-' + Date.now(), name: quick.name.trim(), serving: '1 serving', source: 'manual', macros: { calories: Number(quick.calories), protein: Number(quick.protein), carbs: Number(quick.carbs), fat: Number(quick.fat) } });
      }} />
    </Card>}

    {(mode === 'Photo' || mode === 'Barcode') && <Card>
      <Text style={s.label}>{mode === 'Barcode' ? 'Scan. Check. Enjoy.' : 'Photo meal'}</Text>
      <Text style={s.sub}>{mode === 'Barcode' ? 'Point your camera at a product barcode.' : 'First choose gallery or camera. AI recognizes the food, then you confirm quantity.'}</Text>
      {mode === 'Photo' && photoSource === 'choose' && <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['Gallery', Images, 'Pick a meal photo'], ['Camera', Camera, 'Take a fresh photo']] as const).map(([label, Icon, note]) =>
          <Pressable key={label} accessibilityRole="button" accessibilityLabel={'Choose ' + label.toLowerCase()}
            onPress={() => { void hapticTabSelect(); if (label === 'Gallery') pickGallery(); else setPhotoSource('camera'); }}
            style={{ flex: 1, minHeight: 118, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 20, padding: 16, gap: 8 }}>
            <Icon color="#8A5A2B" size={27} />
            <Text style={{ color: '#4A2E18', fontSize: 18, fontWeight: '900' }}>{label}</Text>
            <Text style={{ color: '#7C5846', fontSize: 12, fontWeight: '600' }}>{note}</Text>
          </Pressable>)}
      </View>}
      {mode === 'Photo' && photoSource === 'gallery' && Platform.OS !== 'web' && <>
        <Text style={s.sub}>Pick up to 5 photos from your gallery. Your photos stay private to your account.</Text>
        <Button title="Choose from gallery" onPress={pickGallery} />
        <Button title="Use camera instead" secondary onPress={() => setPhotoSource('camera')} />
      </>}
      {(mode === 'Barcode' || photoSource === 'camera') && <>
        {!permission?.granted
          ? <Button title="Enable camera" onPress={() => void requestPermission().then(p => { if (!p.granted) setMessage('Camera access is disabled. Enable it in device settings, or use search.'); })} />
          : focused && !food ? <CameraView ref={camera} style={{ height: 340, borderRadius: 18, overflow: 'hidden' }} facing={facing} enableTorch={torch} zoom={zoom}
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'] }}
              onBarcodeScanned={mode === 'Barcode' && !busy ? e => lookup(e.data) : undefined} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <StampChip label={facing === 'back' ? 'Back camera' : 'Front camera'} selected={facing === 'front'} onPress={() => setFacing(f => f === 'back' ? 'front' : 'back')} />
          {mode === 'Photo' && <StampChip label="Flash" selected={torch} onPress={() => setTorch(v => !v)} />}
          {mode === 'Photo' && <StampChip label="1x" selected={zoom === 0} onPress={() => setZoom(0)} />}
          {mode === 'Photo' && <StampChip label="2x" selected={zoom > 0} onPress={() => setZoom(0.35)} />}
        </View>
      </>}
      {mode === 'Barcode' && latch.current && !busy && <Button title="Scan another barcode" secondary onPress={() => { latch.current = false; setMessage('Point your camera at a barcode to try again.'); }} />}
      {mode === 'Photo' && photoSource === 'camera' && <>
        <View style={{ gap: 8 }}>
          <Text style={s.label}>Tell AI about this food <Text style={s.sub}>(optional)</Text></Text>
          <TextInput accessibilityLabel="Optional AI food hint" placeholder="Example: 2 roti, 1 bowl dal, less oil, half portion eaten" placeholderTextColor={C.muted}
            value={aiHint} onChangeText={v => setAiHint(v.slice(0, 300))} multiline maxLength={300}
            style={[s.input, { minHeight: 72, textAlignVertical: 'top', backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
          <Text style={s.sub}>Food, portion, oil or ghee, sugar and leftovers help AI estimate better. {aiHint.length}/300</Text>
        </View>
        <Button title="Capture and analyze meal" disabled={!permission?.granted || busy || !focused} onPress={() => void run(async () => {
          const photo = await camera.current?.takePictureAsync({ quality: 0.85 });
          if (!photo?.uri) throw new Error('Unable to capture photo. Try again.');
          const resize = mealPhotoResize(photo.width, photo.height);
          const compressed = await manipulateAsync(photo.uri, resize ? [{ resize }] : [], { compress: MEAL_PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
          if (!compressed.base64) throw new Error('Unable to prepare photo. Try again.');
          await analyzePhoto(compressed.base64, 'data:image/jpeg;base64,' + compressed.base64);
        })} />
        <Text style={s.sub}>Use your Gemini key from Profile settings, or sign in to use the configured server scanner. Nutrition is an estimate. Signed in meal photos save privately to your account only. Guests keep them on this device.</Text>
      </>}
      {mode === 'Barcode' && <>
        <Field label="Or enter barcode manually" value={barcode} onChange={setBarcode} />
        <Button title="Look up barcode" disabled={!barcode.trim() || busy} onPress={() => { latch.current = false; lookup(barcode); }} />
      </>}
    </Card>}
    {busy && <ActivityIndicator color={C.coral} />}
  </>;

  const nutrientCard = (label: string, value: string, target: string, fraction: number, color: string, big = false) =>
    <View key={label} style={{ flexGrow: 1, flexBasis: big ? '30%' : '46%', minWidth: big ? 100 : 140, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 20, padding: 16, gap: 7 }}>
      <Text style={[s.sub, { fontSize: 12, fontWeight: '800' }]}>{label}</Text>
      <Text style={{ color, fontSize: big ? 27 : 23, fontWeight: '900' }}>{value}</Text>
      <Text style={[s.sub, { fontSize: 12 }]}>{target}</Text>
      <Progress value={fraction} color={color} />
    </View>;

  const fasting = (() => {
    if (!n.appSettings.fastingTracker) return null;
    let hours: number | null = null;
    let note = 'Log a meal to start the fasting clock from logged times.';
    if (n.selectedDate === today) {
      const last = [...n.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (last) {
        hours = Math.max(0, (Date.now() - Date.parse(last.createdAt)) / 3600000);
        note = 'Since last logged meal: ' + last.name + '. Based on logged times.';
      }
    } else {
      const first = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      const prev = n.logs.filter(l => l.date === yesterday).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (first && prev) {
        hours = Math.max(0, (Date.parse(first.createdAt) - Date.parse(prev.createdAt)) / 3600000);
        note = 'Gap between yesterday last logged meal and this day first logged meal.';
      }
    }
    return <Card>
      <View style={s.row}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={s.label}>Fasting tracker</Text>
          <Text style={s.sub}>{note}</Text>
        </View>
        <Timer color={C.yellow} size={22} />
      </View>
      <Text style={{ color: C.yellow, fontSize: 32, fontWeight: '900' }}>
        {hours === null ? '—' : hours.toFixed(1)}
        <Text style={{ color: C.muted, fontSize: 14, fontWeight: '700' }}> / {fastTarget} hours</Text>
      </Text>
      <Progress value={hours === null ? 0 : hours / fastTarget} color={C.yellow} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[12, 14, 16].map(target => <StampChip key={target} label={target + ' hour goal'} selected={fastTarget === target} onPress={() => setFastTarget(target)} />)}
      </View>
    </Card>;
  })();

  const nutritionView = mode === null && <>
    <Heading eyebrow="NUTRITION" title={n.selectedDate === today ? 'Today on your plate' : 'Your plate that day'}
      subtitle={entries.length + ' foods logged · ' + Math.round(total.calories).toLocaleString() + ' kcal eaten'} />
    {!!message && <Text accessibilityRole="alert" style={{ color: C.green, fontSize: 13, fontWeight: '700' }}>{message}</Text>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
      {Array.from({ length: 14 }, (_, i) => shiftDate(today, i - 13)).map(date => {
        const selected = date === n.selectedDate;
        const day = parseLocalDate(date);
        return <Pressable key={date} accessibilityRole="button" accessibilityLabel={'Select ' + date} accessibilityState={{ selected }}
          onPress={() => { void hapticRingTick(); n.setSelectedDate(date); setMessage(''); }}
          style={{ width: 56, alignItems: 'center', gap: 3, paddingVertical: 11, borderRadius: 16, backgroundColor: selected ? '#FFF1CF' : C.card, borderColor: selected ? '#8A5A2B' : C.line, borderWidth: selected ? 2 : 1 }}>
          <Text style={{ color: selected ? '#7C5846' : C.muted, fontSize: 10, fontWeight: '800' }}>{date === today ? 'Today' : day.toLocaleDateString('en-US', { weekday: 'short' })}</Text>
          <Text style={{ color: selected ? '#4A2E18' : C.text, fontSize: 17, fontWeight: '900' }}>{day.getDate()}</Text>
          <Text style={{ color: selected ? '#7C5846' : C.muted, fontSize: 10, fontWeight: '700' }}>{day.toLocaleDateString('en-US', { month: 'short' })}</Text>
          {selected && <Check color="#8A5A2B" size={13} strokeWidth={3.4} />}
        </Pressable>;
      })}
    </ScrollView>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {nutrientCard('Calories', Math.round(total.calories).toLocaleString(), 'of ' + n.goals.calories.toLocaleString() + ' kcal · ' + Math.max(0, Math.round(n.goals.calories - total.calories)).toLocaleString() + ' left', n.goals.calories ? total.calories / n.goals.calories : 0, C.coral, true)}
      {nutrientCard('Protein', Math.round(total.protein) + ' g', 'of ' + n.goals.protein + ' g', n.goals.protein ? total.protein / n.goals.protein : 0, C.green, true)}
      {nutrientCard('Fiber', Math.round(micros.fiberG) + ' g', 'of ' + fiberGoal + ' g', fiberGoal ? micros.fiberG / fiberGoal : 0, C.yellow, true)}
      {nutrientCard('Carbs', Math.round(total.carbs) + ' g', 'of ' + n.goals.carbs + ' g', n.goals.carbs ? total.carbs / n.goals.carbs : 0, C.blue)}
      {nutrientCard('Added Sugar', micros.matched ? Math.round(micros.sugarG) + ' g' : '—', micros.matched ? 'estimate of 50 g guide' : 'no matched food yet', micros.sugarG / 50, C.coral)}
      {nutrientCard('Fats', Math.round(total.fat) + ' g', 'of ' + n.goals.fat + ' g', n.goals.fat ? total.fat / n.goals.fat : 0, C.yellow)}
      {nutrientCard('Water', (waterTotal / 1000).toFixed(1) + ' L', 'of ' + (waterGoal / 1000).toFixed(1) + ' L total', waterGoal ? waterTotal / waterGoal : 0, C.blue)}
    </View>
    {fasting}
    {n.selectedDate === today && yesterdayCard}
    {MEALS.map(m => {
      const foods = entries.filter(e => e.meal === m.id);
      return <Card key={m.id}>
        <View style={s.row}>
          <Text style={s.label}>{m.label} · {Math.round(sumMacros(foods).calories).toLocaleString()} kcal</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={'Add ' + m.label}
            onPress={() => { void hapticTabSelect(); setMeal(m.id); setMode('Search'); setMessage(''); }}
            style={{ width: 38, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
            <Plus color={C.coral} size={19} />
          </Pressable>
        </View>
        {foods.map(entry => <View key={entry.id} style={s.row}>
          <PrivateMealPhoto food={entry} size={48} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>{entry.name}</Text>
            <Text style={s.sub}>{entry.serving} · P {entry.macros.protein} · C {entry.macros.carbs} · F {entry.macros.fat}</Text>
          </View>
          <Text style={{ color: C.text, fontWeight: '800' }}>{Math.round(entry.macros.calories)} kcal</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={'Delete ' + entry.name}
            onPress={() => void run(() => n.deleteFood(entry.id))} style={{ padding: 6 }}>
            <Trash2 size={17} color={C.muted} />
          </Pressable>
        </View>)}
        {!foods.length && <Text style={s.sub}>Nothing logged for {m.label.toLowerCase()} yet. Tap plus to add.</Text>}
      </Card>;
    })}
    <MicronutrientsCard entries={entries} />
    <Text style={[s.sub, { fontSize: 12 }]}>Fiber, sugar and micronutrients are estimates from matched foods. Calories and macros come from your diary entries.</Text>
  </>;

  const sliderRange = unit === 'gram' ? { min: 10, max: 500, step: 10 } : { min: 0.25, max: 4, step: 0.25 };

  return <>
    <Page>
      {nutritionView}
      {addFlow}
      <View style={{ height: 96 }} />
    </Page>
    <FloatingAdd />
    <Modal visible={!!food} transparent animationType="fade" onRequestClose={closePreview}>
      <View style={{ flex: 1, backgroundColor: '#000A', justifyContent: 'center', padding: 18 }}>
        <ScrollView style={{ maxHeight: '92%' }} contentContainerStyle={{ alignItems: 'center' }}>
          <Card style={{ maxWidth: 500, width: '100%', gap: 14 }}>
            <View style={s.row}>
              <Text style={s.eyebrow}>CONFIRM BEFORE YOU LOG</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={closePreview} style={{ padding: 4 }}>
                <X color={C.muted} size={20} />
              </Pressable>
            </View>
            {!!food && <View style={{ flexDirection: 'row', gap: 13, alignItems: 'center' }}>
              <PrivateMealPhoto food={food} size={62} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={[s.title, { fontSize: 23 }]}>{editName || food.name}</Text>
                <Text style={s.sub}>{food.serving}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={favorite ? 'Remove favourite' : 'Save as favourite'} accessibilityState={{ selected: favorite }}
                onPress={() => { void hapticTabSelect(); setFavorite(v => !v); }}
                style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: favorite ? '#FFF1CF' : C.cardInner, borderColor: favorite ? '#8A5A2B' : C.line, borderWidth: favorite ? 2 : 1, transform: [{ rotate: favorite ? '-5deg' : '0deg' }] }}>
                <Heart color={favorite ? '#B94727' : C.muted} fill={favorite ? '#B94727' : 'transparent'} size={21} />
              </Pressable>
            </View>}
            <Field label="Food name" value={editName} onChange={setEditName} />
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Quantity unit</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {([['serving', 'Serving'], ['gram', 'Gram'], ['piece', 'Piece'], ['katori', 'Katori / plate']] as const).map(([id, label]) =>
                  <StampChip key={id} label={label} selected={unit === id} onPress={() => changeUnit(id)} />)}
              </View>
              {unit === 'gram' && food && <Text style={[s.sub, { fontSize: 12 }]}>One serving is about {baseGrams(food.serving)} g for this food.</Text>}
              <View style={s.row}>
                <Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity"
                  onPress={() => changeQty(Math.max(sliderRange.min, Math.round((qty - sliderRange.step) * 100) / 100))}
                  style={{ width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Minus color={C.text} size={18} />
                </Pressable>
                <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>{qty} <Text style={{ color: C.muted, fontSize: 13, fontWeight: '700' }}>{unit === 'gram' ? 'gram' : unit === 'katori' ? 'katori / plate' : unit}</Text></Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Increase quantity"
                  onPress={() => changeQty(Math.min(sliderRange.max, Math.round((qty + sliderRange.step) * 100) / 100))}
                  style={{ width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                  <Plus color={C.text} size={18} />
                </Pressable>
              </View>
              <QuantitySlider value={qty} min={sliderRange.min} max={sliderRange.max} step={sliderRange.step} onChange={changeQty} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {(['calories', 'protein', 'carbs', 'fat'] as const).map((key, i) => <View key={key} style={{ flexGrow: 1, flexBasis: '44%', gap: 6 }}>
                <Text style={[s.sub, { fontSize: 12 }]}>{{ calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)' }[key]}</Text>
                <TextInput accessibilityLabel={'Edit ' + key} keyboardType="decimal-pad" value={macroInputs[key]}
                  onChangeText={text => editMacro(key, text)}
                  style={[s.input, { backgroundColor: C.cardInner, color: [C.coral, C.green, C.blue, C.yellow][i], borderColor: C.line, fontSize: 19, fontWeight: '900' }]} />
              </View>)}
            </View>
            <Text style={[s.sub, { fontSize: 12 }]}>Every number is editable. Quantity changes recalculate instantly.</Text>
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Cooking oil / ghee</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {COOKING_STYLE_OPTIONS.map(opt => <StampChip key={opt.id} label={opt.label} selected={cookingStyle === opt.id} onPress={() => changeStyle(opt.id)} />)}
              </View>
            </View>
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Tell AI what is wrong</Text>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <TextInput accessibilityLabel="AI correction" placeholder="Example: only half eaten, no ghee" placeholderTextColor={C.muted}
                  value={correction} onChangeText={setCorrection}
                  style={[s.input, { flex: 1, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
                <Button title="AI fix" secondary disabled={busy || !correction.trim()} onPress={() => void run(async () => {
                  if (!food) return;
                  const estimate = pendingPhoto
                    ? await scanMealPhoto(pendingPhoto.base64, 'image/jpeg', correction)
                    : await estimateVoiceMeal({ text: 'Correct this food estimate. Current food: ' + editName + ', serving: ' + food.serving + '. Correction: ' + correction + '. Return the corrected total for one serving.' });
                  const corrected: Food = { ...food, name: estimate.food_name, serving: estimate.serving_description, macros: { calories: estimate.estimated_calories, protein: estimate.protein_g, carbs: estimate.carbs_g, fat: estimate.fat_g } };
                  setFood(corrected);
                  setEditName(corrected.name);
                  setBaseMacros(corrected.macros);
                  setUnit('serving');
                  setQty(1);
                  setCookingStyle('normal');
                  syncInputs(corrected.macros, 1, 'normal');
                  setCorrection('');
                  setMessage('AI corrected it. Check the numbers before saving.');
                })} />
              </View>
            </View>
            {mealSelector}
            {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
            <Button title={'Add to ' + mealLabel(meal)} disabled={busy || !scaled || !editName.trim()} onPress={() => void run(async () => {
              const item = finalFood();
              if (!item) return;
              const resolved = await resolvePhoto(item);
              await n.addFood(resolved, meal, n.selectedDate);
              if (favorite) {
                try { await n.saveRoutine(resolved.name, [resolved], meal); } catch { setMessage('Added to diary. Favourite save did not finish.'); }
              }
              closePreview();
              setMode(null);
              setQuick({ name: '', calories: '', protein: '', carbs: '', fat: '' });
              setMessage('Added to your diary. A little progress, logged.');
            })} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Button title="Bookmark food" secondary disabled={busy || !scaled || !editName.trim()} onPress={() => void run(async () => {
                const item = finalFood();
                if (!item) return;
                await n.saveRoutine(item.name, [await resolvePhoto(item)], meal);
                closePreview();
                setMessage('Food bookmarked in Saved.');
              })} />
              <Button title="Add to routine builder" secondary disabled={busy || !scaled || basket.length >= 30} onPress={() => void run(async () => {
                const item = finalFood();
                if (!item) return;
                setBasket([...basket, await resolvePhoto(item)]);
                closePreview();
                setMessage('Added to routine builder. Open Saved to finish your combination.');
              })} />
            </View>
            <Text style={[s.sub, { fontSize: 12 }]}>Corrected foods enter your food history, so they appear in Recent next time. Favourite also saves to Saved meals.</Text>
            <Button title="Cancel" secondary onPress={() => { closePreview(); setMessage(''); }} />
            {busy && <ActivityIndicator color={C.coral} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Zap color={C.yellow} size={14} />
              <ScanBarcode color={C.muted} size={14} />
              <Text style={[s.sub, { fontSize: 11 }]}>Photo, voice, search and barcode all land here for one honest check.</Text>
            </View>
          </Card>
        </ScrollView>
      </View>
    </Modal>
  </>;
}
