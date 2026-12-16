import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, FlatList, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { ArrowLeft, ArrowUp, CalendarDays, Check, ClipboardList, Egg, Image as ImageIcon, AudioLines, Menu, Mic, MoreVertical, Copy, Plus, Search, Sparkles, Square, TrendingUp, Undo2, X, Zap } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { parseChatAction, scaleChatFood, waterTotalMlForDay, type ChatAction } from '../../shared/chatActions';
import { buildChatContext } from '../../shared/chatContext';
import { CHAT_INPUT_STYLE } from '../../shared/chatInput';
import { chatComposerBottomPadding, chatKeyboardBehavior } from '../../shared/chatKeyboard';
import { setChatFullBleed, setChatImmersive } from '../../shared/chatImmersive';
import { mergeChatMessages, parseChatMarkdown } from '../../shared/chatText';
import { localDate } from '../../shared/dates';
import { fiberGoalG, sumMacros, waterGoalMl } from '../../shared/nutrition';
import { AI_COACH_QUICK_ACTIONS, buildAiCoachDaySummary } from '../../shared/aiCoach';
import type { Food, MealType } from '../../shared/types';
import { firstNameFrom } from '../../shared/name';
import {
  oracleChatConversationMessages, oracleChatConversations, oracleCreateChatConversation,
  oracleDeleteChatConversation, oracleRenameChatConversation, oracleSendChat, oracleTranscribeChatAudio,
  type ChatConversation, type ChatMessage,
} from '../../src/lib/oracleAuth';
import { pasteClipboardText } from '../../src/lib/roomChat';
import { getHealthStatus, readHealthSummary } from '../../src/services/healthKit';
import { getBundledIndianFoods, searchIndianFoods } from '../../src/services/indianFoods';
import { audioUriToPayload } from '../../src/services/voiceMealLogger';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNutrition } from '../../src/store';
import { hapticButtonPress, hapticDelete, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import { microSummary } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import ProfileAvatar from '../ProfileAvatar';
import { useAiProcessing } from '../AiProcessing';
import { aiJobKey } from '../../shared/aiProcessing';
import { Button, C, Card, s } from '../ui';
import AiCoachVoiceModal, { type CoachVoiceResult } from '../AiCoachVoiceModal';

const QUICK_ACTION_ICONS = { plan: CalendarDays, protein: Egg, weight: TrendingUp, review: ClipboardList } as const;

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
type ActionCardState =
  | { kind: 'water'; status: 'done' | 'busy' | 'undone'; amountMl: number; totalMl: number; waterLogId: string; date: string }
  | { kind: 'food'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; food: Food; meal: MealType; foodLogId?: string }
  | { kind: 'weight'; status: 'done' | 'busy' | 'undone'; weightKg: number; previousWeightKg?: number; date: string }
  | { kind: 'steps'; status: 'done' | 'busy' | 'undone'; stepsGoal: number; previousStepsGoal?: number };
const MEAL_LABELS: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
function trimNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}


export interface CoachComposerHandle {
  clear: () => void;
  append: (text: string) => void;
}

interface CoachComposerProps {
  themeMode: string;
  busy: boolean;
  recording: boolean;
  hasPhoto: boolean;
  tinyChat: boolean;
  onSend: (text: string) => void;
  onAttachPress: () => void;
  onPasteEmpty: () => void;
  onToggleDictation: () => void;
  onVoicePress: () => void;
}

