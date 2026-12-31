import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import FastImage from '../FastImage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { preparePhotoBase64 } from '../../src/services/preparePhoto';
import { oracleDownloadPhotoBytes } from '../../src/lib/oracleAuth';
import { cachedPrivatePhotoUriSync, loadCachedPrivatePhotoUri } from '../../src/lib/privatePhotoCache';
import type { ProgressPhoto, WeightLog } from '../../shared/types';
import Camera from 'lucide-react-native/icons/camera';
import Droplets from 'lucide-react-native/icons/droplets';
import Flame from 'lucide-react-native/icons/flame';
import Footprints from 'lucide-react-native/icons/footprints';
import ImagePlus from 'lucide-react-native/icons/image-plus';
import Sparkles from 'lucide-react-native/icons/sparkles';
import { useNutritionPick } from '../../src/store';
import { buildWeightChart, WEIGHT_CHART } from '../../shared/weightChart';
import { latestBodyPerField, newestProgressPhotos } from '../../shared/progressLatest';
import { calculateWeeklySummary, resolveWaterGoalMl } from '../../shared/nutrition';
import { calendarDayNumber, localDate, parseLocalDate, shiftDate, weekDates } from '../../shared/dates';
import { createStepsRefreshClock, visibleStepsSnapshot } from '../../shared/stepsDetail';
import { getHealthStatus, readHealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { hapticGoalCelebration, hapticStrongSelection } from '../../src/utils/haptics';
import WeeklyWrappedModal from '../WeeklyWrappedModal';
import { ChatCamera, type ChatCameraPhotoResult } from '../ChatCamera';
import PixelGardenCard from '../PixelGardenCard';
import { waterIsFloor, waterTotalMl } from '../HydrationCard';
import { progressWrappedSummary } from '../../shared/progressWrapped';
import { usePullRefresh } from '../usePullRefresh';
import Deferred from '../Deferred';
import { C, s, Page, Card, Button, Field, Progress } from '../ui';
import { EmptyState, EnterMotion, FeedbackBanner, MotionPressable, PopValue, useReducedMotion } from '../Motion';
import { useMotionAppState } from '../motionEnvironment';
import Reanimated, { cancelAnimation, Easing as ReanimatedEasing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import PhaseOneAnimation from '../PhaseOneAnimation';
import { convertLengthDraft, formatLengthCm, formatWaterMl, formatWeightKg, isValidWeightKg, lengthCmFromInput, weightKgFromInput, weightValueKg } from '../../shared/appSettingsLogic';
import { playCelebrationChime } from '../../src/utils/sounds';

// Built once. formatChartDate runs for every chart label per render
// and the locale call it replaces built a fresh Intl formatter each time.
// Weights have calendar dates, not instants. A cached default-time-zone
// formatter otherwise moves labels a day after travel while the tab stays mounted.
const CHART_DATE_FORMAT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const NUMBER_FORMAT = new Intl.NumberFormat();
const WEIGHT_TREND_DAYS = [7, 30, 90] as const;
const AnimatedChartPath = Reanimated.createAnimatedComponent(Path);
const AnimatedChartCircle = Reanimated.createAnimatedComponent(Circle);

function WeightChartMotion({ chart }: { chart: ReturnType<typeof buildWeightChart> }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const focused = useIsFocused();
  const appActive = useMotionAppState() === 'active';
  const priorLine = useRef<string | null>(null);
  const length = useMemo(() => chart.points.reduce((sum, point, index) => {
    const prev = chart.points[index - 1];
    return prev ? sum + Math.hypot(point.x - prev.x, point.y - prev.y) : sum;
  }, 0), [chart.points]);
  useEffect(() => {
    const changed = priorLine.current !== chart.line;
    priorLine.current = chart.line;
    if (reduced || !focused || !appActive) { cancelAnimation(progress); progress.value = 1; return; }
    if (!changed) { progress.value = 1; return; }
    progress.value = 0;
    progress.value = withTiming(1, { duration: 420, easing: ReanimatedEasing.out(ReanimatedEasing.cubic) });
    return () => cancelAnimation(progress);
  }, [appActive, chart.line, focused, progress, reduced]);
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - progress.value) }));
  const areaProps = useAnimatedProps(() => ({ opacity: 0.16 * progress.value }));
  const lastProps = useAnimatedProps(() => ({ r: 3 + progress.value * 3, opacity: progress.value }));
  const last = chart.points.at(-1);
  return <>
    {!!chart.area && <AnimatedChartPath d={chart.area} fill={C.orange} animatedProps={areaProps} />}
    {chart.points.length > 1 && <AnimatedChartPath d={chart.line} stroke={C.orange} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={String(Math.max(1, length))} animatedProps={lineProps} />}
    {chart.points.slice(0, -1).map((point, index) => <Circle key={`${point.date}-${index}`} cx={point.x} cy={point.y} r={4} fill={C.orange} stroke={C.card} strokeWidth={2.5} />)}
    {!!last && <AnimatedChartCircle cx={last.x} cy={last.y} fill={C.orange} stroke={C.card} strokeWidth={2.5} animatedProps={lastProps} />}
  </>;
}

