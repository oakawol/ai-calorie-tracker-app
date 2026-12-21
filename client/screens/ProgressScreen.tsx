import { useStableAnimatedValue } from '../useStableAnimatedValue';
import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import FastImage from '../FastImage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { preparePhotoBase64 } from '../../src/services/preparePhoto';
import { oracleDownloadPhotoBytes } from '../../src/lib/oracleAuth';
import { cachedPrivatePhotoUriSync, loadCachedPrivatePhotoUri } from '../../src/lib/privatePhotoCache';
import type { ProgressPhoto } from '../../shared/types';
import Camera from 'lucide-react-native/icons/camera';
import Droplets from 'lucide-react-native/icons/droplets';
import Flame from 'lucide-react-native/icons/flame';
import Footprints from 'lucide-react-native/icons/footprints';
import ImagePlus from 'lucide-react-native/icons/image-plus';
import Sparkles from 'lucide-react-native/icons/sparkles';
import { useNutritionPick } from '../../src/store';
import { buildWeightChart, WEIGHT_CHART } from '../../shared/weightChart';
import { latestBodyPerField, newestProgressPhotos } from '../../shared/progressLatest';
import { calculateWeeklySummary, resolveWaterGoalMl, sumMacros } from '../../shared/nutrition';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import { getHealthStatus, readHealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { hapticGoalCelebration, hapticStrongSelection } from '../../src/utils/haptics';
import WeeklyWrappedModal from '../WeeklyWrappedModal';
import { ChatCamera, type ChatCameraPhotoResult } from '../ChatCamera';
import PixelGardenCard from '../PixelGardenCard';
import { hasKnownWater, waterIsFloor, waterTotalMl, weeklyWaterIsFloor } from '../HydrationCard';
import Deferred from '../Deferred';
import AmbientGlowBackdrop from '../AmbientGlowBackdrop';
import { C, s, Page, Card, Heading, Button, Field, Progress } from '../ui';
import { EmptyState, EnterMotion, FeedbackBanner, MotionPressable, PopValue, useReducedMotion } from '../Motion';
import { useMotionAppState } from '../motionEnvironment';
import Reanimated, { cancelAnimation, Easing as ReanimatedEasing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';

// Built once. formatChartDate runs for every chart label per render
// and the locale call it replaces built a fresh Intl formatter each time.
const CHART_DATE_FORMAT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const NUMBER_FORMAT = new Intl.NumberFormat();
const AnimatedChartPath = Reanimated.createAnimatedComponent(Path);
const AnimatedChartCircle = Reanimated.createAnimatedComponent(Circle);

function ProgressBreathingAura({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const appActive = useMotionAppState() === 'active';
  const pulse = useStableAnimatedValue(0);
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
            borderRadius: 24,
            borderWidth: 1.5,
            borderColor: '#FF7A45',
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.62] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.008] }) }],
          },
        ]}
      />
      {children}
    </View>
  );
}

