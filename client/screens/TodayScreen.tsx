import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, G } from 'react-native-svg';
import {
  Activity, BedDouble, BookOpen, Check, ChevronDown, ChevronRight, ChevronUp,
  Flame, Footprints, Gift, ListChecks, MoonStar, Plus, Sparkles,
} from 'lucide-react-native';
import BalanceBoard, { ScoreRing } from '../BalanceBoard';
import FloatingAdd from '../FloatingAdd';
import HydrationCard, { waterTotalMl } from '../HydrationCard';
import { LowChips, microSummary } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import PixelGardenCard from '../PixelGardenCard';
import StepsDetailModal from '../StepsDetailModal';
import ThemeLogo from '../ThemeLogo';
import FestivalHomeDecoration from '../FestivalHomeDecoration';
import WeeklyCoachCard from '../WeeklyCoachCard';
import CalorieRing from '../../src/components/CalorieRing';
import { CompanionIntro } from '../../src/components/CompanionIntro';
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

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
];

function TargetRing({ label, value, fraction, done, color }: { label: string; value: string; fraction: number; done: boolean; color: string }) {
  const { width } = useWindowDimensions();
  const size = width < 350 ? 54 : width < 430 ? 60 : 64;
  const radius = size / 2 - 6;
  const circumference = 2 * Math.PI * radius;
  const safe = Math.max(0, Math.min(1, fraction));
  return <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 4 }}>
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={C.cardInner} strokeWidth={6} fill="none" />
        <G transform={'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')'}>
          <Circle cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={6} fill="none" strokeLinecap="round"
            strokeDasharray={String(circumference)} strokeDashoffset={circumference * (1 - safe)} />
        </G>
      </Svg>
      {done
        ? <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-7deg' }] }}>
            <Check color="#8A5A2B" size={15} strokeWidth={3.4} />
          </View>
        : <Text style={{ color: C.text, fontSize: 12, fontWeight: '900' }}>{Math.round(safe * 100)}%</Text>}
    </View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.text, fontSize: 11, lineHeight: 15, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{label}</Text>
    <Text style={[s.sub, { fontSize: 10, lineHeight: 14, textAlign: 'center' }]}>{value}</Text>
  </View>;
}