function ProgressPhotoThumb({ photo, userId }: { photo: ProgressPhoto; userId?: string }) {
  // Keyed by account and photo, with a synchronous disk lookup, so a
  // stored progress photo shows in the first frame and a previous
  // account photo can never flash after a switch.
  const key = `${userId ?? ''}|${photo.id}|${photo.photoId ?? ''}`;
  const syncUri = (): string | null => photo.image
    ?? (photo.photoId && userId ? cachedPrivatePhotoUriSync(photo.photoId, userId) : null);
  const [state, setState] = useState<{ key: string; uri: string | null; decodeFailed?: boolean; downloadFailed?: boolean; attempt?: number }>(() => ({ key, uri: syncUri() }));
  const uri = state.key === key ? state.uri : syncUri();
  const attempt = state.key === key ? state.attempt ?? 0 : 0;
  useEffect(() => {
    const cached = photo.image
      ?? (photo.photoId && userId ? cachedPrivatePhotoUriSync(photo.photoId, userId) : null);
    // Same key and uri returns the current state, so a photo already
    // shown from the sync cache does not render again on mount.
    setState(current => (current.key === key && current.uri === cached ? current : { key, uri: cached, attempt }));
    if (cached || !photo.photoId || !userId) return;
    let active = true;
    // Download once into the account folder. Later opens, restarts and
    // offline reads use the stored file. The active flag drops a late
    // reply after an account switch or unmount, and the cache itself
    // refuses every account except the signed in one.
    void loadCachedPrivatePhotoUri(photo.photoId, () => oracleDownloadPhotoBytes(photo.photoId!), userId)
      .then((stored) => { if (active) setState({ key, uri: stored, attempt }); })
      .catch(() => { if (active) setState({ key, uri: null, attempt, downloadFailed: true }); });
    return () => { active = false; };
  }, [attempt, key, photo.image, photo.photoId, userId]);
  const tileShape = { flexGrow: 1, flexBasis: '30%', maxWidth: '32%', aspectRatio: 1 / 1.26, borderRadius: 14 } as const;
  const placeholder = { ...tileShape, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', padding: 8 } as const;
  if (uri) {
    // Native decoders can reject a URI even when the cache/file lookup succeeded.
    // Do not evict user data or retry in a render loop. A tap retries only this image.
    const setDecodeFailed = (failed: boolean) => setState(current =>
      current.key === key && current.uri === uri && Boolean(current.decodeFailed) !== failed
        ? { ...current, decodeFailed: failed } : current);
    if (state.key === key && state.uri === uri && state.decodeFailed) {
      return <MotionPressable accessibilityRole="button" accessibilityLabel={`Retry preview for progress photo ${photo.date}`}
        onPress={() => setDecodeFailed(false)} style={placeholder}>
        <Camera color={C.muted} size={22} />
        <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{photo.date}</Text>
        <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>Retry preview</Text>
      </MotionPressable>;
    }
    return <FastImage uri={uri} accessibilityLabel={`Progress photo ${photo.date}`} onError={() => setDecodeFailed(true)} style={tileShape} />;
  }
  if (state.key === key && state.downloadFailed && userId && photo.photoId) {
    // Explicit retry only: do not spin the network while offline or recover a stale account.
    return <MotionPressable accessibilityRole="button" accessibilityLabel={`Retry loading progress photo ${photo.date}`}
      onPress={() => setState(current => current.key === key && current.downloadFailed
        ? { key, uri: null, attempt: (current.attempt ?? 0) + 1 } : current)} style={placeholder}>
      <Camera color={C.muted} size={22} />
      <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{photo.date}</Text>
      <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>Retry loading</Text>
    </MotionPressable>;
  }
  return (
    <View style={placeholder}>
      <Camera color={C.muted} size={22} />
      <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{photo.date}</Text>
      <Text style={[s.sub, { textAlign: 'center', fontSize: 10 }]}>Private cloud photo</Text>
    </View>
  );
}

export default function ProgressScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutritionPick(['addProgressPhoto', 'addWeight', 'appSettings', 'baseGoals', 'goals', 'healthSyncMessage', 'logs', 'profile', 'streak', 'todayDate', 'uploadMealPhoto', 'user', 'waterLogs', 'weights']);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 430;
  const today = n.todayDate;
  const unitSystem = n.appSettings.unitSystem;
  const waterUnit = n.appSettings.waterUnit;
  const weightUnit = unitSystem === 'imperial' ? 'lb' : 'kg';
  const [range, setRange] = useState(30);
  const weightScope = useMemo(() => ({ owner: n.user?.id }), [n.user?.id]);
  const [openedWeight, setOpenedWeight] = useState<typeof weightScope | null>(null);
  const [openedWrapped, setOpenedWrapped] = useState<typeof weightScope | null>(null);
  const open = openedWeight === weightScope;
  const wrappedOpen = openedWrapped === weightScope;
  // Preserve an unsubmitted number in the unit in which it was typed.
  // A settings sync or tab revisit must not turn 140 lb into 140 kg.
  const [weightDraft, setWeightDraft] = useState({ raw: '', unit: unitSystem });
  const parsedDraft = Number(weightDraft.raw);
  const weight = weightDraft.raw.trim() && weightDraft.unit !== unitSystem && Number.isFinite(parsedDraft)
    ? String(Number(weightValueKg(weightKgFromInput(parsedDraft, weightDraft.unit), unitSystem).toFixed(6)))
    : weightDraft.raw;
  const setWeight = (raw: string) => setWeightDraft({ raw, unit: unitSystem });
  const [error, setError] = useState('');
  const [stepsSnapshot, setStepsSnapshot] = useState<{
    owner: string | undefined; date: string; steps: number | null; note: string;
  } | null>(null);
  // A mounted tab may render before the owner-change cleanup effect runs.
  // Keep the previous account's reading and note off that render.
  const visibleSteps = visibleStepsSnapshot(stepsSnapshot, n.user?.id, localDate());
  const steps = visibleSteps?.steps ?? null;
  const stepsNote = visibleSteps?.note ?? `Checking ${HEALTH_PROVIDER_NAME} for today steps.`;
  const [cameraScope, setCameraScope] = useState<typeof weightScope | null>(null);
  const cameraOpen = cameraScope === weightScope;
  const [photoBusyScope, setPhotoBusyScope] = useState<typeof weightScope | null>(null);
  const photoBusy = photoBusyScope === weightScope;
  const photoBusyRef = useRef<{ scope: typeof weightScope } | null>(null);
  const [savingWeight, setSavingWeight] = useState(false);
  // A distinct account lifetime and sheet visit prevent a late save from
  // closing a newly opened editor, even after switching A → B → A.
  const currentWeightScope = useRef<typeof weightScope | null>(null);
  const savingWeightRef = useRef<{ scope: typeof weightScope } | null>(null);
  const weightVisitRef = useRef(0);
  useLayoutEffect(() => {
    currentWeightScope.current = weightScope;
    return () => { currentWeightScope.current = null; };
  }, [weightScope]);
  const editWeight = (raw: string) => {
    // A write may finish after the user starts typing their next entry.
    // Preserve the newer draft (even if they retyped the very same value).
    weightVisitRef.current += 1;
    setWeight(raw);
  };
  const showWeightEditor = () => {
    if (currentWeightScope.current !== weightScope) return;
    weightVisitRef.current += 1;
    setError(''); setOpenedWeight(weightScope);
  };
  const closeWeightEditor = () => {
    if (currentWeightScope.current !== weightScope) return;
    weightVisitRef.current += 1;
    setOpenedWeight(null); setError('');
  };
  const stepsRequest = useRef(0);
  const userRef = useRef(n.user?.id);
  userRef.current = n.user?.id;
  const [goalCelebration, setGoalCelebration] = useState(0);
  const focused = useIsFocused();
  const appActive = useMotionAppState() === 'active';
  const reducedMotion = useReducedMotion();
  const currentWeightGoal = useRef({ goal: n.profile.goal, targetWeight: n.profile.targetWeight });
  useLayoutEffect(() => {
    currentWeightGoal.current = { goal: n.profile.goal, targetWeight: n.profile.targetWeight };
  }, [n.profile.goal, n.profile.targetWeight]);
  const stepsVisibleRef = useRef(focused && appActive);
  stepsVisibleRef.current = focused && appActive;

  const rangeStart = shiftDate(today, -range + 1);
  const weekDays = useMemo(() => weekDates(today), [today]);
  const weekStart = weekDays[0]!;
  // Only the recent rows can feed our 7/30/90-day chart or weekly story.
  // Track the all-time latest separately for the header; a same-date tie
  // still uses the last saved entry, even if the last weight is years old.
  const { sortedWeights, latestWeight } = useMemo(() => {
    const earliest = shiftDate(today, 1 - WEIGHT_TREND_DAYS[WEIGHT_TREND_DAYS.length - 1]!);
    const recent: WeightLog[] = [];
    let latest: WeightLog | undefined;
    let latestDate = '';
    for (const item of n.weights) {
      const date = item.date;
      if (typeof date !== 'string' || date > today || (date < earliest && date < latestDate)) continue;
      if (!isValidWeightKg(item.weight)) continue;
      try { calendarDayNumber(date); } catch { continue; }
      if (!latest || date >= latestDate) { latest = item; latestDate = date; }
      if (date >= earliest) recent.push(item);
    }
    recent.sort((a, b) => a.date.localeCompare(b.date));
    return { sortedWeights: recent, latestWeight: latest };
  }, [n.weights, today]);
  const data = useMemo(
    () => sortedWeights.filter((item) => item.date >= rangeStart),
    [rangeStart, sortedWeights],
  );
  // Chart weights are converted once here into the shown unit.
  // Read them as shown values later. Never convert them again.
  const chartData = useMemo(() => data.map(item => ({ ...item, weight: weightValueKg(item.weight, unitSystem) })), [data, unitSystem]);
  const chart = useMemo(() => buildWeightChart(chartData, weightValueKg(n.profile.targetWeight, unitSystem)), [chartData, n.profile.targetWeight, unitSystem]);
  const formatChartDate = useCallback((date: string) => CHART_DATE_FORMAT.format(new Date(date + 'T12:00:00Z')), []);
  const firstChartDate = chart.data[0]?.date;
  const lastChartDate = chart.data.at(-1)?.date;
  const candidateMiddleDate = chart.data.length > 2 ? chart.data[Math.floor((chart.data.length - 1) / 2)]!.date : null;
  const middleDate = candidateMiddleDate !== firstChartDate && candidateMiddleDate !== lastChartDate ? candidateMiddleDate : null;
  const sameChartDay = firstChartDate === lastChartDate;
  const current = latestWeight?.weight ?? (isValidWeightKg(n.profile.weight) ? n.profile.weight : n.profile.targetWeight);
  const weekLogs = useMemo(
    () => n.logs.filter((log) => log.date >= weekStart && log.date <= today),
    [n.logs, today, weekStart],
  );
  const week = useMemo(() => calculateWeeklySummary(weekLogs, n.baseGoals, today), [n.baseGoals, today, weekLogs]);
  const todayLogs = useMemo(() => weekLogs.filter((log) => log.date === today), [weekLogs, today]);
  // The weekly aggregation already summed the same day in original row order.
  const todayMacros = week.days[6]!.macros;
  const todayWaterLogs = useMemo(() => n.waterLogs.filter((log) => log.date === today), [n.waterLogs, today]);
  const todayWater = useMemo(
    () => waterTotalMl(todayWaterLogs, todayLogs, today),
    [todayLogs, today, todayWaterLogs],
  );
  const waterGoal = resolveWaterGoalMl(n.profile, n.baseGoals);
  const todayWaterFloor = useMemo(() => waterIsFloor(todayLogs), [todayLogs]);
  const stepsGoal = Number.isFinite(n.profile.dailyStepsGoal) && (n.profile.dailyStepsGoal as number) > 0 ? n.profile.dailyStepsGoal as number : 8000;
  // No story-specific food name, weight or water scans while the story
  // is closed. On open, aggregate once and reuse on unrelated renders.
  const readWrapped = useMemo(() => {
    let summary: ReturnType<typeof progressWrappedSummary> | undefined;
    return () => (summary ??= progressWrappedSummary(weekLogs, n.waterLogs, sortedWeights, weekDays, today, week.loggedDays));
  }, [weekLogs, n.waterLogs, sortedWeights, weekDays, today, week.loggedDays]);
  const wrapped = wrappedOpen ? readWrapped() : null;

  const badges = [
    { label: 'First flame', detail: '1 day streak', unlocked: n.streak.longest >= 1, color: C.orange },
    { label: 'Steady week', detail: '7 day streak', unlocked: n.streak.longest >= 7, color: C.green },
    { label: 'Protein pro', detail: 'Protein goal today', unlocked: n.goals.protein > 0 && todayMacros.protein >= n.goals.protein, color: C.peach },
    { label: 'Hydration hero', detail: 'Water goal today', unlocked: todayWater >= waterGoal, color: C.blue },
  ];
  const goalReached = n.profile.goal === 'lose' ? current <= n.profile.targetWeight : n.profile.goal === 'gain' ? current >= n.profile.targetWeight : Math.abs(current - n.profile.targetWeight) < 0.05;
  const loadSteps = useCallback(async () => {
    if (!stepsVisibleRef.current) return;
    const request = ++stepsRequest.current;
    const owner = n.user?.id;
    const date = localDate();
    const isCurrent = () => request === stepsRequest.current && userRef.current === owner
      && stepsVisibleRef.current && localDate() === date;
    const publish = (steps: number | null, note: string) => {
      if (!isCurrent()) return;
      setStepsSnapshot(previous => !isCurrent() ? previous : previous?.owner === owner && previous?.date === date && previous.steps === steps && previous.note === note
        ? previous : { owner, date, steps, note });
    };
    try {
      // Progress shows steps only: do not inspect the user's unrelated
      // HealthKit write permissions or fetch energy, weight and sleep.
      const status = await getHealthStatus(owner, { stepsOnly: true });
      if (!isCurrent()) return;
      if (!status.enabled) {
        publish(null, `Connect ${HEALTH_PROVIDER_NAME} in Settings to see real steps here. No step count is invented.`);
        return;
      }
      const summary = await readHealthSummary(date, owner, { stepsOnly: true });
      if (!isCurrent() || summary.date !== date) return;
      const note = summary.steps === null ? `${HEALTH_PROVIDER_NAME} shared no step reading for today.` : `From ${HEALTH_PROVIDER_NAME} today.`;
      publish(summary.steps, note);
    } catch {
      publish(null, `${HEALTH_PROVIDER_NAME} steps could not load right now.`);
    }
  }, [n.user?.id]);

  const pullRefresh = usePullRefresh(loadSteps);

  // Reload on focus too: the tab stays mounted, so steps taken while on
  // another tab would otherwise stay stale until a pull refresh.
  useEffect(() => {
    stepsRequest.current += 1;
    setStepsSnapshot(null);
  }, [n.user?.id, today]);
  useEffect(() => {
    setOpenedWeight(null);
    setOpenedWrapped(null);
    setCameraScope(current => current === weightScope ? current : null);
    if (photoBusyRef.current?.scope !== weightScope) photoBusyRef.current = null;
    setPhotoBusyScope(current => current === weightScope ? current : null);
    setWeightDraft(current => current.raw ? { ...current, raw: '' } : current);
    setError('');
    setGoalCelebration(0);
    savingWeightRef.current = null;
    weightVisitRef.current += 1;
    setSavingWeight(false);
  }, [weightScope]);
  useEffect(() => {
    if (!focused || !appActive) return;
    void loadSteps();
    return () => { stepsRequest.current += 1; };
  }, [focused, appActive, loadSteps, n.healthSyncMessage, today]);
  // Focus and foreground gated day clock: no half minute tick while
  // Progress is hidden or the app is backgrounded. Returning checks once.
  useEffect(() => {
    if (!appActive) return undefined;
    if (!focused) return undefined;
    const next = createStepsRefreshClock(localDate());
    const tick = () => {
      const due = next(localDate());
      if (due === 'day') setStepsSnapshot(null);
      if (due) void loadSteps();
    };
    const timer = setInterval(tick, 30000);
    return () => clearInterval(timer);
  }, [appActive, focused, loadSteps]);

  // Stable so the memoised photos card only rerenders when progressPhotos
  // itself changes, not on every Progress render.
  const handleAddPhotoPress = useCallback(() => {
    const scope = currentWeightScope.current;
    if (!scope || photoBusyRef.current?.scope === scope) return;
    setError('');
    setCameraScope(scope);
  }, []);
  const bodyError = useCallback((owner: string | undefined, message: string) => { if (userRef.current === owner) setError(message); }, []);

  const progressPhotoDate = (createdAt?: string): string => {
    if (!createdAt) return today;
    try {
      parseLocalDate(createdAt);
      return createdAt > today ? today : createdAt;
    } catch {
      return today;
    }
  };

  const saveOneProgressPhoto = async (result: ChatCameraPhotoResult, isCurrent: () => boolean) => {
    const uri = result.uri;
    const date = progressPhotoDate(result.createdAt);
    const assertOwner = () => {
      if (!isCurrent()) throw new Error('Account changed. Photo was not added to the new account.');
    };
    assertOwner();
    let base64 = await preparePhotoBase64(uri, undefined, undefined, 1080);
    assertOwner();
    let photoId: string | null = null;
    try {
      photoId = await n.uploadMealPhoto(base64);
    } catch {
      // A compression or upload failure can cross an account switch.
      // Never call the global upload action with another owner's image.
      assertOwner();
      try {
        base64 = await preparePhotoBase64(uri, undefined, undefined, 720);
        assertOwner();
        photoId = await n.uploadMealPhoto(base64);
      } catch {
        assertOwner();
        photoId = null;
      }
    }
    assertOwner();
    await n.addProgressPhoto(photoId ? { date, photoId } : { date, image: `data:image/jpeg;base64,${base64}` });
    assertOwner();
  };

  const saveProgressPhotos = async (results: ChatCameraPhotoResult[]) => {
    if (currentWeightScope.current !== weightScope || photoBusyRef.current?.scope === weightScope || !results.length) return;
    const request = { scope: weightScope };
    photoBusyRef.current = request;
    const isCurrent = () => currentWeightScope.current === weightScope && photoBusyRef.current === request;
    setPhotoBusyScope(weightScope);
    setError('');
    let saved = 0;
    let firstError: Error | null = null;
    try {
      for (const result of results) {
        try {
          await saveOneProgressPhoto(result, isCurrent);
          saved += 1;
        } catch (captureError) {
          firstError ??= captureError instanceof Error ? captureError : new Error('Photo could not save.');
          if (!isCurrent()) break;
        }
      }
      if (isCurrent()) {
        if (saved > 0) void hapticGoalCelebration();
        if (firstError) {
          setError(saved > 0
            ? `${saved} of ${results.length} progress photos saved. ${firstError.message}`
            : firstError.message);
        }
        setCameraScope(current => current === weightScope ? null : current);
      }
    } finally {
      if (photoBusyRef.current === request) {
        photoBusyRef.current = null;
        setPhotoBusyScope(current => current === weightScope ? null : current);
      }
    }
  };

  return (
    <Page backdrop={false} keyboardShouldPersistTaps="handled" refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 145, gap: 4 }}>
          <Text accessibilityRole="header" style={[s.title, { color: C.text, fontSize: width < 350 ? 32 : 36, lineHeight: width < 350 ? 39 : 44, letterSpacing: -1.4 }]}>Progress</Text>
          <Text style={[s.sub, { fontSize: 14, lineHeight: 20 }]}>Small steps. Real progress.</Text>
        </View>
        <Button title="＋ Log weight" onPress={showWeightEditor} />
      </View>
      <Card style={{ gap: 12 }}>
        <Text accessibilityRole="header" style={s.label}>Overview</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {[
            ['Current weight', weightValueKg(current, unitSystem).toFixed(1), weightUnit],
            ['Your goal', weightValueKg(n.profile.targetWeight, unitSystem).toFixed(1), weightUnit],
            ['Days nourished', String(week.loggedDays), 'this week'],
          ].map(([label, value, unit], index) => (
            <View key={label} style={{ flexGrow: 1, flexBasis: compact ? (index === 0 ? '100%' : '47%') : '30%', minWidth: 0, gap: 4, paddingVertical: 8, paddingHorizontal: 2, borderTopWidth: compact && index > 0 ? StyleSheet.hairlineWidth : 0, borderLeftWidth: !compact && index > 0 ? StyleSheet.hairlineWidth : 0, borderColor: C.line }}>
              <Text numberOfLines={2} style={[s.sub, { fontSize: 12, lineHeight: 16, fontWeight: '600' }]}>{label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: index === 0 ? 36 : 24, lineHeight: index === 0 ? 43 : 31, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.6, includeFontPadding: true }}>{value} <Text style={[s.sub, { fontSize: 12 }]}>{unit}</Text></Text>
            </View>
          ))}
        </View>
      </Card>

      <Deferred cacheKey="progress-chart" minHeight={540}>
      <Card style={{ borderColor: C.line, padding: compact ? 17 : 24, gap: compact ? 14 : 16 }}>
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: 12 }}>
          <View style={{ gap: 5, flex: compact ? undefined : 1, minWidth: 0 }}>
            <Text style={s.label}>Weight trend</Text>
            <Text style={s.sub}>{latestWeight ? `${formatWeightKg(current, unitSystem)} on ${formatChartDate(latestWeight.date)}` : `${formatWeightKg(current, unitSystem)} from your profile`} · target {formatWeightKg(n.profile.targetWeight, unitSystem)}</Text>
          </View>
          <View style={{ flexDirection: 'row', padding: 3, gap: 3, borderRadius: 13, alignSelf: compact ? 'stretch' : 'auto', backgroundColor: C.cardInner }}>
            {WEIGHT_TREND_DAYS.map((days) => (
              <MotionPressable key={days} accessibilityRole="button" accessibilityLabel={`${days} day weight trend`} accessibilityState={{ selected: range === days }} onPress={() => { if (range !== days) { void hapticStrongSelection(); setRange(days); } }} style={{ flex: compact ? 1 : undefined, minWidth: 54, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 10, backgroundColor: range === days ? C.card : 'transparent', borderWidth: StyleSheet.hairlineWidth, borderColor: range === days ? C.line : 'transparent' }}>
                <Text style={[s.pillText, { fontVariant: ['tabular-nums'], color: range === days ? C.text : C.muted, fontWeight: range === days ? '700' : '500' }]}>{days}D</Text>
              </MotionPressable>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[
            ['Latest in range', chart.data.length ? `${chart.data.at(-1)!.weight.toFixed(1)} ${weightUnit}` : 'Unknown', C.orange],
            ['Change in range', chart.change === null ? (chart.data.length ? 'One entry in range' : 'Unknown') : `${chart.change > 0 ? '+' : ''}${chart.change.toFixed(1)} ${weightUnit}`, C.blue],
            ['To target', goalReached ? `0 ${weightUnit}` : chart.remaining === null ? `${formatWeightKg(Math.abs(current - n.profile.targetWeight), unitSystem)}` : `${chart.remaining.toFixed(1)} ${weightUnit}`, C.green],
          ].map(([label, value, color]) => (
            <View key={label} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 92, gap: 4, paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /><Text style={[s.sub, { fontSize: 11, lineHeight: 14, fontWeight: '600' }]}>{label}</Text></View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: C.text, fontSize: 17, lineHeight: 21, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{value}</Text>
            </View>
          ))}
        </View>

        {chart.points.length ? (
          <View accessible accessibilityLabel={`Weight chart for the last ${range} days. Change is from the first entry in this range to the latest entry in this range. Latest in range ${chart.data.length ? `${chart.data.at(-1)!.weight.toFixed(1)} ${weightUnit}` : 'unknown'}. Target ${formatWeightKg(n.profile.targetWeight, unitSystem)}.`}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 16, height: 3, backgroundColor: C.orange, borderRadius: 2 }} />
                <Text style={{ color: C.text, fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] }}>Latest {chart.data.at(-1)!.weight.toFixed(1)} {weightUnit}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ flexDirection: 'row', gap: 3 }}><View style={{ width: 8, height: 2, backgroundColor: C.green }} /><View style={{ width: 8, height: 2, backgroundColor: C.green }} /></View>
                <Text style={{ color: C.green, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] }}>Target {formatWeightKg(n.profile.targetWeight, unitSystem)}</Text>
              </View>
            </View>
            <Svg viewBox={`0 0 ${WEIGHT_CHART.width} ${WEIGHT_CHART.height}`} width="100%" height={Math.round(Math.max(240, Math.min(width, 1180) - (width < 350 ? 28 : width < 400 ? 32 : width < 700 ? 36 : 68) - (compact ? 34 : 48)) * WEIGHT_CHART.height / WEIGHT_CHART.width)}>
              {chart.ticks.map((tick) => (
                <React.Fragment key={tick.value}>
                  <Line x1={WEIGHT_CHART.left} x2={WEIGHT_CHART.right} y1={tick.y} y2={tick.y} stroke={C.line} strokeWidth={1} strokeDasharray="3 5" />
                  <SvgText x={WEIGHT_CHART.left - 7} y={tick.y + 4} fill={C.muted} fontSize={11} fontWeight="700" textAnchor="end">{tick.value.toFixed(1)}</SvgText>
                </React.Fragment>
              ))}
              <SvgText x={WEIGHT_CHART.left - 7} y={13} fill={C.muted} fontSize={10} fontWeight="800" textAnchor="end">{weightUnit}</SvgText>
              <Line x1={WEIGHT_CHART.left} x2={WEIGHT_CHART.right} y1={chart.targetY} y2={chart.targetY} stroke={C.green} strokeWidth={2} strokeDasharray="7 6" />
              <WeightChartMotion chart={chart} />

            </Svg>
            <View style={{ flexDirection: 'row', justifyContent: sameChartDay ? 'center' : 'space-between', paddingLeft: 38, marginTop: -12, gap: 6 }}>
              {!sameChartDay && <Text style={[s.sub, { fontSize: 11, fontWeight: '600' }]}>{formatChartDate(firstChartDate!)}</Text>}
              {!!middleDate && <Text style={[s.sub, { fontSize: 11, fontWeight: '600' }]}>{formatChartDate(middleDate)}</Text>}
              <Text style={[s.sub, { fontSize: 11, fontWeight: '600' }]}>{lastChartDate === today ? 'Today' : formatChartDate(lastChartDate!)}</Text>
            </View>
            {chart.data.length === 1 && <Text style={[s.sub, { textAlign: 'center', fontSize: 12 }]}>One entry in this range. Add another weight to see your trend line.</Text>}
          </View>
        ) : (
          <EmptyState title="No weight entries in this range" message="Add a weight to start seeing your trend here." />
        )}
        <Button title="Add weight" secondary onPress={showWeightEditor} />
      </Card>
      </Deferred>

      <Deferred cacheKey="progress-below-fold" minHeight={1500}>
      <Card style={{ gap: 14 }}>
        <Text accessibilityRole="header" style={s.label}>Activity</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Footprints color={C.red} size={20} /><Text style={s.label}>Steps</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.6, includeFontPadding: true }}>{steps === null ? 'Unknown' : NUMBER_FORMAT.format(steps)}</Text>
          <Text style={s.sub}>Goal {NUMBER_FORMAT.format(stepsGoal)} steps. {stepsNote}</Text>
          {steps !== null && <Progress value={stepsGoal > 0 ? steps / stepsGoal : steps > 0 ? 1 : 0} color={C.red} />}
        </View>
        <View style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Droplets color={C.blue} size={20} /><Text style={s.label}>Water today</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.6, includeFontPadding: true }}>{todayWaterFloor ? '≥' : ''}{formatWaterMl(todayWater, waterUnit, 'compact')}</Text>
          <Text style={s.sub}>of {formatWaterMl(waterGoal, waterUnit, 'compact')} goal from logged water and known food water.{todayWaterFloor ? ' Some food water is unknown.' : ''}</Text>
          <Progress value={todayWater / waterGoal} color={C.blue} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: compact ? '100%' : '30%', minWidth: 0, gap: 8, borderTopWidth: compact ? StyleSheet.hairlineWidth : 0, borderColor: C.line, paddingTop: compact ? 10 : 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><PhaseOneAnimation kind="streakFlame" size={28} active={focused} fallback={<Flame color={C.orange} size={20} />} /><Text style={s.label}>Streak</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.6, includeFontPadding: true }}>{n.streak.current} days</Text>
          <Text style={s.sub}>Longest {n.streak.longest} days · {n.streak.freezes} freezes ready.</Text>
        </View>
        </View>
      </Card>

      <Card>
        <View style={s.row}><Text style={s.label}>Badges</Text><Text style={s.sub}>{badges.filter(badge => badge.unlocked).length} of {badges.length} unlocked</Text></View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {badges.map((badge, index) => (
            <EnterMotion key={badge.label} delay={index * 55} style={{ flexGrow: 1, flexBasis: compact ? '47%' : '22%', minWidth: 0 }}>
              <View style={{ alignItems: 'center', gap: 5, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line, flex: 1 }}>
                <PopValue trigger={badge.unlocked ? 1 : 0}>{badge.unlocked ? <PhaseOneAnimation kind="goalCelebration" size={44} active={focused && appActive} loop={false} fallback={<Sparkles color={badge.color} size={28} />} /> : <Sparkles color={C.muted} size={28} />}</PopValue>
                <Text style={{ color: C.text, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' }}>{badge.label}</Text>
                <Text style={[s.sub, { fontSize: 11, lineHeight: 15, textAlign: 'center' }]}>{badge.unlocked ? 'Unlocked' : badge.detail}</Text>
              </View>
            </EnterMotion>
          ))}
        </View>
        {goalReached && <View style={{ alignItems: 'center', gap: 4 }}><PhaseOneAnimation key={goalCelebration} kind="goalCelebration" size={96} active={focused && appActive} loop={false} /><Text style={{ color: C.green, fontSize: 16, lineHeight: 22, fontWeight: '900' }}>Weight goal reached</Text></View>}
      </Card>

      <BodyMeasurementsCard key={n.user?.id ?? 'guest'} userId={n.user?.id} unitSystem={unitSystem} today={today} profileBodyFatPct={n.profile.bodyFatPct} onError={bodyError} />

      {!!error && <FeedbackBanner kind="error" message={error} />}
      <ProgressPhotosCard userId={n.user?.id} onAddPhoto={handleAddPhotoPress} busy={photoBusy} />

      <Card>
        <Text style={s.label}>This week, in balance</Text>
        <Text style={s.sub}>{week.loggedDays ? `Based on ${week.loggedDays} logged days. Missing days are not counted.` : 'No logged days this week. Adherence is unknown.'}</Text>
        {([['Protein', week.proteinAdherence, C.peach], ['Carbs', week.carbsAdherence, C.blue], ['Fat', week.fatAdherence, C.yellow]] as const).map(([label, value, color]) => (
          <View key={label} style={{ gap: 10 }}>
            <View style={[s.row, { flexWrap: 'wrap' }]}><Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, fontWeight: '800' }]}>{label}</Text><Text style={{ color, fontSize: 13 }}>{value === null ? 'Unknown adherence' : `${value}% adherence`}</Text></View>
            {value !== null && <Progress value={value / 100} color={color} />}
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkles color={C.muted} size={19} />
          <Text style={s.sub}>Weekly Wrapped is ready from your real last seven days.</Text>
        </View>
        <Button title="View Weekly Wrapped" secondary onPress={() => { if (currentWeightScope.current !== weightScope) return; void hapticStrongSelection(); setOpenedWrapped(weightScope); }} />
      </Card>

      <PixelGardenCard calories={todayMacros.calories} calorieGoal={n.goals.calories} protein={todayMacros.protein} proteinGoal={n.goals.protein} waterMl={todayWater} waterGoalMl={waterGoal} waterIsFloor={todayWaterFloor} waterUnit={waterUnit} mealsLogged={todayLogs.length} />
      </Deferred>
      <WeeklyWrappedModal
        visible={wrappedOpen}
        onClose={() => setOpenedWrapped(current => current === weightScope ? null : current)}
        streakDays={n.streak.current}
        avgProteinG={wrapped?.avgProteinG ?? null}
        mealsLogged={weekLogs.length}
        weightDeltaKg={wrapped?.weightDeltaKg ?? null}
        loggedDays={week.loggedDays}
        avgCalories={week.loggedDays ? week.average.calories : null}
        topFood={wrapped?.topFood}
        waterLitres={wrapped?.waterLitres}
        waterIsFloor={wrapped?.waterIsFloor}
      />

      <Modal visible={open} transparent statusBarTranslucent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={closeWeightEditor}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.56)', justifyContent: 'center', paddingHorizontal: compact ? 14 : 24, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }}>
          <Card style={{ width: '100%', maxWidth: 440, alignSelf: 'center' }}>
            <Text style={s.label}>A moment to check in</Text>
            <Field label={unitSystem === 'imperial' ? 'Weight (lb)' : 'Weight (kg)'} value={weight} onChange={editWeight} keyboard />
            {!!error && <FeedbackBanner kind="error" message={error} />}
            <Button title={savingWeight ? 'Saving weight' : 'Save weight'} disabled={savingWeight} onPress={() => {
              if (currentWeightScope.current !== weightScope || savingWeightRef.current?.scope === weightScope) return;
              const value = weightKgFromInput(Number(weightDraft.raw), weightDraft.unit);
              if (!Number.isFinite(value) || value < 30 || value > 400) { setError(unitSystem === 'imperial' ? 'Enter a weight between 67 and 881 lb.' : 'Enter a weight between 30 and 400 kg.'); return; }
              const request = { scope: weightScope };
              const visit = weightVisitRef.current;
              savingWeightRef.current = request;
              setSavingWeight(true);
              const isOwner = () => currentWeightScope.current === weightScope && savingWeightRef.current === request;
              const isVisit = () => isOwner() && weightVisitRef.current === visit;
              void n.addWeight(value).then(() => {
                if (!isVisit()) return;
                const { goal, targetWeight } = currentWeightGoal.current;
                const reached = goal === 'lose' ? value <= targetWeight : goal === 'gain' ? value >= targetWeight : Math.abs(value - targetWeight) < 0.05;
                if (reached && stepsVisibleRef.current) { setGoalCelebration(count => count + 1); void hapticGoalCelebration(); void playCelebrationChime(); }
                closeWeightEditor(); setWeight('');
              }).catch((saveError) => { if (isVisit()) setError(saveError instanceof Error ? saveError.message : String(saveError)); })
                .finally(() => {
                  if (!isOwner()) return;
                  savingWeightRef.current = null;
                  setSavingWeight(false);
                });
            }} />
            <Button title="Cancel" secondary onPress={closeWeightEditor} />
          </Card>
        </KeyboardAvoidingView>
      </Modal>

      {cameraOpen && <ChatCamera
        visible={cameraOpen}
        roomName="Progress photo"
        onClose={() => setCameraScope(current => current === weightScope ? null : current)}
        onPhoto={(result) => void saveProgressPhotos([result])}
        onPhotos={(results) => void saveProgressPhotos(results)}
        onVideo={() => setCameraScope(current => current === weightScope ? null : current)}
        colors={{ accent: C.coral, onAccent: C.onAccent, surface: C.card, text: C.text }}
      />}
    </Page>
  );
}

