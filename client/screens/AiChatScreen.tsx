import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Send, Sparkles, Trash2 } from 'lucide-react-native';
import { buildChatContext } from '../../shared/chatContext';
import { mergeChatMessages, parseChatMarkdown } from '../../shared/chatText';
import { localDate } from '../../shared/dates';
import { firstNameFrom } from '../../shared/name';
import { oracleChatHistory, oracleClearChatHistory, oracleSendChat, type ChatMessage } from '../../src/lib/oracleAuth';
import { getHealthStatus, readHealthSummary } from '../../src/services/healthKit';
import { useNutrition } from '../../src/store';
import { hapticButtonPress, hapticDelete, hapticTabSelect } from '../../src/utils/haptics';
import { microSummary } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import { Button, C, Card, Heading, s } from '../ui';

const SESSION_KEY = 'reshape.aiChat.session.v1';
const SUGGESTIONS = [
  'Aaj protein pura karne ke liye kya khaun?',
  'Mera aaj ka din kaisa ja raha hai?',
  'Kal ke liye simple plan banao',
  'Weight goal ke liye kya sudharun?',
];

interface PendingSend { clientMessageId: string; content: string }
function newSessionId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export default function AiChatScreen() {
  const n = useNutrition();
  const today = localDate();
  const owner = n.user?.id;
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(owner ?? n.profile.displayName, n.profile.avatarId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [failedSend, setFailedSend] = useState<PendingSend | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  const [healthSleepHours, setHealthSleepHours] = useState<number | null>(null);
  const sessionRef = useRef<string>('');
  const scrollRef = useRef<ScrollView | null>(null);
  const sendingRef = useRef(false);
  const pendingRef = useRef<PendingSend | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem(SESSION_KEY).then(saved => {
      if (saved) { sessionRef.current = saved; return; }
      const fresh = newSessionId();
      sessionRef.current = fresh;
      void AsyncStorage.setItem(SESSION_KEY, fresh).catch(() => undefined);
    }).catch(() => { sessionRef.current = newSessionId(); });
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void getHealthStatus(owner).then(async status => {
      if (!active || !status.enabled) return;
      const summary = await readHealthSummary(today, owner).catch(() => null);
      if (!active || !summary) return;
      setSteps(summary.steps ?? null);
      setHealthSleepHours(summary.sleepMinutes != null ? Math.round(summary.sleepMinutes / 6) / 10 : null);
    }).catch(() => undefined);
    if (signedIn) {
      setLoading(true);
      void oracleChatHistory()
        .then(history => { if (active) setMessages(current => mergeChatMessages(current, history)); })
        .catch(loadError => { if (active) setError(loadError instanceof Error ? loadError.message : 'Chat history could not load.'); })
        .finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; };
  }, [owner, signedIn, today]));

  const sleepHours = n.sleepLogs.find(log => log.date === today)?.hours ?? healthSleepHours;
  const context = useMemo(() => buildChatContext({
    today,
    profile: n.profile,
    goals: n.goals,
    logs: n.logs,
    waterLogs: n.waterLogs,
    weights: n.weights,
    workouts: n.workouts,
    sleepLogs: n.sleepLogs,
    streak: n.streak,
    steps,
    sleepHours,
    fiberG: microSummary(n.logs.filter(log => log.date === today)).fiberG,
  }), [n.goals, n.logs, n.profile, n.sleepLogs, n.streak, n.waterLogs, n.weights, n.workouts, sleepHours, steps, today]);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, []);

  async function send(text: string, retry?: PendingSend) {
    const message = (retry?.content ?? text).trim().slice(0, 1000);
    if (!message || sendingRef.current || !signedIn) return;
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    setDraft('');
    const pending = retry ?? { clientMessageId: newSessionId(), content: message };
    pendingRef.current = pending;
    setFailedSend(null);
    const optimistic: ChatMessage = {
      id: `local-${pending.clientMessageId}`,
      clientMessageId: pending.clientMessageId,
      role: 'user',
      content: message,
      createdAt: Date.now(),
    };
    if (!retry) setMessages(current => mergeChatMessages(current, [optimistic]));
    scrollToEnd();
    try {
      if (!sessionRef.current) sessionRef.current = newSessionId();
      const result = await oracleSendChat(message, context, sessionRef.current, pending.clientMessageId);
      const incoming = result.messages.length ? result.messages : [
        { ...optimistic, id: `server-${pending.clientMessageId}` },
        { id: `local-reply-${pending.clientMessageId}`, clientMessageId: `${pending.clientMessageId}:reply`, role: 'assistant' as const, content: result.reply, createdAt: Date.now() },
      ];
      setMessages(current => mergeChatMessages(current, incoming));
      pendingRef.current = null;
      setFailedSend(null);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'AI Chat jawab nahi de paya. Phir se bhejo dabao.');
      setFailedSend(pending);
    } finally {
      sendingRef.current = false;
      setBusy(false);
      scrollToEnd();
    }
  }

  async function clearHistory() {
    if (!confirmClear) { setConfirmClear(true); return; }
    setBusy(true);
    setError('');
    try {
      await oracleClearChatHistory();
      const fresh = newSessionId();
      sessionRef.current = fresh;
      await AsyncStorage.setItem(SESSION_KEY, fresh).catch(() => undefined);
      setMessages([]);
      pendingRef.current = null;
      setFailedSend(null);
      setConfirmClear(false);
      void hapticDelete();
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : 'Chat history could not clear.');
    } finally {
      setBusy(false);
    }
  }

  const firstName = firstNameFrom(n.profile.displayName);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ padding: 18, paddingTop: 25, paddingBottom: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={scrollToEnd}
      >
        <Heading
          eyebrow="YOUR COZY COACH"
          title="AI Chat"
          subtitle="Tumhare aaj ke khane, protein, water, steps, sleep aur goal ko dekh kar jawab milega."
          action={signedIn && messages.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmClear ? 'Confirm clear chat history' : 'Clear chat history'}
              disabled={busy}
              onPress={() => void clearHistory()}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: confirmClear ? C.danger : C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9 }}
            >
              <Trash2 color={confirmClear ? C.onAccent : C.muted} size={15} />
              <Text style={{ color: confirmClear ? C.onAccent : C.muted, fontSize: 12, fontWeight: '800' }}>{confirmClear ? 'Pakka clear?' : 'Clear'}</Text>
            </Pressable>
          ) : undefined}
        />

        {!signedIn ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={76} pose="standing" />
              <Text style={[s.label, { textAlign: 'center' }]}>Pehle sign in karo bhai</Text>
              <Text style={[s.sub, { textAlign: 'center' }]}>
                AI Chat tumhari private diary ka summary use karta hai, isliye Oakawol email account se sign in zaroori hai. Profile me jaakar sign in kar lo.
              </Text>
            </View>
          </Card>
        ) : (
          <>
            {messages.length === 0 && !loading && (
              <Card>
                <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                  <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 18, padding: 6 }}>
                    <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={62} pose="standing" />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.label}>Namaste{firstName ? ` ${firstName}` : ''}!</Text>
                    <Text style={s.sub}>Main tumhara aaj ka khana, protein, fiber, water, weight, workout, steps, sleep, recovery aur streak dekh sakta hun. Kuch bhi poochho.</Text>
                  </View>
                  <Sparkles color={C.coral} size={24} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SUGGESTIONS.map(suggestion => (
                    <Pressable
                      key={suggestion}
                      accessibilityRole="button"
                      accessibilityLabel={suggestion}
                      disabled={busy}
                      onPress={() => { void hapticTabSelect(); void send(suggestion); }}
                      style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}
                    >
                      <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>{suggestion}</Text>
                    </Pressable>
                  ))}
                </View>
              </Card>
            )}

            {loading && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <ActivityIndicator color={C.coral} />
                <Text style={s.sub}>Purani baatein la raha hun…</Text>
              </View>
            )}

            {messages.map(message => message.role === 'user' ? (
              <View key={message.id} style={{ alignSelf: 'flex-end', maxWidth: '86%', backgroundColor: C.coral, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 15, paddingVertical: 11 }}>
                <Text style={{ color: C.onAccent, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>{message.content}</Text>
              </View>
            ) : (
              <View key={message.id} style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', maxWidth: '94%' }}>
                <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 14, padding: 3 }}>
                  <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="idle" />
                </View>
                <View style={{ flex: 1, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 15, paddingVertical: 11 }}>
                  <Text style={{ color: C.text, fontSize: 14, lineHeight: 21 }}>
                    {parseChatMarkdown(message.content).map((segment, index) => (
                      <Text key={`${message.id}-${index}`} style={segment.bold ? { fontWeight: '800' } : undefined}>{segment.text}</Text>
                    ))}
                  </Text>
                </View>
              </View>
            ))}

            {busy && (
              <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
                <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 14, padding: 3 }}>
                  <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="sitting" />
                </View>
                <ActivityIndicator color={C.coral} />
                <Text style={s.sub}>Soch raha hun…</Text>
              </View>
            )}
          </>
        )}

        {!!error && (
          <Card>
            <Text accessibilityRole="alert" style={s.error}>{error}</Text>
            {!!failedSend && signedIn && <Button title="Phir se bhejo" secondary disabled={busy} onPress={() => void send(failedSend.content, failedSend)} />}
          </Card>
        )}
      </ScrollView>

      {signedIn && (
        <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 104, backgroundColor: C.bg }}>
          <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 22, padding: 8 }}>
            <TextInput
              accessibilityLabel="Message AI Chat"
              placeholder="Kuch poochho… jaise aaj protein kitna bacha?"
              placeholderTextColor={C.muted}
              value={draft}
              onChangeText={value => setDraft(value.slice(0, 1000))}
              multiline
              maxLength={1000}
              editable={!busy}
              style={{ flex: 1, color: C.text, fontSize: 15, lineHeight: 20, maxHeight: 110, paddingHorizontal: 9, paddingVertical: 8 }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={busy || !draft.trim()}
              onPress={() => void send(draft)}
              style={{ backgroundColor: C.coral, borderRadius: 999, padding: 13, opacity: busy || !draft.trim() ? 0.45 : 1 }}
            >
              <Send color={C.onAccent} size={18} />
            </Pressable>
          </View>
          <Text style={{ color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 7 }}>
            Jawab tumhare logged numbers par hoga. Medical salah ke liye doctor se poochho.
          </Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
