import React, { useCallback, useMemo, useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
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
import ThemeLogo from '../ThemeLogo';
import WeeklyCoachCard from '../WeeklyCoachCard';
import CalorieRing from '../../src/components/CalorieRing';
import { getHealthStatus, readHealthSummary, type HealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { useNutrition } from '../../src/store';
import { hapticGoalCelebration, hapticTabSelect } from '../../src/utils/haptics';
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
  const size = 64;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const safe = Math.max(0, Math.min(1, fraction));
  return <View style={{ flex: 1, minWidth: 58, alignItems: 'center', gap: 4 }}>
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={32} cy={32} r={radius} stroke={C.cardInner} strokeWidth={7} fill="none" />
        <G transform="rotate(-90 32 32)">
          <Circle cx={32} cy={32} r={radius} stroke={color} strokeWidth={7} fill="none" strokeLinecap="round"
            strokeDasharray={String(circumference)} strokeDashoffset={circumference * (1 - safe)} />
        </G>
      </Svg>
      {done
        ? <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-7deg' }] }}>
            <Check color="#8A5A2B" size={15} strokeWidth={3.4} />
          </View>
        : <Text style={{ color: C.text, fontSize: 12, fontWeight: '900' }}>{Math.round(safe * 100)}%</Text>}
    </View>
    <Text style={{ color: C.text, fontSize: 11, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
    <Text style={[s.sub, { fontSize: 10, lineHeight: 13, textAlign: 'center' }]}>{value}</Text>
  </View>;
}

export default function TodayScreen() {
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
      <View style={[s.row, { alignItems: 'center', gap: 12 }]}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={2} style={{ color: C.text, fontSize: 21, lineHeight: 25, fontWeight: '900', letterSpacing: -0.5 }}>{greeting}</Text>
          {!!cuteNightLine && <Text numberOfLines={2} style={[s.sub, { fontSize: 12, lineHeight: 16 }]}>{cuteNightLine}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Open steps detail" onPress={() => setStepsOpen(true)}
          style={{ width: 132, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 10, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Footprints color={C.blue} size={16} />
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '900' }}>{steps === null ? 'Steps' : steps.toLocaleString()}</Text>
          </View>
          <Text style={[s.sub, { fontSize: 11 }]}>{steps === null ? `${HEALTH_PROVIDER_NAME} connect karo` : `goal ${stepsGoal.toLocaleString()} · ${Math.min(100, Math.round(steps / Math.max(1, stepsGoal) * 100))}%`}</Text>
          <Progress value={steps === null ? 0 : steps / Math.max(1, stepsGoal)} color={C.blue} />
          <Text style={[s.sub, { fontSize: 11 }]}>{health?.activeCalories != null ? `${Math.round(health.activeCalories)} kcal burn` : 'Detail ke liye tap karo'}</Text>
        </Pressable>
      </View>

      <Card style={{ alignItems: 'center', gap: 10 }}>
        <Text style={[s.eyebrow, { alignSelf: 'flex-start' }]}>TODAY CALORIES</Text>
        <CalorieRing consumed={total.calories} goal={goal.calories} dateKey={today} />
        <View style={[s.row, { width: '100%', flexWrap: 'wrap' }]}>
          <Text style={s.sub}>Eaten <Text style={{ color: C.text, fontWeight: '900' }}>{Math.round(total.calories).toLocaleString()} kcal</Text></Text>
          <Text style={s.sub}>Target <Text style={{ color: C.text, fontWeight: '900' }}>{goal.calories.toLocaleString()} kcal</Text></Text>
          <Text style={s.sub}>{left >= 0 ? 'Left ' : 'Over '}<Text style={{ color: left >= 0 ? C.green : C.danger, fontWeight: '900' }}>{Math.abs(left).toLocaleString()} kcal</Text></Text>
        </View>
      </Card>

      <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, textAlign: 'center', paddingHorizontal: 18 }]}>“{dailyQuote(today)}”</Text>

      <Card>
        <View style={s.row}>
          <Text style={s.label}>Today score</Text>
          <Sparkles color={C.yellow} size={19} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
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
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {targets.map(target => <TargetRing key={target.label} {...target} />)}
        </View>
      </Card>

      <BalanceBoard nutrition={scores.nutrition} activity={scores.activity}
        nutritionNote={Math.round(total.protein) + ' / ' + goal.protein + ' g protein'}
        activityNote={steps === null ? 'Steps not connected yet' : steps.toLocaleString() + ' steps today'} />

      <Card>
        <View style={[s.row, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>Fat Loss Zone</Text>
            <Text style={s.sub}>{Math.round(total.calories).toLocaleString()} eaten of {goal.calories.toLocaleString()} kcal target</Text>
          </View>
          <Text style={{ color: left >= 0 ? C.green : C.danger, fontSize: 28, fontWeight: '900' }}>{Math.abs(left).toLocaleString()}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> {left >= 0 ? 'left' : 'over'}</Text></Text>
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
          onPress={() => { void hapticTabSelect(); setBurnOpen(v => !v); }} style={s.row}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.label}>Min burn today</Text>
            <Text style={s.sub}>Grows with real steps and food eaten.</Text>
          </View>
          <Text style={{ color: C.coral, fontSize: 24, fontWeight: '900' }}>{burn ? burn.total.toLocaleString() : '—'}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}> kcal</Text></Text>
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
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <TextInput accessibilityLabel="Sleep hours" placeholder="Hours slept" placeholderTextColor={C.muted} keyboardType="decimal-pad"
            value={sleepInput} onChangeText={setSleepInput} style={[s.input, { flex: 1, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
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
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <TextInput accessibilityLabel="New routine name" placeholder="New routine" placeholderTextColor={C.muted}
            value={routineInput} onChangeText={setRoutineInput} style={[s.input, { flex: 1, backgroundColor: C.cardInner, color: C.text, borderColor: C.line }]} />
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
          style={{ flex: 1, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 20, padding: 18, gap: 9 }}>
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
              return <View key={meal.id} style={{ flexGrow: 1, flexBasis: '46%', backgroundColor: C.cardInner, borderRadius: 14, padding: 12, gap: 2 }}>
                <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>{meal.label}</Text>
                <Text style={[s.sub, { fontSize: 12 }]}>{foods.length ? Math.round(sumMacros(foods).calories).toLocaleString() + ' kcal · ' + foods.length + ' foods' : 'Not logged yet'}</Text>
              </View>;
            })}
          </View>
          <Text style={[s.sub, { fontSize: 12 }]}>Full meals live in the Nutrition tab.</Text>
        </Card>
      </Pressable>

      <View style={{ height: 96 }} />
    </Page>
    <FloatingAdd />
    <Modal visible={stepsOpen} transparent animationType="slide" onRequestClose={() => setStepsOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, gap: 12 }}>
          <View style={s.row}>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>Aaj ke steps</Text>
            <Pressable accessibilityLabel="Close steps detail" onPress={() => setStepsOpen(false)}><Text style={{ color: C.muted, fontSize: 20 }}>✕</Text></Pressable>
          </View>
          {steps === null ? (
            <Text style={[s.sub, { lineHeight: 20 }]}>{HEALTH_PROVIDER_NAME} connected nahi hai, isliye steps nahi dikh rahe. Profile me health connect karo, phir real steps yaha aayenge.</Text>
          ) : (
            <>
              <Text style={{ color: C.text, fontSize: 34, fontWeight: '900' }}>{steps.toLocaleString()} <Text style={{ color: C.muted, fontSize: 14 }}> / {stepsGoal.toLocaleString()} goal</Text></Text>
              <Progress value={steps / Math.max(1, stepsGoal)} color={C.blue} />
              <Text style={s.sub}>Distance lagbhag {stepsDistanceKm(steps, n.profile.height).toFixed(1)} km · Source {HEALTH_PROVIDER_NAME}</Text>
              <Text style={s.sub}>{health?.activeCalories != null ? `Active burn ${Math.round(health.activeCalories)} kcal` : 'Active burn health se nahi mila'}</Text>
              <Text style={[s.sub, { lineHeight: 19 }]}>Ghante wise bars aur walking session ka start end time abhi app ke health module se nahi aata. Uske liye naya app build lagega. Jhoothi session nahi dikhayenge 🐣</Text>
            </>
          )}
        </View>
      </View>
    </Modal>
    <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
      <Pressable accessibilityLabel="Close sheet" onPress={() => setSheet(null)} style={{ flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 2, borderColor: '#8A5A2B', padding: 24, paddingBottom: 36, gap: 14 }}>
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
