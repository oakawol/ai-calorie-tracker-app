import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import FileText from 'lucide-react-native/icons/file-text';
import Sprout from 'lucide-react-native/icons/sprout';
import Star from 'lucide-react-native/icons/star';
import X from 'lucide-react-native/icons/x';
import { useNutritionPick } from '../../src/store';
import { weekDates } from '../../shared/dates';
import { routineWeekScore } from '../../shared/routines';
import { calculateTdee, resolveFiberGoalG, resolveWaterGoalMl, sumMacros, weeklyCompletedMessage, weeklyGoalMessage } from '../../shared/nutrition';
import { getLoadedBundledFoods } from '../../src/services/indianFoods';
import { useFoodCatalogueReady } from '../MicronutrientsCard';
import { microSummary } from '../../shared/microSummary';
import { getHealthStatus, readHealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { hapticGoalCelebration, hapticTabSelect } from '../../src/utils/haptics';
import PixelAvatar from '../PixelAvatar';
import ProfileAvatar from '../ProfileAvatar';
import PrivateMealPhoto from '../PrivateMealPhoto';
import { C, s, Page, Card, Heading, Button, Progress } from '../ui';
import { usePullRefresh } from '../usePullRefresh';
import { formatWaterMl, formatWeightKg, isValidWeightKg, weightHistoryBounds } from '../../shared/appSettingsLogic';
import { waterTotalMl, weeklyWaterIsFloor } from '../HydrationCard';
import { FeedbackPressable } from '../Motion';
import { sha256 } from '../../shared/sha256';
import { weeklyAverage, weeklyAverageLabel, weeklyProteinAction, weeklyShareAverageLines, weeklyShareStepsLine, weeklyTrendTone } from '../../shared/weeklyAverage';
import { journeyProgress } from '../../shared/journeyProgress';
import { waterDayIsKnown } from '../../shared/water';

const TABS = ['Summary', 'Nutrition', 'Activity', 'Trends', 'Other areas', 'Next week'] as const;
type ReportTab = typeof TABS[number];
const OLD_FEEDBACK_KEY = 'oakawol.weeklyReport.feedback.v1';
const feedbackKey = (accountId?: string) => `oakawol.weeklyReport.feedback.v2.${sha256(accountId || 'guest').slice(0, 24)}`;

const MICRO_TARGETS = [
  { key: 'fiber_g', label: 'Fiber', unit: 'g', target: 30 },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', target: 15 },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', target: 2.4 },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', target: 90 },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', target: 18 },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', target: 1000 },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', target: 3500 },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', target: 400 },
] as const;

export default function WeeklyReportScreen() {
  const n = useWeeklyReportData();
  // Reset the whole report before painting a different account or week.
  // Effect-based clearing lets the old steps, feedback or share modal paint once.
  return <WeeklyReportBody key={JSON.stringify([n.user?.id ?? null, n.todayDate])} n={n} />;
}

function useWeeklyReportData() {
  return useNutritionPick(['appSettings', 'authKind', 'baseGoals', 'completedDays', 'goals', 'goalsForDate', 'logs', 'profile', 'routines', 'streak', 'todayDate', 'user', 'waterLogs', 'weights']);
}