function StepsPremiumCard({ steps, goal, burnKcal, distanceKm, spriteId, onPress }: {
  steps: number | null; goal: number; burnKcal: number | null; distanceKm: number | null; spriteId: string; onPress: () => void;
}) {
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const percent = steps === null ? 0 : Math.min(100, Math.round(steps / Math.max(1, goal) * 100));
  const fill = steps === null || steps <= 0 ? 0 : Math.max(7, Math.min(100, steps / Math.max(1, goal) * 100));
  return <Pressable accessibilityRole="button" accessibilityLabel="Open steps detail" accessibilityValue={{ min: 0, max: 100, now: percent, text: percent + ' percent of steps goal' }}
    onPress={() => { void hapticTabSelect(); onPress(); }}
    style={({ pressed }) => ({ borderRadius: 24, overflow: 'hidden', borderWidth: 2, borderColor: '#8A5A2B', shadowColor: '#5C3A17', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.24, shadowRadius: 16, elevation: 7, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
    <LinearGradient colors={['#FFF8E6', '#F7E3B8', '#EBCB91']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: compact ? 13 : 16, gap: 11 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 9 : 12 }}>
        <View style={{ width: compact ? 46 : 54, height: compact ? 46 : 54, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: '#A97435', backgroundColor: '#FFF3D6', alignItems: 'center', justifyContent: 'center' }}>
          <PixelAvatar spriteId={spriteId} size={compact ? 44 : 52} pose="walking" bare interactive={false} breathing={false} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Footprints color="#7A4A1D" size={17} />
            <Text style={{ color: '#6B4423', fontSize: compact ? 10 : 11, lineHeight: 15, fontWeight: '900', letterSpacing: compact ? 0.9 : 1.4, includeFontPadding: true }}>AAJ KE STEPS</Text>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.12} style={{ color: '#2E1D10', fontSize: compact ? 23 : 27, lineHeight: compact ? 29 : 32, includeFontPadding: true, fontWeight: '900', letterSpacing: -0.7 }}>
            {steps === null ? 'Steps' : steps.toLocaleString()}<Text style={{ color: '#7A5A38', fontSize: compact ? 11.5 : 13, fontWeight: '800' }}> / {goal.toLocaleString()} goal</Text>
          </Text>
        </View>
        <View style={{ minWidth: compact ? 50 : 58, paddingHorizontal: compact ? 7 : 10, paddingVertical: 7, borderRadius: 16, backgroundColor: '#6C4424', borderWidth: 1.5, borderColor: '#4A2E18', alignItems: 'center' }}>
          <Text style={{ color: '#FFF3D6', fontSize: compact ? 17 : 19, lineHeight: 21, includeFontPadding: true, fontWeight: '900' }}>{percent}%</Text>
          <Text style={{ color: '#F2D7A0', fontSize: 9, fontWeight: '900', letterSpacing: 1 }}>GOAL</Text>
        </View>
      </View>

      <View>
        <View style={{ height: 18, borderRadius: 999, backgroundColor: '#D9BE8D', borderWidth: 2, borderColor: '#8A5A2B', overflow: 'hidden', shadowColor: '#7A4A1D', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.22, shadowRadius: 3 }}>
          <LinearGradient colors={['#7BC47F', '#2E9E5B', '#F5B841']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ width: (fill + '%') as `${number}%`, minWidth: fill ? 22 : 0, height: '100%', borderRadius: 999, borderRightWidth: fill ? 2 : 0, borderRightColor: '#FFF3D6' }} />
          {[25, 50, 75].map(mark => <View key={mark} style={{ position: 'absolute', left: (mark + '%') as `${number}%`, top: 2, bottom: 2, width: 2, marginLeft: -1, borderRadius: 2, backgroundColor: 'rgba(74,46,24,0.55)' }} />)}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 5, paddingHorizontal: 1 }}>
          {[0, 25, 50, 75, 100].map(mark => <Text key={mark} style={{ color: percent >= mark ? '#356B35' : '#8A6A45', fontSize: 9.5, fontWeight: '900' }}>{mark}%</Text>)}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([
          ['Burn', burnKcal === null ? '—' : Math.round(burnKcal).toLocaleString() + ' kcal', 0.88],
          ['Distance', distanceKm === null ? '—' : distanceKm.toFixed(1) + ' km', 0.98],
          ['Bache', steps === null ? '—' : Math.max(0, goal - steps).toLocaleString() + ' steps', 1.3],
        ] as [string, string, number][]).map(([label, value, flex]) => <View key={label} style={{ flex, minWidth: 0, borderRadius: 14, paddingHorizontal: compact ? 6 : 8, paddingVertical: 8, backgroundColor: 'rgba(255,248,230,0.72)', borderWidth: 1, borderColor: 'rgba(138,90,43,0.38)' }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: '#8A6A45', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }}>{label.toUpperCase()}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: '#2E1D10', fontSize: 13.5, fontWeight: '900', marginTop: 2 }}>{value}</Text>
        </View>)}
      </View>
      {steps === null && <Text style={{ color: '#6B4423', fontSize: 12, fontWeight: '700' }}>{HEALTH_PROVIDER_NAME} connect karo. Detail ke liye tap karo.</Text>}
    </LinearGradient>
  </Pressable>;
}

