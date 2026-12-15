import React, { useEffect, useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Bell, CalendarRange, ChartNoAxesCombined, CircleUserRound, ImagePlus, PencilLine, Settings as SettingsIcon, ShieldCheck, Sparkles, Sprout, Target, TriangleAlert } from 'lucide-react-native';
import NativeIntegrationsCard from '../NativeIntegrationsCard';
import PixelAvatar from '../PixelAvatar';
import ProfileAvatar from '../ProfileAvatar';
import ProfilePhotoEditor from '../ProfilePhotoEditor';
import ProfileSection from '../ProfileSection';
import { COMPANION_SPRITE_ID } from '../../shared/profilePhoto';
import { IntelligenceSettings } from '../IntelligenceSettings';
import { hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { useNutrition } from '../../src/store';
import { bmi, calculateBmr, calculateDailyTargets, calculateGoals, calculateMinBurnToday } from '../../shared/nutrition';
import { localDate, shiftDate } from '../../shared/dates';
import { TdeeBreakdown } from '../../src/components/TdeeBreakdown';
import type { Profile } from '../../shared/types';
import { C, s, Page, Card, Heading, Button, Field, Progress } from '../ui';

const GOAL_FIELDS = ['displayName', 'age', 'height', 'weight', 'targetWeight', 'bodyFatPct', 'weeklyRateKg', 'dailyStepsGoal', 'sex', 'activity', 'goal'] as const;
const sameGoalProfile = (a: Profile, b: Profile) => GOAL_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));

