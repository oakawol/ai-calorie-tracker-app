import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowUpRight, ShieldCheck } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { signInWithGoogle } from '../src/lib/oauth';
import { hapticButtonPress, hapticDelete, hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { Button, C, Card, Page, s } from '../client/ui';

export default function AuthScreen() {
  const n = useNutrition();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (n.ready && n.user) router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding');
  }, [n.ready, n.user, n.profile.onboardingCompleted]);

  const submit = async (google = false) => {
    if (busy || !n.ready || !n.configured) return;
    if (!google && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || password.length < 6)) {
      void hapticDelete();
      setMessage('Enter a valid email and a password with at least 6 characters.'); return;
    }
    void hapticButtonPress();
    setBusy(true); setMessage('');
    try {
      if (google) await signInWithGoogle();
      else if (mode === 'signup') {
        const confirmation = await n.signUp(email, password);
        if (confirmation) setMessage(confirmation);
      } else await n.signIn(email, password);
      void hapticGoalCelebration();
      // Wait for the auth observer to finish switching account data before navigation.
    } catch (error) { void hapticDelete(); setMessage(error instanceof Error ? error.message : 'Sign-in could not finish. Please try again.'); }
    finally { setBusy(false); }
  };
  return <KeyboardAvoidingView style={{flex: 1, backgroundColor: C.bg, paddingTop: insets.top}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><Page><View style={{width: '100%', maxWidth: 480, alignSelf: 'center', gap: 24, paddingTop: 12}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to Oakawol Calorie Tracker" onPress={() => { void hapticTabSelect(); router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding'); }} style={{flexDirection: 'row', gap: 8, alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 8}}><ArrowLeft color={C.muted} size={18}/><Text style={s.sub}>Back to Oakawol Calorie Tracker</Text></Pressable>
    <View style={{gap: 12}}><Text style={{color: C.text, fontSize: 34, lineHeight:40, letterSpacing: -1.2, fontWeight: '700'}}>Oakawol<Text style={{color: C.coral}}> Calorie Tracker</Text></Text><Text style={s.eyebrow}>YOUR EVERYDAY, CONNECTED</Text><Text style={[s.title, {fontSize: 34}]}>{mode === 'signin' ? 'Welcome back.' : 'Make room for you.'}</Text><Text style={s.sub}>Your meals, routines and progress. Together in one personal space.</Text></View>
    <Card><View style={{flexDirection: 'row', padding: 4, borderRadius: 13, backgroundColor: '#0D0D13', gap: 4}}>{(['signin', 'signup'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{selected: mode === value}} onPress={() => { void hapticTabSelect(); setMode(value); setMessage(''); }} style={{flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 10, backgroundColor: mode === value ? '#29242A' : 'transparent'}}><Text style={{color: mode === value ? C.coral : C.muted, fontWeight: '600', fontSize: 13}}>{value === 'signin' ? 'Sign in' : 'Sign up'}</Text></Pressable>)}</View>
      {!n.configured && <Text style={s.sub}>Cloud accounts are not connected yet. You can still set your goals and track on this device.</Text>}
      <View style={{gap: 8}}><Text style={s.sub}>Email</Text><TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" placeholder="you@example.com" placeholderTextColor={C.muted} style={s.input} editable={!busy}/></View>
      <View style={{gap: 8}}><Text style={s.sub}>Password</Text><TextInput accessibilityLabel="Account password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} textContentType={mode === 'signup' ? 'newPassword' : 'password'} placeholder="At least 6 characters" placeholderTextColor={C.muted} style={s.input} editable={!busy} onSubmitEditing={() => void submit()}/></View>
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
      <Button title={mode === 'signin' ? 'Sign in' : 'Create my account'} disabled={busy || !n.configured || !n.ready} onPress={() => void submit()}/>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}><View style={{flex: 1, height: 1, backgroundColor: C.line}}/><Text style={{color: C.muted, fontSize: 11}}>OR</Text><View style={{flex: 1, height: 1, backgroundColor: C.line}}/></View>
      <Button title="Continue with Google" secondary disabled={busy || !n.configured || !n.ready} onPress={() => void submit(true)}/>
      {busy && <ActivityIndicator color={C.coral}/>}
    </Card>
    <Pressable accessibilityRole="button" accessibilityLabel="Continue without an account" disabled={busy || !n.ready} onPress={() => { void hapticTabSelect(); router.replace('/onboarding'); }} style={{alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12}}><Text style={{color: C.text, fontSize: 13}}>Continue without an account</Text><ArrowUpRight color={C.coral} size={15}/></Pressable>
    <View style={{flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center'}}><ShieldCheck color={C.green} size={17}/><Text style={[s.sub, {fontSize: 11}]}>Your diary belongs to you.</Text></View>
  </View></Page></KeyboardAvoidingView>;
}
