import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowUpRight, MailCheck, ShieldCheck, Sparkles } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { signInWithGoogle } from '../src/lib/oauth';
import { hapticButtonPress, hapticDelete, hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { Button, C, Card, Page, s } from '../client/ui';

export default function AuthScreen() {
  const n = useNutrition();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (n.ready && n.user) router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding');
  }, [n.ready, n.user, n.profile.onboardingCompleted]);

  const run = async (action: () => Promise<void>, success?: string) => {
    if (busy || !n.ready) return;
    void hapticButtonPress();
    setBusy(true); setMessage('');
    try { await action(); if (success) setMessage(success); void hapticGoalCelebration(); }
    catch (error) { void hapticDelete(); setMessage(error instanceof Error ? error.message : 'Sign in could not finish. Please try again.'); }
    finally { setBusy(false); }
  };
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><Page><View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 22, paddingTop: 12 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to Oakawol Calorie Tracker" onPress={() => { void hapticTabSelect(); router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding'); }} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 8 }}><ArrowLeft color={C.muted} size={18} /><Text style={s.sub}>Back</Text></Pressable>
    <View style={{ gap: 12, alignItems: 'center' }}>
      <View style={{ width: 58, height: 58, borderRadius: 20, backgroundColor: '#FF6B4A22', borderWidth: 1, borderColor: '#FF6B4A55', alignItems: 'center', justifyContent: 'center' }}><Sparkles color={C.coral} size={27} /></View>
      <Text style={{ color: C.text, fontSize: 31, lineHeight: 37, letterSpacing: -1, fontWeight: '700', textAlign: 'center' }}>Oakawol<Text style={{ color: C.coral }}> Calorie Tracker</Text></Text>
      <Text style={[s.title, { fontSize: 30, textAlign: 'center' }]}>Your health, beautifully in sync.</Text>
      <Text style={[s.sub, { textAlign: 'center', maxWidth: 380 }]}>Sign in with a one time code from login@oakawol.online. No password to remember.</Text>
    </View>
    <Card>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><MailCheck color={C.green} size={20} /><Text style={s.label}>Email code sign in</Text></View>
      <View style={{ gap: 8 }}><Text style={s.sub}>Email</Text>
        <TextInput accessibilityLabel="Email address" value={email} onChangeText={value => { setEmail(value); setCodeSent(false); setCode(''); }} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" placeholder="you@example.com" placeholderTextColor={C.muted} style={s.input} editable={!busy} />
      </View>
      {!codeSent
        ? <Button title="Email me a code" disabled={busy || !n.ready || !validEmail} onPress={() => void run(async () => { await n.requestOtp(email); setCodeSent(true); }, 'Code sent. Check your inbox and spam folder.')} />
        : <>
          <View style={{ gap: 8 }}><Text style={s.sub}>6 digit code</Text>
            <TextInput accessibilityLabel="Email sign in code" value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" placeholder="123456" placeholderTextColor={C.muted} style={[s.input, { fontSize: 24, letterSpacing: 8, textAlign: 'center' }]} editable={!busy} onSubmitEditing={() => void run(() => n.verifyOtp(email, code))} />
          </View>
          <Button title="Verify and sign in" disabled={busy || code.length !== 6} onPress={() => void run(() => n.verifyOtp(email, code))} />
          <Button title="Send a new code" secondary disabled={busy} onPress={() => void run(() => n.requestOtp(email), 'New code sent.')} />
        </>}
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ flex: 1, height: 1, backgroundColor: C.line }} /><Text style={{ color: C.muted, fontSize: 11 }}>OR</Text><View style={{ flex: 1, height: 1, backgroundColor: C.line }} /></View>
      <Button title="Continue with Google" secondary disabled={busy || !n.configured || !n.ready} onPress={() => void run(signInWithGoogle)} />
      {!n.configured && <Text style={s.sub}>Google sign in needs the Google OAuth client configured for this build.</Text>}
      <Button title="Continue with Apple" secondary disabled onPress={() => {}} />
      <Text style={s.sub}>Apple sign in needs an Apple Developer Services ID and key. It will appear here once those are configured.</Text>
      {busy && <ActivityIndicator color={C.coral} />}
    </Card>
    <Pressable accessibilityRole="button" accessibilityLabel="Continue without an account" disabled={busy || !n.ready} onPress={() => { void hapticTabSelect(); router.replace('/onboarding'); }} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}><Text style={{ color: C.text, fontSize: 13 }}>Continue without an account</Text><ArrowUpRight color={C.coral} size={15} /></Pressable>
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center' }}><ShieldCheck color={C.green} size={17} /><Text style={[s.sub, { fontSize: 11 }]}>Codes expire in 10 minutes. Your diary belongs to you.</Text></View>
  </View></Page></KeyboardAvoidingView>;
}