// Isolated uncontrolled composer. Keystrokes stay inside this tiny subtree
// and never rerender the hero cards or the message history. The draft lives
// in a ref, so typing triggers no React state update at all. Only the
// empty to non empty flip updates state to light up the send button.
const CoachComposer = memo(forwardRef<CoachComposerHandle, CoachComposerProps>(function CoachComposer(
  { themeMode, busy, recording, hasPhoto, tinyChat, onSend, onAttachPress, onPasteEmpty, onToggleDictation, onVoicePress }, ref,
) {
  const inputRef = useRef<TextInput | null>(null);
  const draftRef = useRef('');
  const [hasText, setHasText] = useState(false);

  const applyText = useCallback((value: string) => {
    draftRef.current = value.slice(0, 1000);
    inputRef.current?.setNativeProps({ text: draftRef.current });
    setHasText(draftRef.current.trim().length > 0);
  }, []);

  useImperativeHandle(ref, () => ({
    clear: () => applyText(''),
    append: (text: string) => applyText(`${draftRef.current} ${text}`.trim()),
  }), [applyText]);

  void themeMode; // rerender with fresh palette colors on theme change
  const sendDisabled = busy || (!hasText && !hasPhoto);
  return (
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end', backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 28, padding: 7, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: C.bg === '#000000' ? 0.35 : 0.12, shadowRadius: 16, elevation: 8 }}>
      <Pressable accessibilityLabel="Attach food photo" onPress={onAttachPress} style={{ width: 42, height: 46, alignItems: 'center', justifyContent: 'center' }}>
        <ImageIcon size={23} color="#A855F7" />
      </Pressable>
      <TextInput
        ref={inputRef}
        accessibilityLabel="Message your coach"
        placeholder="Message your coach"
        placeholderTextColor={C.muted}
        defaultValue=""
        onChangeText={value => {
          draftRef.current = value;
          const next = value.trim().length > 0;
          setHasText(current => (current === next ? current : next));
        }}
        multiline
        maxLength={1000}
        selectionColor="#EC4899"
        style={{ flex: 1, flexBasis: 0, flexShrink: 1, minWidth: 0, color: C.text, ...CHAT_INPUT_STYLE }}
      />
      {!tinyChat && <Pressable accessibilityLabel="Paste message" onPress={() => void pasteClipboardText().then(text => {
        if (text) applyText(draftRef.current ? `${draftRef.current} ${text}` : text);
        else onPasteEmpty();
      })} style={{ width: 34, height: 46, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Copy size={18} color={C.muted} />
      </Pressable>}
      <Pressable accessibilityLabel={recording ? 'Stop dictation' : 'Dictate message'} onPress={onToggleDictation}
        style={{ width: 42, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: recording ? C.danger : 'transparent' }}>
        {recording ? <Square size={17} color="#fff" /> : <Mic size={22} color={C.text} />}
      </Pressable>
      {!tinyChat && <Pressable accessibilityLabel="Start voice conversation" onPress={onVoicePress}
        style={{ width: 34, height: 46, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
        <AudioLines size={20} color="#2563EB" />
      </Pressable>}
      <Pressable accessibilityLabel="Send message" disabled={sendDisabled} onPress={() => onSend(draftRef.current)}
        style={{ borderRadius: 23, width: 46, height: 46, overflow: 'hidden', opacity: sendDisabled ? 0.45 : 1 }}>
        <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ArrowUp color="#FFFFFF" size={21} strokeWidth={2.8} />
        </LinearGradient>
      </Pressable>
    </View>
  );
}));


type CoachSummary = ReturnType<typeof buildAiCoachDaySummary>;

// Memoized hero, insight and quick actions. Typing and keyboard changes
// never rebuild the calorie ring or the summary cards.
const CoachPlanHeader = memo(function CoachPlanHeader({ themeMode, coachSummary, compactChat, busy, onQuickAction }: {
  themeMode: string;
  coachSummary: CoachSummary;
  compactChat: boolean;
  busy: boolean;
  onQuickAction: (prompt: string) => void;
}) {
  void themeMode; // rerender with fresh palette colors on theme change
  return (
    <>
          <LinearGradient colors={C.bg === '#000000' ? ['#17102B', '#111111', '#2A1408'] : ['#F3E8FF', '#FFFFFF', '#FFF1E6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ borderRadius: 24, borderWidth: 1.5, borderColor: '#A855F7', padding: compactChat ? 14 : 16, gap: 14 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 18, lineHeight: 22, fontWeight: '900' }}>Today's coach plan</Text>
              <Text style={{ color: C.muted, fontSize: 12, lineHeight: 16 }}>{coachSummary.planSubtitle}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: compactChat ? 10 : 14, alignItems: 'center' }}>
              <View style={{ width: compactChat ? 104 : 118, height: compactChat ? 104 : 118, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={compactChat ? 104 : 118} height={compactChat ? 104 : 118} viewBox="0 0 118 118">
                  <Circle cx="59" cy="59" r="50" stroke={C.line} strokeWidth="10" fill="none" />
                  <Circle cx="59" cy="59" r="50" stroke="#F97316" strokeWidth="10" fill="none" strokeLinecap="round"
                    strokeDasharray={`${Math.max(0.01, coachSummary.calorieProgress) * 314.16} 314.16`} transform="rotate(-90 59 59)" />
                </Svg>
                <View style={{ position: 'absolute', alignItems: 'center', paddingHorizontal: 8 }}>
                  <Text style={{ color: C.text, fontSize: compactChat ? 21 : 24, lineHeight: 27, fontWeight: '900' }}>{coachSummary.calories.toLocaleString()}</Text>
                  <Text style={{ color: C.muted, fontSize: 10, lineHeight: 13 }}>of {coachSummary.calorieGoal.toLocaleString()} kcal</Text>
                  <Text style={{ color: coachSummary.caloriesLeft < 0 ? C.danger : '#22C55E', fontSize: 10, lineHeight: 13, fontWeight: '900' }}>
                    {coachSummary.caloriesLeft < 0 ? `${Math.abs(coachSummary.caloriesLeft).toLocaleString()} over` : `${coachSummary.caloriesLeft.toLocaleString()} left`}
                  </Text>
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
                {[
                  { label: 'Protein', value: `${coachSummary.protein} / ${coachSummary.proteinGoal} g`, color: '#EC4899', progress: coachSummary.protein / coachSummary.proteinGoal },
                  { label: 'Fiber', value: `${coachSummary.fiber} / ${coachSummary.fiberGoal} g`, color: '#22C55E', progress: coachSummary.fiber / coachSummary.fiberGoal },
                  { label: 'Water', value: `${(coachSummary.waterMl / 1000).toFixed(1)} / ${(coachSummary.waterGoalMl / 1000).toFixed(1)} L`, color: '#38BDF8', progress: coachSummary.waterMl / coachSummary.waterGoalMl },
                  { label: 'Steps', value: coachSummary.steps === null ? `Not connected / ${coachSummary.stepsGoal.toLocaleString()}` : `${coachSummary.steps.toLocaleString()} / ${coachSummary.stepsGoal.toLocaleString()}`, color: '#2DD4BF', progress: coachSummary.steps === null ? 0 : coachSummary.steps / coachSummary.stepsGoal },
                  { label: 'Weight', value: `${coachSummary.weightKg.toFixed(1)} kg`, color: '#A855F7', progress: coachSummary.goalWeightKg ? Math.min(1, coachSummary.weightKg / coachSummary.goalWeightKg) : 0 },
                  { label: 'Goal', value: `${coachSummary.goalWeightKg.toFixed(1)} kg`, color: '#F59E0B', progress: coachSummary.weightToGoalKg === 0 ? 1 : 0.72 },
                ].map(item => (
                  <View key={item.label} style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: item.color }} />
                      <Text numberOfLines={1} style={{ color: C.muted, fontSize: 10, lineHeight: 13, fontWeight: '800', flex: 1 }}>{item.label}</Text>
                    </View>
                    <Text numberOfLines={1} style={{ color: item.color, fontSize: 12, lineHeight: 16, fontWeight: '900' }}>{item.value}</Text>
                    <View style={{ height: 3, borderRadius: 2, backgroundColor: C.line, overflow: 'hidden', marginTop: 2 }}>
                      <View style={{ height: 3, width: `${Math.min(100, Math.max(0, item.progress * 100))}%`, backgroundColor: item.color }} />
                    </View>
                  </View>
                ))}
              </View>
            </View>
          </LinearGradient>

          <LinearGradient colors={C.bg === '#000000' ? ['#21103D', '#171717'] : ['#F5F0FF', '#FFFFFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ borderRadius: 22, borderWidth: 1.5, borderColor: '#A855F7', padding: 15, flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }}>
              <Sparkles size={18} color="#FFFFFF" />
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: '#C084FC', fontSize: 13, fontWeight: '900', flex: 1 }}>Coach insight</Text>
                <Text style={{ color: '#EC4899', fontSize: 10, fontWeight: '900' }}>Today</Text>
              </View>
              <Text style={{ color: C.text, fontSize: 13, lineHeight: 19 }}>{coachSummary.insight}</Text>
            </View>
          </LinearGradient>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {AI_COACH_QUICK_ACTIONS.map((action, index) => {
              const Icon = QUICK_ACTION_ICONS[action.id];
              const primary = index === 0;
              return (
                <Pressable key={action.id} accessibilityLabel={action.label} disabled={busy}
                  onPress={() => onQuickAction(action.prompt)}
                  style={{ width: '48.8%', minHeight: 44, borderRadius: 999, overflow: 'hidden', opacity: busy ? 0.55 : 1 }}>
                  {primary ? (
                    <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10 }}>
                      <Icon size={16} color="#FFFFFF" />
                      <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900', flexShrink: 1 }}>{action.label}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10, backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}>
                      <Icon size={16} color={C.muted} />
                      <Text numberOfLines={1} style={{ color: C.text, fontSize: 12, fontWeight: '800', flexShrink: 1 }}>{action.label}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
    </>
  );
});

export default function AiChatScreen({ onBack }: { onBack?: () => void } = {}) {
  const { mode: themeMode } = useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutrition();
  const aiProcessing = useAiProcessing();
  const today = localDate();
  const owner = n.user?.id;
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(owner ?? n.profile.displayName, n.profile.avatarId);
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compactChat = windowWidth < 380;
  const tinyChat = windowWidth < 350;
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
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
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [actionCards, setActionCards] = useState<Record<string, ActionCardState>>({});
  const scrollRef = useRef<FlatList<{ message: ChatMessage; day: string; showDay: boolean }> | null>(null);
  const coachAtBottomRef = useRef(true);
  const edgeScroll = useScrollEdgeHaptics();
  const drawerScroll = useScrollEdgeHaptics();
  const sendingRef = useRef(false);
  const composerRef = useRef<CoachComposerHandle | null>(null);
  const sendRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  const dictationRef = useRef<() => Promise<void>>(async () => undefined);
  const attachRef = useRef<(fromCamera: boolean) => Promise<void>>(async () => undefined);
  const localMessagesRef = useRef<Map<string, ChatMessage[]>>(new Map());
  const actionBusyRef = useRef<Set<string>>(new Set());
  const drawerAnim = useRef(new Animated.Value(0)).current;
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  useFocusEffect(useCallback(() => {
    setChatImmersive(true);
    setChatFullBleed(true);
    return () => { setChatImmersive(false); setChatFullBleed(false); };
  }, []));

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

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
      setMessages(mergeChatMessages(result.messages, localMessagesRef.current.get(id) ?? []));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That chat could not be opened.');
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
        .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Chats could not be loaded.'); })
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

  const coachSummary = useMemo(() => {
    const todayLogs = n.logs.filter(log => log.date === today);
    const todayMacros = sumMacros(todayLogs);
    let fiberGoal = n.goals.fiber ?? n.profile.fiberGoalG ?? 0;
    if (!fiberGoal) { try { fiberGoal = fiberGoalG(n.profile); } catch { fiberGoal = 30; } }
    let waterGoal = n.goals.waterMl ?? n.profile.waterGoalMl ?? 0;
    if (!waterGoal) { try { waterGoal = waterGoalMl(n.profile); } catch { waterGoal = 2500; } }
    const latestWeight = [...n.weights].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.weight ?? n.profile.weight;
    return buildAiCoachDaySummary({
      calories: todayMacros.calories,
      calorieGoal: n.goals.calories,
      protein: todayMacros.protein,
      proteinGoal: n.goals.protein,
      fiber: microSummary(todayLogs).fiberG,
      fiberGoal,
      waterMl: waterTotalMlForDay(n.waterLogs, n.logs, today),
      waterGoalMl: waterGoal,
      steps,
      stepsGoal: n.profile.dailyStepsGoal ?? 10000,
      weightKg: latestWeight,
      goalWeightKg: n.profile.targetWeight,
      streakDays: n.streak.current,
    });
  }, [n.goals, n.logs, n.profile, n.streak.current, n.waterLogs, n.weights, steps, today]);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, []);

  useEffect(() => {
    if (keyboardOpen) scrollToEnd();
  }, [keyboardOpen, scrollToEnd]);

  const handleComposerSend = useCallback((text: string) => { void sendRef.current(text); }, []);
  const handleQuickAction = useCallback((prompt: string) => { void hapticTabSelect(); void sendRef.current(prompt); }, []);
  const handleToggleDictation = useCallback(() => { void dictationRef.current(); }, []);
  const handleAttachPress = useCallback(() => {
    Alert.alert('Send a photo', 'Ask your coach about the food in your photo.', [
      { text: 'Gallery', onPress: () => void attachRef.current(false) },
      { text: 'Camera', onPress: () => void attachRef.current(true) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, []);
  const handlePasteEmpty = useCallback(() => setVoiceNote('Your clipboard is empty'), []);
  const handleVoicePress = useCallback(() => { setVoiceOpen(true); void hapticStrongSelection(); }, []);

  async function newChat() {
    setDrawer(false);
    setError('');
    try {
      const conversation = await oracleCreateChatConversation();
      localMessagesRef.current.delete(conversation.id);
      setConversations(current => [conversation, ...current]);
      setActiveId(conversation.id);
      setMessages([]);
      setPhoto(null);
      composerRef.current?.clear();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'A new chat could not be created.');
    }
  }

  function appendLocalMessages(incoming: ChatMessage[], key: string) {
    localMessagesRef.current.set(key, mergeChatMessages(localMessagesRef.current.get(key) ?? [], incoming));
    setMessages(current => mergeChatMessages(current, incoming));
    scrollToEnd();
  }

  function assistantMessage(content: string): ChatMessage {
    const clientMessageId = newClientId();
    return {
      id: `local-action-${clientMessageId}`,
      clientMessageId: `${clientMessageId}:action`,
      role: 'assistant',
      content,
      createdAt: Date.now(),
    };
  }

  async function ensureActionConversationKey(startKey: string): Promise<string> {
    if (activeId) return activeId;
    try {
      const conversation = await oracleCreateChatConversation();
      const local = localMessagesRef.current.get(startKey) ?? [];
      if (local.length) localMessagesRef.current.set(conversation.id, mergeChatMessages(localMessagesRef.current.get(conversation.id) ?? [], local));
      localMessagesRef.current.delete(startKey);
      setConversations(current => current.some(item => item.id === conversation.id) ? current : [conversation, ...current]);
      setActiveId(conversation.id);
      return conversation.id;
    } catch {
      return startKey;
    }
  }

  async function handleChatAction(action: ChatAction, key: string) {
    if (action.kind === 'invalid_action') {
      appendLocalMessages([assistantMessage(action.message)], key);
      return;
    }
    if (action.kind === 'add_water') {
      const beforeTotal = waterTotalMlForDay(n.waterLogs, n.logs, today);
      try {
        const entry = await n.addWater(action.amountMl, today);
        const totalMl = beforeTotal + action.amountMl;
        const reply = assistantMessage(`Done. Added ${action.amountMl.toLocaleString()} ml of water. Your total for today is now ${totalMl.toLocaleString()} ml, including water from food.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'water', status: 'done', amountMl: action.amountMl, totalMl, waterLogId: entry.id, date: today },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Water could not be added, so nothing was saved. Please try again in a little while, for example: add 250 ml water.')], key);
      }
      return;
    }
    if (action.kind === 'add_food') {
      try {
        const found = searchIndianFoods(action.query, getBundledIndianFoods(), n.logs, 5)[0];
        if (!found) {
          appendLocalMessages([assistantMessage(`"${action.query}" was not found in the food list, so nothing was added. Try a clearer name, or search for it on the Log screen. I will not make up nutrition numbers.`)], key);
          return;
        }
        const food = scaleChatFood(found, action.quantity, action.grams);
        const reply = assistantMessage(`Add this one? Check the exact nutrition below. It will go into your diary under ${MEAL_LABELS[action.meal]} only after you tap Confirm.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'food', status: 'pending', food, meal: action.meal },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Food search did not work, so nothing was added. Please try again in a little while.')], key);
      }
      return;
    }
    if (action.kind === 'log_weight') {
      const previousWeightKg = n.weights.find(log => log.date === today)?.weight;
      try {
        await n.addWeight(action.weightKg, today);
        const reply = assistantMessage(`Done. Logged today's weight as ${trimNumber(action.weightKg)} kg.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'weight', status: 'done', weightKg: action.weightKg, previousWeightKg, date: today },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Weight could not be logged, so nothing was changed. Please try again in a little while.')], key);
      }
      return;
    }
    const previousStepsGoal = n.profile.dailyStepsGoal;
    try {
      await n.updateProfile({ dailyStepsGoal: action.stepsGoal });
      const reply = assistantMessage(`Done. Set your daily steps goal to ${action.stepsGoal.toLocaleString()} steps.`);
      setActionCards(current => ({
        ...current,
        [reply.id]: { kind: 'steps', status: 'done', stepsGoal: action.stepsGoal, previousStepsGoal },
      }));
      appendLocalMessages([reply], key);
    } catch {
      appendLocalMessages([assistantMessage('Your steps goal could not be set, so nothing was changed. Please try again in a little while.')], key);
    }
  }

  async function sendLocalAction(message: string, action: ChatAction) {
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    composerRef.current?.clear();
    setFailedSend(null);
    const clientMessageId = newClientId();
    const optimistic: ChatMessage = {
      id: `local-${clientMessageId}`, clientMessageId,
      role: 'user', content: message, createdAt: Date.now(),
    };
    const startKey = activeId ?? 'local-new';
    appendLocalMessages([optimistic], startKey);
    try {
      const key = await ensureActionConversationKey(startKey);
      await handleChatAction(action, key);
    } catch {
      appendLocalMessages([assistantMessage('That action could not be completed, so nothing was added or changed. Please try again in a little while.')], activeId ?? startKey);
    } finally {
      sendingRef.current = false;
      setBusy(false);
      scrollToEnd();
    }
  }

  async function confirmFoodAction(messageId: string, card: Extract<ActionCardState, { kind: 'food' }>) {
    if (actionBusyRef.current.has(messageId)) return;
    actionBusyRef.current.add(messageId);
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'busy' } }));
    try {
      const log = await n.addFood(card.food, card.meal, today, { waitForSave: true });
      const todayTotal = sumMacros(n.logs.filter(item => item.date === today));
      const calories = Math.round(todayTotal.calories + log.macros.calories);
      const protein = trimNumber(todayTotal.protein + log.macros.protein);
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'done', foodLogId: log.id } }));
      appendLocalMessages([assistantMessage(`Done. Added ${card.food.name} to ${MEAL_LABELS[card.meal]}. It has ${Math.round(log.macros.calories)} kcal and ${trimNumber(log.macros.protein)} g of protein. Your total for today is now ${calories.toLocaleString()} kcal and ${protein} g of protein.`)], activeId ?? 'local-new');
    } catch {
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'error' } }));
      appendLocalMessages([assistantMessage(`${card.food.name} could not be added, so nothing went into your diary. Tap Confirm on the card to try again.`)], activeId ?? 'local-new');
    } finally {
      actionBusyRef.current.delete(messageId);
      scrollToEnd();
    }
  }

  function cancelFoodAction(messageId: string, card: Extract<ActionCardState, { kind: 'food' }>) {
    if (actionBusyRef.current.has(messageId)) return;
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'cancelled' } }));
    appendLocalMessages([assistantMessage(`Okay, ${card.food.name} was not added.`)], activeId ?? 'local-new');
  }

  async function undoAction(messageId: string, card: ActionCardState) {
    if (actionBusyRef.current.has(messageId)) return;
    actionBusyRef.current.add(messageId);
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'busy' } as ActionCardState }));
    try {
      let replyText = '';
      if (card.kind === 'water') {
        const totalMl = Math.max(0, waterTotalMlForDay(n.waterLogs, n.logs, card.date) - card.amountMl);
        await n.deleteWater(card.waterLogId);
        replyText = `Undone. Removed ${card.amountMl.toLocaleString()} ml of water. Your total for today is now ${totalMl.toLocaleString()} ml, including water from food.`;
      } else if (card.kind === 'food') {
        if (!card.foodLogId) throw new Error('missing food log');
        await n.deleteFood(card.foodLogId);
        replyText = `Undone. Removed ${card.food.name} from your diary.`;
      } else if (card.kind === 'weight') {
        if (card.previousWeightKg !== undefined) await n.addWeight(card.previousWeightKg, card.date);
        else await n.deleteWeight(card.date);
        replyText = card.previousWeightKg !== undefined
          ? `Undone. Restored today's weight to ${trimNumber(card.previousWeightKg)} kg.`
          : 'Undone. Removed the weight log for today.';
      } else {
        await n.updateProfile({ dailyStepsGoal: card.previousStepsGoal });
        replyText = card.previousStepsGoal !== undefined
          ? `Undone. Restored your daily steps goal to ${card.previousStepsGoal.toLocaleString()} steps.`
          : 'Undone. Removed the steps goal change.';
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'undone' } as ActionCardState }));
      appendLocalMessages([assistantMessage(replyText)], activeId ?? 'local-new');
    } catch {
      setActionCards(current => ({ ...current, [messageId]: card }));
      appendLocalMessages([assistantMessage('Undo did not work, so nothing was changed. Tap Undo on the card to try again.')], activeId ?? 'local-new');
    } finally {
      actionBusyRef.current.delete(messageId);
      scrollToEnd();
    }
  }

  async function send(text: string, retry?: PendingSend) {
    const message = (retry?.content ?? text).trim().slice(0, 1000);
    if ((!message && !photo) || sendingRef.current || !signedIn) return;
    if (!retry) {
      // A clear diary command must run in the app even if a photo is still
      // attached. Sending it to the model lets the model claim it logged
      // water or food when nothing was actually saved.
      const action = parseChatAction(message, { glassSizeMl: n.appSettings.glassSizeMl });
      if (action) {
        setPhoto(null);
        await sendLocalAction(message, action);
        return;
      }
    }
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    composerRef.current?.clear();
    const pending = retry ?? { clientMessageId: newClientId(), content: message || 'What is in this photo? How does this food look?' };
    setFailedSend(null);
    const optimistic: ChatMessage = {
      id: `local-${pending.clientMessageId}`, clientMessageId: pending.clientMessageId,
      role: 'user', content: photo ? `${pending.content} [Photo attached]` : pending.content, createdAt: Date.now(),
    };
    if (!retry) setMessages(current => mergeChatMessages(current, [optimistic]));
    scrollToEnd();
    const conversationId = activeId;
    const chatContext = context;
    const chatMode = mode;
    const attachedPhoto = photo;
    const finishSend = () => {
      sendingRef.current = false;
      setBusy(false);
      scrollToEnd();
    };
    aiProcessing.startAiJob({
      key: aiJobKey('ai-chat', pending.clientMessageId),
      title: attachedPhoto ? 'Looking at your photo' : 'AI is thinking of a reply',
      detail: pending.content,
      statuses: attachedPhoto ? [
        'Hang tight. Checking the macros in your photo.',
        'Looking at the plate and portion size.',
        'Almost there. Bringing your reply.',
      ] : [
        'Hang tight. Writing your reply.',
        'Checking your diary and goals.',
        'Almost there. Bringing your reply.',
      ],
      readyLabel: 'Your AI reply is ready',
      showAfterMs: attachedPhoto ? 1800 : 3200,
      resultRoute: '/ai-chat',
      task: signal => oracleSendChat(pending.content, chatContext, conversationId ?? 'new', pending.clientMessageId, {
        conversationId: conversationId ?? undefined,
        mode: chatMode,
        image: attachedPhoto ? { mimeType: attachedPhoto.mimeType, dataBase64: attachedPhoto.base64 } : undefined,
        signal,
      }),
      onResult: result => {
        if (result.conversationId) {
          if (!conversationId) {
            const local = localMessagesRef.current.get('local-new') ?? [];
            if (local.length) {
              localMessagesRef.current.set(result.conversationId, mergeChatMessages(localMessagesRef.current.get(result.conversationId) ?? [], local));
              localMessagesRef.current.delete('local-new');
            }
          }
          setActiveId(result.conversationId);
        }
        if (typeof result.smartAvailable === 'boolean') setSmartAvailable(result.smartAvailable);
        if (chatMode === 'smart' && result.smartAvailable === false) {
          setVoiceNote('Smart mode is not on yet, so Fast mode answered instead 🐣');
        }
        const incoming = result.messages.length ? result.messages : [
          { ...optimistic, id: `server-${pending.clientMessageId}` },
          { id: `local-reply-${pending.clientMessageId}`, clientMessageId: `${pending.clientMessageId}:reply`, role: 'assistant' as const, content: result.reply, createdAt: Date.now() },
        ];
        setMessages(current => mergeChatMessages(current, incoming));
        setPhoto(null);
        setFailedSend(null);
        finishSend();
        void refreshConversations().catch(() => undefined);
      },
      onError: sendError => {
        setError(sendError.message || 'AI Coach could not reply. Tap Send again.');
        setFailedSend(pending);
        finishSend();
      },
      onCancel: () => {
        setError('The AI reply was cancelled. Tap Send again.');
        setFailedSend(pending);
        finishSend();
      },
    });
  }

  sendRef.current = send;

  async function attachPhoto(fromCamera: boolean) {
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setError('Photo permission was not granted.'); return; }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.base64 || !asset.uri) return;
      if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) { setError('Please keep the photo under 4 MB.'); return; }
      const mimeType = asset.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType) ? asset.mimeType : 'image/jpeg';
      setPhoto({ uri: asset.uri, base64: asset.base64, mimeType });
    } catch {
      setError('That photo could not be attached 🐣 Please try again.');
    }
  }

  attachRef.current = attachPhoto;

  async function toggleDictation() {
    try {
      if (recording) {
        setRecording(false);
        try { if (recorder.isRecording) await recorder.stop(); } catch { /* ignore */ }
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
        if (!recorder.uri) { setError('No audio was recorded 🐣'); return; }
        const recordedUri = recorder.uri;
        setBusy(true);
        aiProcessing.startAiJob({
          key: aiJobKey('ai-chat-dictation', recordedUri),
          title: 'Writing down your voice',
          detail: 'Turning your recording into words.',
          statuses: ['Hang tight. Listening to you.', 'Writing your words clearly.', 'Almost there.'],
          readyLabel: 'Your dictation is ready',
          showAfterMs: 2200,
          resultRoute: '/ai-chat',
          task: async signal => {
            const payload = await audioUriToPayload(recordedUri);
            return oracleTranscribeChatAudio(payload.mimeType, payload.audioBase64, signal);
          },
          onResult: transcript => {
            if (transcript) composerRef.current?.append(transcript);
            setBusy(false);
          },
          onError: () => {
            setError('Dictation did not work 🐣 Please type your message instead.');
            setBusy(false);
          },
          onCancel: () => {
            setError('Dictation was cancelled.');
            setBusy(false);
          },
        });
        return;
      }
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) { setError('Microphone permission was not granted.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.recordForDuration(60);
      setRecording(true);
      setVoiceNote('Recording… tap the mic again and I will write it down 🎤');
    } catch {
      setRecording(false);
      setError('Dictation did not work 🐣 Please type your message instead.');
    } finally {
      setBusy(false);
    }
  }

  dictationRef.current = toggleDictation;

  function applyVoiceResult(result: CoachVoiceResult) {
    if (result.conversationId) setActiveId(result.conversationId);
    if (result.messages.length) {
      const key = result.conversationId ?? activeId ?? 'local-new';
      localMessagesRef.current.set(key, mergeChatMessages(localMessagesRef.current.get(key) ?? [], result.messages));
      setMessages(current => mergeChatMessages(current, result.messages));
    }
    if (result.conversation) {
      setConversations(current => [
        result.conversation!,
        ...current.filter(item => item.id !== result.conversation!.id),
      ]);
    }
    void refreshConversations().catch(() => undefined);
    scrollToEnd();
  }

  const firstName = firstNameFrom(n.profile.displayName);
  const activeConversation = conversations.find(item => item.id === activeId) ?? null;
  const visibleConversations = useMemo(() => {
    const query = drawerSearch.trim().toLowerCase();
    return query ? conversations.filter(item => item.title.toLowerCase().includes(query)) : conversations;
  }, [conversations, drawerSearch]);
  function renderActionCard(messageId: string) {
    const card = actionCards[messageId];
    if (!card) return null;
    const busyCard = card.status === 'busy';
    const undoButton = card.status === 'done' ? (
      <Pressable accessibilityLabel="Undo this action" disabled={busyCard} onPress={() => void undoAction(messageId, card)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, opacity: busyCard ? 0.55 : 1 }}>
        <Undo2 size={15} color={C.text} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Undo</Text>
      </Pressable>
    ) : null;
    return (
      <View style={{ marginTop: 8, backgroundColor: C.cardInner, borderColor: '#C98A4B', borderWidth: 1.5, borderRadius: 18, padding: 13, gap: 8 }}>
        {card.kind === 'water' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>💧 {card.amountMl.toLocaleString()} ml water</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Total today is {card.totalMl.toLocaleString()} ml. Water from food is included.</Text>
          </>
        )}
        {card.kind === 'food' && (
          <>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '900' }}>{card.food.name}</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>{card.food.serving} · {MEAL_LABELS[card.meal]}</Text>
            <Text style={{ color: C.text, fontSize: 13, lineHeight: 19, fontWeight: '700' }}>
              {Math.round(card.food.macros.calories)} kcal · Protein {trimNumber(card.food.macros.protein)} g · Carbs {trimNumber(card.food.macros.carbs)} g · Fat {trimNumber(card.food.macros.fat)} g{card.food.fiber !== undefined ? ` · Fiber ${trimNumber(card.food.fiber)} g` : ''}
            </Text>
            {(card.status === 'pending' || card.status === 'error') && (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Pressable accessibilityLabel={`Confirm add ${card.food.name}`} disabled={busyCard} onPress={() => void confirmFoodAction(messageId, card)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Check size={15} color={C.onAccent} />
                  <Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '900' }}>Confirm add</Text>
                </Pressable>
                <Pressable accessibilityLabel={`Cancel add ${card.food.name}`} disabled={busyCard} onPress={() => cancelFoodAction(messageId, card)}
                  style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Cancel</Text>
                </Pressable>
              </View>
            )}
            {card.status === 'cancelled' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Cancelled. Nothing went into your diary.</Text>}
            {card.status === 'error' && <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Could not add it. Tap Confirm to try again.</Text>}
          </>
        )}
        {card.kind === 'weight' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>⚖️ Weight {trimNumber(card.weightKg)} kg</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Logged for today.</Text>
          </>
        )}
        {card.kind === 'steps' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>👣 Steps goal {card.stepsGoal.toLocaleString()}</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Your daily steps goal is set.</Text>
          </>
        )}
        {busyCard && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator color={C.coral} size="small" />
            <Text style={{ color: C.muted, fontSize: 12 }}>Saving…</Text>
          </View>
        )}
        {card.status === 'undone' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Undone.</Text>}
        {undoButton}
      </View>
    );
  }

  const messageItems = useMemo(() => {
    let lastDay = '';
    return messages.map(message => {
      const day = dayLabel(message.createdAt);
      const showDay = day !== lastDay;
      lastDay = day;
      return { message, day, showDay };
    });
  }, [messages]);

  const renderMessage = useCallback(({ item }: { item: { message: ChatMessage; day: string; showDay: boolean } }) => {
    const { message, day, showDay } = item;
    return (
      <View style={{ gap: 8 }}>
        {showDay && (
          <View style={{ alignSelf: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 5 }}>
            <Text style={{ color: C.muted, fontSize: 11, fontWeight: '700' }}>{day}</Text>
          </View>
        )}
        {message.role === 'user' ? (
          <View style={{ alignSelf: 'flex-end', maxWidth: compactChat ? '94%' : '90%', minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 21, borderBottomRightRadius: 7, paddingHorizontal: 16, paddingVertical: 12 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontWeight: '700' }}>{message.content}</Text>
              </LinearGradient>
              <Text style={{ color: C.muted, fontSize: 10, textAlign: 'right', marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
            </View>
            <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={34} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', maxWidth: '98%', minWidth: 0 }}>
            <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 3 }}>
              <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="idle" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 21, borderBottomLeftRadius: 7, paddingHorizontal: 16, paddingVertical: 12 }}>
                <Text style={{ color: '#22C55E', fontSize: 10, lineHeight: 14, fontWeight: '900', marginBottom: 4 }}>● Based on today's log</Text>
                <Text style={{ color: C.text, fontSize: 14, lineHeight: 21 }}>
                  {parseChatMarkdown(message.content).map((segment, index) => (
                    <Text key={`${message.id}-${index}`} style={segment.bold ? { fontWeight: '800' } : undefined}>{segment.text}</Text>
                  ))}
                </Text>
              </View>
              {renderActionCard(message.id)}
              <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
            </View>
          </View>
        )}
      </View>
    );
  // renderActionCard reads the current action card state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionCards, compactChat, n.profile.displayName, n.profile.profilePhotoDataUri, n.profile.profilePhotoUpdatedAt, n.user?.id, owner, spriteId, themeMode]);

  const handleCoachScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    edgeScroll(event);
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    coachAtBottomRef.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 90;
  }, [edgeScroll]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={chatKeyboardBehavior(Platform.OS)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: compactChat ? 10 : 14, paddingTop: insets.top + 10, paddingBottom: 10, gap: compactChat ? 8 : 10, backgroundColor: C.bg }}>
        <Pressable accessibilityLabel="Back to Social" onPress={() => onBack ? onBack() : router.navigate('/chat' as never)} style={{ width: 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}>
          <ArrowLeft size={21} color={C.text} />
        </Pressable>
        <View style={{ width: 48, height: 48, flexShrink: 0, borderRadius: 24, padding: 2, borderWidth: 2, borderColor: '#EC4899', backgroundColor: C.cardInner }}>
          <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={40} pose="standing" />
          <View accessibilityLabel="Active now" style={{ position: 'absolute', right: -1, bottom: 1, width: 13, height: 13, borderRadius: 7, backgroundColor: '#22C55E', borderWidth: 2, borderColor: C.bg }} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text numberOfLines={1} style={{ color: C.text, fontSize: 20, lineHeight: 24, fontWeight: '900' }}>AI Coach</Text>
            <Sparkles size={15} color="#F59E0B" />
          </View>
          <Text numberOfLines={1} style={{ color: C.muted, fontSize: 11, lineHeight: 15 }}>
            <Text style={{ color: '#22C55E', fontWeight: '900' }}>● Active now</Text> · Your personal coach
          </Text>
        </View>
        <Pressable accessibilityLabel="Start voice conversation" onPress={() => { setVoiceOpen(true); void hapticStrongSelection(); }} style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 20, overflow: 'hidden' }}>
          <LinearGradient colors={['#1D4ED8', '#38BDF8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <AudioLines size={21} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>
        <Pressable accessibilityLabel="Open coach history" onPress={() => setDrawer(true)} style={{ width: 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}>
          <Menu size={20} color={C.text} />
        </Pressable>
        <Pressable accessibilityLabel="New coach chat" onPress={() => void newChat()} style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 20, overflow: 'hidden' }}>
          <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={21} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 4 }}>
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
          <Text style={{ color: C.muted, fontSize: 11, alignSelf: 'center', flex: 1 }}>Smart is not on yet, so Fast will be used</Text>
        )}
      </View>

      <FlatList
        ref={scrollRef}
        data={signedIn ? messageItems : []}
        keyExtractor={item => item.message.id}
        renderItem={renderMessage}
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ paddingHorizontal: compactChat ? 12 : 16, paddingTop: 14, paddingBottom: 20, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        onScroll={handleCoachScroll}
        scrollEventThrottle={8}
        bounces
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        onContentSizeChange={() => { if (messages.length && coachAtBottomRef.current) scrollToEnd(); }}
        ListHeaderComponent={!signedIn ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={76} pose="standing" />
              <Text style={[s.label, { textAlign: 'center' }]}>Please sign in first</Text>
              <Text style={[s.sub, { textAlign: 'center' }]}>AI Coach uses a summary of your private diary, so you need to sign in with your Oakawol email account.</Text>
            </View>
          </Card>
        ) : (
          <View style={{ gap: 12 }}>
            <CoachPlanHeader themeMode={themeMode} coachSummary={coachSummary} compactChat={compactChat} busy={busy} onQuickAction={handleQuickAction} />
            {loading && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <ActivityIndicator color={C.coral} />
                <Text style={s.sub}>Loading your coach history…</Text>
              </View>
            )}
          </View>
        )}
        ListFooterComponent={(
          <View style={{ gap: 12 }}>
            {signedIn && busy && (
              <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
                <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 3 }}>
                  <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="sitting" />
                </View>
                <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <ActivityIndicator color={C.coral} size="small" />
                  <Text style={s.sub}>Thinking…</Text>
                </View>
              </View>
            )}
            {!!error && (
              <Card>
                <Text accessibilityRole="alert" style={s.error}>{error}</Text>
                {!!failedSend && signedIn && <Button title="Send again" secondary disabled={busy} onPress={() => void send(failedSend.content, failedSend)} />}
              </Card>
            )}
          </View>
        )}
      />
      {signedIn && (
        <View style={{ paddingHorizontal: compactChat ? 8 : 12, paddingTop: 8, paddingBottom: keyboardOpen ? chatComposerBottomPadding(true) : Math.max(14, insets.bottom + 8), backgroundColor: C.bg }}>
          {!!voiceNote && <Text style={{ color: C.muted, fontSize: 11, textAlign: 'center', marginBottom: 6 }}>{voiceNote}</Text>}
          {!!photo && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Image source={{ uri: photo.uri }} style={{ width: 54, height: 54, borderRadius: 14 }} resizeMode="cover" />
              <Text style={{ color: C.text, fontSize: 13, flex: 1 }}>Photo attached. Write your question and send it 📷</Text>
              <Pressable accessibilityLabel="Remove photo" onPress={() => setPhoto(null)}><X size={19} color={C.muted} /></Pressable>
            </View>
          )}
          <CoachComposer
            ref={composerRef}
            themeMode={themeMode}
            busy={busy}
            recording={recording}
            hasPhoto={!!photo}
            tinyChat={tinyChat}
            onSend={handleComposerSend}
            onAttachPress={handleAttachPress}
            onPasteEmpty={handlePasteEmpty}
            onToggleDictation={handleToggleDictation}
            onVoicePress={handleVoicePress}
          />
          {!keyboardOpen && (
            <Text style={{ color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 7 }}>
              Answers are based on your logged numbers. For medical advice, please ask a doctor.
            </Text>
          )}
        </View>
      )}

      <AiCoachVoiceModal
        visible={voiceOpen}
        context={context}
        conversationId={activeId}
        onConversation={applyVoiceResult}
        onClose={result => { applyVoiceResult(result); setVoiceOpen(false); }}
      />

      <Modal visible={drawer} transparent animationType="none" onRequestClose={() => setDrawer(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <Animated.View style={{ width: '86%', maxWidth: 340, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 16, backgroundColor: C.bg, borderRightColor: '#A855F7', borderRightWidth: 2, paddingHorizontal: 18, gap: 14, transform: [{ translateX: drawerAnim.interpolate({ inputRange: [0, 1], outputRange: [-350, 0] }) }] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, padding: 2, borderWidth: 2, borderColor: '#EC4899', backgroundColor: C.cardInner }}>
                <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={44} pose="standing" />
                <View style={{ position: 'absolute', right: -1, bottom: 1, width: 14, height: 14, borderRadius: 7, backgroundColor: '#7C3AED', borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
                  <Sparkles size={8} color="#FFFFFF" />
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: C.text, fontSize: 21, lineHeight: 25, fontWeight: '900' }}>AI Coach</Text>
                <Text style={{ color: '#22C55E', fontSize: 11, lineHeight: 15, fontWeight: '800' }}>History preserved</Text>
              </View>
              <Pressable accessibilityLabel="Close coach history" onPress={() => setDrawer(false)} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}>
                <X size={19} color={C.muted} />
              </Pressable>
            </View>
            <Pressable accessibilityLabel="New coach chat" onPress={() => void newChat()} style={{ borderRadius: 999, overflow: 'hidden' }}>
              <LinearGradient colors={['#7C3AED', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Plus size={18} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '900' }}>New coach chat</Text>
              </LinearGradient>
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 }}>
              <Search size={16} color={C.muted} />
              <TextInput accessibilityLabel="Search coach history" value={drawerSearch} onChangeText={setDrawerSearch} placeholder="Search history"
                placeholderTextColor={C.muted} style={{ flex: 1, color: C.text, fontSize: 14 }} />
            </View>
            <FlatList
              data={visibleConversations}
              keyExtractor={conversation => conversation.id}
              onScroll={drawerScroll}
              scrollEventThrottle={8}
              bounces
              initialNumToRender={12}
              maxToRenderPerBatch={8}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              contentContainerStyle={{ gap: 8, paddingBottom: 30 }}
              ListEmptyComponent={<Text style={s.sub}>No coach chats yet. Tap New coach chat to start.</Text>}
              ListFooterComponent={(
                <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 16, gap: 6, marginTop: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                    <Sparkles size={15} color="#F59E0B" />
                    <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>Your old AI Chat history</Text>
                  </View>
                  <Text style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}>All previous chats stay here after the name changes to AI Coach.</Text>
                </View>
              )}
              renderItem={({ item: conversation }) => (
                <Pressable accessibilityLabel={`Open chat ${conversation.title}`}
                  onPress={() => void openConversation(conversation.id)}
                  style={{ backgroundColor: conversation.id === activeId ? C.cardInner : 'transparent', borderColor: conversation.id === activeId ? '#EC4899' : 'transparent', borderWidth: conversation.id === activeId ? 1.5 : 1, borderRadius: 18, padding: 13 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text numberOfLines={1} style={{ color: C.text, fontWeight: '800', fontSize: 14, flex: 1 }}>{conversation.title}</Text>
                    <Text style={{ color: C.muted, fontSize: 10 }}>{listTimeLabel(conversation.updatedAt)}</Text>
                    <Pressable accessibilityLabel={`Chat options ${conversation.title}`} onPress={() => { setMenuFor(conversation); setRenameText(conversation.title); }} style={{ padding: 4 }}>
                      <MoreVertical size={17} color={C.muted} />
                    </Pressable>
                  </View>
                  {!!conversation.lastMessage && <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12, marginTop: 3 }}>{conversation.lastMessage}</Text>}
                </Pressable>
              )}
            />
          </Animated.View>
          <Pressable accessibilityLabel="Close coach history" onPress={() => setDrawer(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} />
        </View>
      </Modal>

      <Modal visible={!!menuFor} transparent animationType="slide" onRequestClose={() => setMenuFor(null)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: C.bg }} behavior={chatKeyboardBehavior(Platform.OS)}>
          <Pressable accessibilityLabel="Close chat options" onPress={() => setMenuFor(null)} style={{ flex: 1 }} />
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '92%', paddingHorizontal: 18, paddingTop: 20, gap: 13, paddingBottom: Math.max(24, insets.bottom + 16) }}>
            <Text style={{ color: C.text, fontSize: 19, fontWeight: '900' }}>Rename chat</Text>
            <TextInput accessibilityLabel="Chat title" value={renameText} onChangeText={setRenameText} maxLength={80}
              placeholder="Chat name" placeholderTextColor={C.muted}
              style={{ color: C.text, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, fontSize: 15 }} />
            <Pressable accessibilityLabel="Save chat name" onPress={() => void (async () => {
              if (!menuFor || !renameText.trim()) return;
              try {
                const updated = await oracleRenameChatConversation(menuFor.id, renameText.trim());
                setConversations(current => current.map(item => item.id === updated.id ? updated : item));
                setMenuFor(null);
              } catch (e) { setError(e instanceof Error ? e.message : 'The name could not be changed.'); }
            })()} style={{ backgroundColor: C.coral, borderRadius: 999, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.onAccent, fontWeight: '800' }}>Save name</Text>
            </Pressable>
            <Pressable accessibilityLabel="Delete chat" onPress={() => {
              if (!menuFor) return;
              Alert.alert('Delete this chat?', 'This chat and its messages will be removed.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
                  try {
                    await oracleDeleteChatConversation(menuFor.id);
                    localMessagesRef.current.delete(menuFor.id);
                    void hapticDelete();
                    setConversations(current => current.filter(item => item.id !== menuFor.id));
                    if (activeId === menuFor.id) { setActiveId(null); setMessages([]); }
                    setMenuFor(null);
                  } catch (e) { setError(e instanceof Error ? e.message : 'The chat could not be deleted.'); }
                })() },
              ]);
            }} style={{ backgroundColor: C.cardInner, borderRadius: 999, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.danger, fontWeight: '800' }}>Delete chat</Text>
            </Pressable>
            <Pressable accessibilityLabel="Close chat options" onPress={() => setMenuFor(null)} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 999, borderWidth: 1.5, borderColor: '#C98A4B', backgroundColor: C.cardInner }}>
              <Text style={{ color: C.text, fontWeight: '900' }}>Close</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}
