import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { ArrowLeft, Menu, Mic, MoreVertical, Paperclip, Plus, Search, Send, Sparkles, Square, Volume2, X, Zap } from 'lucide-react-native';
import { buildChatContext } from '../../shared/chatContext';
import { setChatImmersive } from '../../shared/chatImmersive';
import { mergeChatMessages, parseChatMarkdown } from '../../shared/chatText';
import { localDate } from '../../shared/dates';
import { firstNameFrom } from '../../shared/name';
import {
  oracleChatConversationMessages, oracleChatConversations, oracleCreateChatConversation,
  oracleDeleteChatConversation, oracleRenameChatConversation, oracleSendChat, oracleTranscribeChatAudio,
  type ChatConversation, type ChatMessage,
} from '../../src/lib/oracleAuth';
import { getHealthStatus, readHealthSummary } from '../../src/services/healthKit';
import { audioUriToPayload } from '../../src/services/voiceMealLogger';
import { useNutrition } from '../../src/store';
import { hapticButtonPress, hapticDelete, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import { microSummary } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import { Button, C, Card, s } from '../ui';

const SUGGESTIONS = [
  'Aaj protein pura karne ke liye kya khaun?',
  'Mera aaj ka din kaisa ja raha hai?',
  'Kal ke liye simple plan banao',
  'Weight goal ke liye kya sudharun?',
];

function newClientId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
function timeLabel(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function dayLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `Today ${timeLabel(at)}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${timeLabel(at)}`;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} ${timeLabel(at)}`;
}
function listTimeLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return timeLabel(at);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

interface PendingSend { clientMessageId: string; content: string }
interface AttachedPhoto { uri: string; base64: string; mimeType: string }

export default function AiChatScreen({ onBack }: { onBack?: () => void } = {}) {
  const n = useNutrition();
  const today = localDate();
  const owner = n.user?.id;
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(owner ?? n.profile.displayName, n.profile.avatarId);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<'fast' | 'smart'>('fast');
  const [smartAvailable, setSmartAvailable] = useState<boolean | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [menuFor, setMenuFor] = useState<ChatConversation | null>(null);
  const [renameText, setRenameText] = useState('');
  const [photo, setPhoto] = useState<AttachedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [failedSend, setFailedSend] = useState<PendingSend | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  const [healthSleepHours, setHealthSleepHours] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const scrollRef = useRef<ScrollView | null>(null);
  const edgeScroll = useScrollEdgeHaptics();
  const drawerScroll = useScrollEdgeHaptics();
  const sendingRef = useRef(false);
  const drawerAnim = useRef(new Animated.Value(0)).current;
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  useFocusEffect(useCallback(() => {
    setChatImmersive(true);
    return () => setChatImmersive(false);
  }, []));

  useEffect(() => {
    Animated.spring(drawerAnim, { toValue: drawer ? 1 : 0, damping: 22, stiffness: 210, mass: 0.9, useNativeDriver: true }).start();
  }, [drawer, drawerAnim]);

  const refreshConversations = useCallback(async () => {
    const result = await oracleChatConversations();
    setConversations(result.conversations);
    setSmartAvailable(result.smartAvailable);
    return result.conversations;
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setDrawer(false);
    setLoading(true);
    setError('');
    try {
      const result = await oracleChatConversationMessages(id);
      setMessages(result.messages);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chat khul nahi payi.');
    } finally { setLoading(false); }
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
      void refreshConversations()
        .then(async list => {
          if (!active) return;
          if (list.length && !activeId) await openConversation(list[0]!.id);
        })
        .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Chats load nahi hui.'); })
        .finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, signedIn, today]));

  const sleepHours = n.sleepLogs.find(log => log.date === today)?.hours ?? healthSleepHours;
  const context = useMemo(() => buildChatContext({
    today, profile: n.profile, goals: n.goals, logs: n.logs, waterLogs: n.waterLogs,
    weights: n.weights, sleepLogs: n.sleepLogs, streak: n.streak, steps, sleepHours,
    fiberG: microSummary(n.logs.filter(log => log.date === today)).fiberG,
  }), [n.goals, n.logs, n.profile, n.sleepLogs, n.streak, n.waterLogs, n.weights, sleepHours, steps, today]);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, []);

  async function newChat() {
    setDrawer(false);
    setError('');
    try {
      const conversation = await oracleCreateChatConversation();
      setConversations(current => [conversation, ...current]);
      setActiveId(conversation.id);
      setMessages([]);
      setPhoto(null);
      setDraft('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nayi chat nahi bani.');
    }
  }

  async function send(text: string, retry?: PendingSend) {
    const message = (retry?.content ?? text).trim().slice(0, 1000);
    if ((!message && !photo) || sendingRef.current || !signedIn) return;
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    setDraft('');
    const pending = retry ?? { clientMessageId: newClientId(), content: message || 'Is photo me kya hai? Khana kaisa hai batao.' };
    setFailedSend(null);
    const optimistic: ChatMessage = {
      id: `local-${pending.clientMessageId}`, clientMessageId: pending.clientMessageId,
      role: 'user', content: photo ? `${pending.content} [Photo bheji]` : pending.content, createdAt: Date.now(),
    };
    if (!retry) setMessages(current => mergeChatMessages(current, [optimistic]));
    scrollToEnd();
    try {
      const result = await oracleSendChat(pending.content, context, activeId ?? 'new', pending.clientMessageId, {
        conversationId: activeId ?? undefined,
        mode,
        image: photo ? { mimeType: photo.mimeType, dataBase64: photo.base64 } : undefined,
      });
      if (result.conversationId) setActiveId(result.conversationId);
      if (typeof result.smartAvailable === 'boolean') setSmartAvailable(result.smartAvailable);
      if (mode === 'smart' && result.smartAvailable === false) {
        setVoiceNote('Smart mode abhi on nahi hai, Fast mode se jawab diya hai 🐣');
      }
      const incoming = result.messages.length ? result.messages : [
        { ...optimistic, id: `server-${pending.clientMessageId}` },
        { id: `local-reply-${pending.clientMessageId}`, clientMessageId: `${pending.clientMessageId}:reply`, role: 'assistant' as const, content: result.reply, createdAt: Date.now() },
      ];
      setMessages(current => mergeChatMessages(current, incoming));
      setPhoto(null);
      setFailedSend(null);
      void refreshConversations().catch(() => undefined);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'AI Chat jawab nahi de paya. Phir se bhejo dabao.');
      setFailedSend(pending);
    } finally {
      sendingRef.current = false;
      setBusy(false);
      scrollToEnd();
    }
  }

  async function attachPhoto(fromCamera: boolean) {
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setError('Photo permission nahi mili.'); return; }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.base64 || !asset.uri) return;
      if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) { setError('Photo 4 MB se chhoti rakho.'); return; }
      const mimeType = asset.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType) ? asset.mimeType : 'image/jpeg';
      setPhoto({ uri: asset.uri, base64: asset.base64, mimeType });
    } catch {
      setError('Photo lag nahi payi 🐣 Dobara try karo.');
    }
  }

  async function toggleDictation() {
    try {
      if (recording) {
        setRecording(false);
        try { if (recorder.isRecording) await recorder.stop(); } catch { /* ignore */ }
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
        if (!recorder.uri) { setError('Awaaz record nahi hui 🐣'); return; }
        setBusy(true);
        const payload = await audioUriToPayload(recorder.uri);
        const transcript = await oracleTranscribeChatAudio(payload.mimeType, payload.audioBase64);
        if (transcript) setDraft(current => `${current} ${transcript}`.trim().slice(0, 1000));
        return;
      }
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) { setError('Microphone permission nahi mili.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.recordForDuration(60);
      setRecording(true);
      setVoiceNote('Bol rahe ho… mic dobara dabao, likh dunga 🎤');
    } catch {
      setRecording(false);
      setError('Dictation nahi chala 🐣 Type karke bhejo.');
    } finally {
      setBusy(false);
    }
  }

  async function speakLastReply() {
    try {
      // Optional native module. Present only in a future build.
      // @ts-expect-error expo-speech is not installed in this build
      const speech = await import('expo-speech').catch(() => null);
      const last = [...messages].reverse().find(item => item.role === 'assistant');
      if (!speech || typeof speech.speak !== 'function') {
        setVoiceNote('Voice conversation ke liye naya app build lagega 🐣 Abhi mic se bol kar likh sakte ho.');
        return;
      }
      if (!last) { setVoiceNote('Pehle kuch poochho, phir awaaz me suna dunga 🐣'); return; }
      speech.speak(last.content.replace(/\*\*/g, ''), { language: 'hi-IN', rate: 0.98 });
    } catch {
      setVoiceNote('Awaaz nahi chali 🐣');
    }
  }

  const firstName = firstNameFrom(n.profile.displayName);
  const activeConversation = conversations.find(item => item.id === activeId) ?? null;
  const visibleConversations = conversations.filter(item =>
    item.title.toLowerCase().includes(drawerSearch.trim().toLowerCase()));
  let lastDay = '';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.card, borderBottomColor: C.line, borderBottomWidth: 1 }}>
        <Pressable accessibilityLabel="Back to Social" onPress={() => onBack ? onBack() : router.navigate('/chat' as never)} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <ArrowLeft size={22} color={C.text} />
        </Pressable>
        <Pressable accessibilityLabel="Open chat list" onPress={() => setDrawer(true)} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Menu size={22} color={C.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>{activeConversation?.title ?? 'AI Chat'}</Text>
          <Text style={{ color: C.muted, fontSize: 11 }}>Tumhara cozy coach ✨</Text>
        </View>
        <Pressable accessibilityLabel="New chat" onPress={() => void newChat()} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
          <Plus size={16} color={C.onAccent} />
          <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 12 }}>New</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10 }}>
        {([
          { id: 'fast' as const, label: 'Fast', icon: Zap },
          { id: 'smart' as const, label: 'Smart', icon: Sparkles },
        ]).map(item => {
          const Icon = item.icon;
          const selected = mode === item.id;
          return (
            <Pressable key={item.id} accessibilityLabel={`${item.label} mode`} onPress={() => { setMode(item.id); void hapticTabSelect(); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: selected ? C.coral : C.cardInner, borderColor: selected ? C.coral : C.line }}>
              <Icon size={15} color={selected ? C.onAccent : C.muted} />
              <Text style={{ color: selected ? C.onAccent : C.text, fontWeight: '800', fontSize: 13 }}>{item.label}</Text>
            </Pressable>
          );
        })}
        {mode === 'smart' && smartAvailable === false && (
          <Text style={{ color: C.muted, fontSize: 11, alignSelf: 'center', flex: 1 }}>Smart abhi on nahi, Fast chalega</Text>
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ padding: 16, paddingBottom: 20, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        onScroll={edgeScroll}
        scrollEventThrottle={16}
        bounces
        onContentSizeChange={scrollToEnd}
      >
        {!signedIn ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={76} pose="standing" />
              <Text style={[s.label, { textAlign: 'center' }]}>Pehle sign in karo bhai</Text>
              <Text style={[s.sub, { textAlign: 'center' }]}>AI Chat tumhari private diary ka summary use karta hai, isliye Oakawol email account se sign in zaroori hai.</Text>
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
                    <Text style={s.sub}>Main tumhara aaj ka khana, protein, fiber, water, weight, steps, sleep, recovery aur streak dekh sakta hun. Kuch bhi poochho, photo bhi bhej sakte ho.</Text>
                  </View>
                  <Sparkles color={C.coral} size={24} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SUGGESTIONS.map(suggestion => (
                    <Pressable key={suggestion} accessibilityLabel={suggestion} disabled={busy}
                      onPress={() => { void hapticTabSelect(); void send(suggestion); }}
                      style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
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

            {messages.map(message => {
              const day = dayLabel(message.createdAt);
              const showDay = day !== lastDay;
              lastDay = day;
              return (
                <View key={message.id} style={{ gap: 8 }}>
                  {showDay && (
                    <View style={{ alignSelf: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 5 }}>
                      <Text style={{ color: C.muted, fontSize: 11, fontWeight: '700' }}>{day}</Text>
                    </View>
                  )}
                  {message.role === 'user' ? (
                    <View style={{ alignSelf: 'flex-end', maxWidth: '86%' }}>
                      <View style={{ backgroundColor: C.coral, borderRadius: 19, borderBottomRightRadius: 6, paddingHorizontal: 15, paddingVertical: 11, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.18, shadowRadius: 6, elevation: 3 }}>
                        <Text style={{ color: C.onAccent, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>{message.content}</Text>
                      </View>
                      <Text style={{ color: C.muted, fontSize: 10, textAlign: 'right', marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', maxWidth: '94%' }}>
                      <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 14, padding: 3 }}>
                        <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="idle" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 19, borderBottomLeftRadius: 6, paddingHorizontal: 15, paddingVertical: 11, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.14, shadowRadius: 6, elevation: 3 }}>
                          <Text style={{ color: C.text, fontSize: 14, lineHeight: 21 }}>
                            {parseChatMarkdown(message.content).map((segment, index) => (
                              <Text key={`${message.id}-${index}`} style={segment.bold ? { fontWeight: '800' } : undefined}>{segment.text}</Text>
                            ))}
                          </Text>
                        </View>
                        <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}

            {busy && (
              <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
                <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 14, padding: 3 }}>
                  <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="sitting" />
                </View>
                <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <ActivityIndicator color={C.coral} size="small" />
                  <Text style={s.sub}>Soch raha hun…</Text>
                </View>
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
        <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 18, backgroundColor: C.bg }}>
          {!!voiceNote && <Text style={{ color: C.muted, fontSize: 11, textAlign: 'center', marginBottom: 6 }}>{voiceNote}</Text>}
          {!!photo && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Image source={{ uri: photo.uri }} style={{ width: 54, height: 54, borderRadius: 14 }} resizeMode="cover" />
              <Text style={{ color: C.text, fontSize: 13, flex: 1 }}>Photo lag gayi, sawal likh kar bhejo 📷</Text>
              <Pressable accessibilityLabel="Remove photo" onPress={() => setPhoto(null)}><X size={19} color={C.muted} /></Pressable>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end', backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 26, padding: 7, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 12, elevation: 8 }}>
            <Pressable accessibilityLabel="Attach food photo" onPress={() => {
              Alert.alert('Photo bhejo', 'Khane ki photo par sawal poochho.', [
                { text: 'Gallery', onPress: () => void attachPhoto(false) },
                { text: 'Camera', onPress: () => void attachPhoto(true) },
                { text: 'Band karo', style: 'cancel' },
              ]);
            }} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Paperclip size={21} color={C.muted} />
            </Pressable>
            <TextInput
              accessibilityLabel="Message AI Chat"
              placeholder="Kuch poochho…"
              placeholderTextColor={C.muted}
              value={draft}
              onChangeText={value => setDraft(value.slice(0, 1000))}
              multiline
              maxLength={1000}
              editable={!busy}
              style={{ flex: 1, color: C.text, fontSize: 15, lineHeight: 20, maxHeight: 110, paddingHorizontal: 4, paddingVertical: 9 }}
            />
            <Pressable accessibilityLabel={recording ? 'Stop dictation' : 'Dictate message'} onPress={() => void toggleDictation()}
              style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: recording ? C.danger : 'transparent' }}>
              {recording ? <Square size={17} color="#fff" /> : <Mic size={21} color={C.muted} />}
            </Pressable>
            <Pressable accessibilityLabel="Voice conversation" onPress={() => void speakLastReply()}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Volume2 size={21} color={C.muted} />
            </Pressable>
            <Pressable accessibilityLabel="Send message" disabled={busy || (!draft.trim() && !photo)} onPress={() => void send(draft)}
              style={{ backgroundColor: C.coral, borderRadius: 999, padding: 13, opacity: busy || (!draft.trim() && !photo) ? 0.45 : 1 }}>
              <Send color={C.onAccent} size={18} />
            </Pressable>
          </View>
          <Text style={{ color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 7 }}>
            Jawab tumhare logged numbers par hoga. Medical salah ke liye doctor se poochho.
          </Text>
        </View>
      )}

      <Modal visible={drawer} transparent animationType="none" onRequestClose={() => setDrawer(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <Animated.View style={{ width: '82%', maxWidth: 340, backgroundColor: C.card, borderRightColor: C.line, borderRightWidth: 1, padding: 18, gap: 12, transform: [{ translateX: drawerAnim.interpolate({ inputRange: [0, 1], outputRange: [-340, 0] }) }] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: C.text, fontSize: 20, fontWeight: '900', flex: 1 }}>Chats</Text>
              <Pressable accessibilityLabel="New chat from drawer" onPress={() => void newChat()} style={{ backgroundColor: C.coral, borderRadius: 999, padding: 9 }}>
                <Plus size={17} color={C.onAccent} />
              </Pressable>
              <Pressable accessibilityLabel="Close chat list" onPress={() => setDrawer(false)} style={{ padding: 6 }}>
                <X size={20} color={C.muted} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
              <Search size={15} color={C.muted} />
              <TextInput accessibilityLabel="Search chats" value={drawerSearch} onChangeText={setDrawerSearch} placeholder="Chat search karo"
                placeholderTextColor={C.muted} style={{ flex: 1, color: C.text, fontSize: 14 }} />
            </View>
            <ScrollView onScroll={drawerScroll} scrollEventThrottle={16} bounces contentContainerStyle={{ gap: 8, paddingBottom: 30 }}>
              {visibleConversations.length === 0 && <Text style={s.sub}>Abhi koi chat nahi hai. New dabakar shuru karo 🐣</Text>}
              {visibleConversations.map(conversation => (
                <Pressable key={conversation.id} accessibilityLabel={`Open chat ${conversation.title}`}
                  onPress={() => void openConversation(conversation.id)}
                  style={{ backgroundColor: conversation.id === activeId ? C.cardInner : 'transparent', borderColor: conversation.id === activeId ? '#C98A4B' : C.line, borderWidth: 1, borderRadius: 18, padding: 13 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text numberOfLines={1} style={{ color: C.text, fontWeight: '800', fontSize: 14, flex: 1 }}>{conversation.title}</Text>
                    <Text style={{ color: C.muted, fontSize: 10 }}>{listTimeLabel(conversation.updatedAt)}</Text>
                    <Pressable accessibilityLabel={`Chat options ${conversation.title}`} onPress={() => { setMenuFor(conversation); setRenameText(conversation.title); }} style={{ padding: 4 }}>
                      <MoreVertical size={17} color={C.muted} />
                    </Pressable>
                  </View>
                  {!!conversation.lastMessage && <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12, marginTop: 3 }}>{conversation.lastMessage}</Text>}
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
          <Pressable accessibilityLabel="Close chat list" onPress={() => setDrawer(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} />
        </View>
      </Modal>

      <Modal visible={!!menuFor} transparent animationType="slide" onRequestClose={() => setMenuFor(null)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, gap: 13, paddingBottom: 34 }}>
            <Text style={{ color: C.text, fontSize: 19, fontWeight: '900' }}>Chat ka naam badlo</Text>
            <TextInput accessibilityLabel="Chat title" value={renameText} onChangeText={setRenameText} maxLength={80}
              placeholder="Chat ka naam" placeholderTextColor={C.muted}
              style={{ color: C.text, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, fontSize: 15 }} />
            <Pressable accessibilityLabel="Save chat name" onPress={() => void (async () => {
              if (!menuFor || !renameText.trim()) return;
              try {
                const updated = await oracleRenameChatConversation(menuFor.id, renameText.trim());
                setConversations(current => current.map(item => item.id === updated.id ? updated : item));
                setMenuFor(null);
              } catch (e) { setError(e instanceof Error ? e.message : 'Naam nahi badla.'); }
            })()} style={{ backgroundColor: C.coral, borderRadius: 999, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.onAccent, fontWeight: '800' }}>Naam save karo</Text>
            </Pressable>
            <Pressable accessibilityLabel="Delete chat" onPress={() => {
              if (!menuFor) return;
              Alert.alert('Chat delete karun?', 'Ye chat aur iske messages chale jayenge.', [
                { text: 'Nahi', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
                  try {
                    await oracleDeleteChatConversation(menuFor.id);
                    void hapticDelete();
                    setConversations(current => current.filter(item => item.id !== menuFor.id));
                    if (activeId === menuFor.id) { setActiveId(null); setMessages([]); }
                    setMenuFor(null);
                  } catch (e) { setError(e instanceof Error ? e.message : 'Chat delete nahi hui.'); }
                })() },
              ]);
            }} style={{ backgroundColor: C.cardInner, borderRadius: 999, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.danger, fontWeight: '800' }}>Chat delete karo</Text>
            </Pressable>
            <Pressable accessibilityLabel="Close chat options" onPress={() => setMenuFor(null)} style={{ alignItems: 'center', paddingVertical: 8 }}>
              <Text style={{ color: C.muted }}>Band karo</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}
