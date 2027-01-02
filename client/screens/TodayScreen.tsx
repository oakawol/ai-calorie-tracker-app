import { useStableAnimatedValue } from '../useStableAnimatedValue';
import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import Activity from 'lucide-react-native/icons/activity';
import BookOpen from 'lucide-react-native/icons/book-open';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import Flame from 'lucide-react-native/icons/flame';
import Footprints from 'lucide-react-native/icons/footprints';
import Gift from 'lucide-react-native/icons/gift';
import ListChecks from 'lucide-react-native/icons/list-checks';
import MoonStar from 'lucide-react-native/icons/moon-star';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Trash2 from 'lucide-react-native/icons/trash-2';
import HydrationCard, { waterIsFloor, waterTotalMl } from '../HydrationCard';
import Deferred from '../Deferred';
import { LowChips, microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import { microPercentSpokenLabel, spokenMicroLabel } from '../../shared/microSummary';
import StepsDetailModal from '../StepsDetailModal';
import FestivalHomeDecoration from '../FestivalHomeDecoration';
import IndoreWeather from '../IndoreWeather';
import PhaseOneAnimation from '../PhaseOneAnimation';
import CalorieRing from '../../src/components/CalorieRing';
import { getHealthStatus, readHealthSummary, type HealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { useNutritionPick } from '../../src/store';
import { hapticGoalCelebration, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { localDate } from '../../shared/dates';
import HomeGreeting from '../HomeGreeting';
import { resolveTodaySteps, showHealthConnectLine } from '../../shared/todaySteps';
import { stepsDistanceKm } from '../../shared/insights';
import { calculateMinBurnToday, resolveFiberGoalG, resolveWaterGoalMl, sumMacros } from '../../shared/nutrition';
import { dailyQuote } from '../../shared/quotes';
import type { MealType } from '../../shared/types';
import { Button, C, Card, Page, Progress, s } from '../ui';
import { usePullRefresh } from '../usePullRefresh';
import { AnimatedRing, FeedbackBanner, FeedbackPressable, PopValue } from '../Motion';
import { useMotionAppState, useReducedMotion } from '../motionEnvironment';
import { formatDistanceKm, formatWaterPairMl } from '../../shared/appSettingsLogic';
import { formatMacroGrams, formatMacroPair } from '../../shared/macroFormat';
import { playCelebrationChime } from '../../src/utils/sounds';

type CelebrationVisit = { owner: string | undefined; today: string; visible: boolean };

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];

const TargetRing = React.memo(function TargetRing({ label, value, fraction, done, color, unknown = false }: { label: string; value: string; fraction: number; done: boolean; color: string; unknown?: boolean }) {
  useAppTheme();
  const { width } = useWindowDimensions();
  const size = width < 350 ? 54 : width < 430 ? 60 : 64;
  const radius = size / 2 - 6;
  const safe = Math.max(0, Math.min(1, fraction));
  return <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 4 }}>
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <AnimatedRing size={size} radius={radius} fraction={safe} color={color} trackColor={C.bg === '#000000' ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.14)'} strokeWidth={6} />
      {unknown
        ? <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: C.muted, fontSize: 10, fontWeight: '900', paddingHorizontal: 4 }}>Unknown</Text>
        : done
          ? <PopValue trigger={done ? 1 : 0}><View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: C.text, borderColor: C.line, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' }}>
              <Check color={C.bg} size={15} strokeWidth={3.4} />
            </View></PopValue>
          : <Text style={{ color: C.text, fontSize: 12, fontWeight: '900' }}>{Math.round(safe * 100)}%</Text>}
    </View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.text, fontSize: 11, lineHeight: 15, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{label}</Text>
    <Text style={[s.sub, { fontSize: 10, lineHeight: 14, textAlign: 'center' }]}>{value}</Text>
  </View>;
});