// Granular cards: each picks only the slice it renders, so saving a body
// measurement or a progress photo no longer rerenders the whole Progress
// screen (chart, badges, garden) while this tab stays mounted.
const emptyBodyDraft = { bodyFat: '', waist: '', chest: '', arm: '', thigh: '' };
const bodyDraftFields = Object.keys(emptyBodyDraft) as (keyof typeof emptyBodyDraft)[];

const BodyMeasurementsCard = React.memo(function BodyMeasurementsCard({ userId, unitSystem, today, profileBodyFatPct, onError }: {
  userId?: string; unitSystem: 'metric' | 'imperial'; today: string; profileBodyFatPct?: number; onError: (owner: string | undefined, message: string) => void;
}) {
  useAppTheme();
  const d = useNutritionPick(['addBodyLog', 'bodyLogs']);
  const [draft, setDraft] = useState(emptyBodyDraft);
  const versions = useRef({ bodyFat: 0, waist: 0, chest: 0, arm: 0, thigh: 0 });
  const updateField = (key: keyof typeof draft, value: string) => {
    versions.current[key]++;
    setDraft(current => ({ ...current, [key]: value }));
  };
  const { bodyFat, waist, chest, arm, thigh } = draft;
  const [savingBody, setSavingBody] = useState(false);
  const savingBodyRef = useRef<object | null>(null);
  // A remounted visit, even for the same account, must own its own feedback.
  useLayoutEffect(() => () => { savingBodyRef.current = null; }, []);
  const draftUnitRef = useRef(unitSystem);
  useLayoutEffect(() => {
    const fromUnit = draftUnitRef.current;
    if (fromUnit === unitSystem) return;
    draftUnitRef.current = unitSystem;
    setDraft(current => ({
      ...current,
      waist: convertLengthDraft(current.waist, fromUnit, unitSystem),
      chest: convertLengthDraft(current.chest, fromUnit, unitSystem),
      arm: convertLengthDraft(current.arm, fromUnit, unitSystem),
      thigh: convertLengthDraft(current.thigh, fromUnit, unitSystem),
    }));
  }, [unitSystem]);
  // Latest value for each field on its own. A newer waist only
  // log must not hide an older body fat value.
  const latestBody = useMemo(
    () => latestBodyPerField(d.bodyLogs, today),
    [d.bodyLogs, today],
  );
  const validMeasure = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value > 0;
  return (
  <Card>
    <Text accessibilityRole="header" style={s.label}>Body</Text>
    <Text style={s.sub}>
      {latestBody
        ? `Latest values${validMeasure(latestBody.bodyFatPct) ? ` · body fat ${latestBody.bodyFatPct}% on ${latestBody.dates.bodyFatPct}` : ''}${validMeasure(latestBody.waistCm) ? ` · waist ${formatLengthCm(latestBody.waistCm, unitSystem)} on ${latestBody.dates.waistCm}` : ''}${validMeasure(latestBody.chestCm) ? ` · chest ${formatLengthCm(latestBody.chestCm, unitSystem)} on ${latestBody.dates.chestCm}` : ''}${validMeasure(latestBody.armCm) ? ` · arm ${formatLengthCm(latestBody.armCm, unitSystem)} on ${latestBody.dates.armCm}` : ''}${validMeasure(latestBody.thighCm) ? ` · thigh ${formatLengthCm(latestBody.thighCm, unitSystem)} on ${latestBody.dates.thighCm}` : ''}`
        : validMeasure(profileBodyFatPct)
          ? `Profile body fat ${profileBodyFatPct}%. Add measurements to track change over time.`
          : 'No body measurements yet. Add body fat or tape measurements below.'}
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      <Field label="Body fat percent" value={bodyFat} onChange={value => updateField('bodyFat', value)} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Waist in' : 'Waist cm'} value={waist} onChange={value => updateField('waist', value)} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Chest in' : 'Chest cm'} value={chest} onChange={value => updateField('chest', value)} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Arm in' : 'Arm cm'} value={arm} onChange={value => updateField('arm', value)} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Thigh in' : 'Thigh cm'} value={thigh} onChange={value => updateField('thigh', value)} keyboard />
    </View>
    <Button title={savingBody ? 'Saving measurements' : 'Save body measurements'} secondary disabled={savingBody} onPress={() => {
      if (savingBodyRef.current) return;
      const num = (value: string) => value.trim() ? Number(value) : undefined;
      const measure = (value: string) => { const parsed = num(value); return parsed === undefined ? undefined : lengthCmFromInput(parsed, unitSystem); };
      const entry = { date: today, bodyFatPct: num(bodyFat), waistCm: measure(waist), chestCm: measure(chest), armCm: measure(arm), thighCm: measure(thigh) };
      if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].every((value) => value === undefined)) { onError(userId, 'Add at least one body measurement.'); return; }
      if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].some(value => value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 300))) { onError(userId, 'Enter measurements as valid numbers.'); return; }
      if (entry.bodyFatPct !== undefined && (entry.bodyFatPct < 5 || entry.bodyFatPct > 60)) { onError(userId, 'Body fat should be between 5 and 60 percent.'); return; }
      const submitted = { ...versions.current };
      savingBodyRef.current = submitted;
      setSavingBody(true);
      void d.addBodyLog(entry).then(() => {
        if (savingBodyRef.current !== submitted) return;
        // Clear only the submitted values. Keep edits made during the write,
        // including a new draft deliberately retyped with the same value.
        const settled = { ...versions.current };
        setDraft(current => {
          const next = { ...current };
          for (const key of bodyDraftFields) if (settled[key] === submitted[key]) next[key] = '';
          return next;
        });
        onError(userId, '');
      }).catch((saveError) => {
        if (savingBodyRef.current === submitted) onError(userId, saveError instanceof Error ? saveError.message : 'Could not save body log.');
      }).finally(() => {
        if (savingBodyRef.current !== submitted) return;
        savingBodyRef.current = null;
        setSavingBody(false);
      });
    }} />
  </Card>
  );
});