function StaggeredProgressBlock({ index, style, children }: { index: number; style?: object; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const appActive = useMotionAppState() === 'active';
  const anim = useStableAnimatedValue(reduced || index >= 10 ? 1 : 0);
  useEffect(() => {
    if (reduced || !focused || !appActive || index >= 10) { anim.setValue(1); return; }
    const animation = Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      delay: Math.min(index, 9) * 38,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [anim, appActive, focused, index, reduced]);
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
    progress.value = withTiming(1, { duration: 950, easing: ReanimatedEasing.out(ReanimatedEasing.cubic) });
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
import PhaseOneAnimation from '../PhaseOneAnimation';
import { convertLengthDraft, formatLengthCm, formatWaterMl, formatWeightKg, isValidWeightKg, lengthCmFromInput, weightKgFromInput, weightValueKg } from '../../shared/appSettingsLogic';
import { playCelebrationChime } from '../../src/utils/sounds';

function ProgressPhotoThumb({ photo, userId }: { photo: ProgressPhoto; userId?: string }) {
  // Keyed by account and photo, with a synchronous disk lookup, so a
  // stored progress photo shows in the first frame and a previous
  // account photo can never flash after a switch.
  const key = `${userId ?? ''}|${photo.id}|${photo.photoId ?? ''}`;
  const syncUri = (): string | null => photo.image
    ?? (photo.photoId && userId ? cachedPrivatePhotoUriSync(photo.photoId, userId) : null);
  const [state, setState] = useState<{ key: string; uri: string | null }>(() => ({ key, uri: syncUri() }));
  const uri = state.key === key ? state.uri : syncUri();
  useEffect(() => {
    const cached = photo.image
      ?? (photo.photoId && userId ? cachedPrivatePhotoUriSync(photo.photoId, userId) : null);
    // Same key and uri returns the current state, so a photo already
    // shown from the sync cache does not render again on mount.
    setState(current => (current.key === key && current.uri === cached ? current : { key, uri: cached }));
    if (cached || !photo.photoId || !userId) return;
    let active = true;
    // Download once into the account folder. Later opens, restarts and
    // offline reads use the stored file. The active flag drops a late
    // reply after an account switch or unmount, and the cache itself
    // refuses every account except the signed in one.
    void loadCachedPrivatePhotoUri(photo.photoId, () => oracleDownloadPhotoBytes(photo.photoId!), userId)
      .then((stored) => { if (active) setState({ key, uri: stored }); })
      .catch(() => { if (active) setState({ key, uri: null }); });
    return () => { active = false; };
  }, [key, photo.image, photo.photoId, userId]);
  if (uri) {
    return <FastImage uri={uri} accessibilityLabel={`Progress photo ${photo.date}`} style={{ flexGrow: 1, flexBasis: '30%', maxWidth: '32%', aspectRatio: 1 / 1.26, borderRadius: 14 }} />;
  }
  return (
    <View style={{ flexGrow: 1, flexBasis: '30%', maxWidth: '32%', aspectRatio: 1 / 1.26, borderRadius: 14, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
      <Camera color={C.muted} size={22} />
      <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{photo.date}</Text>
      <Text style={[s.sub, { textAlign: 'center', fontSize: 10 }]}>Private cloud photo</Text>
    </View>
  );
}

export default function ProgressScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutritionPick(['addProgressPhoto', 'addWeight', 'appSettings', 'baseGoals', 'goals', 'healthSyncMessage', 'logs', 'profile', 'refreshData', 'streak', 'todayDate', 'uploadMealPhoto', 'user', 'waterLogs', 'weights']);
  const { width, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 430;
  const today = n.todayDate;
  const unitSystem = n.appSettings.unitSystem;
  const waterUnit = n.appSettings.waterUnit;
  const weightUnit = unitSystem === 'imperial' ? 'lb' : 'kg';
  const [range, setRange] = useState(30);
  const [open, setOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [weight, setWeight] = useState('');
  const [error, setError] = useState('');
  const [steps, setSteps] = useState<number | null>(null);
  const [stepsNote, setStepsNote] = useState(`Checking ${HEALTH_PROVIDER_NAME} for today steps.`);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoBusyRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);
  const savingWeightOwnerRef = useRef<string | null>(null);
  const stepsRequest = useRef(0);
  const userRef = useRef(n.user?.id);
  userRef.current = n.user?.id;
  const [goalCelebration, setGoalCelebration] = useState(0);
  const focused = useIsFocused();

  const rangeStart = shiftDate(today, -range + 1);
  const sortedWeights = useMemo(
    () => n.weights.filter((item) => item.date <= today && isValidWeightKg(item.weight)).sort((a, b) => a.date.localeCompare(b.date)),
    [n.weights, today],
  );
  const data = useMemo(
    () => sortedWeights.filter((item) => item.date >= rangeStart),
    [rangeStart, sortedWeights],
  );
  // Chart weights are converted once here into the shown unit.
  // Read them as shown values later. Never convert them again.
  const chartData = useMemo(() => data.map(item => ({ ...item, weight: weightValueKg(item.weight, unitSystem) })), [data, unitSystem]);
  const chart = useMemo(() => buildWeightChart(chartData, weightValueKg(n.profile.targetWeight, unitSystem)), [chartData, n.profile.targetWeight, unitSystem]);
  const formatChartDate = useCallback((date: string) => CHART_DATE_FORMAT.format(new Date(date + 'T12:00:00')), []);
  const middleDate = chart.data.length > 2 ? chart.data[Math.floor((chart.data.length - 1) / 2)]!.date : null;
  const latestWeight = sortedWeights.at(-1);
  const current = latestWeight?.weight ?? (isValidWeightKg(n.profile.weight) ? n.profile.weight : n.profile.targetWeight);
  const weekLogs = useMemo(
    () => n.logs.filter((log) => log.date >= shiftDate(today, -6) && log.date <= today),
    [n.logs, today],
  );
  const week = useMemo(() => calculateWeeklySummary(weekLogs, n.baseGoals, today), [n.baseGoals, today, weekLogs]);
  const todayLogs = useMemo(() => weekLogs.filter((log) => log.date === today), [weekLogs, today]);
  const todayMacros = useMemo(() => sumMacros(todayLogs), [todayLogs]);
  const avgProteinG = useMemo(
    () => week.loggedDays ? weekLogs.reduce((acc, log) => acc + log.macros.protein, 0) / week.loggedDays : null,
    [week.loggedDays, weekLogs],
  );
  const weightDeltaKg = useMemo(() => {
    const weekWeights = sortedWeights.filter((item) => item.date >= shiftDate(today, -6));
    const distinctDays = new Set(weekWeights.map(item => item.date));
    return distinctDays.size > 1 ? weekWeights.at(-1)!.weight - weekWeights[0]!.weight : null;
  }, [sortedWeights, today]);
  const todayWaterLogs = useMemo(() => n.waterLogs.filter((log) => log.date === today), [n.waterLogs, today]);
  const todayWater = useMemo(
    () => waterTotalMl(todayWaterLogs, todayLogs, today),
    [todayLogs, today, todayWaterLogs],
  );
  const waterGoal = resolveWaterGoalMl(n.profile, n.baseGoals);
  const todayWaterFloor = waterIsFloor(todayLogs);
  const stepsGoal = Number.isFinite(n.profile.dailyStepsGoal) && (n.profile.dailyStepsGoal as number) > 0 ? n.profile.dailyStepsGoal as number : 8000;
  const topFood = useMemo(
    () => Object.entries(weekLogs.reduce<Record<string, number>>((acc, log) => { acc[log.name] = (acc[log.name] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1])[0]?.[0],
    [weekLogs],
  );
  const weekWaterLitres = useMemo(() => {
    const dates = Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6));
    if (!hasKnownWater(n.waterLogs, weekLogs, dates)) return null;
    const logsByDate = new Map<string, typeof weekLogs>();
    for (const log of weekLogs) {
      const dayLogs = logsByDate.get(log.date);
      if (dayLogs) dayLogs.push(log);
      else logsByDate.set(log.date, [log]);
    }
    const weekWaterLogs = n.waterLogs.filter(log => log.date >= dates[0]! && log.date <= today);
    return dates.reduce((sum, date) => sum + waterTotalMl(weekWaterLogs, logsByDate.get(date) ?? [], date), 0) / 1000;
  }, [n.waterLogs, today, weekLogs]);

  const badges = [
    { label: 'First flame', detail: '1 day streak', unlocked: n.streak.longest >= 1, color: C.orange },
    { label: 'Steady week', detail: '7 day streak', unlocked: n.streak.longest >= 7, color: C.green },
    { label: 'Protein pro', detail: 'Protein goal today', unlocked: n.goals.protein > 0 && todayMacros.protein >= n.goals.protein, color: C.peach },
    { label: 'Hydration hero', detail: 'Water goal today', unlocked: todayWater >= waterGoal, color: C.blue },
  ];
  const goalReached = n.profile.goal === 'lose' ? current <= n.profile.targetWeight : n.profile.goal === 'gain' ? current >= n.profile.targetWeight : Math.abs(current - n.profile.targetWeight) < 0.05;
  const loadSteps = useCallback(async () => {
    const request = ++stepsRequest.current;
    const owner = n.user?.id;
    const isCurrent = () => request === stepsRequest.current && userRef.current === owner;
    try {
      const status = await getHealthStatus(owner);
      if (!isCurrent()) return;
      if (!status.enabled) {
        setSteps(null);
        setStepsNote(`Connect ${HEALTH_PROVIDER_NAME} in Settings to see real steps here. No step count is invented.`);
        return;
      }
      const summary = await readHealthSummary(localDate(), owner);
      if (!isCurrent()) return;
      setSteps(summary.steps);
      setStepsNote(summary.steps === null ? `${HEALTH_PROVIDER_NAME} shared no step reading for today.` : `From ${HEALTH_PROVIDER_NAME} today.`);
    } catch {
      if (!isCurrent()) return;
      setSteps(null);
      setStepsNote(`${HEALTH_PROVIDER_NAME} steps could not load right now.`);
    }
  }, [n.user?.id, today]);

  // Reload on focus too: the tab stays mounted, so steps taken while on
  // another tab would otherwise stay stale until a pull refresh.
  useEffect(() => {
    stepsRequest.current += 1;
    setSteps(null);
    setStepsNote(`Checking ${HEALTH_PROVIDER_NAME} for today steps.`);
  }, [n.user?.id, today]);
  useEffect(() => {
    setOpen(false);
    setWrappedOpen(false);
    setCameraOpen(false);
    setWeight('');
    setError('');
    setGoalCelebration(0);
    setSavingWeight(false);
  }, [n.user?.id]);
  useEffect(() => { if (focused) void loadSteps(); }, [focused, loadSteps, n.healthSyncMessage]);
  // Focus gated day clock: no half minute tick while Progress is
  // hidden behind another tab. Returning checks the day at once.
  useEffect(() => {
    if (!focused) return undefined;
    let day = localDate();
    const tick = () => {
      const nextDay = localDate();
      if (nextDay !== day) { day = nextDay; setSteps(null); void loadSteps(); }
    };
    tick();
    const timer = setInterval(tick, 30000);
    return () => clearInterval(timer);
  }, [focused, loadSteps]);

  // Stable so the memoised photos card only rerenders when progressPhotos
  // itself changes, not on every Progress render.
  const handleAddPhotoPress = useCallback(() => { setError(''); setCameraOpen(true); }, []);
  const bodyError = useCallback((owner: string | undefined, message: string) => { if (userRef.current === owner) setError(message); }, []);
  const isCurrentOwner = useCallback((owner: string | undefined) => userRef.current === owner, []);

  const progressPhotoDate = (createdAt?: string): string => {
    if (!createdAt) return today;
    try {
      parseLocalDate(createdAt);
      return createdAt > today ? today : createdAt;
    } catch {
      return today;
    }
  };

  const saveOneProgressPhoto = async (result: ChatCameraPhotoResult, owner: string | undefined) => {
    const uri = result.uri;
    const date = progressPhotoDate(result.createdAt);
    let base64 = await preparePhotoBase64(uri, undefined, undefined, 1080);
    let photoId: string | null = null;
    try {
      photoId = await n.uploadMealPhoto(base64);
    } catch {
      try {
        base64 = await preparePhotoBase64(uri, undefined, undefined, 720);
        photoId = await n.uploadMealPhoto(base64);
      } catch {
        photoId = null;
      }
    }
    if (userRef.current !== owner) throw new Error('Account changed. Photo was not added to the new account.');
    await n.addProgressPhoto(photoId ? { date, photoId } : { date, image: `data:image/jpeg;base64,${base64}` });
  };

  const saveProgressPhotos = async (results: ChatCameraPhotoResult[]) => {
    if (photoBusyRef.current || results.length === 0) return;
    const owner = n.user?.id;
    photoBusyRef.current = true;
    setPhotoBusy(true);
    setError('');
    let saved = 0;
    let firstError: Error | null = null;
    try {
      for (const result of results) {
        try {
          await saveOneProgressPhoto(result, owner);
          saved += 1;
        } catch (captureError) {
          firstError ??= captureError instanceof Error ? captureError : new Error('Photo could not save.');
          if (userRef.current !== owner) break;
        }
      }
      if (saved > 0) void hapticGoalCelebration();
      if (userRef.current === owner) {
        if (firstError) {
          setError(saved > 0
            ? `${saved} of ${results.length} progress photos saved. ${firstError.message}`
            : firstError.message);
        }
        setCameraOpen(false);
      }
    } finally {
      photoBusyRef.current = false;
      setPhotoBusy(false);
    }
  };

  const isOled = C.bg === '#000000';
  const progressBackdrop = (
    <AmbientGlowBackdrop
      topLeftColor="#FF6B4A"
      midRightColor="#38BDF8"
      bottomLeftColor="#22C55E"
      isOled={isOled}
    />
  );

  return (
    <Page backdrop={progressBackdrop} keyboardShouldPersistTaps="handled" refreshing={refreshing} onRefresh={() => { setRefreshing(true); void Promise.allSettled([n.refreshData(), loadSteps()]).finally(() => setRefreshing(false)); }}>
      <Heading eyebrow="THE BIGGER PICTURE" title="Small steps. Real progress." subtitle="Weight, body, water, steps and your weekly story in one garden." action={<Button title="＋ Log weight" onPress={() => { setError(''); setOpen(true); }} />} />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {[
          ['Current weight', weightValueKg(current, unitSystem).toFixed(1), weightUnit],
          ['Your goal', weightValueKg(n.profile.targetWeight, unitSystem).toFixed(1), weightUnit],
          ['Days nourished', String(week.loggedDays), 'this week'],
        ].map(([label, value, unit], index) => (
          <StaggeredProgressBlock key={label} index={index} style={{ flexGrow: 1, flexBasis: compact ? (index === 2 ? '100%' : '47%') : '30%', minWidth: 0 }}>
            <Card style={{ gap: 6 }}>
              <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, fontWeight: '800' }]}>{label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 23 : 26, lineHeight: 31, fontWeight: '900', includeFontPadding: true }}>{value} <Text style={[s.sub, { fontSize: 11 }]}>{unit}</Text></Text>
            </Card>
          </StaggeredProgressBlock>
        ))}
      </View>

      <Deferred cacheKey="progress-chart" minHeight={540}>
      <ProgressBreathingAura>
      <Card style={{ borderColor: isOled ? 'rgba(255,255,255,0.18)' : 'rgba(255,107,74,0.28)', padding: 0 }}>
        <LinearGradient
          colors={isOled ? ['rgba(255,107,74,0.14)', 'rgba(255,255,255,0.03)', 'rgba(56,189,248,0.12)'] : ['rgba(255,237,213,0.42)', 'rgba(255,255,255,0.28)', 'rgba(224,242,254,0.42)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: compact ? 17 : 24, gap: compact ? 14 : 16 }}
        >
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: 12 }}>
          <View style={{ gap: 5, flex: compact ? undefined : 1, minWidth: 0 }}>
            <Text style={s.label}>Weight trend</Text>
            <Text style={s.sub}>{latestWeight ? `${formatWeightKg(current, unitSystem)} on ${formatChartDate(latestWeight.date)}` : `${formatWeightKg(current, unitSystem)} from your profile`} · target {formatWeightKg(n.profile.targetWeight, unitSystem)}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, alignSelf: compact ? 'flex-start' : 'auto' }}>
            {[7, 30, 90].map((days) => (
              <MotionPressable key={days} accessibilityLabel={`${days} day weight trend`} accessibilityState={{ selected: range === days }} onPress={() => { if (range !== days) void hapticStrongSelection(); setRange(days); }} style={[s.pill, range === days && { backgroundColor: C.orange, borderColor: C.orange }]}>
                <Text style={[s.pillText, range === days && { color: C.onAccent, fontWeight: '900' }]}>{days}D</Text>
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
            <View key={label} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 92, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner }}>
              <Text style={[s.sub, { fontSize: 11, lineHeight: 14, fontWeight: '800' }]}>{label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color, fontSize: 17, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
            </View>
          ))}
        </View>

        {chart.points.length ? (
          <View accessible accessibilityLabel={`Weight chart for the last ${range} days. Change is from the first entry in this range to the latest entry in this range. Latest in range ${chart.data.length ? `${chart.data.at(-1)!.weight.toFixed(1)} ${weightUnit}` : 'unknown'}. Target ${formatWeightKg(n.profile.targetWeight, unitSystem)}.`}>
            <Svg viewBox={`0 0 ${WEIGHT_CHART.width} ${WEIGHT_CHART.height}`} width="100%" height={Math.round(Math.max(240, Math.min(width, 1180) - (width < 350 ? 28 : width < 400 ? 32 : width < 700 ? 36 : 68) - (compact ? 34 : 48)) * WEIGHT_CHART.height / WEIGHT_CHART.width)}>
              {chart.ticks.map((tick) => (
                <React.Fragment key={tick.value}>
                  <Line x1={WEIGHT_CHART.left} x2={WEIGHT_CHART.right} y1={tick.y} y2={tick.y} stroke={C.line} strokeWidth={1} strokeDasharray="3 5" />
                  <SvgText x={WEIGHT_CHART.left - 7} y={tick.y + 4} fill={C.muted} fontSize={11} fontWeight="700" textAnchor="end">{tick.value.toFixed(1)}</SvgText>
                </React.Fragment>
              ))}
              <SvgText x={WEIGHT_CHART.left - 7} y={13} fill={C.muted} fontSize={10} fontWeight="800" textAnchor="end">{weightUnit}</SvgText>
              <Line x1={WEIGHT_CHART.left} x2={WEIGHT_CHART.right} y1={chart.targetY} y2={chart.targetY} stroke={C.green} strokeWidth={2} strokeDasharray="7 6" />
              <SvgText x={WEIGHT_CHART.right} y={Math.max(14, chart.targetY - 7)} fill={C.green} fontSize={11} fontWeight="900" textAnchor="end">Target {formatWeightKg(n.profile.targetWeight, unitSystem)}</SvgText>
              <WeightChartMotion chart={chart} />
              <SvgText x={Math.min(WEIGHT_CHART.right, Math.max(WEIGHT_CHART.left + 24, chart.points.at(-1)!.x))} y={Math.abs(chart.points.at(-1)!.y - chart.targetY) < 20 ? Math.min(WEIGHT_CHART.height - 6, chart.points.at(-1)!.y + 22) : Math.max(15, chart.points.at(-1)!.y - 12)} fill={C.orange} fontSize={12} fontWeight="900" textAnchor="end">{formatWeightKg(current, unitSystem)}</SvgText>
            </Svg>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 38, marginTop: -16 }}>
              <Text style={[s.sub, { fontSize: 11, fontWeight: '700' }]}>{formatChartDate(chart.data[0]!.date)}</Text>
              {!!middleDate && <Text style={[s.sub, { fontSize: 11, fontWeight: '700' }]}>{formatChartDate(middleDate)}</Text>}
              <Text style={[s.sub, { fontSize: 11, fontWeight: '700' }]}>{chart.data.at(-1)!.date === today ? 'Today' : formatChartDate(chart.data.at(-1)!.date)}</Text>
            </View>
            {chart.data.length === 1 && <Text style={[s.sub, { textAlign: 'center', fontSize: 12 }]}>One entry in this range. Add another weight to see your trend line.</Text>}
          </View>
        ) : (
          <View style={{ borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner }}>
            <EmptyState title="No weight entries in this range" message="Add your weight and your clear orange trend will appear here." />
          </View>
        )}
        <Button title="Add weight" secondary onPress={() => { setError(''); setOpen(true); }} />
        </LinearGradient>
      </Card>
      </ProgressBreathingAura>
      </Deferred>

      <Deferred cacheKey="progress-below-fold" minHeight={1500} delayMs={120}>
      <View style={[s.row, { flexWrap: 'wrap', alignItems: 'stretch' }]}>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Footprints color={C.red} size={20} /><Text style={s.label}>Steps</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{steps === null ? 'Unknown' : NUMBER_FORMAT.format(steps)}</Text>
          <Text style={s.sub}>Goal {NUMBER_FORMAT.format(stepsGoal)} steps. {stepsNote}</Text>
          {steps !== null && <Progress value={stepsGoal > 0 ? steps / stepsGoal : steps > 0 ? 1 : 0} color={C.red} />}
        </Card>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Droplets color={C.blue} size={20} /><Text style={s.label}>Water today</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{todayWaterFloor ? '≥' : ''}{formatWaterMl(todayWater, waterUnit, 'compact')}</Text>
          <Text style={s.sub}>of {formatWaterMl(waterGoal, waterUnit, 'compact')} goal from logged water and known food water.{todayWaterFloor ? ' Some food water is unknown.' : ''}</Text>
          <Progress value={todayWater / waterGoal} color={C.blue} />
        </Card>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '100%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><PhaseOneAnimation kind="streakFlame" size={28} active={focused} fallback={<Flame color={C.orange} size={20} />} /><Text style={s.label}>Streak</Text></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.25} style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{n.streak.current} days</Text>
          <Text style={s.sub}>Longest {n.streak.longest} days · {n.streak.freezes} freezes ready.</Text>
        </Card>
      </View>

      <Card>
        <View style={s.row}><Text style={s.label}>Badges</Text><Text style={s.sub}>{badges.filter(badge => badge.unlocked).length} of {badges.length} unlocked</Text></View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {badges.map((badge, index) => (
            <EnterMotion key={badge.label} delay={index * 55} style={{ flexGrow: 1, flexBasis: compact ? '47%' : '22%', minWidth: 0 }}>
              <View style={{ alignItems: 'center', gap: 5, padding: 13, borderRadius: 18, borderWidth: 1, borderColor: badge.unlocked ? badge.color : C.line, backgroundColor: badge.unlocked ? `${badge.color}16` : (isOled ? 'rgba(255,255,255,0.035)' : C.cardInner), flex: 1 }}>
                <PopValue trigger={badge.unlocked ? 1 : 0}>{badge.unlocked ? <PhaseOneAnimation kind="goalCelebration" size={44} loop={false} fallback={<Sparkles color={badge.color} size={28} />} /> : <Sparkles color={C.muted} size={28} />}</PopValue>
                <Text style={{ color: C.text, fontSize: 13, lineHeight: 18, fontWeight: '900', textAlign: 'center' }}>{badge.label}</Text>
                <Text style={[s.sub, { fontSize: 11, lineHeight: 15, textAlign: 'center' }]}>{badge.unlocked ? 'Unlocked' : badge.detail}</Text>
              </View>
            </EnterMotion>
          ))}
        </View>
        {(goalReached || goalCelebration > 0) && <View style={{ alignItems: 'center', gap: 4 }}><PhaseOneAnimation key={goalCelebration} kind="goalCelebration" size={96} loop={false} /><Text style={{ color: C.green, fontSize: 16, lineHeight: 22, fontWeight: '900' }}>Weight goal reached</Text></View>}
      </Card>

      <BodyMeasurementsCard key={n.user?.id ?? 'guest'} userId={n.user?.id} unitSystem={unitSystem} today={today} profileBodyFatPct={n.profile.bodyFatPct} onError={bodyError} isCurrentOwner={isCurrentOwner} />

      {!!error && <FeedbackBanner kind="error" message={error} />}
      <ProgressPhotosCard userId={n.user?.id} onAddPhoto={handleAddPhotoPress} />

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
          <Sparkles color={C.coral} size={19} />
          <Text style={s.sub}>Weekly Wrapped is ready from your real last seven days.</Text>
        </View>
        <Button title="View Weekly Wrapped" secondary onPress={() => { void hapticStrongSelection(); setWrappedOpen(true); }} />
      </Card>

      <PixelGardenCard calories={todayMacros.calories} calorieGoal={n.goals.calories} protein={todayMacros.protein} proteinGoal={n.goals.protein} waterMl={todayWater} waterGoalMl={waterGoal} waterIsFloor={todayWaterFloor} waterUnit={waterUnit} mealsLogged={todayLogs.length} />
      </Deferred>
      <WeeklyWrappedModal
        visible={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        streakDays={n.streak.current}
        avgProteinG={avgProteinG}
        mealsLogged={weekLogs.length}
        weightDeltaKg={weightDeltaKg}
        loggedDays={week.loggedDays}
        avgCalories={week.loggedDays ? week.average.calories : null}
        topFood={topFood}
        waterLitres={weekWaterLitres}
        waterIsFloor={weeklyWaterIsFloor({
          dates: Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6)),
          today,
          waterLogs: n.waterLogs,
          entriesByDate: new Map(Array.from({ length: 7 }, (_, index) => {
            const date = shiftDate(today, index - 6);
            return [date, weekLogs.filter(log => log.date === date)] as const;
          })),
        })}
      />

      <Modal visible={open} transparent statusBarTranslucent animationType="fade" onRequestClose={() => { setOpen(false); setError(''); }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.56)', justifyContent: 'center', paddingHorizontal: compact ? 14 : 24, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }}>
          <Card style={{ width: '100%', maxWidth: 440, alignSelf: 'center' }}>
            <Text style={s.label}>A moment to check in</Text>
            <Field label={unitSystem === 'imperial' ? 'Weight (lb)' : 'Weight (kg)'} value={weight} onChange={setWeight} keyboard />
            {!!error && <FeedbackBanner kind="error" message={error} />}
            <Button title={savingWeight ? 'Saving weight' : 'Save weight'} disabled={savingWeight} onPress={() => {
              const ownerAtTap = n.user?.id;
              const ownerKey = ownerAtTap ?? 'guest';
              if (savingWeightOwnerRef.current === ownerKey) return;
              const value = weightKgFromInput(Number(weight), unitSystem);
              if (!Number.isFinite(value) || value < 30 || value > 400) { setError(unitSystem === 'imperial' ? 'Enter a weight between 67 and 881 lb.' : 'Enter a weight between 30 and 400 kg.'); return; }
              savingWeightOwnerRef.current = ownerKey;
              setSavingWeight(true);
              void n.addWeight(value).then(() => {
                if (userRef.current !== ownerAtTap) return;
                const reached = n.profile.goal === 'lose' ? value <= n.profile.targetWeight : n.profile.goal === 'gain' ? value >= n.profile.targetWeight : Math.abs(value - n.profile.targetWeight) < 0.05;
                if (reached) { setGoalCelebration(count => count + 1); void hapticGoalCelebration(); void playCelebrationChime(); }
                setOpen(false); setWeight(''); setError('');
              }).catch((saveError) => { if (userRef.current === ownerAtTap) setError(saveError instanceof Error ? saveError.message : String(saveError)); })
                .finally(() => {
                  if (savingWeightOwnerRef.current === ownerKey) savingWeightOwnerRef.current = null;
                  if (userRef.current === ownerAtTap) setSavingWeight(false);
                });
            }} />
            <Button title="Cancel" secondary onPress={() => { setOpen(false); setError(''); }} />
          </Card>
        </KeyboardAvoidingView>
      </Modal>

      {cameraOpen && <ChatCamera
        visible={cameraOpen}
        roomName="Progress photo"
        onClose={() => setCameraOpen(false)}
        onPhoto={(result) => void saveProgressPhotos([result])}
        onPhotos={(results) => void saveProgressPhotos(results)}
        onVideo={() => setCameraOpen(false)}
        colors={{ accent: C.coral, onAccent: C.onAccent, surface: C.card, text: C.text }}
      />}
    </Page>
  );
}