const StepsPremiumCard = React.memo(function StepsPremiumCard({ steps, goal, burnKcal, burnEstimated = false, distanceKm, onPress, unitSystem, showConnect }: {
  steps: number | null; goal: number; burnKcal: number | null; burnEstimated?: boolean; distanceKm: number | null; onPress: () => void; unitSystem: 'metric' | 'imperial'; showConnect: boolean;
}) {
  useAppTheme();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const compact = width < 380;
  // Unknown steps means unknown percent, never zero percent.
  const percent = steps === null ? null : Math.min(100, Math.round(steps / Math.max(1, goal) * 100));
  const fill = steps === null || steps <= 0 ? 0 : Math.min(100, steps / Math.max(1, goal) * 100);
  const fillAnim = useStableAnimatedValue(0);
  const shimmerAnim = useStableAnimatedValue(0);
  const [trackWidth, setTrackWidth] = React.useState(0);
  const appActive = useMotionAppState() === 'active';
  const reduced = useReducedMotion();
  const shimmerActive = focused && appActive && fill > 0 && !reduced && Platform.OS !== 'android';
  React.useEffect(() => {
    if (!shimmerActive) { shimmerAnim.stopAnimation(); shimmerAnim.setValue(0); return; }
    shimmerAnim.setValue(0);
    // A single highlight reads as polished feedback without keeping an
    // animation running for the whole time Home is visible.
    const loop = Animated.loop(Animated.timing(shimmerAnim, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }), { iterations: 1 });
    loop.start();
    return () => { loop.stop(); shimmerAnim.stopAnimation(); };
  }, [shimmerActive, shimmerAnim]);
  React.useEffect(() => {
    fillAnim.stopAnimation();
    if (!focused || !appActive || reduced) { fillAnim.setValue(fill); return; }
    const animation = Animated.timing(fillAnim, { toValue: fill, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [appActive, fill, fillAnim, focused, reduced]);
  // Solid theme surfaces stay crisp and avoid compositing a blur behind
  // the metric content while the dashboard scrolls.
  const cardSurface = C.card;
  const metricSurface = C.cardInner;
  const borderColor = C.line;
  return <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open steps detail" accessibilityValue={percent === null ? { text: 'Steps unknown. Percent of steps goal unknown. Goal ' + goal.toLocaleString() + ' steps.' } : { min: 0, max: 100, now: percent, text: steps?.toLocaleString() + ' of ' + goal.toLocaleString() + ' steps, ' + percent + ' percent of steps goal' }}
    onPress={() => { void hapticTabSelect(); onPress(); }}
    style={({ pressed }) => ({ borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: borderColor, backgroundColor: cardSurface, shadowOpacity: 0, elevation: 0, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
    <View style={{ padding: compact ? 12 : 14, gap: 9, backgroundColor: 'transparent' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 8 : 10, minHeight: 44 }}>
        <View style={{ width: 24, alignItems: 'center', justifyContent: 'center' }}>
          <Footprints color={C.text} size={21} strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: C.muted, fontSize: compact ? 10 : 11, lineHeight: 15, fontWeight: '600', letterSpacing: compact ? 0.3 : 0.5, includeFontPadding: true }}>TODAY’S STEPS</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.12} style={{ color: C.text, fontSize: compact ? 24 : 27, lineHeight: compact ? 29 : 32, includeFontPadding: true, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.8 }}>
            {steps === null ? 'Unknown' : steps.toLocaleString()}<Text style={{ color: C.muted, fontSize: compact ? 11.5 : 13, fontWeight: '800' }}> / {goal.toLocaleString()} goal</Text>
          </Text>
        </View>
        <View style={{ minWidth: 38, alignItems: 'flex-end' }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: C.text, fontSize: percent === null ? (compact ? 12 : 13) : compact ? 17 : 19, lineHeight: 21, includeFontPadding: true, fontWeight: '800' }}>{percent === null ? 'Unknown' : percent + '%'}</Text>
          <Text style={{ color: C.muted, fontSize: 10, fontWeight: '600' }}>of goal</Text>
        </View>
        <ChevronRight color={C.muted} size={16} strokeWidth={1.8} />
      </View>

      <View onLayout={event => setTrackWidth(event.nativeEvent.layout.width)} style={{ height: 7, borderRadius: 999, backgroundColor: metricSurface, overflow: 'hidden' }}>
        <Animated.View style={{ width: '100%', height: '100%', borderRadius: 999, backgroundColor: C.orange, overflow: 'hidden', transformOrigin: 'left center', transform: [{ scaleX: fillAnim.interpolate({ inputRange: [0, 100], outputRange: [0, 1], extrapolate: 'clamp' }) }] }}>
          {shimmerActive && <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 72, backgroundColor: 'rgba(255,255,255,0.32)', transform: [{ translateX: shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [-80, Math.max(80, trackWidth)] }) }, { skewX: '-18deg' }] }} />}
        </Animated.View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([
          [burnEstimated ? 'Est. burn' : 'Burn', burnKcal === null ? 'Unknown' : Math.round(burnKcal).toLocaleString() + ' kcal', 0.88],
          ['Est. distance', distanceKm === null ? 'Unknown' : formatDistanceKm(distanceKm, unitSystem), 1.05],
          ['Left', steps === null ? 'Unknown' : Math.max(0, goal - steps).toLocaleString() + ' steps', 1.3],
        ] as [string, string, number][]).map(([label, value, flex], index) => <View key={label} style={{ flex, minWidth: 0, paddingHorizontal: index ? 6 : 0, paddingVertical: 2, borderLeftWidth: index ? StyleSheet.hairlineWidth : 0, borderColor: C.line }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.muted, fontSize: 10, fontWeight: '600', letterSpacing: 0.3 }}>{label}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: C.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], marginTop: 1 }}>{value}</Text>
        </View>)}
      </View>
      {steps === null && showConnect && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Connect {HEALTH_PROVIDER_NAME}. Tap for details.</Text>}
    </View>
  </FeedbackPressable>;
});