export default function ProfileScreen() {
  const n = useNutrition();
  const [p, setP] = useState<Profile>(n.profile);
  const [savedGoalProfile, setSavedGoalProfile] = useState<Profile>(n.profile);
  const goalDirty = !sameGoalProfile(p, savedGoalProfile);
  const [message, setMessage] = useState('');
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
    minBurn = calculateMinBurnToday(p, { steps: 0 });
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
  const journeyDone = journeyTotal > 0 ? Math.min(1, Math.max(0, (startWeight - latestWeight) / (startWeight - goalWeight))) : 0;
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
  ];
  const weekStart = shiftDate(localDate(), -6);
  const hasProfilePhoto = Boolean(n.profile.profilePhotoDataUri || n.profile.profilePhotoUpdatedAt);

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
      <Heading eyebrow="BUILT AROUND YOU" title="Profile" subtitle="Your photo, journey and targets in one place." />
      <Card>
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={88} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text style={[s.title, { fontSize: 27 }]}>{n.profile.displayName}</Text>
            <Text style={s.sub}>{n.profile.age} years · {n.profile.sex === 'male' ? 'Male' : 'Female'}</Text>
            <Text style={s.sub}>{latestWeight.toFixed(1)} kg · {n.profile.height} cm · BMI {bmiValue ? bmiValue.toFixed(1) : '—'} · BMR {bmr ? `${bmr.toLocaleString()} kcal` : '—'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, flexBasis: '47%', minWidth: 0 }}>
            <Button title={n.profile.onboardingCompleted ? 'Review onboarding' : 'Complete setup'} secondary onPress={() => router.push('/onboarding')} />
          </View>
          {!n.user && (
            <View style={{ flex: 1, flexBasis: '47%', minWidth: 0 }}>
              <Button title="Sign in or create account" onPress={() => router.push('/auth')} />
            </View>
          )}
        </View>
      </Card>

      <ProfileSection id="weekly-report" title="Weekly Report" summary={`${weekStart} to ${localDate()}`} icon={<CalendarRange color={C.orange} size={22} />}>
        <Text style={s.sub}>Nutrition, activity, progress and clear actions for next week.</Text>
        <Button title="Open weekly report" onPress={() => router.push('/weekly-report' as never)} />
      </ProfileSection>

      <ProfileSection id="current-journey" title="Current Journey" summary={`${goalName} · ${Math.round(journeyDone * 100)}% of the way · goal ${goalWeight.toFixed(1)} kg`} icon={<Sprout color={C.green} size={22} />}>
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
      </ProfileSection>

      <ProfileSection id="your-stats" title="Your stats" summary={`${n.streak.current} day streak · ${n.logs.length} meals logged`} icon={<ChartNoAxesCombined color={C.blue} size={22} />}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {stats.map(([label, value, detail]) => (
            <View key={label} style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 14, gap: 3 }}>
              <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }}>{value}</Text>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>{label}</Text>
              <Text style={[s.sub, { fontSize: 11 }]}>{detail}</Text>
            </View>
          ))}
        </View>
      </ProfileSection>

      <ProfileSection id="edit-journey" title="Edit Current Journey" summary={`Protein ${proteinGoal} g · steps ${stepsGoal} · water ${waterGoal} L · sleep ${sleepHours} hours`} icon={<PencilLine color={C.purple} size={22} />}>
        <Button title="Start a new journey" secondary onPress={() => router.push('/onboarding')} />
        <View style={s.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: C.text, fontWeight: '700' }}>Dynamic Calories</Text>
            <Text style={s.sub}>Real steps raise your minimum burn for the day.</Text>
          </View>
          <Switch
            accessibilityLabel="Dynamic Calories toggle"
            value={dynamicOn}
            onValueChange={(value) => {
              void hapticStrongSelection();
              void n.updateProfile({ dynamicCalories: value });
              void n.updateAppSettings({ dynamicCalories: value });
            }}
            trackColor={{ true: C.green, false: C.line }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={C.line}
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
      </ProfileSection>

      <ProfileSection id="daily-target" title="Your daily target" summary={finalTargets ? `${finalTargets.calories.toLocaleString()} kcal · protein ${finalTargets.protein} g · carbs ${finalTargets.carbs} g · fat ${finalTargets.fat} g` : 'Add valid details to calculate your target'} badge={goalDirty ? 'Unsaved' : undefined} icon={<Target color={C.pink} size={22} />}>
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
            <Pressable key={sex} onPress={() => { void hapticTabSelect(); setP({ ...p, sex }); }} style={[s.pill, p.sex === sex && { backgroundColor: C.coral, borderColor: C.coral }]}>
              <Text style={[s.pillText, p.sex === sex && { color: C.onAccent }]}>{sex === 'male' ? 'Male' : 'Female'}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={s.sub}>How active is your day?</Text>
        <View style={{ gap: 10 }}>
          {([[1.2, 'Mostly sitting', 'Desk job or study all day', 'sitting'], [1.375, 'Lightly active', 'College, home work, some walking', 'standing'], [1.45, 'Moderately active', 'Walking daily or gym 3 to 5 days', 'walking'], [1.625, 'Very active', 'Field work or hard training most days', 'running']] as const).map(([activity, label, note, pose]) => (
            <Pressable key={activity} accessibilityRole="radio" accessibilityState={{ checked: p.activity === activity }} accessibilityLabel={label} onPress={() => { void hapticTabSelect(); setP({ ...p, activity }); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: p.activity === activity ? C.coral : C.line, backgroundColor: p.activity === activity ? C.coral : C.cardInner }}>
              <View style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <PixelAvatar spriteId={COMPANION_SPRITE_ID} size={64} pose={pose} selected={p.activity === activity} bare interactive={false} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: p.activity === activity ? C.onAccent : C.text, fontSize: 15, fontWeight: '900' }}>{label}</Text>
                <Text style={{ color: p.activity === activity ? C.onAccent : C.muted, fontSize: 12 }}>{note}</Text>
              </View>
              {p.activity === activity && (
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.onAccent, borderWidth: 1, borderColor: C.onAccent, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0, elevation: 0 }}>
                  <Text style={{ color: C.coral, fontSize: 19, fontWeight: '900' }}>✓</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>
        <Text style={s.sub}>Your focus</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {(['lose', 'maintain', 'gain'] as const).map((goal) => (
            <Pressable key={goal} onPress={() => { void hapticStrongSelection(); setP({ ...p, goal }); }} style={[s.pill, p.goal === goal && { backgroundColor: C.coral, borderColor: C.coral }]}>
              <Text style={[s.pillText, p.goal === goal && { color: C.onAccent }]}>{goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Build muscle' : 'Maintain'}</Text>
            </Pressable>
          ))}
        </View>
        <Button title={showCalculation ? 'Hide calculation detail' : 'See calculation detail'} secondary onPress={() => setShowCalculation(value => !value)} />
        {showCalculation && minBurn && <TdeeBreakdown value={minBurn} />}
        {goalDirty && (
          <View style={{ backgroundColor: C.cardInner, borderColor: C.yellow, borderWidth: 1.5, borderRadius: 16, padding: 10, gap: 8 }}>
            <Text style={s.sub}>You changed your goal settings. Save to use the new daily target.</Text>
            <Button title="Save my daily target" disabled={busy} onPress={() => void act(async () => {
              await n.updateGoals(calculateGoals(p), p);
              setSavedGoalProfile(p);
            }, 'Your goals are updated.')} />
          </View>
        )}
      </ProfileSection>

      <ProfileSection id="profile-photo" title="Profile photo" summary={hasProfilePhoto ? 'Your photo is showing in header, Social and chat' : 'Add your photo or keep your initials'} icon={<ImagePlus color={C.periwinkle} size={22} />}>
        <ProfilePhotoEditor embedded />
      </ProfileSection>
      <ProfileSection id="ai-scanner" title="AI and scanner" summary="Adaptive energy estimate and scanner settings" icon={<Sparkles color={C.lavender} size={22} />}>
        <IntelligenceSettings embedded />
      </ProfileSection>
      <ProfileSection id="reminders-health" title="Reminders and health sync" summary="Reminders, health connection, background steps and chat push" icon={<Bell color={C.yellow} size={22} />}>
        <NativeIntegrationsCard embedded />
      </ProfileSection>

      <ProfileSection id="settings" title="Settings" summary="Personal info, app settings, sources and subscription" icon={<SettingsIcon color={C.blue} size={22} />}>
        <Text style={s.sub}>Open the full Settings page for account, sources, app icon and more.</Text>
        <Button title="Open Settings" onPress={() => router.push('/settings' as never)} />
      </ProfileSection>

      <ProfileSection id="account" title="Your account" summary={n.user ? (n.user.email ?? 'Signed in') : 'Local mode · sign in to sync'} icon={<CircleUserRound color={C.green} size={22} />}>
        <Text style={s.sub}>{n.user ? n.user.email : 'You are in local mode on this device. Sign in with your Oakawol email account to sync with Oracle.'}</Text>
        {n.user ? (
          <Button title="Sign out" secondary onPress={() => void act(n.signOut, 'Signed out.')} />
        ) : (
          <>
            <Button title="Sign in with email code" onPress={() => router.push('/auth' as never)} />
            <Button title="Reset demo data" secondary onPress={() => void act(n.resetDemo, 'Demo restored.')} />
          </>
        )}
      </ProfileSection>

      {n.authKind === 'oracle' && (<>
        <ProfileSection id="privacy-reports" title="Privacy and weekly email" summary={`Weekly PDF email ${weeklyReport === null ? 'checking' : weeklyReport ? 'on' : 'off'} · private meal photos`} icon={<ShieldCheck color={C.periwinkle} size={22} />}>
          <Text style={s.label}>Your private meal photos</Text>
          <Text style={s.sub}>Meal photos you save while signed in are stored privately on the Oakawol server for your account only. Other users cannot open them. Deleting a meal removes its photo when nothing else uses it.</Text>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Weekly PDF report email</Text>
              <Text style={s.sub}>Every Monday morning we email a PDF summary of your week to {n.user?.email}.</Text>
            </View>
            <View style={{ alignItems: 'center', gap: 3 }}>
              <Switch accessibilityLabel="Weekly PDF report email switch" value={weeklyReport === true} disabled={busy || weeklyReport === null}
                onValueChange={(value) => { void hapticStrongSelection(); void act(async () => setWeeklyReport(await n.setWeeklyReportEmail(value)), 'Weekly report email setting saved.'); }}
                trackColor={{ true: C.green, false: C.line }} thumbColor="#FFFFFF" ios_backgroundColor={C.line} />
              <Text style={{ color: weeklyReport ? C.green : C.muted, fontSize: 12, fontWeight: '900' }}>{weeklyReport === null ? 'Loading' : weeklyReport ? 'On' : 'Off'}</Text>
            </View>
          </View>
        </ProfileSection>
        <ProfileSection id="danger-zone" title="Danger zone" summary="Permanently delete your account and private data" danger icon={<TriangleAlert color={C.danger} size={22} />}>
          <Text style={[s.label, { color: C.danger }]}>Delete account</Text>
          <Text style={[s.sub, { color: C.text }]}>This permanently deletes your Oakawol account, diary and private meal photos from the live server. Private backups expire within 14 days. This cannot be undone.</Text>
          {!confirmDelete ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Delete my account" disabled={busy} onPress={() => setConfirmDelete(true)}
              style={{ backgroundColor: C.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.onDanger, fontSize: 14, fontWeight: '900' }}>Delete my account</Text>
            </Pressable>
          ) : (
            <>
              <Text style={[s.sub, { color: C.danger, fontWeight: '800' }]}>Type DELETE to confirm. This cannot be undone.</Text>
              <TextInput accessibilityLabel="Type DELETE to confirm account deletion" value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" autoCorrect={false}
                placeholder="DELETE" placeholderTextColor={C.muted} style={[s.input, { borderColor: C.danger, color: C.text, backgroundColor: C.dangerSurfaceInner }]} selectionColor={C.danger} cursorColor={C.danger} />
              <Pressable accessibilityRole="button" accessibilityLabel="Permanently delete my account" disabled={busy || deleteText !== 'DELETE'}
                onPress={() => void act(async () => { await n.deleteAccount(); setConfirmDelete(false); setDeleteText(''); }, 'Your account and private photos were deleted.')}
                style={{ backgroundColor: deleteText === 'DELETE' ? C.danger : C.dangerSurfaceInner, borderWidth: 1, borderColor: C.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center' }}>
                <Text style={{ color: deleteText === 'DELETE' ? C.onDanger : C.muted, fontSize: 14, fontWeight: '900' }}>Permanently delete my account</Text>
              </Pressable>
              <Button title="Keep my account" secondary disabled={busy} onPress={() => { setConfirmDelete(false); setDeleteText(''); }} />
            </>
          )}
        </ProfileSection>
      </>)}
      {!!message && <View style={{ backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.green, borderRadius: 14, padding: 12 }}><Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text></View>}
      <View style={{ height: 64 }} />
    </Page>
  );
}