export default function TodayScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutrition();
  const today = localDate();
  const owner = n.user?.id;
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [burnOpen, setBurnOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [sheet, setSheet] = useState<'resources' | 'rewards' | null>(null);
  const [sleepInput, setSleepInput] = useState('');
  const [routineInput, setRoutineInput] = useState('');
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
      const summary = await readHealthSummary(today, owner).catch(() => null);
      if (active) setHealth(summary);
    }).catch(() => { if (active) setHealth(null); });
    return () => { active = false; };
  }, [owner, today, n.healthSyncMessage]));

  const entries = useMemo(() => n.logs.filter(l => l.date === today), [n.logs, today]);
  const total = sumMacros(entries);
  const goal = n.goals;
  const waterTotal = waterTotalMl(n.waterLogs, entries, today);
  let waterGoal = goal.waterMl ?? 0;
  if (!waterGoal) { try { waterGoal = waterGoalMl(n.profile); } catch { waterGoal = 2500; } }
  let fiberGoal = goal.fiber ?? 0;
  if (!fiberGoal) { try { fiberGoal = fiberGoalG(n.profile); } catch { fiberGoal = 30; } }
  const micros = useMemo(() => microSummary(entries), [entries]);
  const stepsGoal = n.profile.dailyStepsGoal ?? 10000;
  const steps = health?.steps ?? null;
  const sleepLog = n.sleepLogs.find(l => l.date === today);
  const sleepHours = sleepLog?.hours ?? (health?.sleepMinutes != null ? Math.round(health.sleepMinutes / 6) / 10 : null);
  const sleepGoal = n.profile.sleepGoalHours ?? 8;
  const scores = balanceScores({
    entries, goals: goal, waterMl: waterTotal, waterTargetMl: waterGoal, fiberG: micros.fiberG,
    steps, stepsGoal,
    sleepMinutes: sleepHours === null ? null : Math.round(sleepHours * 60),
  });
  const burn = useMemo(() => {
    try {
      return calculateMinBurnToday(n.profile, { steps: steps ?? 0, eaten: { calories: total.calories, protein: total.protein, carbs: total.carbs, fat: total.fat } });
    } catch { return null; }
  }, [n.profile, steps, total.calories, total.protein, total.carbs, total.fat]);

  const targets = [
    { label: 'Calories', value: Math.round(total.calories).toLocaleString() + ' / ' + goal.calories.toLocaleString(), fraction: goal.calories ? total.calories / goal.calories : 0, done: goal.calories > 0 && total.calories >= goal.calories * 0.9 && total.calories <= goal.calories * 1.1, color: C.coral },
    { label: 'Protein', value: Math.round(total.protein) + ' / ' + goal.protein + ' g', fraction: goal.protein ? total.protein / goal.protein : 0, done: total.protein >= goal.protein, color: C.green },
    { label: 'Steps', value: steps === null ? 'goal ' + stepsGoal.toLocaleString() : steps.toLocaleString() + ' / ' + stepsGoal.toLocaleString(), fraction: steps === null ? 0 : steps / Math.max(1, stepsGoal), done: steps !== null && steps >= stepsGoal, color: C.blue },
    { label: 'Water', value: (waterTotal / 1000).toFixed(1) + ' / ' + (waterGoal / 1000).toFixed(1) + ' L', fraction: waterGoal ? waterTotal / waterGoal : 0, done: waterTotal >= waterGoal, color: C.blue },
  ];
  const doneCount = targets.filter(t => t.done).length;
  const left = Math.round(goal.calories - total.calories);
  const zoneMax = Math.max(goal.calories * 1.25, total.calories * 1.05, 1);
  const hour = new Date().getHours();
  const firstName = firstNameFrom(n.profile.displayName);
  const greeting = homeGreeting(hour, firstName);
  const cuteNightLine = nightLine(hour, new Date().getDate());

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };
  const go = (path: '/log' | '/profile') => { void hapticTabSelect(); router.push(path as never); };

  return <>
    <Page>
      <View style={{ gap: 3 }}>
        <Text numberOfLines={2} style={{ color: C.text, fontSize: width < 350 ? 21 : 23, lineHeight: width < 350 ? 27 : 29, includeFontPadding: true, fontWeight: '900', letterSpacing: -0.5 }}>{greeting}</Text>
        {!!cuteNightLine && <Text numberOfLines={2} style={[s.sub, { fontSize: 12.5, lineHeight: 17 }]}>{cuteNightLine}</Text>}
      </View>
      <FestivalHomeDecoration />
      <CompanionIntro />
      <StepsPremiumCard steps={steps} goal={stepsGoal} burnKcal={health?.activeCalories ?? burn?.steps ?? null}
        distanceKm={steps === null ? null : stepsDistanceKm(steps, n.profile.height)} spriteId={avatarId} onPress={() => setStepsOpen(true)} />
      <Card style={{ alignItems: 'center', gap: 10 }}>
        <Text style={[s.eyebrow, { alignSelf: 'flex-start' }]}>TODAY CALORIES</Text>
        <CalorieRing consumed={total.calories} goal={goal.calories} dateKey={today} />
        <View style={{ width: '100%', flexDirection: 'row', gap: 8 }}>
          {([['Eaten', Math.round(total.calories).toLocaleString() + ' kcal', C.text], ['Target', goal.calories.toLocaleString() + ' kcal', C.text], [left >= 0 ? 'Left' : 'Over', Math.abs(left).toLocaleString() + ' kcal', left >= 0 ? C.green : C.danger]] as const).map(([label, value, color]) => (
            <View key={label} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 13, backgroundColor: C.cardInner }}>
              <Text numberOfLines={1} style={[s.sub, { fontSize: 11, lineHeight: 15 }]}>{label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color, fontSize: 13, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
            </View>
          ))}
        </View>
      </Card>

      <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, textAlign: 'center', paddingHorizontal: 18 }]}>“{dailyQuote(today)}”</Text>

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Today score</Text>
          <Sparkles color={C.yellow} size={19} />
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <ScoreRing label="Nutrition" score={scores.nutrition} color={C.green} note={entries.length ? 'Food quality and targets' : 'Log food to start'} />
          <ScoreRing label="Activity" score={scores.activity} color={C.blue} note={steps === null ? 'Connect health for steps' : 'Real steps today'} />
          <ScoreRing label="Recovery" score={scores.recovery} color={C.yellow} note={sleepHours === null ? 'Water so far. Sleep not logged' : 'Sleep and water'} />
        </View>
      </Card>

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Today’s Targets</Text>
          <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5, transform: [{ rotate: '-2deg' }] }}>
            <Text style={{ color: '#4A2E18', fontSize: 12, fontWeight: '900' }}>{doneCount} / 4 done</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {targets.map(target => <TargetRing key={target.label} {...target} />)}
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
          <Text style={{ color: left >= 0 ? C.green : C.danger, fontSize: compact ? 24 : 28, lineHeight: 31, fontWeight: '900', includeFontPadding: true }}>{Math.abs(left).toLocaleString()}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> {left >= 0 ? 'left' : 'over'}</Text></Text>
        </View>
        <View style={{ height: 18, borderRadius: 999, backgroundColor: C.cardInner, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: (goal.calories * 0.85 / zoneMax * 100 + '%') as `${number}%`, width: (goal.calories * 0.15 / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, backgroundColor: C.green + '55' }} />
          <View style={{ width: (Math.min(100, total.calories / zoneMax * 100) + '%') as `${number}%`, height: 18, borderRadius: 999, backgroundColor: total.calories > goal.calories * 1.1 ? C.danger : C.coral }} />
          <View style={{ position: 'absolute', left: (goal.calories / zoneMax * 100 + '%') as `${number}%`, top: 0, bottom: 0, width: 3, backgroundColor: C.text }} />
        </View>
        <View style={s.row}>
          <Text style={[s.sub, { fontSize: 11 }]}>0</Text>
          <Text style={[s.sub, { fontSize: 11, color: C.green, fontWeight: '800' }]}>Fat Loss Zone</Text>
          <Text style={[s.sub, { fontSize: 11 }]}>Target {goal.calories.toLocaleString()}</Text>
        </View>
        {([['Protein', total.protein, goal.protein, C.green], ['Fiber', micros.fiberG, fiberGoal, C.yellow]] as const).map(([label, value, target, color]) => <View key={label} style={{ gap: 6 }}>
          <View style={s.row}>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{label}</Text>
            <Text style={s.sub}>{Math.round(value)} / {target} g</Text>
          </View>
          <Progress value={target ? value / target : 0} color={color} />
        </View>)}
      </Card>

      <Pressable accessibilityRole="button" accessibilityLabel="Open Nutrition for vitamins and minerals" onPress={() => go('/log')}>
        <Card>
          <View style={s.row}>
            <Text style={s.label}>Vitamins and Minerals</Text>
            <ChevronRight color={C.muted} size={19} />
          </View>
          {([['Vitamins', micros.vitaminsPct, C.yellow], ['Minerals', micros.mineralsPct, C.blue]] as const).map(([label, pct, color]) => <View key={label} style={{ gap: 6 }}>
            <View style={s.row}><Text style={s.sub}>{label}</Text><Text style={{ color, fontWeight: '900' }}>{pct}%</Text></View>
            <Progress value={pct / 100} color={color} />
          </View>)}
          <LowChips low={micros.low} onPress={() => go('/log')} />
        </Card>
      </Pressable>

      <HydrationCard date={today} />

      <Card>
        <Pressable accessibilityRole="button" accessibilityLabel="Toggle minimum burn details" accessibilityState={{ expanded: burnOpen }}
          onPress={() => { void hapticStrongSelection(); setBurnOpen(v => !v); }} style={[s.row, { flexWrap: 'wrap' }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>Min burn today</Text>
            <Text style={s.sub}>Grows with real steps and food eaten.</Text>
          </View>
          <Text style={{ color: C.coral, fontSize: compact ? 21 : 24, lineHeight: 28, fontWeight: '900', includeFontPadding: true }}>{burn ? burn.total.toLocaleString() : '—'}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> kcal</Text></Text>
          {burnOpen ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
        </Pressable>
        {burnOpen && (burn ? <View style={{ gap: 10 }}>
          {([
            ['Base BMR', burn.baseBmr, 'Resting body energy'],
            ['NEAT buffer', burn.neatBuffer, '5% of BMR for everyday movement'],
            ['Steps', burn.steps, steps === null ? 'Steps not connected yet' : steps.toLocaleString() + ' steps'],
            ['TEF', burn.tef, 'Digestion energy from food eaten'],
          ] as const).map(([label, value, note]) => <View key={label} style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{label}</Text>
              <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
            </View>
            <Text style={{ color: C.text, fontWeight: '900' }}>{value.toLocaleString()} kcal</Text>
          </View>)}
          <View style={[s.row, { borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }]}>
            <Text style={{ color: C.text, fontWeight: '900' }}>Activity total</Text>
            <Text style={{ color: C.blue, fontWeight: '900' }}>{burn.activity.toLocaleString()} kcal</Text>
          </View>
        </View> : <Text style={s.sub}>Complete your profile to see your burn breakdown.</Text>)}
      </Card>

      <Card>
        <View style={s.row}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>Sleep</Text>
            <Text style={s.sub}>{sleepLog ? 'Logged by you today.' : health?.sleepMinutes != null ? `From ${HEALTH_PROVIDER_NAME}.` : 'Log last night sleep hours.'} Goal {sleepGoal} hours.</Text>
          </View>
          <BedDouble color={C.blue} size={22} />
        </View>
        <Text style={{ color: C.blue, fontSize: 32, fontWeight: '900' }}>
          {sleepHours === null ? '—' : sleepHours.toFixed(1)}
          <Text style={{ color: C.muted, fontSize: 14, fontWeight: '700' }}> / {sleepGoal} hours</Text>
        </Text>
        <Progress value={sleepHours === null ? 0 : sleepHours / Math.max(1, sleepGoal)} color={C.blue} />
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
          <TextInput accessibilityLabel="Sleep hours" placeholder="Hours slept" placeholderTextColor={C.muted} keyboardType="decimal-pad"
            value={sleepInput} onChangeText={setSleepInput} style={[s.input, { flex: compact ? undefined : 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
          <Button title="Save sleep" disabled={busy || !sleepInput.trim()} onPress={() => void act(async () => {
            const hours = Number(sleepInput);
            if (!Number.isFinite(hours) || hours <= 0 || hours > 16) throw new Error('Enter sleep hours between 0 and 16.');
            await n.addSleep({ date: today, hours: Math.round(hours * 10) / 10 });
            setSleepInput('');
            void hapticGoalCelebration();
          })} />
        </View>
      </Card>

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Routines</Text>
          <ListChecks color={C.green} size={21} />
        </View>
        {n.routines.length ? n.routines.map(routine => {
          const done = routine.doneDates.includes(today);
          return <Pressable key={routine.id} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={'Routine ' + routine.name}
            onPress={() => void act(async () => { await n.toggleRoutine(routine.id, today); void hapticTabSelect(); })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: done ? '#FFF1CF' : C.cardInner, borderColor: done ? '#8A5A2B' : C.line, borderWidth: done ? 2 : 1, borderRadius: 16, padding: 14 }}>
            <View style={{ width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? '#FFF1CF' : C.card, borderColor: done ? '#8A5A2B' : C.line, borderWidth: 1.5, transform: [{ rotate: done ? '-7deg' : '0deg' }] }}>
              {done && <Check color="#8A5A2B" size={16} strokeWidth={3.4} />}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text style={{ color: done ? '#4A2E18' : C.text, fontSize: 15, fontWeight: '800' }}>{routine.name}</Text>
              {!!routine.time && <Text style={{ color: done ? '#7C5846' : C.muted, fontSize: 12 }}>{routine.time}</Text>}
            </View>
            <Text style={{ color: done ? '#1F6B43' : C.muted, fontSize: 12, fontWeight: '900' }}>{done ? 'Done' : 'Tap when done'}</Text>
          </Pressable>;
        }) : <Text style={s.sub}>No routines yet. Add a small one like morning walk or protein first.</Text>}
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
          <TextInput accessibilityLabel="New routine name" placeholder="New routine" placeholderTextColor={C.muted}
            value={routineInput} onChangeText={setRoutineInput} style={[s.input, { flex: compact ? undefined : 1, minWidth: 0, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
          <Button title="Add routine" disabled={busy || !routineInput.trim()} onPress={() => void act(async () => {
            await n.addRoutine(routineInput.trim());
            setRoutineInput('');
          })} />
        </View>
      </Card>

      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['resources', 'Resources', BookOpen, C.blue], ['rewards', 'Rewards', Gift, C.yellow]] as const).map(([id, label, Icon, color]) => <Pressable key={id}
          accessibilityRole="button" accessibilityLabel={'Open ' + label} onPress={() => { void hapticTabSelect(); setSheet(id); }}
          style={{ flex: 1, minWidth: 0, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 20, padding: compact ? 14 : 18, gap: 8 }}>
          <Icon color={color} size={23} />
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>{label}</Text>
          <Text style={[s.sub, { fontSize: 12 }]}>{id === 'resources' ? 'Simple honest tips' : 'Streak and freezes'}</Text>
        </Pressable>)}
      </View>

      <WeeklyCoachCard />

      <PixelGardenCard calories={total.calories} calorieGoal={goal.calories} protein={total.protein} proteinGoal={goal.protein}
        waterMl={waterTotal} waterGoalMl={waterGoal} mealsLogged={entries.length} />

      <Pressable accessibilityRole="button" accessibilityLabel="Open Nutrition meals" onPress={() => go('/log')}>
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
      </Pressable>

      <View style={{ height: 18 }} />
    </Page>
    <FloatingAdd />
    <StepsDetailModal visible={stepsOpen} onClose={() => setStepsOpen(false)} owner={owner} stepsGoal={stepsGoal} />
    <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
      <Pressable accessibilityLabel="Close sheet" onPress={() => setSheet(null)} style={{ flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 2, borderColor: '#8A5A2B', maxHeight: '90%', paddingHorizontal: compact ? 16 : 24, paddingTop: 20, paddingBottom: Math.max(24, insets.bottom + 16), gap: 14 }}>
          {sheet === 'resources' ? <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>Resources</Text>
            {[
              ['Protein first', 'Build each meal around a protein source. It protects muscle while fat comes off.'],
              ['Water with food counts', 'Dal, curd, fruit and soups add water too. Your total already includes food water.'],
              ['Steps beat perfection', 'Short walks after meals help more than one heroic day followed by rest.'],
              ['Sleep is training', 'Poor sleep raises hunger next day. Aim for your sleep goal most nights.'],
              ['Honest diary wins', 'Confirm a day only when everything is logged. Coach decisions stay true.'],
            ].map(([title, note]) => <View key={title} style={{ gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>{title}</Text>
              <Text style={s.sub}>{note}</Text>
            </View>)}
          </> : <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>Rewards</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Flame color={C.coral} size={22} />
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
              <Activity color={C.blue} size={19} />
              <Text style={s.sub}>Rewards stay honest. They come only from your real diary.</Text>
            </View>
          </>}
          <Button title="Close" secondary onPress={() => setSheet(null)} />
        </Pressable>
      </Pressable>
    </Modal>
  </>;
}
