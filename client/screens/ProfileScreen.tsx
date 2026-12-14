import React, { useEffect, useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { CalendarRange, ChevronRight, Settings as SettingsIcon, TriangleAlert } from 'lucide-react-native';
import NativeIntegrationsCard from '../NativeIntegrationsCard';
import AppIconPicker from '../AppIconPicker';
import PixelAvatar from '../PixelAvatar';
import PixelAvatarPicker, { useUserPixelSprite } from '../PixelAvatarPicker';
import { IntelligenceSettings } from '../IntelligenceSettings';
import { THEME_OPTIONS, useAppTheme } from '../../src/theme/ThemeContext';
import { hapticGoalCelebration, hapticTabSelect } from '../../src/utils/haptics';
import { useNutrition } from '../../src/store';
import { bmi, calculateBmr, calculateDailyTargets, calculateGoals, calculateMinBurnToday } from '../../shared/nutrition';
import { localDate, shiftDate } from '../../shared/dates';
import { workoutReps, workoutVolume } from '../../shared/workouts';
import { TdeeBreakdown } from '../../src/components/TdeeBreakdown';
import type { Profile } from '../../shared/types';
import { C, s, Page, Card, Heading, Button, Field, Progress } from '../ui';

const GOAL_FIELDS = ['displayName', 'age', 'height', 'weight', 'targetWeight', 'bodyFatPct', 'weeklyRateKg', 'dailyStepsGoal', 'sex', 'activity', 'goal'] as const;
const sameGoalProfile = (a: Profile, b: Profile) => GOAL_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));

