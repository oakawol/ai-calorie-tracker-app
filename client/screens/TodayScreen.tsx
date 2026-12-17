import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import Svg, { Circle, G } from 'react-native-svg';
import {
  Activity, Apple, BookOpen, Check, ChevronDown, ChevronRight, ChevronUp,
  Flame, Footprints, MoonStar, Gift, ListChecks, Plus, Sparkles,
} from 'lucide-react-native';
import BalanceBoard, { ScoreRing } from '../BalanceBoard';
import FloatingAdd from '../FloatingAdd';
import HydrationCard, { waterTotalMl } from '../HydrationCard';
import { LowChips, microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import StepsDetailModal from '../StepsDetailModal';
import FestivalHomeDecoration from '../FestivalHomeDecoration';
import IndoreWeather from '../IndoreWeather';
import PhaseOneAnimation from '../PhaseOneAnimation';
import CalorieRing from '../../src/components/CalorieRing';
import { getHealthStatus, readHealthSummary, type HealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { useNutrition } from '../../src/store';
import { hapticGoalCelebration, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { localDate } from '../../shared/dates';
import { homeGreeting, nightLine } from '../../shared/greeting';
import { balanceScores, stepsDistanceKm } from '../../shared/insights';
import { firstNameFrom } from '../../shared/name';
import { calculateMinBurnToday, fiberGoalG, sumMacros, waterGoalMl } from '../../shared/nutrition';
import { dailyQuote } from '../../shared/quotes';
import type { MealType } from '../../shared/types';
import { Button, C, Card, Page, Progress, s } from '../ui';
import { usePullRefresh } from '../usePullRefresh';
import { AnimatedRing, EmptyState, FeedbackBanner, FeedbackPressable, MotionPressable, PopValue } from '../Motion';
import { chooseByHealthPriority, formatDistanceKm, formatWaterPairMl, homeNutrientValues } from '../../shared/appSettingsLogic';
import { playCelebrationChime } from '../../src/utils/sounds';

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];

const TargetRing = React.memo(function TargetRing({ label, value, fraction, done, color }: { label: string; value: string; fraction: number; done: boolean; color: string }) {
  const { width } = useWindowDimensions();
  const size = width < 350 ? 54 : width < 430 ? 60 : 64;
  const radius = size / 2 - 6;
  const safe = Math.max(0, Math.min(1, fraction));
  return <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 4 }}>
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <AnimatedRing size={size} radius={radius} fraction={safe} color={color} trackColor={C.cardInner} strokeWidth={6} />
      {done
        ? <PopValue trigger={done ? 1 : 0}><View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: C.coral, borderColor: C.line, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' }}>
            <Check color={C.onAccent} size={15} strokeWidth={3.4} />
          </View></PopValue>
        : <Text style={{ color: C.text, fontSize: 12, fontWeight: '900' }}>{Math.round(safe * 100)}%</Text>}
    </View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.text, fontSize: 11, lineHeight: 15, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{label}</Text>
    <Text style={[s.sub, { fontSize: 10, lineHeight: 14, textAlign: 'center' }]}>{value}</Text>
  </View>;
});

