import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, Share, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { FileText, Sprout, Star, X } from 'lucide-react-native';
import { useNutrition } from '../../src/store';
import { localDate, shiftDate, weekDates } from '../../shared/dates';
import { calculateTdee, sumMacros } from '../../shared/nutrition';
import { getBundledIndianFoods } from '../../src/services/indianFoods';
import { getHealthStatus, readHealthSummary } from '../../src/services/healthKit';
import { hapticGoalCelebration, hapticTabSelect } from '../../src/utils/haptics';
import PixelAvatar, { PIXEL_SPRITES, type PixelSpriteId } from '../PixelAvatar';
import PrivateMealPhoto from '../PrivateMealPhoto';
import { C, s, Page, Card, Heading, Button, Progress } from '../ui';

const TABS = ['Summary', 'Nutrition', 'Activity', 'Trends', 'Other areas', 'Next week'] as const;
type ReportTab = typeof TABS[number];
const FEEDBACK_KEY = 'oakawol.weeklyReport.feedback.v1';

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
  const n = useNutrition();
  const today = localDate();
  const days = useMemo(() => weekDates(today), [today]);
  const [tab, setTab] = useState<ReportTab>('Summary');
  const [stepsByDay, setStepsByDay] = useState<Record<string, number | null>>({});
  const [stepsNote, setStepsNote] = useState('Checking Apple Health for weekly steps.');
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const spriteId = PIXEL_SPRITES.some((item) => item.id === n.profile.avatarId) ? (n.profile.avatarId as PixelSpriteId) : undefined;

  const weekLogs = n.logs.filter((log) => days.includes(log.date));
  const loggedDays = days.filter((date) => weekLogs.some((log) => log.date === date));
  const totals = sumMacros(weekLogs);
  const avgCalories = loggedDays.length ? Math.round(totals.calories / loggedDays.length) : 0;
  const avgProtein = loggedDays.length ? Math.round(totals.protein / loggedDays.length) : 0;
  const proteinGoal = n.profile.proteinGoalG ?? n.goals.protein;
  const fiberGoal = n.profile.fiberGoalG ?? n.goals.fiber ?? 30;
  const waterGoal = n.profile.waterGoalMl ?? n.goals.waterMl ?? 2500;
  const weekWater = n.waterLogs.filter((log) => days.includes(log.date)).reduce((sum, log) => sum + log.amountMl, 0);
  const weekWorkouts = n.workouts.filter((workout) => days.includes(workout.date));
  const weekSleep = n.sleepLogs.filter((log) => days.includes(log.date));
  const avgSleep = weekSleep.length ? weekSleep.reduce((sum, log) => sum + log.hours, 0) / weekSleep.length : null;
  const sortedWeights = [...n.weights].sort((a, b) => a.date.localeCompare(b.date));
  const startWeight = n.profile.startWeight ?? sortedWeights[0]?.weight ?? n.profile.weight;
  const latestWeight = sortedWeights.at(-1)?.weight ?? n.profile.weight;
  const goalWeight = n.profile.targetWeight;
  const journeyPercent = Math.abs(startWeight - goalWeight) > 0
    ? Math.min(100, Math.max(0, Math.round((Math.abs(startWeight - latestWeight) / Math.abs(startWeight - goalWeight)) * 100)))
    : 100;
  let maintenance: number | null = null;
  try { maintenance = calculateTdee(n.profile); } catch { maintenance = null; }
  const estimatedFatLossKg = maintenance && loggedDays.length
    ? Math.max(0, ((maintenance - avgCalories) * loggedDays.length) / 7700)
    : null;

  const catalogue = useMemo(() => new Map(getBundledIndianFoods().map((food) => [food.name.toLowerCase(), food])), []);
  const microTotals = useMemo(() => {
    const acc: Record<string, number> = {};
    let matched = 0;
    for (const log of weekLogs) {
      const micros = catalogue.get(log.name.toLowerCase())?.micronutrients;
      if (!micros) continue;
      matched += 1;
      for (const item of MICRO_TARGETS) acc[item.key] = (acc[item.key] ?? 0) + (micros[item.key] ?? 0);
    }
    return { acc, matched };
  }, [weekLogs, catalogue]);
  const dailyFiber = loggedDays.length ? (microTotals.acc.fiber_g ?? 0) / loggedDays.length : 0;
  const lowMicros = MICRO_TARGETS.filter((item) => loggedDays.length > 0 && (microTotals.acc[item.key] ?? 0) / loggedDays.length < item.target * 0.7);
  const quietWins = MICRO_TARGETS.filter((item) => loggedDays.length > 0 && (microTotals.acc[item.key] ?? 0) / loggedDays.length >= item.target);

  const methodSplit = useMemo(() => {
    const earlierNames = new Set(n.logs.filter((log) => log.date < days[0]!).map((log) => log.name.toLowerCase()));
    let photo = 0;
    let textVoice = 0;
    let search = 0;
    let repeat = 0;
    for (const log of weekLogs) {
      if (earlierNames.has(log.name.toLowerCase())) repeat += 1;
      else if (log.source === 'ai_scan') photo += 1;
      else if (log.source === 'search' || log.source === 'barcode') search += 1;
      else textVoice += 1;
    }
    return { photo, textVoice, search, repeat };
  }, [weekLogs, n.logs, days]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await getHealthStatus(n.user?.id);
        if (!active) return;
        if (!status.enabled) {
          setStepsNote('Connect Apple Health in Settings to see real weekly steps. No steps are invented here.');
          return;
        }
        const summaries = await Promise.all(days.map((date) => readHealthSummary(date, n.user?.id).catch(() => null)));
        if (!active) return;
        const map: Record<string, number | null> = {};
        days.forEach((date, index) => { map[date] = summaries[index]?.steps ?? null; });
        setStepsByDay(map);
        setStepsNote('Steps from Apple Health.');
      } catch {
        if (active) setStepsNote('Apple Health steps could not load right now.');
      }
    })();
    return () => { active = false; };
  }, [days, n.user?.id]);

  useEffect(() => {
    void AsyncStorage.getItem(FEEDBACK_KEY).then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as { rating?: number; feedback?: string; weekEnd?: string };
        if (parsed.weekEnd === today) {
          setRating(parsed.rating ?? 0);
          setFeedback(parsed.feedback ?? '');
          setFeedbackSaved(!!parsed.rating);
        }
      } catch {
        return;
      }
    }).catch(() => undefined);
  }, [today]);

  const knownSteps = days.map((date) => stepsByDay[date]).filter((value): value is number => typeof value === 'number');
  const weeklySteps = knownSteps.reduce((sum, value) => sum + value, 0);
  const averageSteps = knownSteps.length ? Math.round(weeklySteps / knownSteps.length) : null;
  const bestSteps = knownSteps.length ? Math.max(...knownSteps) : null;

  const dayMacros = days.map((date) => ({ date, macros: sumMacros(weekLogs.filter((log) => log.date === date)), logged: weekLogs.some((log) => log.date === date) }));
  const heatRows: { label: string; ratio: (date: string) => number | null }[] = [
    { label: 'Calories', ratio: (date) => { const day = dayMacros.find((item) => item.date === date); return day?.logged ? day.macros.calories / n.goals.calories : null; } },
    { label: 'Protein', ratio: (date) => { const day = dayMacros.find((item) => item.date === date); return day?.logged ? day.macros.protein / proteinGoal : null; } },
    { label: 'Steps', ratio: (date) => typeof stepsByDay[date] === 'number' ? stepsByDay[date]! / (n.profile.dailyStepsGoal ?? 8000) : null },
    { label: 'Water', ratio: (date) => { const water = n.waterLogs.filter((log) => log.date === date).reduce((sum, log) => sum + log.amountMl, 0); return water > 0 ? water / waterGoal : null; } },
    { label: 'Workouts', ratio: (date) => weekWorkouts.some((workout) => workout.date === date) ? 1 : null },
  ];
  const heatColor = (ratio: number | null) => {
    if (ratio === null) return C.cardInner;
    if (ratio >= 0.85 && ratio <= 1.15) return C.green;
    if (ratio >= 0.6 && ratio <= 1.35) return C.yellow;
    return C.coral;
  };

  const whatMattered = [
    loggedDays.length
      ? `You logged food on ${loggedDays.length} of 7 days with ${weekLogs.length} meals. Consistency is the soil everything grows in.`
      : 'No meals were logged this week. One honest log restarts the garden.',
    avgProtein
      ? `Protein averaged ${avgProtein} g on logged days against a ${proteinGoal} g goal. ${avgProtein >= proteinGoal ? 'That protects muscle while weight moves.' : 'A protein first breakfast is the easiest lift.'}`
      : 'Protein data is missing because meals are missing.',
    weekWorkouts.length
      ? `${weekWorkouts.length} workouts added ${weekWorkouts.reduce((sum, workout) => sum + workout.calories, 0)} kcal of burn and kept training rhythm alive.`
      : 'No workouts were logged. A short walk still counts as a seed.',
  ];
  const nextActions = [
    loggedDays.length < 5 ? 'Log every meal on at least 5 days, even roughly.' : 'Keep the logging streak and add one photo meal for accuracy.',
    avgProtein < proteinGoal ? `Add about ${Math.max(10, proteinGoal - avgProtein)} g protein a day with curd, paneer, eggs, dal or whey.` : 'Hold protein steady and push fiber toward goal with fruit, salad or beans.',
    weekWorkouts.length < 3 ? 'Plan 3 short sessions in the Workouts tab before the week starts.' : 'Add one exercise for your lowest coverage muscle from Workout Analytics.',
  ];
  const confidence = loggedDays.length >= 6 ? 'High' : loggedDays.length >= 4 ? 'Medium' : loggedDays.length >= 1 ? 'Low' : 'No data yet';
  const mealMoments = weekLogs.filter((log) => log.image || log.photoId).slice(-6).reverse();
  const routineDone = n.routines.reduce((sum, routine) => sum + routine.doneDates.filter((date) => days.includes(date)).length, 0);
  const routinePossible = n.routines.length * 7;

  const reportText = [
    `Oakawol Weekly Report ${days[0]} to ${today}`,
    `Logged days ${loggedDays.length} of 7 · meals ${weekLogs.length}`,
    `Average calories ${avgCalories} kcal vs goal ${n.goals.calories} kcal`,
    `Average protein ${avgProtein} g vs goal ${proteinGoal} g`,
    `Water ${(weekWater / 1000).toFixed(1)} L this week`,
    `Workouts ${weekWorkouts.length} · burn ${weekWorkouts.reduce((sum, workout) => sum + workout.calories, 0)} kcal`,
    averageSteps ? `Average steps ${averageSteps} · weekly steps ${weeklySteps}` : 'Steps unavailable without Apple Health',
    `Weight start ${startWeight.toFixed(1)} kg · latest ${latestWeight.toFixed(1)} kg · goal ${goalWeight.toFixed(1)} kg`,
    `Next week: ${nextActions.join(' ')}`,
  ].join('\n');

  return (
    <Page>
      <Heading eyebrow="WEEKLY REPORT" title="Your week in the garden" subtitle={`${days[0]} to ${today} · computed from your real logs`} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <PixelAvatar spriteId={spriteId} seed={n.user?.id ?? n.profile.displayName} size={72} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.label}>Harvest check</Text>
            <Text style={s.sub}>{loggedDays.length} nourished days · {weekWorkouts.length} workouts · streak {n.streak.current} days. Your companion kept watch all week.</Text>
          </View>
          <Sprout color={C.green} size={28} />
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {TABS.map((item) => (
          <Pressable key={item} accessibilityLabel={`Report tab ${item}`} accessibilityState={{ selected: tab === item }} onPress={() => { void hapticTabSelect(); setTab(item); }} style={[s.pill, tab === item && { backgroundColor: C.coral }]}>
            <Text style={[s.pillText, tab === item && { color: C.onAccent }]}>{item}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'Summary' && (
        <>
          <Card>
            <Text style={s.label}>Goal check</Text>
            <Text style={s.sub}>
              {loggedDays.length === 0
                ? 'No food logs this week, so goal alignment cannot be judged honestly yet.'
                : avgCalories <= n.goals.calories
                  ? `Average logged calories ${avgCalories} kcal sit at or under your ${n.goals.calories} kcal goal. Energy alignment looks steady.`
                  : `Average logged calories ${avgCalories} kcal sit above your ${n.goals.calories} kcal goal by ${avgCalories - n.goals.calories} kcal. Small trims beat big bans.`}
            </Text>
            {maintenance && <Text style={s.sub}>Maintenance estimate {maintenance.toLocaleString()} kcal.{estimatedFatLossKg !== null && estimatedFatLossKg > 0 ? ` Estimated fat loss this week about ${estimatedFatLossKg.toFixed(2)} kg from logged days.` : ''}</Text>}
            <Text style={s.sub}>Highest leverage next: {nextActions[0]}</Text>
          </Card>
          <Card>
            <Text style={s.label}>Weight journey</Text>
            <View style={s.row}>
              <Text style={s.sub}>Start {startWeight.toFixed(1)} kg</Text>
              <Text style={[s.sub, { color: C.coral, fontWeight: '800' }]}>Latest {latestWeight.toFixed(1)} kg</Text>
              <Text style={s.sub}>Goal {goalWeight.toFixed(1)} kg</Text>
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
            <Text style={s.sub}>Average {avgProtein} g against {proteinGoal} g goal on logged days.</Text>
            <Progress value={proteinGoal ? avgProtein / proteinGoal : 0} color={C.green} />
            <Text style={s.label}>Logged calories vs goal</Text>
            <Text style={s.sub}>Average {avgCalories} kcal against {n.goals.calories} kcal goal{maintenance ? ` and ${maintenance.toLocaleString()} kcal maintenance` : ''}.</Text>
            <Progress value={n.goals.calories ? avgCalories / n.goals.calories : 0} color={C.coral} />
            <Text style={s.label}>Fiber and water</Text>
            <Text style={s.sub}>Estimated fiber {dailyFiber.toFixed(1)} g a day against {fiberGoal} g goal from matched foods. Water logged {(weekWater / 1000).toFixed(1)} L this week against {(waterGoal * 7 / 1000).toFixed(1)} L weekly goal.</Text>
            <Progress value={fiberGoal ? dailyFiber / fiberGoal : 0} color={C.yellow} />
            <Progress value={waterGoal ? weekWater / (waterGoal * 7) : 0} color={C.blue} />
          </Card>
          <Card>
            <Text style={s.label}>Micronutrient focus</Text>
            <Text style={s.sub}>Estimated from {microTotals.matched} matched logged foods. Unmatched foods cannot add micros honestly.</Text>
            {lowMicros.length === 0 && <Text style={s.sub}>{loggedDays.length ? 'Nothing sits far below target in matched foods. Lovely balance.' : 'Log meals to see micronutrient focus areas.'}</Text>}
            {lowMicros.map((item) => (
              <View key={item.key} style={s.row}>
                <Text style={s.sub}>{item.label}</Text>
                <Text style={{ color: C.coral, fontWeight: '700' }}>{((microTotals.acc[item.key] ?? 0) / Math.max(1, loggedDays.length)).toFixed(1)} of {item.target} {item.unit}</Text>
              </View>
            ))}
            <Text style={s.label}>Quiet wins</Text>
            <Text style={s.sub}>{quietWins.length ? quietWins.map((item) => item.label).join(' · ') + ' reached daily target on average.' : 'No micronutrient fully reached target yet in matched foods. Small additions count.'}</Text>
          </Card>
          <Card>
            <Text style={s.label}>Meal moments</Text>
            {mealMoments.length === 0 && <Text style={s.sub}>No meal photos this week. Photo meals appear here as little harvest cards.</Text>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {mealMoments.map((log) => (
                <View key={log.id} style={{ width: 130, gap: 6 }}>
                  <PrivateMealPhoto food={log} size={130} />
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 12 }}>{log.name}</Text>
                  <Text style={[s.sub, { fontSize: 11 }]}>{log.date} · {log.macros.calories} kcal</Text>
                </View>
              ))}
            </View>
          </Card>
        </>
      )}

      {tab === 'Activity' && (
        <Card>
          <Text style={s.label}>Steps</Text>
          {averageSteps ? (
            <>
              <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{averageSteps.toLocaleString()} average steps</Text>
              <Text style={s.sub}>Best day {bestSteps?.toLocaleString()} steps · weekly total {weeklySteps.toLocaleString()} steps across {knownSteps.length} measured days.</Text>
            </>
          ) : <Text style={s.sub}>{stepsNote}</Text>}
          <Text style={s.label}>Workouts completed</Text>
          <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{weekWorkouts.length} sessions</Text>
          <Text style={s.sub}>{weekWorkouts.reduce((sum, workout) => sum + workout.minutes, 0)} minutes · {weekWorkouts.reduce((sum, workout) => sum + workout.calories, 0)} kcal burned.</Text>
          {weekWorkouts.map((workout) => (
            <View key={workout.id} style={s.row}>
              <Text style={{ color: C.text, fontWeight: '700', flex: 1 }}>{workout.title}</Text>
              <Text style={s.sub}>{workout.date} · {workout.minutes} min</Text>
            </View>
          ))}
          {weekWorkouts.length === 0 && <Text style={s.sub}>No workouts logged this week. The Workouts tab can plan your next session.</Text>}
          <Button title="Open Workouts" secondary onPress={() => router.push('/workouts' as never)} />
        </Card>
      )}

      {tab === 'Trends' && (
        <>
          <Card>
            <Text style={s.label}>Seven day rhythm</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginLeft: 76 }}>
              {days.map((date) => <Text key={date} style={[s.sub, { flex: 1, textAlign: 'center', fontSize: 10 }]}>{date.slice(8)}</Text>)}
            </View>
            {heatRows.map((row) => (
              <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[s.sub, { width: 70 }]}>{row.label}</Text>
                {days.map((date) => (
                  <View key={`${row.label}-${date}`} style={{ flex: 1, height: 30, borderRadius: 8, backgroundColor: heatColor(row.ratio(date)), opacity: row.ratio(date) === null ? 0.55 : 0.9 }} />
                ))}
              </View>
            ))}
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
            <Text style={s.sub}>Bars show logged calories. Average {avgCalories} kcal against {n.goals.calories} kcal goal.</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 150 }}>
              {dayMacros.map((day) => (
                <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <Text style={[s.sub, { fontSize: 10 }]}>{day.logged ? day.macros.calories : '—'}</Text>
                  <View style={{ width: '100%', height: Math.max(5, Math.min(105, (day.macros.calories / Math.max(1, n.goals.calories)) * 95)), borderRadius: 6, backgroundColor: day.logged ? C.coral : C.cardInner }} />
                  <Text style={[s.sub, { fontSize: 10 }]}>{day.date.slice(5)}</Text>
                </View>
              ))}
            </View>
            <View style={{ borderTopWidth: 2, borderColor: C.green, paddingTop: 6 }}>
              <Text style={[s.sub, { color: C.green }]}>Goal line {n.goals.calories} kcal · average {avgCalories} kcal</Text>
            </View>
          </Card>
        </>
      )}

      {tab === 'Other areas' && (
        <>
          <Card>
            <Text style={s.label}>Sleep</Text>
            {avgSleep !== null ? (
              <>
                <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{avgSleep.toFixed(1)} hours average</Text>
                <Text style={s.sub}>Across {weekSleep.length} logged nights against a {n.profile.sleepGoalHours ?? 8} hour goal.</Text>
                <Progress value={avgSleep / (n.profile.sleepGoalHours ?? 8)} color={C.blue} />
              </>
            ) : <Text style={s.sub}>No sleep logged this week. Add sleep from Home recovery to see this section fill honestly.</Text>}
            <Button title="Log sleep for last night" secondary onPress={() => void n.addSleep({ date: shiftDate(today, -1), hours: n.profile.sleepGoalHours ?? 8, start: n.profile.sleepStart, end: n.profile.sleepEnd })} />
          </Card>
          <Card>
            <Text style={s.label}>Routines</Text>
            {n.routines.length === 0 ? (
              <Text style={s.sub}>No routines yet. Small daily routines like a morning walk or vitamins can live here.</Text>
            ) : (
              <>
                <Text style={s.sub}>{routineDone} of {routinePossible} routine checks done this week.</Text>
                <Progress value={routinePossible ? routineDone / routinePossible : 0} color={C.green} />
                {n.routines.map((routine) => (
                  <View key={routine.id} style={s.row}>
                    <Text style={{ color: C.text, fontWeight: '700', flex: 1 }}>{routine.name}{routine.time ? ` · ${routine.time}` : ''}</Text>
                    <Text style={s.sub}>{routine.doneDates.filter((date) => days.includes(date)).length} of 7 days</Text>
                  </View>
                ))}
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
                <Pressable key={star} accessibilityLabel={`Rate ${star} stars`} onPress={() => { void hapticGoalCelebration(); setRating(star); setFeedbackSaved(false); }} style={{ padding: 6 }}>
                  <Star color={star <= rating ? C.yellow : C.muted} fill={star <= rating ? C.yellow : 'transparent'} size={30} />
                </Pressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel="Optional report feedback"
              placeholder="Optional feedback"
              placeholderTextColor={C.muted}
              value={feedback}
              onChangeText={(value) => { setFeedback(value); setFeedbackSaved(false); }}
              multiline
              style={[s.input, { minHeight: 76, textAlignVertical: 'top' }]}
            />
            <Button title={feedbackSaved ? 'Feedback saved. Thank you' : 'Send feedback'} disabled={!rating || feedbackSaved} onPress={() => {
              void AsyncStorage.setItem(FEEDBACK_KEY, JSON.stringify({ rating, feedback, weekEnd: today }))
                .then(() => setFeedbackSaved(true));
            }} />
            {feedbackSaved && <Text style={s.sub}>Thanks. Your rating stays on this device with this week report.</Text>}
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
            <Button title="View PDF report" onPress={() => { void hapticTabSelect(); setReportOpen(true); }} />
          </Card>
        </>
      )}

      <Modal visible={reportOpen} transparent animationType="slide" onRequestClose={() => setReportOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end', padding: 14 }}>
          <Card style={{ maxHeight: '90%' }}>
            <View style={s.row}>
              <Text style={s.label}>Weekly report summary</Text>
              <Pressable accessibilityLabel="Close report" onPress={() => setReportOpen(false)}><X color={C.muted} size={22} /></Pressable>
            </View>
            <Text style={[s.sub, { color: C.text, lineHeight: 23 }]}>{reportText}</Text>
            <Text style={s.sub}>This build has no in app PDF printer library, so sharing sends this exact text summary. The Monday email remains the PDF route for signed in accounts.</Text>
            <Button title="Share report summary" onPress={() => void Share.share({ message: reportText })} />
          </Card>
        </View>
      </Modal>
    </Page>
  );
}
