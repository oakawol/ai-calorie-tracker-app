import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right';
import MailCheck from 'lucide-react-native/icons/mail-check';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import { useNutritionPick } from '../src/store';
import { hapticButtonPress, hapticDelete, hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { Button, C, Card, Page, s } from '../client/ui';
import ThemeLogo from '../client/ThemeLogo';
import { FeedbackBanner, FeedbackPressable } from '../client/Motion';
import { useAppTheme } from '../src/theme/ThemeContext';

export default function AuthScreen() {
  const n = useNutritionPick(['profile', 'ready', 'requestOtp', 'user', 'verifyOtp']);
  useAppTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'success' | 'error'>('success');
  useEffect(() => {
    if (n.ready && n.user) router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding');
  }, [n.ready, n.user, n.profile.onboardingCompleted]);

  const run = async (action: () => Promise<void>, success?: string) => {
    if (busyRef.current || !n.ready) return;
    busyRef.current = true;
    void hapticButtonPress();
    setBusy(true); setMessage('');
    try { await action(); if (success) { setMessageKind('success'); setMessage(success); } void hapticGoalCelebration(); }
    catch (error) { void hapticDelete(); setMessageKind('error'); setMessage(error instanceof Error ? error.message : 'Sign in could not finish. Please try again.'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><Page><View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 22, paddingTop: 12 }}>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Back to Oakawol Calorie Tracker" disabled={busy} onPress={() => { void hapticTabSelect(); router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding'); }} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 8, opacity: busy ? 0.5 : 1 }}><ArrowLeft color={C.muted} size={18} /><Text style={s.sub}>Back</Text></FeedbackPressable>
    <View style={{ gap: 12, alignItems: 'center' }}>
      <ThemeLogo size={58} />
      <Text style={{ color: C.text, fontSize: 31, lineHeight: 37, letterSpacing: -1, fontWeight: '700', textAlign: 'center' }}>Oakawol<Text style={{ color: C.coral }}> Calorie Tracker</Text></Text>
      <Text style={[s.title, { fontSize: 30, textAlign: 'center' }]}>Your health, beautifully in sync.</Text>
      <Text style={[s.sub, { textAlign: 'center', maxWidth: 380 }]}>Sign in with a one time code from login@oakawol.online. No password to remember.</Text>
    </View>
    <Card>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><MailCheck color={C.green} size={20} /><Text style={s.label}>Email code sign in</Text></View>
      <View style={{ gap: 8 }}><Text style={s.sub}>Email</Text>
        <TextInput accessibilityLabel="Email address" value={email} onChangeText={value => { setEmail(value); setCodeSent(false); setCode(''); }} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => { if (!busy && n.ready && validEmail && !codeSent) void run(async () => { await n.requestOtp(email); setCodeSent(true); }, 'Code sent. Check your inbox and spam folder.'); }} placeholder="you@example.com" placeholderTextColor={C.muted} style={s.input} editable={!busy} />
      </View>
      {!codeSent
        ? <Button title={busy ? 'Sending code…' : 'Email me a code'} disabled={busy || !n.ready || !validEmail} onPress={() => void run(async () => { await n.requestOtp(email); setCodeSent(true); }, 'Code sent. Check your inbox and spam folder.')} />
        : <>
          <View style={{ gap: 8 }}><Text style={s.sub}>6 digit code</Text>
            <TextInput accessibilityLabel="Email sign in code" value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" placeholder="123456" placeholderTextColor={C.muted} style={[s.input, { fontSize: 24, letterSpacing: 8, textAlign: 'center' }]} editable={!busy} onSubmitEditing={() => { if (code.length === 6) void run(() => n.verifyOtp(email, code)); }} />
          </View>
          <Button title={busy ? 'Verifying…' : 'Verify and sign in'} disabled={busy || code.length !== 6} onPress={() => void run(() => n.verifyOtp(email, code))} />
          <Button title="Send a new code" secondary disabled={busy || !validEmail} onPress={() => void run(async () => { await n.requestOtp(email); setCode(''); }, 'New code sent.')} />
        </>}
      {!!message && <FeedbackBanner kind={messageKind} message={message} />}
    </Card>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Continue without an account" disabled={busy || !n.ready} onPress={() => { void hapticTabSelect(); router.replace(n.profile.onboardingCompleted ? '/' : '/onboarding'); }} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}><Text style={{ color: C.text, fontSize: 13 }}>Continue without an account</Text><ArrowUpRight color={C.coral} size={15} /></FeedbackPressable>
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center' }}><ShieldCheck color={C.green} size={17} /><Text style={[s.sub, { fontSize: 11 }]}>Codes expire in 10 minutes. Your diary belongs to you.</Text></View>
  </View></Page></KeyboardAvoidingView>;
}