export default function ProfileScreen() {
  const n = useNutrition();
  const { mode, colors, setMode } = useAppTheme();
  const [p, setP] = useState<Profile>(n.profile);
  const [savedGoalProfile, setSavedGoalProfile] = useState<Profile>(n.profile);
  const goalDirty = !sameGoalProfile(p, savedGoalProfile);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [showCalculation, setShowCalculation] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState<boolean | null>(null);
  const [fatLossRate, setFatLossRate] = useState(String(n.profile.weeklyRateKg ?? 0.5));
  const [proteinGoal, setProteinGoal] = useState(String(n.profile.proteinGoalG ?? n.goals.protein));
  const [fiberGoal, setFiberGoal] = useState(String(n.profile.fiberGoalG ?? n.goals.fiber ?? 30));
  const [stepsGoal, setStepsGoal] = useState(String(n.profile.dailyStepsGoal ?? 8000));
  const [waterGoal, setWaterGoal] = useState(String(((n.profile.waterGoalMl ?? n.goals.waterMl ?? 2500) / 1000).toFixed(2)));
  const [sleepStart, setSleepStart] = useState(n.profile.sleepStart ?? '11:00 PM');
  const [sleepEnd, setSleepEnd] = useState(n.profile.sleepEnd ?? '7:00 AM');
  const [sleepHours, setSleepHours] = useState(String(n.profile.sleepGoalHours ?? 8));
  const [weightGoal, setWeightGoal] = useState(String(n.profile.targetWeight));
  const dynamicOn = n.profile.dynamicCalories ?? n.appSettings.dynamicCalories;

  useEffect(() => {
    if (n.authKind === 'oracle') void n.weeklyReportEmail().then(setWeeklyReport).catch(() => setWeeklyReport(null));
  }, [n.authKind]);

  useEffect(() => {
    if (!goalDirty && !sameGoalProfile(n.profile, savedGoalProfile)) {
      setP(n.profile);
      setSavedGoalProfile(n.profile);
    }
  }, [goalDirty, n.profile, savedGoalProfile]);

  let finalTargets: ReturnType<typeof calculateDailyTargets> | null = null;
  let minBurn: ReturnType<typeof calculateMinBurnToday> | null = null;
  try {
    finalTargets = calculateDailyTargets(p);
    minBurn = calculateMinBurnToday(p, { steps: 0, cardioKcal: 0, strengthKcal: 0 });
  } catch {
    finalTargets = null;
    minBurn = null;
  }
  let bmr: number | null = null;
  let bmiValue: number | null = null;
  try {
    bmr = calculateBmr(n.profile);
    bmiValue = bmi(n.profile);
  } catch {
    bmr = null;
  }

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await fn();
      setMessage(typeof result === 'string' ? result : success);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const latestWeight = [...n.weights].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.weight ?? n.profile.weight;
  const startWeight = n.profile.startWeight ?? [...n.weights].sort((a, b) => a.date.localeCompare(b.date))[0]?.weight ?? n.profile.weight;
  const goalWeight = n.profile.targetWeight;
  const journeyTotal = Math.abs(startWeight - goalWeight);
  const journeyDone = journeyTotal > 0 ? Math.min(1, Math.max(0, Math.abs(startWeight - latestWeight) / journeyTotal)) : 0;
  const weeklyRate = n.profile.weeklyRateKg ?? 0.5;
  const remainingKg = Math.abs(latestWeight - goalWeight);
  const expectedGoalDate = weeklyRate > 0 && remainingKg > 0.05
    ? shiftDate(localDate(), Math.ceil((remainingKg / weeklyRate) * 7))
    : null;
  const goalName = n.profile.goal === 'lose' ? 'Lose weight journey' : n.profile.goal === 'gain' ? 'Build muscle journey' : 'Maintain and feel great';
  const firstMealDate = [...n.logs].sort((a, b) => a.date.localeCompare(b.date))[0]?.date;
  const stats: [string, string, string][] = [
    ['Longest streak', `${n.streak.longest} days`, `Current ${n.streak.current} days`],
    ['Meals logged', String(n.logs.length), firstMealDate ? `First meal ${firstMealDate}` : 'No meals yet'],
    ['Calories consumed', `${Math.round(n.logs.reduce((sum, log) => sum + log.macros.calories, 0)).toLocaleString()} kcal`, 'All time from your diary'],
    ['Protein consumed', `${Math.round(n.logs.reduce((sum, log) => sum + log.macros.protein, 0)).toLocaleString()} g`, 'All time from your diary'],
    ['Workout days', String(new Set(n.workouts.map((workout) => workout.date)).size), `${n.workouts.length} sessions total`],
    ['Volume lifted', `${Math.round(n.workouts.reduce((sum, workout) => sum + workoutVolume(workout), 0)).toLocaleString()} kg`, 'Reps times weight'],
    ['Reps completed', String(n.workouts.reduce((sum, workout) => sum + workoutReps(workout), 0)), 'Across strength sessions'],
  ];
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const weekStart = shiftDate(localDate(), -6);

  const saveJourney = () => void act(async () => {
    const patch: Partial<Profile> = {
      weeklyRateKg: Math.min(1, Math.max(0.05, Number(fatLossRate) || 0.5)),
      proteinGoalG: Math.max(20, Math.round(Number(proteinGoal) || n.goals.protein)),
      fiberGoalG: Math.max(5, Math.round(Number(fiberGoal) || 30)),
      dailyStepsGoal: Math.max(0, Math.round(Number(stepsGoal) || 8000)),
      waterGoalMl: Math.max(250, Math.round((Number(waterGoal) || 2.5) * 1000)),
      sleepStart,
      sleepEnd,
      sleepGoalHours: Math.min(14, Math.max(3, Number(sleepHours) || 8)),
      targetWeight: Math.max(30, Number(weightGoal) || n.profile.targetWeight),
    };
    await n.updateProfile(patch);
    setP({ ...p, ...patch });
  }, 'Journey targets saved.');

  return (
    <Page>
      <Heading eyebrow="BUILT AROUND YOU" title="Profile" subtitle="Your journey, your targets and your cozy companion." />
      <Card>
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <PixelAvatar spriteId={spriteId} seed={n.user?.id ?? n.profile.displayName} size={88} />
          <View style={{ flex: 1, minWidth: 200, gap: 4 }}>
            <Text style={[s.title, { fontSize: 27 }]}>{n.profile.displayName}</Text>
            <Text style={s.sub}>{n.profile.age} years · {n.profile.sex === 'male' ? 'Male' : 'Female'}</Text>
            <Text style={s.sub}>{latestWeight.toFixed(1)} kg · {n.profile.height} cm · BMI {bmiValue ? bmiValue.toFixed(1) : '—'} · BMR {bmr ? `${bmr.toLocaleString()} kcal` : '—'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Button title={n.profile.onboardingCompleted ? 'Review onboarding' : 'Complete setup'} secondary onPress={() => router.push('/onboarding')} />
          </View>
          {!n.user && (
            <View style={{ flex: 1, minWidth: 160 }}>
              <Button title="Sign in or create account" onPress={() => router.push('/auth')} />
            </View>
          )}
        </View>
      </Card>

      <Pressable accessibilityLabel="Open weekly report" onPress={() => { void hapticTabSelect(); router.push('/weekly-report' as never); }}>
        <Card>
          <View style={s.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <CalendarRange color={C.coral} size={26} />
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Weekly Report</Text>
                <Text style={s.sub}>{weekStart} to {localDate()} · summary, nutrition, activity and next week actions</Text>
              </View>
            </View>
            <ChevronRight color={C.muted} size={20} />
          </View>
        </Card>
      </Pressable>

      <Card>
        <Text style={s.label}>Current Journey</Text>
        <Text style={[s.title, { fontSize: 24 }]}>{goalName}</Text>
        <View style={{ gap: 8 }}>
          <View style={s.row}>
            <Text style={s.sub}>Start {startWeight.toFixed(1)} kg</Text>
            <Text style={[s.sub, { color: C.coral, fontWeight: '800' }]}>Now {latestWeight.toFixed(1)} kg</Text>
            <Text style={s.sub}>Goal {goalWeight.toFixed(1)} kg</Text>
          </View>
          <Progress value={journeyDone} color={C.coral} />
          <Text style={s.sub}>
            {Math.round(journeyDone * 100)}% of the way
            {expectedGoalDate ? ` · expected goal date ${expectedGoalDate} at ${weeklyRate} kg per week` : remainingKg <= 0.05 ? ' · goal reached, amazing work' : ''}
          </Text>
        </View>
        <Text style={s.sub}>Daily targets now: {n.goals.calories} kcal · protein {n.goals.protein} g · carbs {n.goals.carbs} g · fat {n.goals.fat} g</Text>
      </Card>

      <Card>
        <Text style={s.label}>Your stats</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {stats.map(([label, value, detail]) => (
            <View key={label} style={{ flexGrow: 1, minWidth: 145, backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 3 }}>
              <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }}>{value}</Text>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>{label}</Text>
              <Text style={[s.sub, { fontSize: 11 }]}>{detail}</Text>
            </View>
          ))}
        </View>
      </Card>

      <Card>
        <Text style={s.label}>Edit Current Journey</Text>
        <Button title="Start a new journey" secondary onPress={() => router.push('/onboarding')} />
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '700' }}>Dynamic Calories</Text>
            <Text style={s.sub}>Workout and activity burn raises your eating target for the day.</Text>
          </View>
          <Switch
            accessibilityLabel="Dynamic Calories toggle"
            value={dynamicOn}
            onValueChange={(value) => {
              void hapticGoalCelebration();
              void n.updateProfile({ dynamicCalories: value });
              void n.updateAppSettings({ dynamicCalories: value });
            }}
            trackColor={{ true: C.coral, false: C.cardInner }}
            thumbColor={C.text}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Field label="Fat loss target kg per week" value={fatLossRate} onChange={setFatLossRate} keyboard />
          <Field label="Protein goal g" value={proteinGoal} onChange={setProteinGoal} keyboard />
          <Field label="Fiber goal g" value={fiberGoal} onChange={setFiberGoal} keyboard />
          <Field label="Steps goal" value={stepsGoal} onChange={setStepsGoal} keyboard />
          <Field label="Water goal litres" value={waterGoal} onChange={setWaterGoal} keyboard />
          <Field label="Weight goal kg" value={weightGoal} onChange={setWeightGoal} keyboard />
          <Field label="Sleep start" value={sleepStart} onChange={setSleepStart} />
          <Field label="Sleep end" value={sleepEnd} onChange={setSleepEnd} />
          <Field label="Sleep goal hours" value={sleepHours} onChange={setSleepHours} keyboard />
        </View>
        <Button title="Save journey targets" disabled={busy} onPress={saveJourney} />
      </Card>

      <Card>
        <Text style={s.label}>Your daily target</Text>
        {finalTargets ? <View style={{ gap: 4 }}><Text style={{ color: C.coral, fontSize: 34, fontWeight: '900' }}>{finalTargets.calories.toLocaleString()} kcal</Text><Text style={s.sub}>Protein {finalTargets.protein} g · Carbs {finalTargets.carbs} g · Fat {finalTargets.fat} g · Fiber {finalTargets.fiber ?? 30} g · Water {((finalTargets.waterMl ?? 2500) / 1000).toFixed(1)} L · Steps {(p.dailyStepsGoal ?? 8000).toLocaleString()}</Text></View> : <Text style={s.sub}>Enter valid details to see your daily target.</Text>}
        <Field label="Display name" value={p.displayName} onChange={(displayName) => setP({ ...p, displayName })} />
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          {(['age', 'height', 'weight', 'targetWeight'] as const).map((key) => (
            <Field
              key={key}
              label={{ age: 'Age', height: 'Height (cm)', weight: 'Weight (kg)', targetWeight: 'Target weight (kg)' }[key]}
              value={String(p[key])}
              onChange={(value) => setP({ ...p, [key]: value === '' ? 0 : Number(value) })}
              keyboard
            />
          ))}
        </View>
        <Field label="Body fat percent optional" value={p.bodyFatPct === undefined ? '' : String(p.bodyFatPct)} onChange={(value) => setP({ ...p, bodyFatPct: value.trim() ? Number(value) : undefined })} keyboard />
        <Field label="Weekly rate kg per week optional" value={p.weeklyRateKg === undefined ? '' : String(p.weeklyRateKg)} onChange={(value) => setP({ ...p, weeklyRateKg: value.trim() ? Number(value) : undefined })} keyboard />
        <Field label="Daily steps goal" value={String(p.dailyStepsGoal ?? 8000)} onChange={(value) => setP({ ...p, dailyStepsGoal: value.trim() ? Number(value) : undefined })} keyboard />
        
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['male', 'female'] as const).map((sex) => (
            <Pressable key={sex} onPress={() => { void hapticTabSelect(); setP({ ...p, sex }); }} style={[s.pill, p.sex === sex && { backgroundColor: C.coral }]}>
              <Text style={[s.pillText, p.sex === sex && { color: C.onAccent }]}>{sex === 'male' ? 'Male' : 'Female'}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={s.sub}>How active is your day?</Text>
        <View style={{ gap: 10 }}>
          {([[1.2, 'Mostly sitting', 'Desk job or study all day', 'sitting'], [1.375, 'Lightly active', 'College, home work, some walking', 'standing'], [1.45, 'Moderately active', 'Walking daily or gym 3 to 5 days', 'walking'], [1.625, 'Very active', 'Field work or hard training most days', 'running']] as const).map(([activity, label, note, pose]) => (
            <Pressable key={activity} accessibilityRole="radio" accessibilityState={{ checked: p.activity === activity }} accessibilityLabel={label} onPress={() => { void hapticTabSelect(); setP({ ...p, activity }); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: p.activity === activity ? 2.5 : 1.5, borderColor: p.activity === activity ? '#8A5A2B' : C.line, backgroundColor: p.activity === activity ? '#FFF1CF' : C.cardInner }}>
              <View style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: p.activity === activity ? '#FFF8EC' : C.card, borderWidth: 1, borderColor: p.activity === activity ? '#D9A441' : C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <PixelAvatar spriteId={spriteId} size={64} pose={pose} selected={p.activity === activity} bare interactive={false} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: p.activity === activity ? '#4A2E18' : C.text, fontSize: 15, fontWeight: '900' }}>{label}</Text>
                <Text style={{ color: p.activity === activity ? '#7C5846' : C.muted, fontSize: 12 }}>{note}</Text>
              </View>
              {p.activity === activity && (
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#8A5A2B', borderWidth: 2.5, borderColor: '#FFF1CF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }], shadowColor: '#5B3A1E', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 4, elevation: 4 }}>
                  <Text style={{ color: '#FFF8EC', fontSize: 19, fontWeight: '900' }}>✓</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>
        <Text style={s.sub}>Your focus</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {(['lose', 'maintain', 'gain'] as const).map((goal) => (
            <Pressable key={goal} onPress={() => { void hapticTabSelect(); setP({ ...p, goal }); }} style={[s.pill, p.goal === goal && { backgroundColor: C.coral }]}>
              <Text style={[s.pillText, p.goal === goal && { color: C.onAccent }]}>{goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Build muscle' : 'Maintain'}</Text>
            </Pressable>
          ))}
        </View>
        <Button title={showCalculation ? 'Hide calculation detail' : 'See calculation detail'} secondary onPress={() => setShowCalculation(value => !value)} />
        {showCalculation && minBurn && <TdeeBreakdown value={minBurn} />}
        {goalDirty && (
          <View style={{ backgroundColor: C.cardInner, borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 16, padding: 10, gap: 8 }}>
            <Text style={s.sub}>You changed your goal settings. Save to use the new daily target.</Text>
            <Button title="Save my daily target" disabled={busy} onPress={() => void act(async () => {
              await n.updateGoals(calculateGoals(p), p);
              setSavedGoalProfile(p);
            }, 'Your goals are updated.')} />
          </View>
        )}
      </Card>

      <PixelAvatarPicker seed={n.user?.id ?? n.profile.displayName} />
      <IntelligenceSettings />
      <NativeIntegrationsCard />
      <AppIconPicker />

      <Card>
        <Text style={[s.label, { color: colors.text }]}>Appearance</Text>
        <Text style={[s.sub, { color: colors.muted }]}>Default is Stardew Night. Switch anytime. More choices live in Settings.</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {THEME_OPTIONS.map((theme) => (
            <Pressable key={theme.id} onPress={() => { void hapticGoalCelebration(); void setMode(theme.id); void n.updateAppSettings({ theme: theme.id }); }} style={[s.pill, { backgroundColor: mode === theme.id ? colors.coral : colors.cardInner, borderWidth: 1, borderColor: mode === theme.id ? colors.coral : colors.line }]}>
              <Text style={[s.pillText, { color: mode === theme.id ? colors.onAccent : colors.text }]}>{theme.label}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Pressable accessibilityLabel="Open settings" onPress={() => { void hapticTabSelect(); router.push('/settings' as never); }}>
        <Card>
          <View style={s.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <SettingsIcon color={C.coral} size={24} />
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Settings</Text>
                <Text style={s.sub}>Personal info, app settings, sources, subscription and more</Text>
              </View>
            </View>
            <ChevronRight color={C.muted} size={20} />
          </View>
        </Card>
      </Pressable>

      <Card>
        <Text style={s.label}>{n.user ? 'Your account' : 'Make your progress go with you'}</Text>
        <Text style={s.sub}>{n.user ? n.user.email : n.configured ? 'Sign in to sync your meals and goals across devices.' : 'You are in local mode on this device. Sign in with your Oakawol email account from the sign in screen to sync.'}</Text>
        {n.user ? (
          <Button title="Sign out" secondary onPress={() => void act(n.signOut, 'Signed out.')} />
        ) : n.configured ? (
          <>
            <Field label="Email" value={email} onChange={setEmail} />
            <View style={{ gap: 8 }}>
              <Text style={s.sub}>Password</Text>
              <TextInput accessibilityLabel="Password" secureTextEntry style={s.input} value={password} onChangeText={setPassword} />
            </View>
            <Button title={signup ? 'Create account' : 'Sign in'} disabled={busy} onPress={() => void act(() => signup ? n.signUp(email, password) : n.signIn(email, password), signup ? 'Check your email to confirm your account.' : 'Welcome back.')} />
            <Pressable onPress={() => setSignup(!signup)}>
              <Text style={{ color: C.coral, fontSize: 13 }}>{signup ? 'Already have an account? Sign in' : 'New here? Create an account'}</Text>
            </Pressable>
          </>
        ) : (
          <Button title="Reset demo data" secondary onPress={() => void act(n.resetDemo, 'Demo restored.')} />
        )}
      </Card>

      {n.authKind === 'oracle' && (<>
        <Card>
          <Text style={s.label}>Your private meal photos</Text>
          <Text style={s.sub}>Meal photos you save while signed in are stored privately on the Oakawol server for your account only. Other users cannot open them. Deleting a meal removes its photo when nothing else uses it.</Text>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Weekly PDF report email</Text>
              <Text style={s.sub}>Every Monday morning we email a PDF summary of your week to {n.user?.email}.</Text>
            </View>
            <View style={{ alignItems: 'center', gap: 3 }}>
              <Switch accessibilityLabel="Weekly PDF report email switch" value={weeklyReport === true} disabled={busy || weeklyReport === null}
                onValueChange={(value) => void act(async () => setWeeklyReport(await n.setWeeklyReportEmail(value)), 'Weekly report email setting saved.')}
                trackColor={{ true: '#2E7D32', false: C.cardInner }} thumbColor={C.text} />
              <Text style={{ color: weeklyReport ? '#2E7D32' : C.muted, fontSize: 12, fontWeight: '900' }}>{weeklyReport === null ? 'Loading' : weeklyReport ? 'On' : 'Off'}</Text>
            </View>
          </View>
        </Card>
        <Card style={{ borderColor: C.danger, borderWidth: 2, backgroundColor: '#2A1116', shadowColor: C.danger, shadowOpacity: 0.45 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TriangleAlert color={C.danger} size={26} />
            <Text style={[s.label, { color: C.danger, fontSize: 19 }]}>Danger zone</Text>
          </View>
          <Text style={[s.label, { color: '#FFD7D7' }]}>Delete account</Text>
          <Text style={[s.sub, { color: '#F3C6C6' }]}>This permanently deletes your Oakawol account, diary and private meal photos from the live server. Private backups expire within 14 days. This cannot be undone.</Text>
          {!confirmDelete ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Delete my account" disabled={busy} onPress={() => setConfirmDelete(true)}
              style={{ backgroundColor: C.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '900' }}>Delete my account</Text>
            </Pressable>
          ) : (
            <>
              <Text style={[s.sub, { color: '#FFD7D7', fontWeight: '800' }]}>Type DELETE to confirm. This cannot be undone.</Text>
              <TextInput accessibilityLabel="Type DELETE to confirm account deletion" value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" autoCorrect={false}
                placeholder="DELETE" placeholderTextColor={C.muted} style={[s.input, { borderColor: C.danger, color: '#FFFFFF', backgroundColor: '#1A0B0F' }]} />
              <Pressable accessibilityRole="button" accessibilityLabel="Permanently delete my account" disabled={busy || deleteText !== 'DELETE'}
                onPress={() => void act(async () => { await n.deleteAccount(); setConfirmDelete(false); setDeleteText(''); }, 'Your account and private photos were deleted.')}
                style={{ backgroundColor: deleteText === 'DELETE' ? C.danger : C.cardInner, borderRadius: 12, paddingVertical: 14, alignItems: 'center', opacity: deleteText === 'DELETE' ? 1 : 0.55 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '900' }}>Permanently delete my account</Text>
              </Pressable>
              <Button title="Keep my account" secondary disabled={busy} onPress={() => { setConfirmDelete(false); setDeleteText(''); }} />
            </>
          )}
        </Card>
      </>)}
      {!!message && <Text accessibilityRole="alert" style={s.sub}>{message}</Text>}
    </Page>
  );
}