const ProgressPhotosCard = React.memo(function ProgressPhotosCard({ userId, onAddPhoto, busy }: {
  userId?: string; onAddPhoto: () => void; busy: boolean;
}) {
  useAppTheme();
  const d = useNutritionPick(['progressPhotos']);
  // Newest first, and on the same day the photo saved later
  // shows first because photos carry a date but no time.
  const recentPhotos = useMemo(
    () => newestProgressPhotos(d.progressPhotos, 6),
    [d.progressPhotos],
  );
  const latestPhoto = recentPhotos[0];
  return (
  <Card>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" style={s.label}>Photos</Text>
        <Text style={s.sub}>{d.progressPhotos.length} progress photos{latestPhoto ? ` · latest ${latestPhoto.date}` : ' · add your first photo to see change clearly'}.</Text>
      </View>
      <ImagePlus color={C.muted} size={24} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {recentPhotos.map((photo) => (
        <ProgressPhotoThumb key={photo.id} photo={photo} userId={userId} />
      ))}
    </View>
    <Text style={s.sub}>Signed in photos save privately to your Oakawol account. Guest photos stay on this device. Use the camera or choose from your gallery.</Text>
    <Button title={busy ? "Saving progress photos" : "Add progress photo"} disabled={busy} onPress={onAddPhoto} />
  </Card>
  );
});