function WeeklyReportBody({ n }: { n: ReturnType<typeof useWeeklyReportData> }) {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const insets = useSafeAreaInsets();
  const today = n.todayDate;
  const unitSystem = n.appSettings.unitSystem;
  const waterUnit = n.appSettings.waterUnit;
  const days = useMemo(() => weekDates(today), [today]);
  const owner = n.user?.id;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const live = useRef(true);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const [nutritionRequested, setNutritionRequested] = useState(false);
  const [tab, setTab] = useState<ReportTab>('Summary');
  const [stepsByDay, setStepsByDay] = useState<Record<string, number | null>>({});
  const [stepsNote, setStepsNote] = useState(`Checking ${HEALTH_PROVIDER_NAME} for weekly steps.`);
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [shareError, setShareError] = useState('');
  const reportVisitRef = useRef(0);
  const reportVisibleRef = useRef(false);
  const shareRequestRef = useRef<object | null>(null);
  const lastShareRef = useRef<object | null>(null);
  const [sharing, setSharing] = useState(false);
  const openReport = () => {
    if (!live.current || reportVisibleRef.current) return;
    reportVisitRef.current += 1;
    reportVisibleRef.current = true;
    shareRequestRef.current = null;
    lastShareRef.current = null;
    setSharing(false);
    setShareError('');
    setReportOpen(true);
  };
  const closeReport = () => {
    reportVisitRef.current += 1;
    reportVisibleRef.current = false;
    shareRequestRef.current = null;
    lastShareRef.current = null;
    setSharing(false);
    setShareError('');
    setReportOpen(false);
  };
  const shareReport = async (message: string) => {
    if (!live.current || !reportVisibleRef.current || shareRequestRef.current) return;
    const visit = reportVisitRef.current;
    const request = {};
    shareRequestRef.current = request;
    lastShareRef.current = request;
    const sameOpening = () => live.current && reportVisibleRef.current && reportVisitRef.current === visit;
    setSharing(true);
    setShareError('');
    try {
      await Share.share({ message });
    } catch (error) {
      if (sameOpening() && shareRequestRef.current === request) {
        const message = error instanceof Error ? error.message : 'Could not share the report summary. Please try again.';
        setShareError(previous => sameOpening() && lastShareRef.current === request ? message : previous);
      }
    } finally {
      if (sameOpening() && shareRequestRef.current === request) {
        shareRequestRef.current = null;
        setSharing(previous => sameOpening() && shareRequestRef.current === null ? false : previous);
      }
    }
  };
  const feedbackDraftRef = useRef({ rating, feedback });
  feedbackDraftRef.current = { rating, feedback };
  const feedbackEditVersionRef = useRef(0);
  const writeInFlight = useRef(false);
  const [savingFeedback, setSavingFeedback] = useState(false);

  const weekLogs = useMemo(() => n.logs.filter((log) => log.date >= days[0]! && log.date <= today), [n.logs, days, today]);
  const weekLogsByDate = useMemo(() => {
    const grouped = new Map<string, typeof weekLogs>();
    for (const log of weekLogs) {
      const dayLogs = grouped.get(log.date);
      if (dayLogs) dayLogs.push(log);
      else grouped.set(log.date, [log]);
    }
    return grouped;
  }, [weekLogs]);
  const loggedDays = useMemo(() => days.filter((date) => weekLogsByDate.has(date)), [days, weekLogsByDate]);
  const totals = useMemo(() => sumMacros(weekLogs), [weekLogs]);
  // No logged days means the average is Unknown, never zero.
  const avgCalories = weeklyAverage(totals.calories, loggedDays.length);
  const avgProtein = weeklyAverage(totals.protein, loggedDays.length);
  const fiberGoal = resolveFiberGoalG(n.profile, n.baseGoals);
  const waterGoal = resolveWaterGoalMl(n.profile, n.baseGoals);
  // Resolve only logged dates. Summary, trends and feedback edits share the result;
  // unlogged bars never need a goal to draw their fixed minimum height.
  const { goalsForDate } = n;
  const loggedGoalsByDay = useMemo(() => new Map(loggedDays.map(date => [date, goalsForDate(date)])), [loggedDays, goalsForDate]);
  const { calories: loggedGoalCalories, protein: loggedGoalProtein } = useMemo(() => {
    if (!loggedGoalsByDay.size) return { calories: n.goals.calories, protein: n.goals.protein };
    let calories = 0, protein = 0;
    for (const goal of loggedGoalsByDay.values()) { calories += goal.calories; protein += goal.protein; }
    return { calories: Math.round(calories / loggedGoalsByDay.size), protein: Math.round(protein / loggedGoalsByDay.size) };
  }, [loggedGoalsByDay, n.goals.calories, n.goals.protein]);
  const completedWeekDays = useMemo(
    () => days.filter((date) => date < today && n.completedDays.includes(date)),
    [days, n.completedDays, today],
  );
  const completedTotals = useMemo(() => {
    const completedSet = new Set(completedWeekDays);
    return sumMacros(weekLogs.filter((log) => completedSet.has(log.date)));
  }, [completedWeekDays, weekLogs]);
  const completedAvgCalories = completedWeekDays.length
    ? Math.round(completedTotals.calories / completedWeekDays.length)
    : null;
  const { waterLogs } = n;
  const { weekWaterLogs, weekWaterByDate } = useMemo(() => {
    const rows: typeof waterLogs = [];
    const byDate = new Map<string, typeof waterLogs>();
    const start = days[0]!;
    for (const log of waterLogs) {
      const date = log.date;
      if (!(date >= start && date <= today)) continue;
      rows.push(log);
      const group = byDate.get(date);
      if (group) group.push(log);
      else byDate.set(date, [log]);
    }
    return { weekWaterLogs: rows, weekWaterByDate: byDate };
  }, [waterLogs, days, today]);
  const waterByDay = useMemo(() => (
    Object.fromEntries(days.map((date) => [
      date,
      waterTotalMl(weekWaterByDate.get(date) ?? [], weekLogsByDate.get(date) ?? [], date),
    ])) as Record<string, number>
  ), [days, weekLogsByDate, weekWaterByDate]);
  const weekWater = useMemo(
    () => days.reduce((sum, date) => sum + (waterByDay[date] ?? 0), 0),
    [days, waterByDay],
  );
  const weekWaterFloor = useMemo(() => weeklyWaterIsFloor({
    dates: days, today, waterLogs: weekWaterLogs, entriesByDate: weekLogsByDate,
  }), [days, today, weekLogsByDate, weekWaterLogs]);
  const weightBounds = useMemo(() => weightHistoryBounds(n.weights, today), [n.weights, today]);
  const goalWeight = n.profile.targetWeight;
  const latestWeight = weightBounds.last
    ?? (isValidWeightKg(n.profile.weight) ? n.profile.weight : isValidWeightKg(goalWeight) ? goalWeight : 0);
  const startWeight = isValidWeightKg(n.profile.startWeight) ? n.profile.startWeight : weightBounds.first ?? latestWeight;
  const journeyPercent = Math.round(journeyProgress(startWeight, latestWeight, goalWeight, n.profile.goal) * 100);
  const maintenance = useMemo(() => {
    try { return calculateTdee(n.profile); } catch { return null; }
  }, [n.profile]);
  const estimatedFatLossKg = maintenance && completedAvgCalories !== null
    ? Math.max(0, ((maintenance - completedAvgCalories) * completedWeekDays.length) / 7700)
    : null;
  const estimatedGainKg = maintenance && completedAvgCalories !== null
    ? Math.max(0, ((completedAvgCalories - maintenance) * completedWeekDays.length) / 7700)
    : null;

  const catalogueReady = useFoodCatalogueReady(nutritionRequested && weekLogs.length > 0);
  const microTotals = useMemo(() => {
    const catalogue = catalogueReady ? getLoadedBundledFoods() : [];
    const summary = nutritionRequested
      ? microSummary(weekLogs, catalogue)
      : { rows: [], matched: 0, totalEntries: 0, coveragePct: 0 };
    const acc: Record<string, number> = {};
    for (const row of summary.rows) acc[row.key] = row.value;
    return { acc, matched: summary.matched, totalEntries: summary.totalEntries, coveragePct: summary.coveragePct, known: Object.fromEntries(summary.rows.map(row => [row.key, row.known])), coverage: Object.fromEntries(summary.rows.map(row => [row.key, row.coveragePct])), estimated: Object.fromEntries(summary.rows.filter(row => row.estimated).map(row => [row.key, true])) };
  }, [weekLogs, catalogueReady, nutritionRequested]);
  const dailyFiber = !loggedDays.length || !microTotals.known.fiber_g
    ? null
    : (microTotals.acc.fiber_g ?? 0) / loggedDays.length;
  const fiberFloor = loggedDays.length > 0 && Boolean(microTotals.known.fiber_g) && (microTotals.coverage.fiber_g ?? 100) < 100;
  // Partial coverage is only a floor: unknown foods can add more, so a
  // nutrient is called low only at full coverage.
  // Fiber uses the user goal, never the hard coded table value.
  const microTargets = MICRO_TARGETS.map((item) => item.key === 'fiber_g' ? { ...item, target: fiberGoal } : item);
  const lowMicros = microTargets.filter((item) => loggedDays.length > 0 && microTotals.known[item.key] && (microTotals.coverage[item.key] ?? 0) >= 100 && (microTotals.acc[item.key] ?? 0) / loggedDays.length < item.target * 0.7);
  // Known values in partially described meals are lower bounds. They can prove
  // a target was reached, but cannot establish that no targets were met.
  const completeMicroCoverage = microTargets.every(item =>
    microTotals.known[item.key] && (microTotals.coverage[item.key] ?? 0) >= 100);
  const quietWins = microTargets.filter((item) => loggedDays.length > 0 && microTotals.known[item.key] && (microTotals.acc[item.key] ?? 0) / loggedDays.length >= item.target);

  const methodSplit = useMemo(() => {
    if (!nutritionRequested) return { photo: 0, textVoice: 0, search: 0, repeat: 0 };
    const normalizedNames = weekLogs.map((log) => log.name.toLowerCase());
    const weekNames = new Set(normalizedNames);
    const earlierNames = new Set<string>();
    for (const log of n.logs) {
      if (earlierNames.size === weekNames.size) break;
      if (log.date >= days[0]!) continue;
      const name = log.name.toLowerCase();
      if (weekNames.has(name)) earlierNames.add(name);
    }
    let photo = 0;
    let textVoice = 0;
    let search = 0;
    let repeat = 0;
    for (let index = 0; index < weekLogs.length; index += 1) {
      const log = weekLogs[index]!;
      if (earlierNames.has(normalizedNames[index]!)) repeat += 1;
      else if (log.source === 'ai_scan') photo += 1;
      else if (log.source === 'search' || log.source === 'barcode') search += 1;
      else textVoice += 1;
    }
    return { photo, textVoice, search, repeat };
  }, [weekLogs, n.logs, days, nutritionRequested]);

  const stepsRequestRef = useRef(0);
  const loadWeeklySteps = useCallback(async (fresh = false) => {
    const request = stepsRequestRef.current + 1;
    stepsRequestRef.current = request;
    const isCurrent = () => live.current && stepsRequestRef.current === request && ownerRef.current === owner;
    const publish = (map: Record<string, number | null>, note: string) => {
      if (!isCurrent()) return;
      setStepsByDay(previous => isCurrent() ? map : previous);
      setStepsNote(previous => isCurrent() ? note : previous);
    };
    if (!fresh) publish({}, `Checking ${HEALTH_PROVIDER_NAME} for weekly steps.`);
    try {
      const status = await getHealthStatus(owner, { stepsOnly: true });
      if (!isCurrent()) return;
      if (!status.enabled) {
        publish({}, `Connect ${HEALTH_PROVIDER_NAME} in Settings to see real weekly steps. No steps are invented here.`);
        return;
      }
      let failedDays = 0;
      // Initial view only needs steps. Keep the explicit pull-to-refresh
      // contract of refreshing the complete health summary.
      const summaries = await Promise.all(days.map((date) => readHealthSummary(date, owner, fresh ? { fresh: true } : { stepsOnly: true }).catch(() => { failedDays += 1; return null; })));
      if (!isCurrent()) return;
      const map: Record<string, number | null> = {};
      days.forEach((date, index) => { map[date] = summaries[index]?.steps ?? null; });
      publish(map, failedDays === days.length
        ? `${HEALTH_PROVIDER_NAME} steps could not load right now.`
        : failedDays > 0
          ? `Some weekly steps could not load. Shown steps use measured days only.`
          : `Steps from ${HEALTH_PROVIDER_NAME}.`);
    } catch {
      publish({}, `${HEALTH_PROVIDER_NAME} steps could not load right now.`);
    }
  }, [days, owner]);

  useEffect(() => {
    void loadWeeklySteps();
    return () => { stepsRequestRef.current += 1; };
  }, [loadWeeklySteps]);

  // Pull refresh reloads weekly steps with a fresh health read.
  const pullRefresh = usePullRefresh(useCallback(() => loadWeeklySteps(true), [loadWeeklySteps]));

  useEffect(() => {
    let active = true;
    const versionAtStart = feedbackEditVersionRef.current;
    setRating(0);
    setFeedback('');
    setFeedbackSaved(false);
    setFeedbackError('');
    void AsyncStorage.removeItem(OLD_FEEDBACK_KEY).catch(() => undefined);
    void AsyncStorage.getItem(feedbackKey(owner)).then((raw) => {
      if (!active || !live.current || feedbackEditVersionRef.current !== versionAtStart || !raw) return;
      try {
        const parsed = JSON.parse(raw) as { rating?: number; feedback?: string; weekEnd?: string };
        if (parsed && parsed.weekEnd === today && typeof parsed.rating === 'number'
          && Number.isInteger(parsed.rating) && parsed.rating >= 1 && parsed.rating <= 5
          && (parsed.feedback === undefined || typeof parsed.feedback === 'string')) {
          setRating(parsed.rating);
          setFeedback(parsed.feedback ?? '');
          setFeedbackSaved(true);
        }
      } catch {
        return;
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [owner, today]);

  const knownSteps = days.map((date) => stepsByDay[date]).filter((value): value is number => typeof value === 'number');
  const weeklySteps = knownSteps.reduce((sum, value) => sum + value, 0);
  const averageSteps = knownSteps.length ? Math.round(weeklySteps / knownSteps.length) : null;
  const bestSteps = knownSteps.length ? Math.max(...knownSteps) : null;

  const dayMacros = useMemo(
    () => days.map((date) => ({ date, macros: sumMacros(weekLogsByDate.get(date) ?? []), logged: weekLogsByDate.has(date) })),
    [days, weekLogsByDate],
  );
  const dayMacrosByDate = useMemo(() => new Map(dayMacros.map((item) => [item.date, item])), [dayMacros]);
  const waterKnownForDate = useMemo(() => {
    const cache = new Map<string, boolean>();
    return (date: string) => {
      const prior = cache.get(date);
      if (prior !== undefined) return prior;
      const known = (waterByDay[date] ?? 0) > 0 || (date <= today && waterDayIsKnown(weekWaterByDate.get(date) ?? [], weekLogsByDate.get(date) ?? [], date));
      cache.set(date, known);
      return known;
    };
  }, [today, waterByDay, weekLogsByDate, weekWaterByDate]);
  const heatRows = useMemo<{ label: string; atLeast: boolean; ratio: (date: string) => number | null }[]>(() => [
    { label: 'Calories', atLeast: false, ratio: (date) => { const day = dayMacrosByDate.get(date); const goal = loggedGoalsByDay.get(date)?.calories ?? 0; return day?.logged && goal > 0 ? day.macros.calories / goal : null; } },
    { label: 'Protein', atLeast: true, ratio: (date) => { const day = dayMacrosByDate.get(date); const goal = loggedGoalsByDay.get(date)?.protein ?? 0; return day?.logged && goal > 0 ? day.macros.protein / goal : null; } },
    { label: 'Steps', atLeast: true, ratio: (date) => { const goal = n.profile.dailyStepsGoal ?? 8000; return typeof stepsByDay[date] === 'number' && goal > 0 ? stepsByDay[date]! / goal : null; } },
    { label: 'Water', atLeast: true, ratio: (date) => { const water = waterByDay[date] ?? 0; return waterKnownForDate(date) && waterGoal > 0 ? water / waterGoal : null; } },
  ], [dayMacrosByDate, loggedGoalsByDay, n.profile.dailyStepsGoal, stepsByDay, waterByDay, waterGoal, waterKnownForDate]);
  const heatColor = (ratio: number | null, atLeast: boolean) => {
    const tone = weeklyTrendTone(ratio, atLeast);
    return {
      tone,
      color: tone === null ? C.cardInner : tone === 'green' ? C.green : tone === 'yellow' ? C.yellow : C.coral,
      label: tone === null ? 'Not recorded' : tone === 'green' ? 'On target' : tone === 'yellow' ? 'Near target' : 'Off target',
    };
  };

  const whatMattered = [
    loggedDays.length
      ? `You logged food on ${loggedDays.length} of 7 days with ${weekLogs.length} meals. Consistency is the soil everything grows in.`
      : 'No meals were logged this week. One honest log restarts the garden.',
    avgProtein !== null
      ? `Protein averaged ${avgProtein} g on logged days against a ${loggedGoalProtein} g goal. ${avgProtein >= loggedGoalProtein ? 'That protects muscle while weight moves.' : 'A protein first breakfast is the easiest lift.'}`
      : 'Average protein is Unknown because no meals were logged this week.',
    averageSteps !== null ? `Average steps were ${averageSteps.toLocaleString()} on measured days. Real movement kept the week alive.` : `Steps were not measured this week. Connect ${HEALTH_PROVIDER_NAME} to see real movement.`,
  ];
  const nextActions = [
    loggedDays.length < 5 ? 'Log every meal on at least 5 days, even roughly.' : 'Keep the logging streak and add one photo meal for accuracy.',
    weeklyProteinAction(avgProtein, loggedGoalProtein),
    averageSteps && averageSteps >= (n.profile.dailyStepsGoal ?? 8000) ? 'Keep steps steady and keep water close on busy days.' : 'Add a short walk after one meal each day to lift real steps.',
  ];
  const confidence = loggedDays.length >= 6 ? 'High' : loggedDays.length >= 4 ? 'Medium' : loggedDays.length >= 1 ? 'Low' : 'No data yet';
  const mealMoments = useMemo(() => {
    const photos: typeof weekLogs = [];
    if (nutritionRequested) {
      for (let i = weekLogs.length - 1; i >= 0 && photos.length < 6; --i) {
        const log = weekLogs[i]!;
        if (log.image || log.photoId) photos.push(log);
      }
    }
    return photos;
  }, [weekLogs, nutritionRequested]);
  const routineScore = useMemo(() => routineWeekScore(n.routines, days), [days, n.routines]);
  const routineDone = routineScore.done;
  const routinePossible = routineScore.possible;

  const nextActionsText = nextActions.join(' ');
  const reportText = useMemo(() => [
    `Oakawol Weekly Report ${days[0]} to ${today}`,
    `Logged days ${loggedDays.length} of 7 · meals ${weekLogs.length}`,
    ...weeklyShareAverageLines({ averageCalories: avgCalories, goalCalories: loggedGoalCalories, averageProtein: avgProtein, goalProtein: loggedGoalProtein }),
    `Water ${weekWaterFloor ? '≥' : ''}${formatWaterMl(weekWater, waterUnit, 'compact')} this week`,
    weeklyShareStepsLine({ averageSteps, weeklySteps, measuredDays: knownSteps.length, totalDays: days.length, providerName: HEALTH_PROVIDER_NAME }),
    `Weight start ${formatWeightKg(startWeight, unitSystem)} · latest ${formatWeightKg(latestWeight, unitSystem)} · goal ${formatWeightKg(goalWeight, unitSystem)}`,
    `Next week: ${nextActionsText}`,
  ].join('\n'), [
    averageSteps, avgCalories, avgProtein, days, goalWeight, knownSteps.length,
    latestWeight, loggedDays.length, loggedGoalCalories, loggedGoalProtein,
    nextActionsText, startWeight, today, unitSystem, waterUnit, weekLogs.length,
    weekWater, weekWaterFloor, weeklySteps,
  ]);

  return (
    <Page refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}>
      <Heading eyebrow="WEEKLY REPORT" title="Your week in the garden" subtitle={`${days[0]} to ${today} · computed from your real logs`} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={72} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.label}>Harvest check</Text>
            <Text style={s.sub}>{loggedDays.length} nourished days · streak {n.streak.current} days. Your companion kept watch all week.</Text>
          </View>
          <Sprout color={C.green} size={28} />
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {TABS.map((item) => (
          <FeedbackPressable key={item} accessibilityLabel={`Report tab ${item}`} accessibilityState={{ selected: tab === item }} onPress={() => { if (item === 'Nutrition') setNutritionRequested(true); void hapticTabSelect(); setTab(item); }} style={[s.pill, tab === item && { backgroundColor: C.coral }]}>
            <Text style={[s.pillText, tab === item && { color: C.onAccent }]}>{item}</Text>
          </FeedbackPressable>
        ))}
      </View>

      {tab === 'Summary' && (
        <>
          <Card>
            <Text style={s.label}>Goal check</Text>
            <Text style={s.sub}>
              {weeklyGoalMessage(n.profile.goal, avgCalories ?? 0, loggedGoalCalories, loggedDays.length)}
            </Text>
            {maintenance && <Text style={s.sub}>Maintenance estimate {maintenance.toLocaleString()} kcal.{weeklyCompletedMessage({
              goal: n.profile.goal,
              completedDays: completedWeekDays.length,
              estimatedKg: n.profile.goal === 'gain' ? estimatedGainKg : estimatedFatLossKg,
              completedAverageCalories: completedAvgCalories,
              maintenanceCalories: maintenance,
              formatWeight: (kg) => formatWeightKg(kg, unitSystem),
            })}</Text>}
            <Text style={s.sub}>Highest leverage next: {nextActions[0]}</Text>
          </Card>
          <Card>
            <Text style={s.label}>Weight journey</Text>
            <View style={s.row}>
              <Text style={s.sub}>Start {formatWeightKg(startWeight, unitSystem)}</Text>
              <Text style={[s.sub, { color: C.coral, fontWeight: '800' }]}>Latest {formatWeightKg(latestWeight, unitSystem)}</Text>
              <Text style={s.sub}>Goal {formatWeightKg(goalWeight, unitSystem)}</Text>
            </View>
            <Progress value={journeyPercent / 100} color={C.coral} />
            <Text style={s.sub}>{journeyPercent}% of the way from start to goal.</Text>
          </Card>
          <Card>
            <Text style={s.label}>What mattered most</Text>
            {whatMattered.map((point, index) => <Text key={point} style={s.sub}>{index + 1}. {point}</Text>)}
          </Card>
        </>
      )}

      {tab === 'Nutrition' && (
        <>
          <Card>
            <Text style={s.label}>Meals and logging method</Text>
            <Text style={s.sub}>{weekLogs.length} meals across {loggedDays.length} logged days.</Text>
            {[
              ['Photo', methodSplit.photo],
              ['Text or voice', methodSplit.textVoice],
              ['Search or barcode', methodSplit.search],
              ['Repeat favourite', methodSplit.repeat],
            ].map(([label, count]) => (
              <View key={String(label)} style={{ gap: 6 }}>
                <View style={s.row}><Text style={s.sub}>{label}</Text><Text style={{ color: C.text, fontWeight: '700' }}>{count}</Text></View>
                <Progress value={weekLogs.length ? Number(count) / weekLogs.length : 0} color={C.coral} />
              </View>
            ))}
          </Card>
          <Card>
            <Text style={s.label}>Protein alignment</Text>
            <Text style={s.sub}>{avgProtein === null ? `Average protein Unknown against ${loggedGoalProtein} g goal. Log meals to see a real average.` : `Average ${avgProtein} g against ${loggedGoalProtein} g goal on logged days.`}</Text>
            <Progress value={avgProtein !== null && loggedGoalProtein ? avgProtein / loggedGoalProtein : 0} color={C.green} />
            <Text style={s.label}>Logged calories vs goal</Text>
            <Text style={s.sub}>{avgCalories === null ? `Average calories Unknown against ${loggedGoalCalories} kcal goal${maintenance ? ` and ${maintenance.toLocaleString()} kcal maintenance` : ''}. Log meals to see a real average.` : `Average ${avgCalories} kcal against ${loggedGoalCalories} kcal goal${maintenance ? ` and ${maintenance.toLocaleString()} kcal maintenance` : ''}.`}</Text>
            <Progress value={avgCalories !== null && loggedGoalCalories ? avgCalories / loggedGoalCalories : 0} color={C.coral} />
            <Text style={s.label}>Fiber and water</Text>
            <Text style={s.sub}>Fiber {dailyFiber === null ? 'Unknown' : `${fiberFloor ? '≥' : ''}${dailyFiber.toFixed(1)} g a day`} against {fiberGoal} g goal from entered nutrition and ingredient quantities. Water {weekWaterFloor ? '≥' : ''}{formatWaterMl(weekWater, waterUnit, 'compact')} known this week from logged water and known food water against {formatWaterMl(waterGoal * 7, waterUnit, 'compact')} weekly goal.{weekWaterFloor ? ' Unknown days and unknown food water can add more.' : ''}</Text>
            <Progress value={fiberGoal && dailyFiber !== null ? dailyFiber / fiberGoal : 0} color={C.yellow} />
            <Progress value={waterGoal ? weekWater / (waterGoal * 7) : 0} color={C.blue} />
          </Card>
          <Card>
            <Text style={s.label}>Micronutrient focus</Text>
            <Text style={s.sub}>Estimated from {microTotals.matched} of {microTotals.totalEntries} logged foods. Coverage {microTotals.coveragePct} percent. Unknown nutrients stay blank.{Object.keys(microTotals.estimated).length ? ' ≈ Includes estimated composition.' : ''}</Text>
            {lowMicros.length === 0 && <Text style={s.sub}>{!loggedDays.length ? 'Log meals to see micronutrient focus areas.' : completeMicroCoverage ? 'No tracked nutrient averaged below 70% of its target.' : 'Some nutrient details are missing, so not every target can be compared.'}</Text>}
            {lowMicros.map((item) => (
              <View key={item.key} style={s.row}>
                <Text style={s.sub}>{item.label}</Text>
                <Text style={{ color: C.coral, fontWeight: '700' }}>{microTotals.estimated[item.key] ? '≈' : (microTotals.coverage[item.key] ?? 100) < 100 ? '≥' : ''}{((microTotals.acc[item.key] ?? 0) / Math.max(1, loggedDays.length)).toFixed(1)} of {item.target} {item.unit}</Text>
              </View>
            ))}
            <Text style={s.label}>Quiet wins</Text>
            <Text style={s.sub}>{quietWins.length ? quietWins.map((item) => item.label).join(' · ') + ' reached daily target on average.' : !loggedDays.length ? 'Log meals to see which targets you reached.' : completeMicroCoverage ? 'No tracked nutrient reached its daily target on average.' : 'Not enough information to tell which targets you reached.'}</Text>
          </Card>
          <Card>
            <Text style={s.label}>Meal moments</Text>
            {mealMoments.length === 0 && <Text style={s.sub}>No meal photos this week. Photo meals appear here as little harvest cards.</Text>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {mealMoments.map((log) => (
                <View key={log.id} style={{ width: 130, gap: 6 }}>
                  <PrivateMealPhoto food={log} size={130} />
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 12 }}>{log.name}</Text>
                  <Text style={[s.sub, { fontSize: 11 }]}>{log.date} · {Math.round(log.macros.calories)} kcal</Text>
                </View>
              ))}
            </View>
          </Card>
        </>
      )}

      {tab === 'Activity' && (
        <Card>
          <Text style={s.label}>Steps</Text>
          {averageSteps !== null ? (
            <>
              <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{averageSteps.toLocaleString()} average steps</Text>
              <Text style={s.sub}>Best day {bestSteps?.toLocaleString()} steps · weekly total {weeklySteps.toLocaleString()} steps across {knownSteps.length} measured days.</Text>
              <Text style={s.sub}>{stepsNote}</Text>
            </>
          ) : <Text style={s.sub}>{stepsNote}</Text>}
        </Card>
      )}

      {tab === 'Trends' && (
        <>
          <Card>
            <Text style={s.label}>Seven day rhythm</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginLeft: 76 }}>
              {days.map((date) => <Text key={date} style={[s.sub, { flex: 1, textAlign: 'center', fontSize: 10 }]}>{date.slice(8)}</Text>)}
            </View>
            {heatRows.map((row) => {
              const cells = days.map(date => {
                const ratio = row.ratio(date);
                return { date, ...heatColor(ratio, row.atLeast) };
              });
              const spoken = cells.map(({ date, label }) => `${date}: ${label}`).join('; ');
              return <View key={row.label} accessible accessibilityRole="text" accessibilityLabel={`${row.label}. ${spoken}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[s.sub, { width: 70 }]}>{row.label}</Text>
                {cells.map(({ date, tone, color }) => (
                  <View key={`${row.label}-${date}`} style={{ flex: 1, height: 30, borderRadius: 8, backgroundColor: color, opacity: tone === null ? 0.55 : 0.9 }} />
                ))}
              </View>;
            })}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {[[C.green, 'On target'], [C.yellow, 'Near'], [C.coral, 'Off'], [C.cardInner, 'Not recorded']].map(([color, label]) => (
                <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: color }} />
                  <Text style={s.sub}>{label}</Text>
                </View>
              ))}
            </View>
          </Card>
          <Card>
            <Text style={s.label}>Day by day calories</Text>
            <Text style={s.sub}>Bars show logged calories. Average {weeklyAverageLabel(avgCalories, 'kcal')} against {loggedGoalCalories} kcal goal.</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 150 }}>
              {dayMacros.map((day) => (
                <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <Text style={[s.sub, { fontSize: 10 }]}>{day.logged ? Math.round(day.macros.calories) : 'No log'}</Text>
                  <View style={{ width: '100%', height: Math.max(5, Math.min(105, (day.macros.calories / Math.max(1, loggedGoalsByDay.get(day.date)?.calories ?? 1)) * 95)), borderRadius: 6, backgroundColor: day.logged ? C.coral : C.cardInner }} />
                  <Text style={[s.sub, { fontSize: 10 }]}>{day.date.slice(5)}</Text>
                </View>
              ))}
            </View>
            <View style={{ borderTopWidth: 2, borderColor: C.green, paddingTop: 6 }}>
              <Text style={[s.sub, { color: C.green }]}>Goal line {loggedGoalCalories} kcal · average {weeklyAverageLabel(avgCalories, 'kcal')}</Text>
            </View>
          </Card>
        </>
      )}

      {tab === 'Other areas' && (
        <>
          <Card>
            <Text style={s.label}>Routines</Text>
            {n.routines.length === 0 ? (
              <Text style={s.sub}>No routines yet. Small daily routines like a morning walk or vitamins can live here.</Text>
            ) : (
              <>
                <Text style={s.sub}>{routineDone} of {routinePossible} routine checks done this week.</Text>
                <Progress value={routinePossible ? routineDone / routinePossible : 0} color={C.green} />
                {n.routines.map((routine, index) => {
                  // routineWeekScore maps these same routines, in input order.
                  const score = routineScore.perRoutine[index];
                  return (
                  <View key={routine.id} style={s.row}>
                    <Text style={{ color: C.text, fontWeight: '700', flex: 1 }}>{routine.name}{routine.time ? ` · ${routine.time}` : ''}</Text>
                    <Text style={s.sub}>{score?.done ?? 0} of {score?.possible ?? 0} eligible days</Text>
                  </View>
                  );
                })}
              </>
            )}
          </Card>
        </>
      )}

      {tab === 'Next week' && (
        <>
          <Card>
            <Text style={s.label}>Three actions for next week</Text>
            {nextActions.map((action, index) => (
              <View key={action} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                <View style={{ width: 30, height: 30, borderRadius: 999, backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: C.onAccent, fontWeight: '800' }}>{index + 1}</Text>
                </View>
                <Text style={[s.sub, { flex: 1, color: C.text }]}>{action}</Text>
              </View>
            ))}
            <Text style={s.sub}>Report confidence: {confidence}. Confidence rises with more logged days because averages stop guessing.</Text>
          </Card>
          <Card>
            <Text style={s.label}>Rate this report</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <FeedbackPressable key={star} accessibilityLabel={`Rate ${star} stars`} onPress={() => { void hapticGoalCelebration(); feedbackEditVersionRef.current += 1; setRating(star); setFeedbackSaved(false); setFeedbackError(''); }} style={{ padding: 6 }}>
                  <Star color={star <= rating ? C.yellow : C.muted} fill={star <= rating ? C.yellow : 'transparent'} size={30} />
                </FeedbackPressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel="Optional report feedback"
              placeholder="Optional feedback"
              placeholderTextColor={C.muted}
              value={feedback}
              onChangeText={(value) => { feedbackEditVersionRef.current += 1; setFeedback(value); setFeedbackSaved(false); setFeedbackError(''); }}
              multiline
              style={[s.input, { minHeight: 76, textAlignVertical: 'top' }]}
            />
            <Text style={s.sub}>Your rating and feedback stay on this device. They are not sent anywhere.</Text>
            <Button title={feedbackSaved ? 'Feedback saved on this device' : 'Save feedback on this device'} disabled={!rating || feedbackSaved || savingFeedback} onPress={() => {
              if (!live.current || writeInFlight.current || !rating || feedbackSaved) return;
              writeInFlight.current = true;
              setSavingFeedback(true);
              const editVersion = feedbackEditVersionRef.current;
              const ownerAtTap = owner;
              const ratingAtTap = rating;
              const feedbackAtTap = feedback;
              setFeedbackError('');
              void AsyncStorage.setItem(feedbackKey(ownerAtTap), JSON.stringify({ rating: ratingAtTap, feedback: feedbackAtTap, weekEnd: today }))
                .then(() => {
                  const draft = feedbackDraftRef.current;
                  if (live.current && feedbackEditVersionRef.current === editVersion && ownerRef.current === ownerAtTap && draft.rating === ratingAtTap && draft.feedback === feedbackAtTap) setFeedbackSaved(true);
                })
                .catch(() => { if (live.current && feedbackEditVersionRef.current === editVersion) setFeedbackError('Feedback could not save on this device. Please try again.'); })
                .finally(() => {
                  writeInFlight.current = false;
                  if (live.current) setSavingFeedback(false);
                });
            }} />
            {!!feedbackError && <Text accessibilityRole="alert" style={[s.sub, { color: C.coral }]}>{feedbackError}</Text>}
            {feedbackSaved && <Text style={s.sub}>Thanks. Your rating stays on this device with this weekly report.</Text>}
          </Card>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <FileText color={C.coral} size={24} />
              <Text style={s.label}>PDF report</Text>
            </View>
            <Text style={s.sub}>
              {n.authKind === 'oracle'
                ? 'Your Monday PDF email carries this report. You can also view and share the full text summary now.'
                : 'A shareable text summary is ready now. Sign in with your Oakawol email to receive the Monday PDF email.'}
            </Text>
            <Button title="View PDF report" onPress={() => { void hapticTabSelect(); openReport(); }} />
          </Card>
        </>
      )}

      <Modal visible={reportOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={closeReport}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end', padding: 14, paddingBottom: Math.max(14, insets.bottom + 10) }}>
          <Card style={{ maxHeight: '90%' }}>
            <View style={s.row}>
              <Text style={s.label}>Weekly report summary</Text>
              <FeedbackPressable accessibilityLabel="Close report" onPress={closeReport}><X color={C.muted} size={22} /></FeedbackPressable>
            </View>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
              <Text style={[s.sub, { color: C.text, lineHeight: 23 }]}>{reportText}</Text>
              <Text style={s.sub}>This build has no in app PDF printer library, so sharing sends this exact text summary. The Monday email remains the PDF route for signed in accounts.</Text>
            </ScrollView>
            {!!shareError && <Text accessibilityRole="alert" style={[s.sub, { color: C.coral }]}>{shareError}</Text>}
            <Button title="Share report summary" disabled={sharing} onPress={() => { void shareReport(reportText); }} />
          </Card>
        </View>
      </Modal>
    </Page>
  );
}
