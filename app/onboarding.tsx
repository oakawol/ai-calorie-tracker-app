import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Flame, Heart, Sprout, TrendingUp } from 'lucide-react-native';
import type { ActivityLevel, Profile } from '../shared/types';
import { calculateDailyTargets, calculateHybridBMR } from '../shared/algorithms';
import { useNutrition } from '../src/store';
import { hapticTabSelect } from '../src/utils/haptics';
import { Button, C, Card, Field, Page, s } from '../client/ui';

const TITLES = ['What brings you here?', 'Set your direction.', 'A little about you.', 'Find your everyday pace.', 'A little more precision.', 'Your starting point.'];
const ACTIVITIES: readonly [ActivityLevel, string, string][] = [[1.2, 'Mostly sitting', 'Desk days, with little planned exercise'], [1.375, 'Lightly active', 'Light exercise around 1–3 days a week'], [1.55, 'Moderately active', 'Exercise around 3–5 days a week'], [1.725, 'Very active', 'Hard exercise around 6–7 days a week'], [1.9, 'Extra active', 'Physical work and demanding training']];
const numeric = (value: string, low: number, high: number) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= low && Number(value) <= high;

export default function OnboardingScreen() {
  const n = useNutrition(); const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [goal, setGoal] = useState<Profile['goal']>('lose'); const [target, setTarget] = useState(''); const [rate, setRate] = useState(.5);
  const [name, setName] = useState(''); const [age, setAge] = useState(''); const [height, setHeight] = useState(''); const [weight, setWeight] = useState('');
  const [sex, setSex] = useState<Profile['sex']>('male'); const [activity, setActivity] = useState<ActivityLevel>(1.55); const [bodyFat, setBodyFat] = useState('');
  const owner = n.user?.id ?? 'guest'; const initialized = useRef<string | null>(null);
  useEffect(() => {
    if (!n.ready || initialized.current === owner) return;
    initialized.current = owner;
    setStep(0); setError('');
    if (n.profile.onboardingCompleted) {
      const p = n.profile; setGoal(p.goal); setTarget(String(p.targetWeight)); setRate(p.weeklyRateKg || .5); setName(p.displayName);
      setAge(String(p.age)); setHeight(String(p.height)); setWeight(String(p.weight)); setSex(p.sex); setActivity(p.activity); setBodyFat(p.bodyFatPct === undefined ? '' : String(p.bodyFatPct));
    } else {setGoal('lose'); setTarget(''); setRate(.5); setName(''); setAge(''); setHeight(''); setWeight(''); setSex('male'); setActivity(1.55); setBodyFat('');}
  }, [n.ready, n.profile, owner]);
  const profile: Profile = {displayName: name.trim(), age: Number(age), height: Number(height), weight: Number(weight), targetWeight: goal === 'maintain' ? Number(weight) : Number(target), sex, activity, goal, weeklyRateKg: goal === 'maintain' ? 0 : rate, bodyFatPct: bodyFat.trim() ? Number(bodyFat) : undefined, onboardingCompleted: true};
  let targets: ReturnType<typeof calculateDailyTargets> | null = null; let bmr: number | null = null;
  try { targets = calculateDailyTargets(profile); bmr = calculateHybridBMR(profile); } catch { /* Inputs are validated before the review step. */ }
  const choose = (action: () => void) => { void hapticTabSelect(); action(); setError(''); };
  const validate = () => {
    if (step === 1 && goal !== 'maintain' && !numeric(target, 30, 400)) return 'Enter a target weight between 30 and 400 kg.';
    if (step === 2) {
      if (!name.trim() || name.trim().length > 100) return 'Enter your name (up to 100 characters).';
      if (!numeric(age, 18, 100) || !Number.isInteger(Number(age))) return 'Enter an adult age between 18 and 100.';
      if (!numeric(height, 100, 250)) return 'Enter a height between 100 and 250 cm.';
      if (!numeric(weight, 30, 400)) return 'Enter a weight between 30 and 400 kg.';
      if (goal === 'lose' && Number(target) >= Number(weight)) return 'For weight loss, choose a target below your current weight. Go back to adjust it.';
      if (goal === 'gain' && Number(target) <= Number(weight)) return 'For weight gain, choose a target above your current weight. Go back to adjust it.';
    }
    if (step === 4 && bodyFat.trim() && !numeric(bodyFat, 5, 60)) return 'Enter body fat between 5 and 60%, or leave it blank.';
    return '';
  };
  const next = () => { const message = validate(); if (message) {setError(message); return;} choose(() => setStep(value => Math.min(5, value + 1))); };
  const finish = async () => {
    if (!targets || busy || !n.ready) return; setBusy(true); setError('');
    try { await n.completeOnboarding(profile); router.replace('/'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Your goals could not be saved. Please try again.'); }
    finally {setBusy(false);}
  };
  if (!n.ready) return <View style={{flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center'}}><ActivityIndicator color={C.coral}/></View>;
  return <KeyboardAvoidingView style={{flex: 1, backgroundColor: C.bg, paddingTop: insets.top}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><Page><View style={{width: '100%', maxWidth: 570, alignSelf: 'center', gap: 24, paddingTop: 12}}>
    <View style={[s.row, {flexWrap: 'wrap'}]}><Text style={{color: C.text, fontSize: 29, fontWeight: '700', letterSpacing: -1.2}}>reshape<Text style={{color: C.coral}}>.</Text></Text><Pressable accessibilityRole="button" onPress={() => {void hapticTabSelect(); router.push('/auth');}}><Text style={{color: C.coral, fontSize: 12}}>{n.user ? 'Your account is connected' : 'Already have an account? Sign in'}</Text></Pressable></View>
    <View style={{gap: 12}}><View style={s.row}><Text style={s.eyebrow}>A PLAN THAT FITS YOUR LIFE</Text><Text style={s.sub}>{step + 1} of 6</Text></View><View style={{flexDirection: 'row', gap: 6}}>{TITLES.map((_, index) => <View key={index} style={{flex: 1, height: 4, borderRadius: 4, backgroundColor: index <= step ? C.coral : '#282831'}}/>)}</View></View>
    <View style={{gap: 9}}><Text style={[s.title, {fontSize: 31}]}>{TITLES[step]}</Text><Text style={s.sub}>{['Start with your focus. You can change it as life changes.', 'Choose a gradual pace. Your calorie target will stay within our planning limits.', 'We use these details to estimate your daily energy needs.', 'Choose the description closest to a typical week.', 'Body fat is optional. A reliable estimate lets us use your lean body mass.', 'A flexible plan for your next chapter. You can adjust it in Profile.'][step]}</Text></View>
    <Card>
      {step === 0 && <>{([['lose', 'Lose weight', 'Build a steady, sustainable rhythm.', Sprout], ['maintain', 'Maintain weight', 'Stay nourished and feel your best.', Heart], ['gain', 'Gain weight', 'Fuel strength and gradual growth.', TrendingUp]] as const).map(([value, title, description, Icon]) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{checked: goal === value}} onPress={() => choose(() => {setGoal(value); if (value === 'gain') setRate(.25);})} style={{borderRadius: 15, padding: 17, borderWidth: 1, borderColor: goal === value ? '#FF6B4A80' : C.line, backgroundColor: goal === value ? '#FF6B4A0D' : '#0F0F16', gap: 8}}><View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}><Icon color={goal === value ? C.coral : C.muted} size={21}/><Text style={[s.label, {flex: 1, fontSize: 15}]}>{title}</Text>{goal === value && <Check color={C.coral} size={17}/>}</View><Text style={[s.sub, {fontSize: 12}]}>{description}</Text></Pressable>)}</>}
      {step === 1 && (goal === 'maintain' ? <><Text style={s.label}>Stay in your rhythm.</Text><Text style={s.sub}>Your target will match the current weight you enter next. No weekly weight change is planned.</Text></> : <><Field label="Target weight (kg)" value={target} onChange={setTarget} keyboard/><Text style={[s.label, {fontSize: 14, marginTop: 8}]}>Weekly rate</Text><View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>{[.25, .5, .75, 1].map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value + ' kg per week'} accessibilityState={{checked: rate === value}} onPress={() => choose(() => setRate(value))} style={[s.pill, rate === value && {backgroundColor: '#FF6B4A22', borderColor: '#FF6B4A50', borderWidth: 1}]}><Text style={[s.pillText, rate === value && {color: C.coral}]}>{value} kg / week</Text></Pressable>)}</View><Text style={s.sub}>This is a planning preference, not a promised result. The final calorie adjustment is capped at 25% below maintenance for loss or 15% above for gain.</Text></>)}
      {step === 2 && <><Field label="Your name" value={name} onChange={setName}/><Field label="Age" value={age} onChange={setAge} keyboard/><View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 12}}><Field label="Height (cm)" value={height} onChange={setHeight} keyboard/><Field label="Current weight (kg)" value={weight} onChange={setWeight} keyboard/></View><Text style={s.sub}>Sex used for the energy calculation</Text><View style={{flexDirection: 'row', gap: 8}}>{(['male', 'female'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value === 'male' ? 'Male' : 'Female'} accessibilityState={{checked: sex === value}} onPress={() => choose(() => setSex(value))} style={[s.pill, sex === value && {backgroundColor: '#FF6B4A22'}]}><Text style={[s.pillText, sex === value && {color: C.coral}]}>{value === 'male' ? 'Male' : 'Female'}</Text></Pressable>)}</View></>}
      {step === 3 && ACTIVITIES.map(([value, title, description]) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{checked: activity === value}} onPress={() => choose(() => setActivity(value))} style={{padding: 15, gap: 6, borderRadius: 13, borderWidth: 1, borderColor: activity === value ? '#FF6B4A70' : C.line, backgroundColor: activity === value ? '#FF6B4A0D' : '#0F0F16'}}><View style={s.row}><Text style={[s.label, {fontSize: 14}]}>{title}</Text>{activity === value && <Check color={C.coral} size={16}/>}</View><Text style={[s.sub, {fontSize: 12}]}>{description}</Text></Pressable>)}
      {step === 4 && <><Field label="Body fat (%) — optional" value={bodyFat} onChange={setBodyFat} keyboard/><Text style={s.sub}>Leave this blank if you do not have a reliable measurement. We’ll use Mifflin–St Jeor. With body fat, we use Katch–McArdle to estimate energy from lean mass.</Text><Button title="Skip body fat" secondary onPress={() => choose(() => {setBodyFat(''); setStep(5);})}/></>}
      {step === 5 && targets && <><View style={{flexDirection: 'row', gap: 10, alignItems: 'center'}}><Flame color={C.coral} size={21}/><Text style={s.label}>Your daily starting target</Text></View><Text style={{color: C.coral, fontSize: 48, fontWeight: '700', letterSpacing: -1.8}}>{targets.calories.toLocaleString()}<Text style={s.sub}> kcal</Text></Text><View style={[s.row, {flexWrap: 'wrap'}]}>{([['Protein', targets.protein, C.green], ['Carbs', targets.carbs, C.blue], ['Fat', targets.fat, C.yellow]] as const).map(([label, grams, color]) => <View key={label} style={{gap: 6}}><Text style={{color, fontSize: 25, fontWeight: '600'}}>{grams}<Text style={s.sub}> g</Text></Text><Text style={s.sub}>{label}</Text></View>)}</View><View style={{height: 1, backgroundColor: C.line}}/><Text style={s.sub}>{name.trim()} · {goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Gain weight' : 'Maintain weight'} · {profile.targetWeight} kg target</Text><Text style={s.sub}>{profile.bodyFatPct === undefined ? 'Mifflin–St Jeor' : 'Katch–McArdle'} BMR: {bmr?.toLocaleString()} kcal/day. Estimated maintenance: {bmr === null ? '—' : Math.round(bmr * activity).toLocaleString()} kcal/day.</Text><Text style={s.sub}>These are estimates, not a measurement of your metabolism. Your targets can evolve with your logged intake and weight trend.</Text></>}
    </Card>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <View style={{gap: 12}}><Button title={busy ? 'Saving your plan…' : step === 5 ? 'Start my journey' : 'Continue'} disabled={busy || (step === 5 && !targets)} onPress={() => {if (step === 5) void finish(); else next();}}/>{step > 0 && <Button title="Back" secondary disabled={busy} onPress={() => choose(() => setStep(value => value - 1))}/>}</View>
    <View style={{paddingBottom: 12, gap: 5}}><Text style={[s.sub, {fontSize: 11, textAlign: 'center'}]}>{n.user ? 'Saved to your personal account.' : 'Your plan stays on this device. Connect an account whenever you’re ready.'}</Text><Text style={[s.sub, {fontSize: 11, textAlign: 'center'}]}>Built for adults 18 and over.</Text></View>
  </View></Page></KeyboardAvoidingView>;
}
