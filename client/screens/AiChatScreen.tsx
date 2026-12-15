import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { ArrowLeft, Check, Menu, Mic, MoreVertical, Copy, Paperclip, Plus, Search, Send, Sparkles, Square, Undo2, Volume2, X, Zap } from 'lucide-react-native';
import { parseChatAction, scaleChatFood, waterTotalMlForDay, type ChatAction } from '../../shared/chatActions';
import { buildChatContext } from '../../shared/chatContext';
import { CHAT_INPUT_STYLE } from '../../shared/chatInput';
import { chatComposerBottomPadding, chatKeyboardBehavior } from '../../shared/chatKeyboard';
import { setChatFullBleed, setChatImmersive } from '../../shared/chatImmersive';
import { mergeChatMessages, parseChatMarkdown } from '../../shared/chatText';
import { localDate } from '../../shared/dates';
import { sumMacros } from '../../shared/nutrition';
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
import { hapticButtonPress, hapticDelete, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import { microSummary } from '../MicronutrientsCard';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import ProfileAvatar from '../ProfileAvatar';
import { useAiProcessing } from '../AiProcessing';
import { aiJobKey } from '../../shared/aiProcessing';
import { Button, C, Card, s } from '../ui';

const SUGGESTIONS = [
  '250 ml water add karo',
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
type ActionCardState =
  | { kind: 'water'; status: 'done' | 'busy' | 'undone'; amountMl: number; totalMl: number; waterLogId: string; date: string }
  | { kind: 'food'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; food: Food; meal: MealType; foodLogId?: string }
  | { kind: 'weight'; status: 'done' | 'busy' | 'undone'; weightKg: number; previousWeightKg?: number; date: string }
  | { kind: 'steps'; status: 'done' | 'busy' | 'undone'; stepsGoal: number; previousStepsGoal?: number };
const MEAL_LABELS: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
function trimNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export default function AiChatScreen({ onBack }: { onBack?: () => void } = {}) {
  useAppTheme(); // rerender in place on theme change, keep scroll position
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
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [actionCards, setActionCards] = useState<Record<string, ActionCardState>>({});
  const scrollRef = useRef<ScrollView | null>(null);
  const edgeScroll = useScrollEdgeHaptics();
  const drawerScroll = useScrollEdgeHaptics();
  const sendingRef = useRef(false);
  const localMessagesRef = useRef<Map<string, ChatMessage[]>>(new Map());
  const actionBusyRef = useRef<Set<string>>(new Set());
  const drawerAnim = useRef(new Animated.Value(0)).current;
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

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

  useEffect(() => {
    if (keyboardOpen) scrollToEnd();
  }, [keyboardOpen, scrollToEnd]);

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
      setDraft('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nayi chat nahi bani.');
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
        const reply = assistantMessage(`Ho gaya bhai. ${action.amountMl.toLocaleString()} ml water add kar diya. Aaj ka total ab ${totalMl.toLocaleString()} ml hai. Isme khane ka water bhi included hai.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'water', status: 'done', amountMl: action.amountMl, totalMl, waterLogId: entry.id, date: today },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Water add nahi ho paya bhai, isliye kuch add nahi kiya. Thodi der baad phir se likho: 250 ml water add karo.')], key);
      }
      return;
    }
    if (action.kind === 'add_food') {
      try {
        const found = searchIndianFoods(action.query, getBundledIndianFoods(), n.logs, 5)[0];
        if (!found) {
          appendLocalMessages([assistantMessage(`"${action.query}" khane ki list me nahi mila bhai, isliye kuch add nahi kiya. Naam thoda saaf likho ya Log screen se search karke add karo. Main andaze se number nahi banaunga.`)], key);
          return;
        }
        const food = scaleChatFood(found, action.quantity, action.grams);
        const reply = assistantMessage(`Ye wala add karun bhai? Neeche exact nutrition check kar lo. Confirm dabane par hi ${MEAL_LABELS[action.meal]} me diary me jayega.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'food', status: 'pending', food, meal: action.meal },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Khana search nahi ho paya bhai, isliye kuch add nahi kiya. Thodi der baad phir se try karo.')], key);
      }
      return;
    }
    if (action.kind === 'log_weight') {
      const previousWeightKg = n.weights.find(log => log.date === today)?.weight;
      try {
        await n.addWeight(action.weightKg, today);
        const reply = assistantMessage(`Ho gaya bhai. Aaj ka weight ${trimNumber(action.weightKg)} kg log kar diya.`);
        setActionCards(current => ({
          ...current,
          [reply.id]: { kind: 'weight', status: 'done', weightKg: action.weightKg, previousWeightKg, date: today },
        }));
        appendLocalMessages([reply], key);
      } catch {
        appendLocalMessages([assistantMessage('Weight log nahi ho paya bhai, isliye kuch change nahi kiya. Thodi der baad phir se try karo.')], key);
      }
      return;
    }
    const previousStepsGoal = n.profile.dailyStepsGoal;
    try {
      await n.updateProfile({ dailyStepsGoal: action.stepsGoal });
      const reply = assistantMessage(`Ho gaya bhai. Daily steps goal ${action.stepsGoal.toLocaleString()} steps set kar diya.`);
      setActionCards(current => ({
        ...current,
        [reply.id]: { kind: 'steps', status: 'done', stepsGoal: action.stepsGoal, previousStepsGoal },
      }));
      appendLocalMessages([reply], key);
    } catch {
      appendLocalMessages([assistantMessage('Steps goal set nahi ho paya bhai, isliye kuch change nahi kiya. Thodi der baad phir se try karo.')], key);
    }
  }

  async function sendLocalAction(message: string, action: ChatAction) {
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    setDraft('');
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
      appendLocalMessages([assistantMessage('Ye action ho nahi paya bhai, isliye kuch add ya change nahi kiya. Thodi der baad phir se try karo.')], activeId ?? startKey);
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
      const log = await n.addFood(card.food, card.meal, today);
      const todayTotal = sumMacros(n.logs.filter(item => item.date === today));
      const calories = Math.round(todayTotal.calories + log.macros.calories);
      const protein = trimNumber(todayTotal.protein + log.macros.protein);
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'done', foodLogId: log.id } }));
      appendLocalMessages([assistantMessage(`Ho gaya bhai. ${card.food.name} ${MEAL_LABELS[card.meal]} me add kar diya. Isme ${Math.round(log.macros.calories)} kcal aur protein ${trimNumber(log.macros.protein)} g hai. Aaj ka total ab ${calories.toLocaleString()} kcal aur protein ${protein} g hai.`)], activeId ?? 'local-new');
    } catch {
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'error' } }));
      appendLocalMessages([assistantMessage(`${card.food.name} add nahi ho paya bhai, isliye diary me kuch nahi gaya. Card par Confirm phir se dabakar try karo.`)], activeId ?? 'local-new');
    } finally {
      actionBusyRef.current.delete(messageId);
      scrollToEnd();
    }
  }

  function cancelFoodAction(messageId: string, card: Extract<ActionCardState, { kind: 'food' }>) {
    if (actionBusyRef.current.has(messageId)) return;
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'cancelled' } }));
    appendLocalMessages([assistantMessage(`Theek hai bhai, ${card.food.name} add nahi kiya.`)], activeId ?? 'local-new');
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
        replyText = `Undo ho gaya bhai. ${card.amountMl.toLocaleString()} ml water hata diya. Aaj ka total ab ${totalMl.toLocaleString()} ml hai. Isme khane ka water bhi included hai.`;
      } else if (card.kind === 'food') {
        if (!card.foodLogId) throw new Error('missing food log');
        await n.deleteFood(card.foodLogId);
        replyText = `Undo ho gaya bhai. ${card.food.name} diary se hata diya.`;
      } else if (card.kind === 'weight') {
        if (card.previousWeightKg !== undefined) await n.addWeight(card.previousWeightKg, card.date);
        else await n.deleteWeight(card.date);
        replyText = card.previousWeightKg !== undefined
          ? `Undo ho gaya bhai. Aaj ka weight wapas ${trimNumber(card.previousWeightKg)} kg kar diya.`
          : 'Undo ho gaya bhai. Aaj ka weight log hata diya.';
      } else {
        await n.updateProfile({ dailyStepsGoal: card.previousStepsGoal });
        replyText = card.previousStepsGoal !== undefined
          ? `Undo ho gaya bhai. Daily steps goal wapas ${card.previousStepsGoal.toLocaleString()} steps kar diya.`
          : 'Undo ho gaya bhai. Steps goal wala change hata diya.';
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'undone' } as ActionCardState }));
      appendLocalMessages([assistantMessage(replyText)], activeId ?? 'local-new');
    } catch {
      setActionCards(current => ({ ...current, [messageId]: card }));
      appendLocalMessages([assistantMessage('Undo nahi ho paya bhai, isliye kuch change nahi kiya. Card par Undo phir se dabakar try karo.')], activeId ?? 'local-new');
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
    setDraft('');
    const pending = retry ?? { clientMessageId: newClientId(), content: message || 'Is photo me kya hai? Khana kaisa hai batao.' };
    setFailedSend(null);
    const optimistic: ChatMessage = {
      id: `local-${pending.clientMessageId}`, clientMessageId: pending.clientMessageId,
      role: 'user', content: photo ? `${pending.content} [Photo bheji]` : pending.content, createdAt: Date.now(),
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
      title: attachedPhoto ? 'Photo samajh raha hun' : 'AI jawab soch raha hai',
      detail: pending.content,
      statuses: attachedPhoto ? [
        'Hang tight. Photo ke macros dekh raha hun.',
        'Plate aur portion samajh raha hun.',
        'Bas thoda sa aur. Jawab la raha hun.',
      ] : [
        'Hang tight. Tumhara jawab bana raha hun.',
        'Diary aur goal dekh kar soch raha hun.',
        'Bas thoda sa aur. Jawab la raha hun.',
      ],
      readyLabel: 'AI jawab ready hai',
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
          setVoiceNote('Smart mode abhi on nahi hai, Fast mode se jawab diya hai 🐣');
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
        setError(sendError.message || 'AI Chat jawab nahi de paya. Phir se bhejo dabao.');
        setFailedSend(pending);
        finishSend();
      },
      onCancel: () => {
        setError('AI jawab cancel kar diya. Phir se bhejo dabao.');
        setFailedSend(pending);
        finishSend();
      },
    });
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
        const recordedUri = recorder.uri;
        setBusy(true);
        aiProcessing.startAiJob({
          key: aiJobKey('ai-chat-dictation', recordedUri),
          title: 'Awaaz likh raha hun',
          detail: 'Recording ko words me badal raha hun.',
          statuses: ['Hang tight. Tumhari baat sun raha hun.', 'Words saaf karke likh raha hun.', 'Bas thoda sa aur.'],
          readyLabel: 'Dictation ready hai',
          showAfterMs: 2200,
          resultRoute: '/ai-chat',
          task: async signal => {
            const payload = await audioUriToPayload(recordedUri);
            return oracleTranscribeChatAudio(payload.mimeType, payload.audioBase64, signal);
          },
          onResult: transcript => {
            if (transcript) setDraft(current => `${current} ${transcript}`.trim().slice(0, 1000));
            setBusy(false);
          },
          onError: () => {
            setError('Dictation nahi chala 🐣 Type karke bhejo.');
            setBusy(false);
          },
          onCancel: () => {
            setError('Dictation cancel kar diya.');
            setBusy(false);
          },
        });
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
            <Text style={{ color: C.muted, fontSize: 12 }}>Aaj ka total {card.totalMl.toLocaleString()} ml. Khane ka water included hai.</Text>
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
                  <Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '900' }}>Confirm add karo</Text>
                </Pressable>
                <Pressable accessibilityLabel={`Cancel add ${card.food.name}`} disabled={busyCard} onPress={() => cancelFoodAction(messageId, card)}
                  style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Cancel</Text>
                </Pressable>
              </View>
            )}
            {card.status === 'cancelled' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Cancel kar diya. Diary me kuch nahi gaya.</Text>}
            {card.status === 'error' && <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Add nahi ho paya. Confirm phir se dabao.</Text>}
          </>
        )}
        {card.kind === 'weight' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>⚖️ Weight {trimNumber(card.weightKg)} kg</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Aaj ke liye log ho gaya hai.</Text>
          </>
        )}
        {card.kind === 'steps' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>👣 Steps goal {card.stepsGoal.toLocaleString()}</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Daily steps goal set ho gaya hai.</Text>
          </>
        )}
        {busyCard && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator color={C.coral} size="small" />
            <Text style={{ color: C.muted, fontSize: 12 }}>Save kar raha hun…</Text>
          </View>
        )}
        {card.status === 'undone' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Undo ho gaya hai.</Text>}
        {undoButton}
      </View>
    );
  }

  let lastDay = '';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={chatKeyboardBehavior(Platform.OS)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: compactChat ? 6 : 12, paddingTop: insets.top + 8, paddingBottom: 10, gap: compactChat ? 2 : 8, backgroundColor: C.card, borderBottomColor: C.line, borderBottomWidth: 1 }}>
        <Pressable accessibilityLabel="Back to Social" onPress={() => onBack ? onBack() : router.navigate('/chat' as never)} style={{ width: compactChat ? 36 : 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ArrowLeft size={22} color={C.text} />
        </Pressable>
        <Pressable accessibilityLabel="Open chat list" onPress={() => setDrawer(true)} style={{ width: compactChat ? 36 : 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Menu size={22} color={C.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: 17, fontWeight: '900' }}>{activeConversation?.title ?? 'AI Chat'}</Text>
          <Text style={{ color: C.muted, fontSize: 11 }}>Tumhara cozy coach ✨</Text>
        </View>
        <Pressable accessibilityLabel="New chat" onPress={() => void newChat()} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: compactChat ? 10 : 13, paddingVertical: 9, flexShrink: 0 }}>
          <Plus size={16} color={C.onAccent} />
          <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 12 }}>New</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 10 }}>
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
        contentContainerStyle={{ paddingHorizontal: compactChat ? 12 : 16, paddingTop: 14, paddingBottom: 20, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        onScroll={edgeScroll}
        scrollEventThrottle={8}
        bounces
        onContentSizeChange={() => { if (messages.length) scrollToEnd(); }}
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
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text style={[s.label, { lineHeight: 24 }]}>Namaste{firstName ? ` ${firstName}` : ''}!</Text>
                    <Text style={s.sub}>Main tumhara aaj ka khana, protein, fiber, water, weight, steps, sleep, recovery aur streak dekh sakta hun. Water, khana, weight aur steps goal yahin bol kar add kar sakte ho. Kuch bhi poochho, photo bhi bhej sakte ho.</Text>
                  </View>
                  {!tinyChat && <Sparkles color={C.coral} size={24} />}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SUGGESTIONS.map(suggestion => (
                    <Pressable key={suggestion} accessibilityLabel={suggestion} disabled={busy}
                      onPress={() => { void hapticTabSelect(); void send(suggestion); }}
                      style={{ maxWidth: '100%', backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 }}>
                      <Text style={{ color: C.text, fontSize: 12, lineHeight: 17, fontWeight: '700', flexShrink: 1 }}>{suggestion}</Text>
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
                    <View style={{ alignSelf: 'flex-end', maxWidth: compactChat ? '94%' : '90%', minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                      <View style={{ flexShrink: 1, minWidth: 0 }}>
                        <View style={{ backgroundColor: C.coral, borderRadius: 19, borderBottomRightRadius: 6, paddingHorizontal: 15, paddingVertical: 11, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.18, shadowRadius: 6, elevation: 3 }}>
                          <Text style={{ color: C.onAccent, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>{message.content}</Text>
                        </View>
                        <Text style={{ color: C.muted, fontSize: 10, textAlign: 'right', marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
                      </View>
                      <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={34} />
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', maxWidth: '98%', minWidth: 0 }}>
                      <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 14, padding: 3 }}>
                        <PixelAvatar spriteId={spriteId} seed={owner ?? n.profile.displayName} size={38} pose="idle" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 19, borderBottomLeftRadius: 6, paddingHorizontal: 15, paddingVertical: 11, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.14, shadowRadius: 6, elevation: 3 }}>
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
        <View style={{ paddingHorizontal: compactChat ? 8 : 12, paddingTop: 8, paddingBottom: keyboardOpen ? chatComposerBottomPadding(true) : Math.max(14, insets.bottom + 8), backgroundColor: C.bg }}>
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
            }} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Paperclip size={21} color={C.muted} />
            </Pressable>
            <TextInput
              accessibilityLabel="Message AI Chat"
              placeholder={windowWidth < 350 ? 'Poochho…' : 'Kuch poochho…'}
              placeholderTextColor={C.muted}
              value={draft}
              onChangeText={value => setDraft(value.slice(0, 1000))}
              multiline
              maxLength={1000}
              editable={!busy}
              selectionColor={C.coral}
              style={{ flex: 1, flexBasis: 0, flexShrink: 1, minWidth: 0, color: C.text, ...CHAT_INPUT_STYLE }}
            />
            {!tinyChat && <Pressable accessibilityLabel="Paste message" onPress={() => void pasteClipboardText().then(text => { if (text) { setDraft(current => (current ? current + ' ' + text : text).slice(0, 1000)); } else setVoiceNote('Clipboard khaali hai 🐣'); })}
              style={{ width: 36, height: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
              <Copy size={19} color={C.muted} />
            </Pressable>}
            <Pressable accessibilityLabel={recording ? 'Stop dictation' : 'Dictate message'} onPress={() => void toggleDictation()}
              style={{ width: 40, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: recording ? C.danger : 'transparent' }}>
              {recording ? <Square size={17} color="#fff" /> : <Mic size={21} color={C.muted} />}
            </Pressable>
            {!tinyChat && <Pressable accessibilityLabel="Voice conversation" onPress={() => void speakLastReply()}
              style={{ width: 40, height: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
              <Volume2 size={21} color={C.muted} />
            </Pressable>}
            <Pressable accessibilityLabel="Send message" disabled={busy || (!draft.trim() && !photo)} onPress={() => void send(draft)}
              style={{ backgroundColor: C.coral, borderRadius: 999, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: busy || (!draft.trim() && !photo) ? 0.45 : 1 }}>
              <Send color={C.onAccent} size={18} />
            </Pressable>
          </View>
          {!keyboardOpen && (
            <Text style={{ color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 7 }}>
              Jawab tumhare logged numbers par hoga. Medical salah ke liye doctor se poochho.
            </Text>
          )}
        </View>
      )}

      <Modal visible={drawer} transparent animationType="none" onRequestClose={() => setDrawer(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <Animated.View style={{ width: '84%', maxWidth: 320, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, backgroundColor: C.card, borderRightColor: C.line, borderRightWidth: 1, padding: 18, gap: 12, transform: [{ translateX: drawerAnim.interpolate({ inputRange: [0, 1], outputRange: [-330, 0] }) }] }}>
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
            <ScrollView onScroll={drawerScroll} scrollEventThrottle={8} bounces contentContainerStyle={{ gap: 8, paddingBottom: 30 }}>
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
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }} behavior={chatKeyboardBehavior(Platform.OS)}>
          <Pressable accessibilityLabel="Close chat options" onPress={() => setMenuFor(null)} style={{ flex: 1 }} />
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '92%', paddingHorizontal: 18, paddingTop: 20, gap: 13, paddingBottom: Math.max(24, insets.bottom + 16) }}>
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
                    localMessagesRef.current.delete(menuFor.id);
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
            <Pressable accessibilityLabel="Close chat options" onPress={() => setMenuFor(null)} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 999, borderWidth: 1.5, borderColor: '#C98A4B', backgroundColor: C.cardInner }}>
              <Text style={{ color: C.text, fontWeight: '900' }}>Band karo</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}