const StepsPremiumCard = React.memo(function StepsPremiumCard({ steps, goal, burnKcal, distanceKm, spriteId, onPress, unitSystem }: {
  steps: number | null; goal: number; burnKcal: number | null; distanceKm: number | null; spriteId: string; onPress: () => void; unitSystem: 'metric' | 'imperial';
}) {
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const compact = width < 380;
  const percent = steps === null ? 0 : Math.min(100, Math.round(steps / Math.max(1, goal) * 100));
  const fill = steps === null || steps <= 0 ? 0 : Math.max(7, Math.min(100, steps / Math.max(1, goal) * 100));
  const fillAnim = React.useRef(new Animated.Value(0)).current;
  const shimmerAnim = React.useRef(new Animated.Value(0)).current;
  const [trackWidth, setTrackWidth] = React.useState(0);
  React.useEffect(() => {
    if (!focused || fill <= 0) { shimmerAnim.stopAnimation(); return undefined; }
    let loop: Animated.CompositeAnimation | null = null;
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!alive || reduced) return;
      shimmerAnim.setValue(0);
      loop = Animated.loop(Animated.timing(shimmerAnim, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
      loop.start();
    }).catch(() => undefined);
    return () => { alive = false; loop?.stop(); shimmerAnim.stopAnimation(); };
  }, [fill, focused, shimmerAnim]);
  React.useEffect(() => {
    let alive = true;
    if (!focused) {
      fillAnim.stopAnimation();
      return;
    }
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!alive) return;
      fillAnim.stopAnimation();
      if (reduced) {
        fillAnim.setValue(fill);
        return;
      }
      fillAnim.setValue(0);
      Animated.timing(fillAnim, { toValue: fill, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }).catch(() => fillAnim.setValue(fill));
    return () => { alive = false; fillAnim.stopAnimation(); };
  }, [fill, fillAnim, focused]);
  return <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open steps detail" accessibilityValue={{ min: 0, max: 100, now: percent, text: percent + ' percent of steps goal' }}
    onPress={() => { void hapticTabSelect(); onPress(); }}
    style={({ pressed }) => ({ borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: C.line, backgroundColor: C.card, shadowOpacity: 0, elevation: 0, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
    <View style={{ padding: compact ? 13 : 16, gap: 11, backgroundColor: C.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 9 : 12 }}>
        <View style={{ width: compact ? 46 : 54, height: compact ? 46 : 54, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
          <PixelAvatar spriteId={spriteId} size={compact ? 44 : 52} pose="walking" bare interactive={false} breathing={false} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <PhaseOneAnimation kind="footprints" size={30} active={focused} loop fallback={<Footprints color={C.red} size={17} />} />
            <Text style={{ color: C.muted, fontSize: compact ? 10 : 11, lineHeight: 15, fontWeight: '900', letterSpacing: compact ? 0.9 : 1.4, includeFontPadding: true }}>TODAY’S STEPS</Text>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.12} style={{ color: C.text, fontSize: compact ? 23 : 27, lineHeight: compact ? 29 : 32, includeFontPadding: true, fontWeight: '900', letterSpacing: -0.7 }}>
            {steps === null ? 'Steps' : steps.toLocaleString()}<Text style={{ color: C.muted, fontSize: compact ? 11.5 : 13, fontWeight: '800' }}> / {goal.toLocaleString()} goal</Text>
          </Text>
        </View>
        <View style={{ minWidth: compact ? 50 : 58, paddingHorizontal: compact ? 7 : 10, paddingVertical: 7, borderRadius: 16, backgroundColor: C.bg === '#000000' ? 'rgba(255,138,61,0.15)' : 'rgba(232,93,4,0.10)', borderWidth: 1, borderColor: C.bg === '#000000' ? 'rgba(255,138,61,0.38)' : 'rgba(232,93,4,0.28)', alignItems: 'center' }}>
          <Text style={{ color: C.coral, fontSize: compact ? 17 : 19, lineHeight: 21, includeFontPadding: true, fontWeight: '800' }}>{percent}%</Text>
          <Text style={{ color: C.coral, fontSize: 9, fontWeight: '800', letterSpacing: 1 }}>GOAL</Text>
        </View>
      </View>

      <View>
        <View onLayout={event => setTrackWidth(event.nativeEvent.layout.width)} style={{ height: 18, borderRadius: 999, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }}>
          <Animated.View style={{ width: '100%', height: '100%', borderRadius: 999, backgroundColor: C.orange, overflow: 'hidden', transformOrigin: 'left center', transform: [{ scaleX: fillAnim.interpolate({ inputRange: [0, 6, 100], outputRange: fill ? [0, 0.06, 1] : [0, 0, 0], extrapolate: 'clamp' }) }] }}>
            <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 72, backgroundColor: 'rgba(255,214,120,0.55)', transform: [{ translateX: shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [-80, Math.max(80, trackWidth)] }) }, { skewX: '-18deg' }] }} />
          </Animated.View>
          {[25, 50, 75].map(mark => <View key={mark} style={{ position: 'absolute', left: (mark + '%') as `${number}%`, top: 2, bottom: 2, width: 2, marginLeft: -1, borderRadius: 2, backgroundColor: C.line }} />)}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 5, paddingHorizontal: 1 }}>
          {[0, 25, 50, 75, 100].map(mark => <Text key={mark} style={{ color: percent >= mark ? C.text : C.muted, fontSize: 9.5, fontWeight: '900' }}>{mark}%</Text>)}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([
          ['Burn', burnKcal === null ? '—' : Math.round(burnKcal).toLocaleString() + ' kcal', 0.88],
          ['Distance', distanceKm === null ? 'Unknown' : formatDistanceKm(distanceKm, unitSystem), 0.98],
          ['Left', steps === null ? '—' : Math.max(0, goal - steps).toLocaleString() + ' steps', 1.3],
        ] as [string, string, number][]).map(([label, value, flex]) => <View key={label} style={{ flex, minWidth: 0, borderRadius: 14, paddingHorizontal: compact ? 6 : 8, paddingVertical: 8, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.muted, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>{label.toUpperCase()}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: C.text, fontSize: 13.5, fontWeight: '900', marginTop: 2 }}>{value}</Text>
        </View>)}
      </View>
      {steps === null && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Connect {HEALTH_PROVIDER_NAME}. Tap for details.</Text>}
    </View>
  </FeedbackPressable>;
});