function RoutineAddRow({ compact, busy, onAdd }: { compact: boolean; busy: boolean; onAdd: (name: string) => Promise<boolean> }) {
  const [routineInput, setRoutineInput] = useState('');
  const submittingRef = useRef(false);
  const inputVersion = useRef(0);
  useEffect(() => () => { inputVersion.current += 1; }, []);
  return <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
    <TextInput accessibilityLabel="New routine name" placeholder="New routine" placeholderTextColor={C.muted}
      value={routineInput} onChangeText={value => { inputVersion.current += 1; setRoutineInput(value); }} style={[s.input, { flex: 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
    <Button title="Add routine" style={{ width: compact ? 112 : 128, minHeight: 48, paddingHorizontal: 10 }} disabled={busy || !routineInput.trim()} onPress={() => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      const submitted = routineInput.trim();
      const version = inputVersion.current;
      void onAdd(submitted).then(done => {
        if (done && inputVersion.current === version) {
          setRoutineInput(current => inputVersion.current === version && current.trim() === submitted ? '' : current);
        }
      }).finally(() => { submittingRef.current = false; });
    }} />
  </View>;
}

export default function TodayScreen() {
  const { colors } = useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutritionPick(['appSettings', 'dynamicExtraCalories', 'goals', 'healthSyncMessage', 'logs', 'profile', 'ready', 'setSelectedDate', 'todayDate', 'user', 'waterLogs']);
  const today = n.todayDate;
  const owner = n.user?.id;
  const [healthSnapshot, setHealthSnapshot] = useState<{ owner: string | undefined; date: string; connected: boolean; summary: Pick<HealthSummary, 'date' | 'steps' | 'activeCalories'> | null } | null>(null);
  const appState = useMotionAppState();
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const foreground = appState !== 'background' && appState !== 'inactive';
  const [burnOpen, setBurnOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  // This tab can remain mounted across navigation or account switches. An
  // open sheet belongs to one visit (including A→B→A), not the tab forever.
  const sheetVisit = useMemo(() => ({ owner, focused }), [owner, focused]);
  const [opening, setOpening] = useState<{ visit: typeof sheetVisit; kind: 'steps' | 'resources' | 'rewards' } | null>(null);
  const sheet = focused && opening?.visit === sheetVisit ? opening.kind : null;
  const closeSheet = useCallback(() => setOpening(current => current === opening ? null : current), [opening]);
  const [celebration, setCelebration] = useState<{ visit: CelebrationVisit; label: string } | null>(null);
  const celebrationBusyRef = useRef(false);
  const [celebrationRetry, setCelebrationRetry] = useState(0);
  const celebrationAttemptsRef = useRef({ key: '', count: 0 });
  const celebrationRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationMountedRef = useRef(true);
  useEffect(() => {
    celebrationMountedRef.current = true;
    return () => {
      celebrationMountedRef.current = false;
      if (celebrationRetryTimerRef.current) clearTimeout(celebrationRetryTimerRef.current);
    };
  }, []);
  const healthRequestRef = useRef(0);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 380;

  // Steps and active burn are calendar-day readings. The diary date can
  // lag the calendar date before the day cutoff, so never fall back to the
  // diary day summary: that showed yesterday's steps as today's after
  // midnight. The clock state also rolls the greeting and steps over at
  // midnight and on the hour while Home stays open.
  const [clock, setClock] = useState(() => ({ date: localDate(), hour: new Date().getHours() }));
  // Focus gated clock: Home stays mounted behind other tabs, so the
  // half minute tick runs only while focused. Returning catches the
  // date and hour up immediately instead of waiting for a tick.
  useFocusEffect(useCallback(() => {
    if (!foreground) return undefined;
    const tick = () => {
      const next = { date: localDate(), hour: new Date().getHours() };
      setClock(prev => (prev.date === next.date && prev.hour === next.hour ? prev : next));
    };
    tick();
    const timer = setInterval(tick, 30000);
    return () => clearInterval(timer);
  }, [foreground]));
  // Validate the rendered value as well as the async request; a mounted
  // tab must not briefly paint the previous user's or previous day's steps.
  const health = healthSnapshot?.owner === owner && healthSnapshot?.date === clock.date && clock.date === localDate() ? healthSnapshot : null;
  const healthConnected = health ? health.connected : null;
  const healthSummary = health?.summary ?? null;
  useEffect(() => {
    setHealthSnapshot(previous => previous && (previous.owner !== owner || previous.date !== clock.date) ? null : previous);
  }, [owner, clock.date]);
  const healthScopeRef = useRef({ owner, date: clock.date, foreground, focused });
  healthScopeRef.current = { owner, date: clock.date, foreground, focused };
  const refreshHealth = useCallback(async () => {
    if (!foreground || !focused || localDate() !== clock.date) return;
    const request = ++healthRequestRef.current;
    const isCurrent = () => request === healthRequestRef.current
      && healthScopeRef.current.owner === owner
      && healthScopeRef.current.date === clock.date
      && healthScopeRef.current.foreground
      && healthScopeRef.current.focused
      && localDate() === clock.date;
    try {
      const status = await getHealthStatus(owner);
      if (!isCurrent()) return;
      const withoutReadings = (connected: boolean) => setHealthSnapshot(prev =>
        !isCurrent() ? prev : prev && prev.owner === owner && prev.date === clock.date && prev.connected === connected && prev.summary === null
          ? prev : { owner, date: clock.date, connected, summary: null });
      if (!status.enabled) { withoutReadings(false); return; }
      const summary = await readHealthSummary(clock.date, owner).catch(() => null);
      if (isCurrent()) {
        if (!summary || summary.date !== clock.date) { withoutReadings(true); return; }
        setHealthSnapshot(prev => !isCurrent() ? prev : prev && prev.owner === owner && prev.date === clock.date && prev.connected && prev.summary && prev.summary.steps === summary.steps && prev.summary?.activeCalories === summary.activeCalories ? prev : { owner, date: clock.date, connected: true, summary: { date: summary.date, steps: summary.steps, activeCalories: summary.activeCalories } });
      }
    } catch {
      if (isCurrent()) setHealthSnapshot(prev => isCurrent() ? null : prev);
    }
  }, [clock.date, focused, foreground, owner]);
  useFocusEffect(useCallback(() => {
    if (!foreground) return undefined;
    void n.healthSyncMessage;
    void today; // diary date roll also refreshes health readings
    void refreshHealth();
    // Walking with Home open should move the steps card without a pull.
    const timer = setInterval(() => { void refreshHealth(); }, 60000);
    return () => { clearInterval(timer); healthRequestRef.current += 1; };
  }, [foreground, refreshHealth, today, n.healthSyncMessage]));
  const pullRefresh = usePullRefresh(refreshHealth);

  const entries = useMemo(() => n.logs.filter(l => l.date === today), [n.logs, today]);
  const total = useMemo(() => sumMacros(entries), [entries]);
  const mealTotals = useMemo(() => {
    const totals = MEALS.map(meal => ({ ...meal, count: 0, calories: 0 }));
    const byMeal = new Map(totals.map(meal => [meal.id, meal]));
    for (const entry of entries) {
      const meal = byMeal.get(entry.meal);
      if (!meal) continue;
      meal.count += 1;
      if (Number.isFinite(entry.macros.calories)) meal.calories += entry.macros.calories;
    }
    return totals;
  }, [entries]);
  const goal = n.goals;
  const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === today), [n.waterLogs, today]);
  const waterTotal = useMemo(() => waterTotalMl(dayWaterLogs, entries, today), [dayWaterLogs, entries, today]);
  const waterFloor = useMemo(() => waterIsFloor(entries), [entries]);
  const waterGoal = useMemo(() => resolveWaterGoalMl(n.profile, goal), [goal, n.profile]);
  // One fiber goal source: a custom profile goal wins over a stale
  // saved default, then the saved manual goal, then the formula.
  const fiberGoal = useMemo(() => resolveFiberGoalG(n.profile, goal), [goal, n.profile]);
  const catalogueReady = useFoodCatalogueReady();
  // catalogueReady is a real dependency: microSummary reads the lazily
  // loaded food catalogue, so totals must recompute once it arrives.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const micros = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  // One spoken label for the whole card. Low chips inside it are
  // visual only, so no button nests inside this button on Android
  // or iOS. Percent words carry the true percent.
  const microAccessibilityLabel = useMemo(() => !insightsOpen ? '' : 'Open Nutrition for vitamins and minerals. Vitamins '
    + spokenMicroLabel(micros.vitaminsPctLabel) + '. Minerals '
    + spokenMicroLabel(micros.mineralsPctLabel) + '.'
    + (micros.low.length
      ? ' Low nutrients: ' + micros.low.map(row => row.label + ' '
        + (row.estimated ? 'estimated ' : '') + microPercentSpokenLabel(row.exactPct, !row.estimated && row.coveragePct < 100)).join(', ') + '.'
      : ''), [insightsOpen, micros]);
  const stepsGoal = n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000;
  const steps = resolveTodaySteps({ connected: healthConnected, summaryLoaded: healthSummary !== null, summarySteps: healthSummary?.steps ?? null });
  const burn = useMemo(() => {
    try {
      return calculateMinBurnToday(n.profile, { steps: steps ?? 0, eaten: { calories: total.calories, protein: total.protein, carbs: total.carbs, fat: total.fat } });
    } catch { return null; }
  }, [n.profile, steps, total.calories, total.protein, total.carbs, total.fat]);

  const targets = useMemo(() => [
    { label: 'Calories', value: Math.round(total.calories).toLocaleString() + ' / ' + goal.calories.toLocaleString(), fraction: goal.calories ? total.calories / goal.calories : 0, done: goal.calories > 0 && total.calories >= goal.calories * 0.9 && total.calories <= goal.calories * 1.1, color: colors.blue },
    { label: 'Protein', value: formatMacroPair(total.protein, goal.protein), fraction: goal.protein ? total.protein / goal.protein : 0, done: goal.protein > 0 && total.protein >= goal.protein, color: colors.peach },
    { label: 'Steps', value: steps === null ? 'Unknown of ' + stepsGoal.toLocaleString() + ' goal' : steps.toLocaleString() + ' / ' + stepsGoal.toLocaleString(), fraction: steps === null ? 0 : steps / Math.max(1, stepsGoal), done: steps !== null && steps >= stepsGoal, color: colors.red, unknown: steps === null },
    { label: 'Water', value: (waterFloor ? '≥' : '') + formatWaterPairMl(waterTotal, waterGoal, n.appSettings.waterUnit), fraction: waterGoal ? waterTotal / waterGoal : 0, done: waterTotal >= waterGoal, color: colors.blue },
  ], [colors, goal.calories, goal.protein, n.appSettings.waterUnit, steps, stepsGoal, total.calories, total.protein, waterFloor, waterGoal, waterTotal]);
  const doneCount = targets.filter(t => t.done).length;
  // Home stays mounted under Nutrition and chat. A goal is only presented
  // (and marked seen) when this screen is actually visible. Recheck the
  // same scope after the native storage calls, not just when starting.
  const completedGoals = focused && foreground ? targets.filter(t => t.done).map(t => t.label).join('|') : '';
  const celebrationVisit = useMemo<CelebrationVisit>(() => ({ owner, today, visible: focused && foreground }), [owner, today, focused, foreground]);
  const celebrationScopeRef = useRef({ visit: celebrationVisit, completedGoals });
  useLayoutEffect(() => {
    celebrationScopeRef.current = { visit: celebrationVisit, completedGoals };
  }, [celebrationVisit, completedGoals]);
  // A completed overlay belongs to this visible visit. Suppress it in
  // the very first frame after switching tabs, days or account and do
  // not replay it on a quick return. A→B→A gets a new visit object.
  const visibleCelebration = celebration?.visit === celebrationVisit && celebrationVisit.visible ? celebration.label : null;
  useEffect(() => {
    setCelebration(current => current?.visit === celebrationVisit ? current : null);
    if (celebrationRetryTimerRef.current) {
      clearTimeout(celebrationRetryTimerRef.current);
      celebrationRetryTimerRef.current = null;
    }
  }, [celebrationVisit]);
  useEffect(() => {
    if (!completedGoals || visibleCelebration || celebrationBusyRef.current) return;
    if (celebrationRetryTimerRef.current) {
      clearTimeout(celebrationRetryTimerRef.current);
      celebrationRetryTimerRef.current = null;
    }
    const queueKey = `${owner ?? 'guest'}:${today}:${completedGoals}`;
    if (celebrationAttemptsRef.current.key !== queueKey) {
      celebrationAttemptsRef.current = { key: queueKey, count: 0 };
    }
    celebrationBusyRef.current = true;
    let retryNeeded = false;
    const storageKey = 'oakawol.phase1.goalCelebrations.' + (owner ?? 'guest') + '.' + today;
    const scopeChanged = () => {
      return celebrationScopeRef.current.visit !== celebrationVisit;
    };
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        const seen = new Set<string>(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
        const next = completedGoals.split('|').find(label => !seen.has(label));
        if (!next) {
          celebrationAttemptsRef.current = { key: queueKey, count: 0 };
          return;
        }
        if (scopeChanged() || !celebrationMountedRef.current || !celebrationScopeRef.current.completedGoals.split('|').includes(next)) {
          retryNeeded = true;
          return;
        }
        seen.add(next);
        await AsyncStorage.setItem(storageKey, JSON.stringify([...seen]));
        if (scopeChanged() || !celebrationMountedRef.current || !celebrationScopeRef.current.completedGoals.split('|').includes(next)) {
          // Seen means shown. This celebration never showed, so
          // remove it from seen before the retry or it is lost
          // for the whole day.
          seen.delete(next);
          await AsyncStorage.setItem(storageKey, JSON.stringify([...seen]));
          retryNeeded = true;
          return;
        }
        celebrationAttemptsRef.current = { key: queueKey, count: 0 };
        setCelebration({ visit: celebrationVisit, label: next });
        void hapticGoalCelebration();
        void playCelebrationChime();
      } catch {
        retryNeeded = true;
      } finally {
        celebrationBusyRef.current = false;
        const scope = celebrationScopeRef.current;
        const currentQueueKey = `${scope.visit.owner ?? 'guest'}:${scope.visit.today}:${scope.completedGoals}`;
        if (retryNeeded && celebrationAttemptsRef.current.key !== currentQueueKey) {
          celebrationAttemptsRef.current = { key: currentQueueKey, count: 0 };
        }
        if ((retryNeeded || queueKey !== currentQueueKey) && scope.completedGoals && celebrationMountedRef.current && celebrationAttemptsRef.current.count < 3) {
          celebrationAttemptsRef.current = {
            key: celebrationAttemptsRef.current.key,
            count: celebrationAttemptsRef.current.count + 1,
          };
          const delay = 700 * celebrationAttemptsRef.current.count;
          celebrationRetryTimerRef.current = setTimeout(() => {
            celebrationRetryTimerRef.current = null;
            if (celebrationMountedRef.current) setCelebrationRetry(value => value + 1);
          }, delay);
        }
      }
    })();
  }, [celebrationVisit, celebrationRetry, completedGoals, owner, today, visibleCelebration]);
  useEffect(() => {
    if (!visibleCelebration) return;
    const timer = setTimeout(() => setCelebration(current => current?.visit === celebrationVisit && current.label === visibleCelebration ? null : current), 2400);
    return () => clearTimeout(timer);
  }, [celebrationVisit, visibleCelebration]);
  const left = Math.round(goal.calories - total.calories);
  const zoneLabel = n.profile.goal === 'gain' ? 'Muscle Gain Zone' : n.profile.goal === 'maintain' ? 'Maintenance Zone' : 'Fat Loss Zone';
  const zoneMax = Math.max(goal.calories * 1.25, total.calories * 1.05, 1);
  const fiberRow = micros.rows.find(row => row.key === 'fiber_g');
  const fiberMissing = entries.length > 0 && !fiberRow?.known;
  const fiberPartial = Boolean(entries.length && fiberRow?.known && fiberRow.coveragePct < 100);
  const fiberEstimated = Boolean(fiberRow?.estimated);
  const setSelectedDate = n.setSelectedDate;
  const openDailyNutrients = useCallback(() => {
    void hapticTabSelect();
    setSelectedDate(today);
    router.navigate('/log' as never);
  }, [setSelectedDate, today]);

  const go = (path: '/log' | '/profile') => { void hapticTabSelect(); if (path === '/log') n.setSelectedDate(today); router.navigate(path as never); };
  const openSteps = useCallback(() => setOpening({ visit: sheetVisit, kind: 'steps' }), [sheetVisit]);

  return <>
    <Page refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh} backdrop={false}>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <Text accessibilityRole="header" style={[s.title, { flex: 1, minWidth: 0, color: C.text, fontSize: width < 350 ? 32 : 36, lineHeight: width < 350 ? 39 : 44, letterSpacing: -1.4 }]}>Today</Text>
          <IndoreWeather />
        </View>
        <HomeGreeting owner={owner} sex={n.profile.sex} hour={clock.hour} ready={n.ready} active={focused && appState === 'active'} />
      </View>
      <StepsPremiumCard steps={steps} goal={stepsGoal} burnKcal={healthSummary?.activeCalories ?? (steps === null ? null : burn?.steps ?? null)} burnEstimated={healthSummary?.activeCalories == null && steps !== null && burn?.steps != null}
        distanceKm={steps === null ? null : steps === 0 ? 0 : stepsDistanceKm(steps, n.profile.height)} onPress={openSteps} unitSystem={n.appSettings.unitSystem} showConnect={showHealthConnectLine(healthConnected)} />
      <FestivalHomeDecoration date={clock.date} active={focused && appState === 'active'} />

      <Card style={{ alignItems: 'center', gap: 12, paddingTop: 16, borderRadius: 24 }}>
        <View style={[s.row, { width: '100%', alignItems: 'center' }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text accessibilityRole="header" style={[s.label, { color: C.text, fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.5 }]}>Energy balance</Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open Nutrition for today" onPress={() => go('/log')} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: 'transparent', borderRadius: 22 }}>
            <ChevronRight color={C.muted} size={20} />
          </FeedbackPressable>
        </View>
        <CalorieRing consumed={total.calories} goal={goal.calories} dateKey={today} />
        <View style={{ width: '100%', flexDirection: 'row', paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line }}>
          {([['Eaten', Math.round(total.calories).toLocaleString() + ' kcal'], ['Daily target', goal.calories.toLocaleString() + ' kcal']] as const).map(([label, value], index) => (
            <View key={label} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 4, borderLeftWidth: index ? StyleSheet.hairlineWidth : 0, borderColor: C.line }}>
              <Text style={[s.sub, { fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' }]}>{label}</Text>
              <Text style={{ color: C.text, fontSize: 17, lineHeight: 23, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'center' }}>{value}</Text>
            </View>
          ))}
        </View>
        {n.dynamicExtraCalories > 0 && <Text style={[s.sub, { textAlign: 'center' }]}>Dynamic Calories added {n.dynamicExtraCalories.toLocaleString()} kcal from real extra steps.</Text>}
      </Card>

      <DailyNutrientsCard protein={total.protein} proteinGoal={goal.protein}
        fiber={fiberMissing ? null : micros.fiberG} fiberGoal={fiberGoal}
        fiberPartial={fiberPartial} fiberEstimated={fiberEstimated} onPress={openDailyNutrients} />

      <Deferred cacheKey="today-hydration-targets" minHeight={430}>
      <HydrationCard date={today} />

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Today’s Targets</Text>
          <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 0, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 }}>
            <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{doneCount} / 4 done</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {targets.map(target => <TargetRing key={target.label} {...target} />)}
        </View>
      </Card>
      </Deferred>

      <Deferred cacheKey="today-below-fold" minHeight={980}>
      <RoutinesCard key={owner ?? 'guest'} compact={compact} />

      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open Nutrition meals" onPress={() => go('/log')}>
        <Card>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Today food</Text>
              <Text style={s.sub}>{entries.length} foods · {Math.round(total.calories).toLocaleString()} kcal · P {Math.round(total.protein)} g</Text>
            </View>
            <ChevronRight color={C.muted} size={19} />
          </View>
          <View>
            {mealTotals.map((meal, index) => (
              <View key={meal.id} style={[s.row, { paddingVertical: 10, gap: 8, borderTopWidth: index ? StyleSheet.hairlineWidth : 0, borderColor: C.line }]}>
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', flexShrink: 1 }}>{meal.label}</Text>
                <Text style={[s.sub, { fontSize: 12, textAlign: 'right' }]}>{meal.count ? Math.round(meal.calories).toLocaleString() + ' kcal · ' + meal.count + ' foods' : 'Not logged yet'}</Text>
              </View>
            ))}
          </View>
          <Text style={[s.sub, { fontSize: 12 }]}>Full meals live in the Nutrition tab.</Text>
        </Card>
      </FeedbackPressable>

      <Card>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle more insights" accessibilityState={{ expanded: insightsOpen }}
          onPress={() => { void hapticStrongSelection(); setInsightsOpen(v => !v); }} style={s.row}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={s.label}>More insights</Text>
            <Text style={s.sub}>{zoneLabel} · Burn · Vitamins</Text>
          </View>
          {insightsOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
        </FeedbackPressable>
      </Card>

      {insightsOpen && <>
        <Card>
          <View style={[s.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>{zoneLabel}</Text>
              <Text style={s.sub}>{Math.round(total.calories).toLocaleString()} eaten of {goal.calories.toLocaleString()} kcal target</Text>
            </View>
            <Text style={{ color: left >= 0 ? C.green : C.danger, fontSize: compact ? 24 : 28, lineHeight: 31, fontWeight: '800', includeFontPadding: true }}>{Math.abs(left).toLocaleString()}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> {left >= 0 ? 'left' : 'over'}</Text></Text>
          </View>
          <View style={{ height: 18, borderRadius: 999, backgroundColor: C.cardInner, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: (goal.calories * 0.85 / zoneMax * 100 + '%') as `${number}%`, width: (goal.calories * 0.15 / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, backgroundColor: C.green + '40' }} />
            <View style={{ width: (Math.min(100, total.calories / zoneMax * 100) + '%') as `${number}%`, height: 18, borderRadius: 999, backgroundColor: total.calories > goal.calories * 1.1 ? C.danger : C.coral }} />
            <View style={{ position: 'absolute', left: (goal.calories / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, width: 3, backgroundColor: C.text }} />
          </View>
          <View style={s.row}>
            <Text style={[s.sub, { fontSize: 11 }]}>0</Text>
            <Text style={[s.sub, { fontSize: 11, color: C.green, fontWeight: '800' }]}>{zoneLabel}</Text>
            <Text style={[s.sub, { fontSize: 11 }]}>Target {goal.calories.toLocaleString()}</Text>
          </View>
        </Card>

        <FeedbackPressable accessibilityRole="button" accessibilityLabel={microAccessibilityLabel} onPress={() => go('/log')}>
          <Card>
            <View style={s.row}>
              <Text style={s.label}>Vitamins and Minerals</Text>
              <ChevronRight color={C.muted} size={19} />
            </View>
            {([['Vitamins', micros.vitaminsPct, micros.vitaminsPctLabel, C.lavender], ['Minerals', micros.mineralsPct, micros.mineralsPctLabel, C.periwinkle]] as const).map(([label, pct, pctLabel, color]) => <View key={label} style={{ gap: 6 }}>
              <View style={s.row}><Text style={s.sub}>{label}</Text><Text style={{ color, fontWeight: '800' }}>{pctLabel}</Text></View>
              <Progress value={(pct ?? 0) / 100} color={color} />
            </View>)}
            <LowChips low={micros.low} />
          </Card>
        </FeedbackPressable>

        <Card>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle minimum burn details" accessibilityState={{ expanded: burnOpen }}
            onPress={() => { void hapticStrongSelection(); setBurnOpen(v => !v); }} style={[s.row, { flexWrap: 'wrap' }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Min burn today</Text>
              <Text style={s.sub}>Grows with real steps and food eaten.</Text>
            </View>
            <Text style={{ color: C.text, fontSize: compact ? 21 : 24, lineHeight: 28, fontWeight: '800', includeFontPadding: true }}>{burn ? burn.total.toLocaleString() : 'Unknown'}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> kcal</Text></Text>
            {burnOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
          </FeedbackPressable>
          {burnOpen && (burn ? <View style={{ gap: 10 }}>
            {([
              ['Base BMR', burn.baseBmr.toLocaleString() + ' kcal', 'Resting body energy'],
              ['NEAT buffer', burn.neatBuffer.toLocaleString() + ' kcal', '5% of BMR for everyday movement'],
              ['Steps', steps === null ? 'Unknown' : burn.steps.toLocaleString() + ' kcal', steps === null ? (healthConnected ? 'Steps not read yet today' : 'Steps not connected yet') : steps.toLocaleString() + ' steps'],
              ['TEF', burn.tef.toLocaleString() + ' kcal', 'Digestion energy from food eaten'],
            ] as const).map(([label, value, note]) => <View key={label} style={s.row}>
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{label}</Text>
                <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
              </View>
              <Text style={{ color: C.text, fontWeight: '800' }}>{value}</Text>
            </View>)}
            <View style={[s.row, { borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }]}>
              <Text style={{ color: C.text, fontWeight: '800' }}>Activity total</Text>
              <Text style={{ color: C.blue, fontWeight: '800' }}>{steps === null ? 'Unknown' : burn.activity.toLocaleString() + ' kcal'}</Text>
            </View>
          </View> : <Text style={s.sub}>Complete your profile to see your burn breakdown.</Text>)}
        </Card>
      </>}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['resources', 'Resources', BookOpen], ['rewards', 'Rewards', Gift]] as const).map(([id, label, Icon]) => <FeedbackPressable key={id}
          accessibilityRole="button" accessibilityLabel={'Open ' + label} onPress={() => { void hapticTabSelect(); setOpening({ visit: sheetVisit, kind: id }); }}
          style={{ flex: 1, minWidth: 0, overflow: 'hidden', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 22, padding: compact ? 14 : 18, gap: 8 }}>
          <Icon color={C.text} size={21} />
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>{label}</Text>
          <Text style={[s.sub, { fontSize: 12 }]}>{id === 'resources' ? 'Simple honest tips' : 'Streak and freezes'}</Text>
        </FeedbackPressable>)}
      </View>

      <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, textAlign: 'center', paddingHorizontal: 18 }]}>“{dailyQuote(today)}”</Text>
      </Deferred>

    </Page>
    {!!visibleCelebration && <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 80, elevation: 80, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
      <View style={{ width: '100%', maxWidth: 330, alignItems: 'center', gap: 4, borderRadius: 30, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, paddingHorizontal: 22, paddingTop: 14, paddingBottom: 20 }}>
        <PhaseOneAnimation kind="goalCelebration" size={168} active loop={false} fallback={<Sparkles color={C.green} size={64} />} />
        <Text style={{ color: C.text, fontSize: 22, lineHeight: 28, fontWeight: '900', textAlign: 'center' }}>{visibleCelebration} goal complete</Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>Beautiful work. This one is yours.</Text>
      </View>
    </View>}
    <StepsDetailModal key={owner ?? 'guest'} visible={sheet === 'steps'} onClose={closeSheet} owner={owner} stepsGoal={stepsGoal} />
    <Modal visible={sheet === 'resources' || sheet === 'rewards'} transparent statusBarTranslucent animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={closeSheet}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={closeSheet} style={StyleSheet.absoluteFill} />
        <View style={{ overflow: 'hidden', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.line, maxHeight: '90%', paddingHorizontal: compact ? 16 : 24, paddingTop: 20, paddingBottom: Math.max(24, insets.bottom + 16), gap: 14 }}>
          <View accessible={false} style={{ alignSelf: 'center', width: 34, height: 4, borderRadius: 2, backgroundColor: C.muted, opacity: 0.38 }} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 14 }} showsVerticalScrollIndicator={false}>
          {sheet === 'resources' ? <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>Resources</Text>
            {[
              ['Protein first', 'Build each meal around a protein source. It protects muscle while fat comes off.'],
              ['Water with food counts', 'Logged water plus known food water count in your total. Food water is unknown for many meals so log drinks and soups as water too.'],
              ['Steps beat perfection', 'Short walks after meals help more than one heroic day followed by rest.'],
              ['Honest diary wins', 'Confirm a day only when everything is logged. Coach decisions stay true.'],
            ].map(([title, note]) => <View key={title} style={{ gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>{title}</Text>
              <Text style={s.sub}>{note}</Text>
            </View>)}
          </> : sheet === 'rewards' ? <RewardsSheetContent active /> : null}
          <Button title="Close" secondary onPress={closeSheet} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

// Home is intentionally a glanceable summary. The full nutrient breakdown
// (including sodium, sugar and other micros) remains in the Nutrition tab.
const DailyNutrientsCard = React.memo(function DailyNutrientsCard({ protein, proteinGoal, fiber, fiberGoal, fiberPartial, fiberEstimated, onPress }: {
  protein: number; proteinGoal: number; fiber: number | null; fiberGoal: number;
  fiberPartial: boolean; fiberEstimated: boolean; onPress: () => void;
}) {
  useAppTheme();
  const cells = [
    { label: 'Protein', value: protein, goal: proteinGoal, color: C.peach },
    { label: 'Fiber', value: fiber, goal: fiberGoal, color: C.green },
  ] as const;
  // Keep precision/provenance honest without crowding the prominent values
  // with comparison symbols. A missing total must never look like zero.
  const note = fiber === null || fiberPartial
    ? fiberEstimated ? 'Fiber is estimated from incomplete food data.' : 'Some nutrition values are incomplete.'
    : fiberEstimated ? 'Fiber is estimated.' : null;
  return <Card style={{ borderRadius: 24, gap: 12 }}>
    <View style={[s.row, { alignItems: 'center' }]}>
      <Text accessibilityRole="header" style={[s.label, { flex: 1, minWidth: 0, fontSize: 18, lineHeight: 24 }]}>Daily nutrients</Text>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="View all daily nutrients in Nutrition"
        onPress={onPress} style={{ minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
        <Text style={[s.sub, { fontSize: 12, fontWeight: '600' }]}>View all</Text>
        <ChevronRight color={C.muted} size={19} />
      </FeedbackPressable>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 12 }}>
      {cells.map(({ label, value, goal, color }, index) => {
        const fraction = value !== null && Number.isFinite(value) && Number.isFinite(goal) && goal > 0
          ? Math.max(0, Math.min(1, value / goal)) : 0;
        const display = value === null ? '—' : formatMacroGrams(value);
        return <View key={label} style={{ flex: 1, minWidth: 0, gap: 7, borderLeftWidth: index ? StyleSheet.hairlineWidth : 0, borderColor: C.line, paddingLeft: index ? 12 : 0 }}>
          <Text style={{ color: C.muted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
          <Text style={{ color: C.text, fontSize: 24, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{display}</Text>
          <Text style={[s.sub, { fontSize: 12 }]}>of {formatMacroGrams(goal)}</Text>
          <View accessibilityRole="progressbar" accessibilityLabel={label + ' goal progress'} accessibilityValue={{ text: value === null ? 'Not available' : display + ' of ' + formatMacroGrams(goal) + (label === 'Fiber' && (fiberPartial || fiberEstimated) ? ', incomplete or estimated' : '') }}
            style={{ height: 6, borderRadius: 6, backgroundColor: C.cardInner, overflow: 'hidden' }}>
            <View style={{ height: 6, width: `${fraction * 100}%`, backgroundColor: color, borderRadius: 6 }} />
          </View>
        </View>;
      })}
    </View>
    {note && <Text style={[s.sub, { fontSize: 11, lineHeight: 15 }]}>{note}</Text>}
  </Card>;
});

// Granular cards: each picks only the slices it renders, so a routine
// toggle or a streak change no longer rerenders the whole Home screen.
// Declared after TodayScreen so the screen's own pick stays the first
// useNutritionPick in the file (home-today-audit reads it that way);
// both are only referenced from inside TodayScreen's render.
const RoutinesCard = React.memo(function RoutinesCard({ compact }: { compact: boolean }) {
  useAppTheme();
  const r = useNutritionPick(['addRoutine', 'deleteRoutine', 'routines', 'todayDate', 'toggleRoutine']);
  const today = r.todayDate;
  const routineBusyRef = useRef(new Set<string>());
  const [routineMessage, setRoutineMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  // Keep routine-only progress and errors inside the card, instead of
  // rerendering the calorie ring, weather and every other Home section.
  const act = useCallback(async (fn: () => Promise<void>) => {
    pendingRef.current += 1;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      pendingRef.current -= 1;
      if (mountedRef.current && pendingRef.current === 0) setBusy(false);
    }
  }, []);
  return <Card>
    <View style={s.row}>
      <Text style={s.label}>Routines</Text>
      <ListChecks color={C.muted} size={21} />
    </View>
    {r.routines.length ? r.routines.map(routine => {
      const done = routine.doneDates.includes(today);
      return <View key={routine.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 16, paddingHorizontal: 8 }}>
        <FeedbackPressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={'Routine ' + routine.name}
          onPress={() => { if (routineBusyRef.current.has(routine.id)) return; routineBusyRef.current.add(routine.id); void act(async () => { await r.toggleRoutine(routine.id, today); void hapticTabSelect(); }).finally(() => routineBusyRef.current.delete(routine.id)); }}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 6 }}>
        <View style={{ width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? C.green : C.card, borderColor: done ? C.green : C.line, borderWidth: 1 }}>
          {done && <Check color={C.onAccent} size={15} strokeWidth={3} />}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{routine.name}</Text>
          {!!routine.time && <Text style={{ color: C.muted, fontSize: 12 }}>{routine.time}</Text>}
        </View>
        <Text style={{ color: done ? C.green : C.muted, fontSize: 12, fontWeight: '600' }}>{done ? 'Done' : 'Tap'}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Delete routine ' + routine.name}
          onPress={() => {
            const remove = () => {
              if (!mountedRef.current || routineBusyRef.current.has(routine.id)) return;
              routineBusyRef.current.add(routine.id);
              setRoutineMessage('');
              void act(async () => { await r.deleteRoutine(routine.id); }).finally(() => routineBusyRef.current.delete(routine.id));
            };
            if (Platform.OS === 'web') { remove(); return; }
            Alert.alert('Delete routine?', routine.name, [{ text: 'Keep it', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: remove }]);
          }}
          style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Trash2 color={C.muted} size={17} />
        </FeedbackPressable>
      </View>;
    }) : <Text style={s.sub}>No routines yet. Add a small one like morning walk or protein first.</Text>}
    {!!error && <FeedbackBanner kind="error" message={error} />}
    {!!routineMessage && <Text accessibilityRole="alert" style={{ color: C.danger, fontSize: 13, fontWeight: '700' }}>{routineMessage}</Text>}
    <RoutineAddRow compact={compact} busy={busy} onAdd={async name => {
      if (r.routines.some(routine => routine.name.trim().toLowerCase() === name.trim().toLowerCase())) {
        setRoutineMessage('That routine is already saved.');
        return false;
      }
      setRoutineMessage('');
      let done = false;
      await act(async () => { await r.addRoutine(name); done = true; });
      return done;
    }} />
  </Card>;
});

const RewardsSheetContent = React.memo(function RewardsSheetContent({ active }: { active: boolean }) {
  useAppTheme();
  const r = useNutritionPick(['streak']);
  return <>
  <Text style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>Rewards</Text>
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <PhaseOneAnimation kind="streakFlame" size={34} active={active} fallback={<Flame color={C.orange} size={22} />} />
    <Text style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>{r.streak.current} day streak</Text>
  </View>
  <Text style={s.sub}>Best streak {r.streak.longest} days. You hold {r.streak.freezes} freeze{r.streak.freezes === 1 ? '' : 's'}.</Text>
  <Text style={s.sub}>Every 5 streak days earns 1 freeze, up to 3. A freeze auto protects 1 missed day. Next freeze in {r.streak.nextFreezeIn} day{r.streak.nextFreezeIn === 1 ? '' : 's'}.</Text>
  <Text style={s.sub}>Log food on the same day to grow your streak. Backfilled food counts in your diary, not your streak.</Text>
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <MoonStar color={C.yellow} size={19} />
    <Text style={s.sub}>Your Pixel Garden grows with protein, water, balance and your first meal.</Text>
  </View>
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <Activity color={C.red} size={19} />
    <Text style={s.sub}>Rewards stay honest. They come only from your real diary.</Text>
  </View>
  </>;
});