// Granular cards: each picks only the slice it renders, so saving a body
// measurement or a progress photo no longer rerenders the whole Progress
// screen (chart, badges, garden) while this tab stays mounted.
const BodyMeasurementsCard = React.memo(function BodyMeasurementsCard({ userId, unitSystem, today, profileBodyFatPct, onError, isCurrentOwner }: {
  userId?: string; unitSystem: 'metric' | 'imperial'; today: string; profileBodyFatPct?: number; onError: (owner: string | undefined, message: string) => void; isCurrentOwner: (owner: string | undefined) => boolean;
}) {
  useAppTheme();
  const d = useNutritionPick(['addBodyLog', 'bodyLogs', 'updateProfile']);
  const [bodyFat, setBodyFat] = useState('');
  const [waist, setWaist] = useState('');
  const [chest, setChest] = useState('');
  const [arm, setArm] = useState('');
  const [thigh, setThigh] = useState('');
  const [savingBody, setSavingBody] = useState(false);
  const savingBodyRef = useRef(false);
  const draftUnitRef = useRef(unitSystem);
  useEffect(() => {
    const fromUnit = draftUnitRef.current;
    if (fromUnit === unitSystem) return;
    draftUnitRef.current = unitSystem;
    // Length drafts convert with the unit switch.
    // Body fat percent stays exactly as typed.
    setWaist(value => convertLengthDraft(value, fromUnit, unitSystem));
    setChest(value => convertLengthDraft(value, fromUnit, unitSystem));
    setArm(value => convertLengthDraft(value, fromUnit, unitSystem));
    setThigh(value => convertLengthDraft(value, fromUnit, unitSystem));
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
    <Text style={s.label}>Body</Text>
    <Text style={s.sub}>
      {latestBody
        ? `Latest values${validMeasure(latestBody.bodyFatPct) ? ` · body fat ${latestBody.bodyFatPct}% on ${latestBody.dates.bodyFatPct}` : ''}${validMeasure(latestBody.waistCm) ? ` · waist ${formatLengthCm(latestBody.waistCm, unitSystem)} on ${latestBody.dates.waistCm}` : ''}${validMeasure(latestBody.chestCm) ? ` · chest ${formatLengthCm(latestBody.chestCm, unitSystem)} on ${latestBody.dates.chestCm}` : ''}${validMeasure(latestBody.armCm) ? ` · arm ${formatLengthCm(latestBody.armCm, unitSystem)} on ${latestBody.dates.armCm}` : ''}${validMeasure(latestBody.thighCm) ? ` · thigh ${formatLengthCm(latestBody.thighCm, unitSystem)} on ${latestBody.dates.thighCm}` : ''}`
        : validMeasure(profileBodyFatPct)
          ? `Profile body fat ${profileBodyFatPct}%. Add measurements to track change over time.`
          : 'No body measurements yet. Add body fat or tape measurements below.'}
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      <Field label="Body fat percent" value={bodyFat} onChange={setBodyFat} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Waist in' : 'Waist cm'} value={waist} onChange={setWaist} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Chest in' : 'Chest cm'} value={chest} onChange={setChest} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Arm in' : 'Arm cm'} value={arm} onChange={setArm} keyboard />
      <Field label={unitSystem === 'imperial' ? 'Thigh in' : 'Thigh cm'} value={thigh} onChange={setThigh} keyboard />
    </View>
    <Button title={savingBody ? 'Saving measurements' : 'Save body measurements'} secondary disabled={savingBody} onPress={() => {
      if (savingBodyRef.current) return;
      const num = (value: string) => value.trim() ? Number(value) : undefined;
      const measure = (value: string) => { const parsed = num(value); return parsed === undefined ? undefined : lengthCmFromInput(parsed, unitSystem); };
      const entry = { date: today, bodyFatPct: num(bodyFat), waistCm: measure(waist), chestCm: measure(chest), armCm: measure(arm), thighCm: measure(thigh) };
      if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].every((value) => value === undefined)) { onError(userId, 'Add at least one body measurement.'); return; }
      if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].some(value => value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 300))) { onError(userId, 'Enter measurements as valid numbers.'); return; }
      if (entry.bodyFatPct !== undefined && (entry.bodyFatPct < 5 || entry.bodyFatPct > 60)) { onError(userId, 'Body fat should be between 5 and 60 percent.'); return; }
      savingBodyRef.current = true;
      setSavingBody(true);
      void d.addBodyLog(entry).then(async () => {
        setBodyFat(''); setWaist(''); setChest(''); setArm(''); setThigh(''); onError(userId, '');
        if (entry.bodyFatPct !== undefined && isCurrentOwner(userId)) {
          try { await d.updateProfile({ bodyFatPct: entry.bodyFatPct }); }
          catch { onError(userId, 'Measurements saved. Body fat goal profile could not update.'); }
        }
      }).catch((saveError) => onError(userId, saveError instanceof Error ? saveError.message : 'Could not save body log.'))
        .finally(() => { savingBodyRef.current = false; setSavingBody(false); });
    }} />
  </Card>
  );
});

const ProgressPhotosCard = React.memo(function ProgressPhotosCard({ userId, onAddPhoto }: {
  userId?: string; onAddPhoto: () => void;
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
        <Text style={s.label}>Photos</Text>
        <Text style={s.sub}>{d.progressPhotos.length} progress photos{latestPhoto ? ` · latest ${latestPhoto.date}` : ' · add your first photo to see change clearly'}.</Text>
      </View>
      <ImagePlus color={C.coral} size={24} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {recentPhotos.map((photo) => (
        <ProgressPhotoThumb key={photo.id} photo={photo} userId={userId} />
      ))}
    </View>
    <Text style={s.sub}>Signed in photos save privately to your Oakawol account. Guest photos stay on this device. Use the camera or choose from your gallery.</Text>
    <Button title="Add progress photo" onPress={onAddPhoto} />
  </Card>
  );
});