function RoutineAddRow({ compact, busy, onAdd }: { compact: boolean; busy: boolean; onAdd: (name: string) => Promise<boolean> }) {
  const [routineInput, setRoutineInput] = useState('');
  return <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
    <TextInput accessibilityLabel="New routine name" placeholder="New routine" placeholderTextColor={C.muted}
      value={routineInput} onChangeText={setRoutineInput} style={[s.input, { flex: compact ? undefined : 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
    <Button title="Add routine" disabled={busy || !routineInput.trim()} onPress={() => void onAdd(routineInput.trim()).then(done => { if (done) setRoutineInput(''); })} />
  </View>;
}

export default function TodayScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutrition();
  const pullRefresh = usePullRefresh();
  const today = n.todayDate;
  const owner = n.user?.id;
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [burnOpen, setBurnOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [sheet, setSheet] = useState<'resources' | 'rewards' | null>(null);
  const [celebration, setCelebration] = useState<string | null>(null);
  const celebrationCheckedRef = useRef('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 380;
  const { spriteId: avatarId } = useUserPixelSprite(owner ?? n.profile.displayName, n.profile.avatarId);

  useFocusEffect(useCallback(() => {
    void n.healthSyncMessage;
    let active = true;
    void getHealthStatus(owner).then(async status => {
      if (!active) return;
      if (!status.enabled) { setHealth(null); return; }
      const calendarToday = localDate();
      const [diarySummary, calendarSummary] = await Promise.all([
        readHealthSummary(today, owner).catch(() => null),
        calendarToday === today ? Promise.resolve(null) : readHealthSummary(calendarToday, owner).catch(() => null),
      ]);
      const summary = diarySummary || calendarSummary ? {
        date: calendarToday,
        steps: calendarSummary?.steps ?? diarySummary?.steps ?? null,
        activeCalories: calendarSummary?.activeCalories ?? diarySummary?.activeCalories ?? null,
        weightKg: diarySummary?.weightKg ?? calendarSummary?.weightKg ?? null,
        sleepMinutes: diarySummary?.sleepMinutes ?? null,
      } : null;
      if (active) setHealth(summary);
    }).catch(() => { if (active) setHealth(null); });
    return () => { active = false; };
  }, [owner, today, n.healthSyncMessage]));

  const entries = useMemo(() => n.logs.filter(l => l.date === today), [n.logs, today]);
  const total = useMemo(() => sumMacros(entries), [entries]);
  const goal = n.goals;
  const waterTotal = useMemo(() => waterTotalMl(n.waterLogs, entries, today), [entries, n.waterLogs, today]);
  const waterGoal = useMemo(() => {
    if (goal.waterMl) return goal.waterMl;
    try { return waterGoalMl(n.profile); } catch { return 2500; }
  }, [goal.waterMl, n.profile]);
  const fiberGoal = useMemo(() => {
    if (goal.fiber) return goal.fiber;
    try { return fiberGoalG(n.profile); } catch { return 30; }
  }, [goal.fiber, n.profile]);
  const catalogueReady = useFoodCatalogueReady();
  const micros = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  const extraNutrients = useMemo(() => homeNutrientValues(n.appSettings.homeNutrients, entries, goal, micros.rows), [entries, goal, micros.rows, n.appSettings.homeNutrients]);
  const stepsGoal = n.profile.dailyStepsGoal ?? 10000;
  const steps = health?.steps ?? null;
  const sleepLog = useMemo(() => n.sleepLogs.find(l => l.date === today), [n.sleepLogs, today]);
  const sleepHours = chooseByHealthPriority({ priority: n.appSettings.healthSourcePriority, platform: Platform.OS, providerValue: health?.sleepMinutes != null ? Math.round(health.sleepMinutes / 6) / 10 : null, phoneValue: sleepLog?.hours ?? null });
  const scores = useMemo(() => balanceScores({
    entries, goals: goal, waterMl: waterTotal, waterTargetMl: waterGoal, fiberG: micros.fiberG,
    steps, stepsGoal,
    sleepMinutes: sleepHours === null ? null : Math.round(sleepHours * 60),
  }), [entries, goal, micros.fiberG, sleepHours, steps, stepsGoal, waterGoal, waterTotal]);
  const burn = useMemo(() => {
    try {
      return calculateMinBurnToday(n.profile, { steps: steps ?? 0, eaten: { calories: total.calories, protein: total.protein, carbs: total.carbs, fat: total.fat } });
    } catch { return null; }
  }, [n.profile, steps, total.calories, total.protein, total.carbs, total.fat]);

  const targets = useMemo(() => [
    { label: 'Calories', value: Math.round(total.calories).toLocaleString() + ' / ' + goal.calories.toLocaleString(), fraction: goal.calories ? total.calories / goal.calories : 0, done: goal.calories > 0 && total.calories >= goal.calories * 0.9 && total.calories <= goal.calories * 1.1, color: C.blue },
    { label: 'Protein', value: Math.round(total.protein) + ' / ' + goal.protein + ' g', fraction: goal.protein ? total.protein / goal.protein : 0, done: total.protein >= goal.protein, color: C.peach },
    { label: 'Steps', value: steps === null ? 'goal ' + stepsGoal.toLocaleString() : steps.toLocaleString() + ' / ' + stepsGoal.toLocaleString(), fraction: steps === null ? 0 : steps / Math.max(1, stepsGoal), done: steps !== null && steps >= stepsGoal, color: C.red },
    { label: 'Water', value: formatWaterPairMl(waterTotal, waterGoal, n.appSettings.waterUnit), fraction: waterGoal ? waterTotal / waterGoal : 0, done: waterTotal >= waterGoal, color: C.blue },
  ], [goal.calories, goal.protein, steps, stepsGoal, total.calories, total.protein, waterGoal, waterTotal]);
  const doneCount = targets.filter(t => t.done).length;
  const completedGoals = targets.filter(t => t.done).map(t => t.label).join('|');
  useEffect(() => {
    if (!completedGoals) return;
    const checkKey = today + ':' + completedGoals;
    if (celebrationCheckedRef.current === checkKey) return;
    celebrationCheckedRef.current = checkKey;
    let alive = true;
    const storageKey = 'oakawol.phase1.goalCelebrations.' + (owner ?? 'guest') + '.' + today;
    void AsyncStorage.getItem(storageKey).then(async raw => {
      const seen = new Set<string>(raw ? JSON.parse(raw) as string[] : []);
      const next = completedGoals.split('|').find(label => !seen.has(label));
      if (!next) return;
      seen.add(next);
      await AsyncStorage.setItem(storageKey, JSON.stringify([...seen]));
      if (!alive) return;
      setCelebration(next);
      void hapticGoalCelebration();
      void playCelebrationChime();
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [completedGoals, owner, today]);
  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(null), 2400);
    return () => clearTimeout(timer);
  }, [celebration]);
  const left = Math.round(goal.calories - total.calories);
  const zoneMax = Math.max(goal.calories * 1.25, total.calories * 1.05, 1);
  const hour = new Date().getHours();
  const firstName = firstNameFrom(n.profile.displayName);
  const greeting = homeGreeting(hour, firstName).replace(', ', ',\n');
  const cuteNightLine = nightLine(hour, new Date().getDate());

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };
  const go = (path: '/log' | '/profile') => { void hapticTabSelect(); router.push(path as never); };
  const openSteps = useCallback(() => setStepsOpen(true), []);

  return <>
    <Page refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.82} style={{ color: C.text, fontSize: width < 350 ? 20 : 22, lineHeight: width < 350 ? 26 : 28, includeFontPadding: true, fontWeight: '900', letterSpacing: -0.5 }}>{greeting}</Text>
          {!!cuteNightLine && <Text numberOfLines={2} style={[s.sub, { fontSize: 12.5, lineHeight: 17 }]}>{cuteNightLine}</Text>}
        </View>
        <IndoreWeather />
      </View>
      <FestivalHomeDecoration />
      <Card style={{ alignItems: 'center', gap: 12, paddingTop: 20 }}>
        <Text style={[s.eyebrow, { alignSelf: 'flex-start', color: C.blue, lineHeight: 18 }]}>TODAY CALORIES</Text>
        <CalorieRing consumed={total.calories} goal={goal.calories} dateKey={today} />
        <View style={{ width: '100%', flexDirection: 'row', gap: 8 }}>
          {([['Eaten', Math.round(total.calories).toLocaleString() + ' kcal', C.blue], ['Target', goal.calories.toLocaleString() + ' kcal', C.orange], [left >= 0 ? 'Left' : 'Over', Math.abs(left).toLocaleString() + ' kcal', left >= 0 ? C.green : C.danger]] as const).map(([label, value, color]) => (
            <View key={label} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 13, backgroundColor: C.cardInner }}>
              <Text numberOfLines={1} style={[s.sub, { fontSize: 11, lineHeight: 15, color, fontWeight: '800' }]}>{label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color, fontSize: 13, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={{ width: '100%', gap: 10, paddingTop: 4 }}>
          {([['Protein', total.protein, goal.protein, C.peach], ['Fiber', micros.fiberG, fiberGoal, C.green]] as const).map(([label, value, target, color]) => (
            <View key={label} style={{ gap: 5 }}>
              <View style={s.row}>
                <Text style={{ color: C.text, fontSize: 13.5, fontWeight: '700' }}>{label}</Text>
                <Text style={s.sub}>{Math.round(value)} / {target} g</Text>
              </View>
              <Progress value={target ? value / target : 0} color={color} />
            </View>
          ))}
          {extraNutrients.map(item => (
            <View key={item.label} style={{ gap: 5 }}>
              <View style={s.row}>
                <Text style={{ color: C.text, fontSize: 13.5, fontWeight: '700' }}>{item.label}</Text>
                <Text style={s.sub}>{item.display}</Text>
              </View>
              <Progress value={item.fraction} color={C.periwinkle} />
            </View>
          ))}
        </View>
        {n.dynamicExtraCalories > 0 && <Text style={[s.sub, { textAlign: 'center' }]}>Dynamic Calories added {n.dynamicExtraCalories.toLocaleString()} kcal from real extra steps.</Text>}
      </Card>

      <StepsPremiumCard steps={steps} goal={stepsGoal} burnKcal={health?.activeCalories ?? burn?.steps ?? null}
        distanceKm={steps === null ? null : stepsDistanceKm(steps, n.profile.height)} spriteId={avatarId} onPress={openSteps} unitSystem={n.appSettings.unitSystem} />

      <HydrationCard date={today} />

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Today’s Targets</Text>
          <View style={{ backgroundColor: C.bg === '#000000' ? 'rgba(255,138,61,0.15)' : 'rgba(232,93,4,0.10)', borderColor: C.bg === '#000000' ? 'rgba(255,138,61,0.38)' : 'rgba(232,93,4,0.28)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 }}>
            <Text style={{ color: C.coral, fontSize: 12, fontWeight: '800' }}>{doneCount} / 4 done</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {targets.map(target => <TargetRing key={target.label} {...target} />)}
        </View>
      </Card>

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Routines</Text>
          <ListChecks color={C.green} size={21} />
        </View>
        {n.routines.length ? n.routines.map(routine => {
          const done = routine.doneDates.includes(today);
          return <FeedbackPressable key={routine.id} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={'Routine ' + routine.name}
            onPress={() => void act(async () => { await n.toggleRoutine(routine.id, today); void hapticTabSelect(); })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: done ? (C.bg === '#000000' ? 'rgba(85,217,141,0.12)' : 'rgba(20,128,74,0.08)') : C.cardInner, borderColor: done ? C.green : C.line, borderWidth: 1, borderRadius: 16, padding: 14 }}>
            <View style={{ width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? C.green : C.card, borderColor: done ? C.green : C.line, borderWidth: 1 }}>
              {done && <Check color={C.onAccent} size={15} strokeWidth={3} />}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{routine.name}</Text>
              {!!routine.time && <Text style={{ color: C.muted, fontSize: 12 }}>{routine.time}</Text>}
            </View>
            <Text style={{ color: done ? C.green : C.muted, fontSize: 12, fontWeight: '800' }}>{done ? 'Done' : 'Tap'}</Text>
          </FeedbackPressable>;
        }) : <Text style={s.sub}>No routines yet. Add a small one like morning walk or protein first.</Text>}
        <RoutineAddRow compact={compact} busy={busy} onAdd={async name => { let done = false; await act(async () => { await n.addRoutine(name); done = true; }); return done; }} />
      </Card>

      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open Nutrition meals" onPress={() => go('/log')}>
        <Card>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Today food</Text>
              <Text style={s.sub}>{entries.length} foods · {Math.round(total.calories).toLocaleString()} kcal · P {Math.round(total.protein)} g</Text>
            </View>
            <ChevronRight color={C.muted} size={19} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MEALS.map(meal => {
              const foods = entries.filter(e => e.meal === meal.id);
              return <View key={meal.id} style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, backgroundColor: C.cardInner, borderRadius: 14, padding: 12, gap: 2 }}>
                <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>{meal.label}</Text>
                <Text style={[s.sub, { fontSize: 12 }]}>{foods.length ? Math.round(sumMacros(foods).calories).toLocaleString() + ' kcal · ' + foods.length + ' foods' : 'Not logged yet'}</Text>
              </View>;
            })}
          </View>
          <Text style={[s.sub, { fontSize: 12 }]}>Full meals live in the Nutrition tab.</Text>
        </Card>
      </FeedbackPressable>

      <Card>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle more insights" accessibilityState={{ expanded: insightsOpen }}
          onPress={() => { void hapticStrongSelection(); setInsightsOpen(v => !v); }} style={s.row}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={s.label}>More insights</Text>
            <Text style={s.sub}>Today score · Balance · Fat loss zone · Burn · Vitamins</Text>
          </View>
          {insightsOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
        </FeedbackPressable>
      </Card>

      {insightsOpen && <>
        <Card>
          <View style={s.row}>
            <Text style={s.label}>Today score</Text>
            <Sparkles color={C.yellow} size={19} />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <ScoreRing label="Nutrition" score={scores.nutrition} color={C.orange} icon={<Apple color={C.orange} size={16} />} note={entries.length ? 'Food quality and targets' : 'Log food to start'} />
            <ScoreRing label="Activity" score={scores.activity} color={C.red} icon={<Activity color={C.red} size={16} />} note={steps === null ? 'Connect health for steps' : 'Real steps today'} />
            <ScoreRing label="Recovery" score={scores.recovery} color={C.purple} icon={<MoonStar color={C.purple} size={16} />} note={sleepHours === null ? 'Water so far' : 'Health and water'} />
          </View>
        </Card>

        <BalanceBoard nutrition={scores.nutrition} activity={scores.activity}
          nutritionNote={Math.round(total.protein) + ' / ' + goal.protein + ' g protein'}
          activityNote={steps === null ? 'Steps not connected yet' : steps.toLocaleString() + ' steps today'} />

        <Card>
          <View style={[s.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Fat Loss Zone</Text>
              <Text style={s.sub}>{Math.round(total.calories).toLocaleString()} eaten of {goal.calories.toLocaleString()} kcal target</Text>
            </View>
            <Text style={{ color: left >= 0 ? C.green : C.danger, fontSize: compact ? 24 : 28, lineHeight: 31, fontWeight: '800', includeFontPadding: true }}>{Math.abs(left).toLocaleString()}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> {left >= 0 ? 'left' : 'over'}</Text></Text>
          </View>
          <View style={{ height: 18, borderRadius: 999, backgroundColor: C.cardInner, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: (goal.calories * 0.85 / zoneMax * 100 + '%') as `${number}%`, width: (goal.calories * 0.15 / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, backgroundColor: C.cardInner }} />
            <View style={{ width: (Math.min(100, total.calories / zoneMax * 100) + '%') as `${number}%`, height: 18, borderRadius: 999, backgroundColor: total.calories > goal.calories * 1.1 ? C.danger : C.coral }} />
            <View style={{ position: 'absolute', left: (goal.calories / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, width: 3, backgroundColor: C.text }} />
          </View>
          <View style={s.row}>
            <Text style={[s.sub, { fontSize: 11 }]}>0</Text>
            <Text style={[s.sub, { fontSize: 11, color: C.green, fontWeight: '800' }]}>Fat Loss Zone</Text>
            <Text style={[s.sub, { fontSize: 11 }]}>Target {goal.calories.toLocaleString()}</Text>
          </View>
        </Card>

        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open Nutrition for vitamins and minerals" onPress={() => go('/log')}>
          <Card>
            <View style={s.row}>
              <Text style={s.label}>Vitamins and Minerals</Text>
              <ChevronRight color={C.muted} size={19} />
            </View>
            {([['Vitamins', micros.vitaminsPct, micros.vitaminsPctLabel, C.lavender], ['Minerals', micros.mineralsPct, micros.mineralsPctLabel, C.periwinkle]] as const).map(([label, pct, pctLabel, color]) => <View key={label} style={{ gap: 6 }}>
              <View style={s.row}><Text style={s.sub}>{label}</Text><Text style={{ color, fontWeight: '800' }}>{pctLabel}</Text></View>
              <Progress value={(pct ?? 0) / 100} color={color} />
            </View>)}
            <Text style={[s.sub, { fontSize: 12 }]}>Average of {micros.vitaminsKnown} known vitamins and {micros.mineralsKnown} known minerals. Unknown stays unknown.</Text>
            <LowChips low={micros.low} onPress={() => go('/log')} />
          </Card>
        </FeedbackPressable>

        <Card>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle minimum burn details" accessibilityState={{ expanded: burnOpen }}
            onPress={() => { void hapticStrongSelection(); setBurnOpen(v => !v); }} style={[s.row, { flexWrap: 'wrap' }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Min burn today</Text>
              <Text style={s.sub}>Grows with real steps and food eaten.</Text>
            </View>
            <Text style={{ color: C.coral, fontSize: compact ? 21 : 24, lineHeight: 28, fontWeight: '800', includeFontPadding: true }}>{burn ? burn.total.toLocaleString() : '—'}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> kcal</Text></Text>
            {burnOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
          </FeedbackPressable>
          {burnOpen && (burn ? <View style={{ gap: 10 }}>
            {([
              ['Base BMR', burn.baseBmr, 'Resting body energy'],
              ['NEAT buffer', burn.neatBuffer, '5% of BMR for everyday movement'],
              ['Steps', burn.steps, steps === null ? 'Steps not connected yet' : steps.toLocaleString() + ' steps'],
              ['TEF', burn.tef, 'Digestion energy from food eaten'],
            ] as const).map(([label, value, note]) => <View key={label} style={s.row}>
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{label}</Text>
                <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
              </View>
              <Text style={{ color: C.text, fontWeight: '800' }}>{value.toLocaleString()} kcal</Text>
            </View>)}
            <View style={[s.row, { borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }]}>
              <Text style={{ color: C.text, fontWeight: '800' }}>Activity total</Text>
              <Text style={{ color: C.blue, fontWeight: '800' }}>{burn.activity.toLocaleString()} kcal</Text>
            </View>
          </View> : <Text style={s.sub}>Complete your profile to see your burn breakdown.</Text>)}
        </Card>
      </>}

      {!!error && <FeedbackBanner kind="error" message={error} />}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['resources', 'Resources', BookOpen, C.blue], ['rewards', 'Rewards', Gift, C.yellow]] as const).map(([id, label, Icon, color]) => <FeedbackPressable key={id}
          accessibilityRole="button" accessibilityLabel={'Open ' + label} onPress={() => { void hapticTabSelect(); setSheet(id); }}
          style={{ flex: 1, minWidth: 0, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 22, padding: compact ? 14 : 18, gap: 8 }}>
          <Icon color={color} size={23} />
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>{label}</Text>
          <Text style={[s.sub, { fontSize: 12 }]}>{id === 'resources' ? 'Simple honest tips' : 'Streak and freezes'}</Text>
        </FeedbackPressable>)}
      </View>

      <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, textAlign: 'center', paddingHorizontal: 18 }]}>“{dailyQuote(today)}”</Text>

      <View style={{ height: 18 }} />
    </Page>
    {!!celebration && <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 80, elevation: 80, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
      <View style={{ width: '100%', maxWidth: 330, alignItems: 'center', gap: 4, borderRadius: 30, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, paddingHorizontal: 22, paddingTop: 14, paddingBottom: 20 }}>
        <PhaseOneAnimation kind="goalCelebration" size={168} active loop={false} fallback={<Sparkles color={C.green} size={64} />} />
        <Text style={{ color: C.text, fontSize: 22, lineHeight: 28, fontWeight: '900', textAlign: 'center' }}>{celebration} goal complete</Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>Beautiful work. This one is yours.</Text>
      </View>
    </View>}
    <FloatingAdd />
    <StepsDetailModal visible={stepsOpen} onClose={() => setStepsOpen(false)} owner={owner} stepsGoal={stepsGoal} />
    <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
      <FeedbackPressable accessibilityLabel="Close sheet" onPress={() => setSheet(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' }}>
        <FeedbackPressable accessible={false} onPress={() => undefined} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.line, maxHeight: '90%', paddingHorizontal: compact ? 16 : 24, paddingTop: 20, paddingBottom: Math.max(24, insets.bottom + 16), gap: 14 }}>
          {sheet === 'resources' ? <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>Resources</Text>
            {[
              ['Protein first', 'Build each meal around a protein source. It protects muscle while fat comes off.'],
              ['Water with food counts', 'Dal, curd, fruit and soups add water too. Your total already includes food water.'],
              ['Steps beat perfection', 'Short walks after meals help more than one heroic day followed by rest.'],
              ['Honest diary wins', 'Confirm a day only when everything is logged. Coach decisions stay true.'],
            ].map(([title, note]) => <View key={title} style={{ gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>{title}</Text>
              <Text style={s.sub}>{note}</Text>
            </View>)}
          </> : <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>Rewards</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <PhaseOneAnimation kind="streakFlame" size={34} active={sheet === 'rewards'} fallback={<Flame color={C.orange} size={22} />} />
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>{n.streak.current} day streak</Text>
            </View>
            <Text style={s.sub}>Best streak {n.streak.longest} days. You hold {n.streak.freezes} freeze{n.streak.freezes === 1 ? '' : 's'}.</Text>
            <Text style={s.sub}>Every 5 streak days earns 1 freeze, up to 3. A freeze auto protects 1 missed day. Next freeze in {n.streak.nextFreezeIn} day{n.streak.nextFreezeIn === 1 ? '' : 's'}.</Text>
            <Text style={s.sub}>Log food on the same day to grow your streak. Backfilled food counts in your diary, not your streak.</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <MoonStar color={C.yellow} size={19} />
              <Text style={s.sub}>Your Pixel Garden grows with protein, water, balance and your first meal.</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Activity color={C.red} size={19} />
              <Text style={s.sub}>Rewards stay honest. They come only from your real diary.</Text>
            </View>
          </>}
          <Button title="Close" secondary onPress={() => setSheet(null)} />
        </FeedbackPressable>
      </FeedbackPressable>
    </Modal>
  </>;
}
