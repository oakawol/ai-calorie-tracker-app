import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppTheme } from '../../src/theme/ThemeContext';
import AnimatedChatWallpaper from '../AnimatedChatWallpaper';
import GuardedBlurView from '../GuardedBlurView';
import FastImage from '../FastImage';
import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, AppState, Easing, FlatList, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Brain from 'lucide-react-native/icons/brain';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import Egg from 'lucide-react-native/icons/egg';
import ImageIcon from 'lucide-react-native/icons/image';
import AudioLines from 'lucide-react-native/icons/audio-lines';
import Menu from 'lucide-react-native/icons/menu';
import Mic from 'lucide-react-native/icons/mic';
import MoreVertical from 'lucide-react-native/icons/more-vertical';
import Copy from 'lucide-react-native/icons/copy';
import Pencil from 'lucide-react-native/icons/pencil';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Square from 'lucide-react-native/icons/square';
import Trash2 from 'lucide-react-native/icons/trash-2';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import Undo2 from 'lucide-react-native/icons/undo-2';
import X from 'lucide-react-native/icons/x';
import Zap from 'lucide-react-native/icons/zap';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { mergeFoodLogUpdate, parseChatAction, sameCoachSavedMeal, sameFoodLogEntry, scaleChatFood, scaleChatFoodEdit, waterTotalMlForDay, type ChatAction } from '../../shared/chatActions';
import { buildChatContext } from '../../shared/chatContext';
import { CHAT_INPUT_STYLE } from '../../shared/chatInput';
import { availableCoachKeyboardLayout } from '../../shared/coachKeyboardLayout';
import { chatKeyboardAnimationDuration, chatKeyboardBehavior } from '../../shared/chatKeyboard';
import { setChatFullBleed, setChatImmersive } from '../../shared/chatImmersive';
import { mergeChatMessages, parseChatMarkdown } from '../../shared/chatText';
import { plainValuesEqual } from '../../shared/roomCacheLogic';
import { ANIMATED_CHAT_THEMES, findChatTheme } from '../../shared/chatThemes';
import { chatClockLabel, chatDayLabel, chatTimeLabel, localDate } from '../../shared/dates';
import { resolveFiberGoalG, resolveWaterGoalMl, sumMacros } from '../../shared/nutrition';
import { waterIsFloor } from '../../shared/water';
import { AI_COACH_QUICK_ACTIONS, buildAiCoachDaySummary } from '../../shared/aiCoach';
import type { Food, FoodLog, MealType, SavedFood, WaterLog } from '../../shared/types';
import { combineFoods } from '../../shared/foodHistory';
import { firstNameFrom } from '../../shared/name';
import type { IndoreWeather } from '../../shared/weather';
import { getIndoreWeather, loadCachedIndoreWeather, peekIndoreWeather } from '../../src/services/weather';
import {
  oracleChatConversationMessages, oracleChatConversations, oracleCreateChatConversation,
  oracleCreateCoachMemory, oracleDeleteChatConversation, oracleDeleteCoachMemory,
  oracleListCoachMemories, oracleRenameChatConversation, oracleSendChat, oracleTranscribeChatAudio,
  oracleUpdateCoachMemory,
  type ChatConversation, type ChatMessage, type CoachMemory,
} from '../../src/lib/oracleAuth';
import { pasteClipboardText } from '../../src/lib/roomChat';
import { getHealthStatus, readHealthSummary } from '../../src/services/healthKit';
import { loadIndianFoods, searchIndianFoods } from '../../src/services/indianFoods';
import { consumeCoachDictationAudio, readCoachDictationUri, startCoachDictation, stopCoachDictation } from '../../shared/coachDictation';
import { waitForRoomRecordingForeground } from '../../shared/roomRecording';
import { audioUriToPayload } from '../../src/services/voiceMealLogger';
import { preparePhotoBase64 } from '../../src/services/preparePhoto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNutritionPick, useNutritionStoreValue } from '../../src/store';
import { hapticButtonPress, hapticDelete, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import { microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import { formatWaterMl, formatWaterPairMl, formatWeightKg, isValidWeightKg, weightHistoryBounds } from '../../shared/appSettingsLogic';
import { journeyProgress } from '../../shared/journeyProgress';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import ProfileAvatar from '../ProfileAvatar';
import { useAiProcessing } from '../AiProcessing';
import { aiJobKey } from '../../shared/aiProcessing';
import { Button, C, Card, s } from '../ui';
import AiCoachVoiceModal, { type CoachVoiceResult } from '../AiCoachVoiceModal';
import { EmptyState, FeedbackBanner, ThinkingDots, useReducedMotion, FeedbackPressable, useStableAnimatedValue } from '../Motion';
import OrbitCoachBot from '../OrbitCoachBot';
import { createCoachViewportFollow } from '../coachViewportFollow';

const QUICK_ACTION_ICONS = { plan: CalendarDays, protein: Egg, weight: TrendingUp, review: ClipboardList } as const;

function newClientId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
function timeLabel(at: number): string {
  return chatClockLabel(at);
}
function dayLabel(at: number): string {
  return chatDayLabel(at);
}
function listTimeLabel(at: number): string {
  return chatTimeLabel(at);
}
const memoryKeyExtractor = (memory: CoachMemory) => memory.id;
const conversationKeyExtractor = (conversation: ChatConversation) => conversation.id;

interface PendingSend {
  clientMessageId: string; content: string;
  conversationId: string | null; mode: 'fast' | 'smart'; context: string;
  photo: AttachedPhoto | null;
}
interface AttachedPhoto { uri: string; base64: string; mimeType: string }
type ActionCardState =
  | { kind: 'water'; status: 'done' | 'busy' | 'undone'; amountMl: number; totalMl: number; waterLogId: string; waterLog?: WaterLog; date: string }
  | { kind: 'food'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; food: Food; meal: MealType; date: string; foodLogId?: string; addedLog?: FoodLog }
  | { kind: 'savedMeal'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; savedMeal: SavedFood; food: Food; meal: MealType; date: string; foodLogId?: string; addedLog?: FoodLog }
  | { kind: 'deleteFood'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; log: FoodLog; date: string }
  | { kind: 'editFood'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; log: FoodLog; nextFood: Food; editedLog?: FoodLog; date: string }
  | { kind: 'deleteWater'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; waterLogId: string; waterLog?: WaterLog; amountMl: number; date: string }
  | { kind: 'deleteWeight'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; weightKg: number; date: string }
  | { kind: 'memory'; status: 'done' | 'busy' | 'undone' | 'error'; memory: CoachMemory }
  | { kind: 'forgetMemory'; status: 'pending' | 'busy' | 'done' | 'cancelled' | 'undone' | 'error'; memory: CoachMemory; date: string }
  | { kind: 'weight'; status: 'done' | 'busy' | 'undone'; weightKg: number; previousWeightKg?: number; date: string }
  | { kind: 'steps'; status: 'done' | 'busy' | 'undone'; stepsGoal: number; previousStepsGoal?: number };
const MEAL_LABELS: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
function trimNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}


export interface CoachComposerHandle {
  clear: () => void;
  append: (text: string) => void;
  getDraft: () => string;
  replaceDraft: (text: string) => void;
}

// Linear max by createdAt instead of copying and sorting. Strict
// greater keeps the first entry on a tie, matching the stable
// descending sort whose first element this replaces.
function latestByCreatedAt<T extends { createdAt: string }>(items: readonly T[]): T | undefined {
  let latest: T | undefined;
  for (const item of items) {
    if (!latest || item.createdAt.localeCompare(latest.createdAt) > 0) latest = item;
  }
  return latest;
}

interface CoachComposerProps {
  themeMode: string;
  busy: boolean;
  recording: boolean;
  hasPhoto: boolean;
  tinyChat: boolean;
  keyboardOpen: boolean;
  inputMaxHeight: number;
  compactTools: boolean;
  dismissKeyboardTool: boolean;
  compactToolsDetail: string;
  onRemovePhoto: () => void;
  canUseTools: () => boolean;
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
  { themeMode, busy, recording, hasPhoto, tinyChat, keyboardOpen, inputMaxHeight, compactTools, dismissKeyboardTool, compactToolsDetail, onRemovePhoto, canUseTools, onSend, onAttachPress, onPasteEmpty, onToggleDictation, onVoicePress }, ref,
) {
  const inputRef = useRef<TextInput | null>(null);
  const draftRef = useRef('');
  const draftGenerationRef = useRef(0);
  useEffect(() => () => { draftGenerationRef.current += 1; }, []);
  const [hasText, setHasText] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  const applyText = useCallback((value: string) => {
    draftRef.current = value.slice(0, 1000);
    inputRef.current?.setNativeProps({ text: draftRef.current });
    setHasText(draftRef.current.trim().length > 0);
  }, []);

  useImperativeHandle(ref, () => ({
    clear: () => { draftGenerationRef.current += 1; applyText(''); },
    append: (text: string) => applyText(`${draftRef.current} ${text}`.trim()),
    getDraft: () => draftRef.current,
    replaceDraft: (text: string) => { draftGenerationRef.current += 1; applyText(text); },
  }), [applyText]);

  void themeMode; // rerender with fresh palette colors on theme change
  const sendDisabled = busy || (!hasText && !hasPhoto);
  const showSend = hasText || hasPhoto;
  const toolWidth = tinyChat ? 34 : 40;
  useEffect(() => { if (compactTools) setToolsOpen(false); }, [compactTools]);
  const pasteMessage = () => {
    setToolsOpen(false);
    const generation = draftGenerationRef.current;
    void pasteClipboardText().then(text => {
      if (generation !== draftGenerationRef.current || !canUseTools()) return;
      if (text) applyText(draftRef.current ? `${draftRef.current} ${text}` : text);
      else onPasteEmpty();
    });
  };
  const openCompactTools = () => {
    setToolsOpen(false);
    const generation = draftGenerationRef.current;
    const current = () => generation === draftGenerationRef.current && canUseTools();
    const photoAction = () => {
      if (!current()) return;
      if (!hasPhoto) { onAttachPress(); return; }
      Alert.alert('Photo attached', 'Replace or remove the photo without losing your message.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove photo', style: 'destructive', onPress: () => { if (current()) onRemovePhoto(); } },
        { text: 'Replace photo', onPress: () => { if (current()) onAttachPress(); } },
      ], { cancelable: true });
    };
    // Android supports three alert buttons. A nested photo menu keeps
    // both replace/remove available without a row consuming IME height.
    Alert.alert('More tools', compactToolsDetail || undefined, [
      { text: hasPhoto ? 'Photo options' : 'Photo', onPress: photoAction },
      { text: 'Paste', onPress: () => { if (current()) pasteMessage(); } },
      { text: 'Hide keyboard', onPress: () => { if (current()) Keyboard.dismiss(); } },
    ], { cancelable: true });
  };
  return (
    <View style={{ gap: 8 }}>
      {toolsOpen && !compactTools && (
        <View style={{ flexDirection: 'row', alignSelf: 'flex-start', gap: 8, backgroundColor: C.card, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 6 }}>
          <FeedbackPressable accessibilityLabel="Attach food photo" onPress={() => { setToolsOpen(false); onAttachPress(); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: C.cardInner }}>
            <ImageIcon size={17} color={C.text} />
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>Photo</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityLabel="Paste message" onPress={pasteMessage} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: C.cardInner }}>
            <Copy size={16} color={C.muted} />
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>Paste</Text>
          </FeedbackPressable>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: tinyChat ? 3 : 5, alignItems: 'flex-end', backgroundColor: C.card, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 26, padding: 4 }}>
        <FeedbackPressable accessibilityLabel={dismissKeyboardTool ? 'Hide keyboard to access more tools' : toolsOpen && !compactTools ? 'Close tools' : 'More tools'} onPress={() => {
          if (dismissKeyboardTool) { setToolsOpen(false); Keyboard.dismiss(); }
          else if (compactTools) openCompactTools();
          else setToolsOpen(current => !current);
        }} hitSlop={5} style={{ width: toolWidth, height: 44, borderRadius: 20, alignItems: 'center', justifyContent: 'center', ...(dismissKeyboardTool ? { alignSelf: 'flex-start' } : {}) }}>
          {dismissKeyboardTool ? <ChevronDown size={22} color={C.muted} /> : toolsOpen && !compactTools ? <X size={20} color={C.muted} /> : <Plus size={22} color={C.muted} />}
        </FeedbackPressable>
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
          selectionColor={C.text}
          style={{ flex: 1, flexBasis: 0, flexShrink: 1, minWidth: 0, color: C.text, ...CHAT_INPUT_STYLE, maxHeight: inputMaxHeight || (keyboardOpen ? 74 : CHAT_INPUT_STYLE.maxHeight) }}
        />
        <FeedbackPressable accessibilityLabel={recording ? 'Stop dictation' : 'Dictate message'} onPress={onToggleDictation} hitSlop={5}
          style={{ width: toolWidth, height: 44, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: recording ? C.danger : 'transparent' }}>
          {recording ? <Square size={17} color="#fff" /> : <Mic size={21} color={C.muted} />}
        </FeedbackPressable>
        {showSend ? (
          <FeedbackPressable accessibilityLabel="Send message" disabled={sendDisabled} onPress={() => { setToolsOpen(false); onSend(draftRef.current); }}
            style={{ borderRadius: 22, width: 44, height: 44, overflow: 'hidden', opacity: sendDisabled ? 0.45 : 1 }}>
            <View style={{ backgroundColor: C.text, flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ArrowUp color={C.bg} size={20} strokeWidth={2.8} />
            </View>
          </FeedbackPressable>
        ) : (
          <FeedbackPressable accessibilityLabel="Start voice conversation" onPress={() => { setToolsOpen(false); onVoicePress(); }}
            style={{ borderRadius: 22, width: 44, height: 44, overflow: 'hidden' }}>
            <View style={{ backgroundColor: C.text, flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <AudioLines size={20} color={C.bg} />
            </View>
          </FeedbackPressable>
        )}
      </View>
    </View>
  );
}));


type CoachSummary = ReturnType<typeof buildAiCoachDaySummary>;

// Memoized hero, insight and quick actions. Typing and keyboard changes
// never rebuild the calorie ring or the summary cards.
const CoachPlanHeader = memo(function CoachPlanHeader({ themeMode, coachSummary, journeyDone, compactChat, busy, onQuickAction }: {
  themeMode: string;
  coachSummary: CoachSummary;
  journeyDone: number;
  compactChat: boolean;
  busy: boolean;
  onQuickAction: (prompt: string) => void;
}) {
  void themeMode; // rerender with fresh palette colors on theme change
  const n = useNutritionPick(['appSettings']);
  return (
    <>
          <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, padding: compactChat ? 14 : 16, gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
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
              <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                <Text style={{ color: C.text, fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.5 }}>Today&apos;s coach plan</Text>
                <Text style={{ color: C.muted, fontSize: 13, lineHeight: 18 }}>{coachSummary.planSubtitle}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 10 }}>
                {([
                  { label: 'Protein', value: `${coachSummary.protein} / ${coachSummary.proteinGoal} g`, color: '#EC4899', progress: coachSummary.protein / coachSummary.proteinGoal },
                  { label: 'Fiber', value: coachSummary.fiberLabel, color: '#22C55E', progress: coachSummary.fiber / coachSummary.fiberGoal },
                  { label: 'Water', value: `${coachSummary.waterIsFloor ? '≥' : ''}${formatWaterPairMl(coachSummary.waterMl, coachSummary.waterGoalMl, n.appSettings.waterUnit)}`, color: '#38BDF8', progress: coachSummary.waterMl / coachSummary.waterGoalMl },
                  { label: 'Steps', value: coachSummary.steps === null ? `Not connected / ${coachSummary.stepsGoal.toLocaleString()}` : `${coachSummary.steps.toLocaleString()} / ${coachSummary.stepsGoal.toLocaleString()}`, color: '#2DD4BF', progress: coachSummary.steps === null ? 0 : coachSummary.steps / coachSummary.stepsGoal },
                  { label: 'Weight', value: formatWeightKg(coachSummary.weightKg, n.appSettings.unitSystem), color: '#A855F7', progress: null },
                  { label: 'Goal', value: formatWeightKg(coachSummary.goalWeightKg, n.appSettings.unitSystem), color: '#F59E0B', progress: journeyDone },
                ] as const).map(item => (
                  <View key={item.label} style={{ flexBasis: '45%', flexGrow: 1, minWidth: 0, gap: 3, paddingVertical: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: item.color }} />
                      <Text numberOfLines={1} style={{ color: C.muted, fontSize: 11, lineHeight: 15, fontWeight: '600', flex: 1 }}>{item.label}</Text>
                    </View>
                    <Text numberOfLines={2} style={{ color: item.color, fontSize: 13, lineHeight: 18, fontWeight: '700' }}>{item.value}</Text>
                    {item.progress !== null && (
                      <View style={{ height: 3, borderRadius: 2, backgroundColor: C.line, overflow: 'hidden', marginTop: 2 }}>
                        <View style={{ height: 3, width: `${Math.min(100, Math.max(0, item.progress * 100))}%`, backgroundColor: item.color }} />
                      </View>
                    )}
                  </View>
                ))}
            </View>
            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 12, flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <Sparkles size={17} color={C.muted} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: C.text, fontSize: 13, fontWeight: '700', flex: 1 }}>Coach insight</Text>
                <Text style={{ color: C.muted, fontSize: 10, fontWeight: '700' }}>Today</Text>
              </View>
              <Text style={{ color: C.text, fontSize: 13, lineHeight: 19 }}>{coachSummary.insight}</Text>
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {AI_COACH_QUICK_ACTIONS.map((action, index) => {
              const Icon = QUICK_ACTION_ICONS[action.id];
              const primary = index === 0;
              return (
                <FeedbackPressable key={action.id} accessibilityLabel={action.label} disabled={busy}
                  onPress={() => onQuickAction(action.prompt)}
                  style={{ flexBasis: '47%', flexGrow: 1, minWidth: 0, minHeight: 44, borderRadius: 13, overflow: 'hidden', opacity: busy ? 0.55 : 1 }}>
                  {primary ? (
                    <View style={{ backgroundColor: C.text, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10 }}>
                      <Icon size={16} color={C.bg} />
                      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={{ color: C.bg, fontSize: 12, fontWeight: '700', flexShrink: 1, minWidth: 0 }}>{action.label}</Text>
                    </View>
                  ) : (
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10, backgroundColor: C.card, borderColor: C.line, borderWidth: StyleSheet.hairlineWidth }}>
                      <Icon size={16} color={C.muted} />
                      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={{ color: C.text, fontSize: 12, fontWeight: '800', flexShrink: 1, minWidth: 0 }}>{action.label}</Text>
                    </View>
                  )}
                </FeedbackPressable>
              );
            })}
          </View>
    </>
  );
});

type CoachMessageItem = { message: ChatMessage; day: string; showDay: boolean };
const messageKeyExtractor = (item: CoachMessageItem) => item.message.id;
/**
 * Memoised coach row. Composer and voice state rerenders of the screen do
 * not rerender visible bubbles while the item and renderer stay stable.
 */
type CoachRowProps = {
  item: CoachMessageItem;
  // Only this row's card, never the whole actionCards record. Passing the
  // record (or a renderer closing over it) rerendered every visible row
  // when any one card changed status.
  actionCard: ActionCardState | undefined;
  renderRow: (item: CoachMessageItem, actionCard: ActionCardState | undefined) => React.ReactNode;
};
const MemoCoachRow = React.memo(function MemoCoachRow({ item, actionCard, renderRow }: CoachRowProps) {
  return <>{renderRow(item, actionCard)}</>;
}, (prev, next) =>
  // messageItems rebuilds item wrappers when messages change, so compare
  // the fields the row actually reads instead of wrapper identity.
  prev.item.message === next.item.message
  && prev.item.day === next.item.day
  && prev.item.showDay === next.item.showDay
  && prev.actionCard === next.actionCard
  && prev.renderRow === next.renderRow);

const CoachAssistantText = memo(function CoachAssistantText({ content, messageId, activeAiTheme, themeMode }: {
  content: string;
  messageId: string;
  activeAiTheme: ReturnType<typeof findChatTheme>;
  themeMode: string;
}) {
  void themeMode;
  const segments = useMemo(() => parseChatMarkdown(content), [content]);
  return (
    <Text style={{ color: activeAiTheme ? activeAiTheme.rxText : C.text, fontSize: 15, lineHeight: 23 }}>
      {segments.map((segment, index) => (
        <Text
          key={`${messageId}-${index}`}
          style={[
            segment.bold ? { fontWeight: '800' } : null,
            segment.italic ? { fontStyle: 'italic' } : null,
            segment.code ? { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', backgroundColor: activeAiTheme ? (activeAiTheme.isLight ? 'rgba(30,27,75,0.08)' : 'rgba(255,255,255,0.12)') : C.cardInner, fontSize: 13 } : null,
          ]}
        >
          {segment.text}
        </Text>
      ))}
    </Text>
  );
});

export default function AiChatScreen({ onBack, initialPrompt }: { onBack?: () => void; initialPrompt?: string } = {}) {
  const { mode: themeMode } = useAppTheme(); // rerender in place on theme change, keep scroll position
  const isDarkUi = C.bg === '#000000' || C.bg.startsWith('#0') || C.bg.startsWith('#1');
  const n = useNutritionPick(['addFood', 'addSavedFood', 'addWater', 'addWeight', 'appSettings', 'authKind', 'deleteFood', 'deleteWater', 'deleteWeight', 'goals', 'logs', 'profile', 'streak', 'todayDate', 'calendarDate', 'calendarTimezoneOffset', 'calendarTimezoneId', 'updateFoodLog', 'updateProfile', 'user', 'waterLogs', 'weights']);
  const getStore = useNutritionStoreValue();
  const aiProcessing = useAiProcessing();
  const today = n.todayDate;
  const chatCalendarKey = `${n.calendarDate}:${n.calendarTimezoneOffset}:${n.calendarTimezoneId}`;
  const waterText = (ml: number) => formatWaterMl(ml, n.appSettings.waterUnit);
  const weightText = (kg: number) => formatWeightKg(kg, n.appSettings.unitSystem);
  const owner = n.user?.id;
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(owner ?? n.profile.displayName, n.profile.avatarId);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compactChat = windowWidth < 380;
  const tinyChat = windowWidth < 350;
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const conversationListEpochRef = useRef(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<'fast' | 'smart'>('fast');
  const [aiThemeId, setAiThemeId] = useState<string | null>(null);
  const aiThemeSelectionVersionRef = useRef(0);
  const activeAiTheme = useMemo(() => findChatTheme(aiThemeId), [aiThemeId]);
  useEffect(() => {
    let alive = true;
    const versionAtStart = aiThemeSelectionVersionRef.current;
    setAiThemeId(null);
    void AsyncStorage.getItem(`oakawol.aiChatTheme.${owner ?? 'guest'}`).then(saved => {
      if (alive && aiThemeSelectionVersionRef.current === versionAtStart && saved && findChatTheme(saved)) setAiThemeId(saved);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [owner]);
  const selectAiTheme = useCallback((id: string | null) => {
    aiThemeSelectionVersionRef.current += 1;
    setAiThemeId(id);
    const key = `oakawol.aiChatTheme.${owner ?? 'guest'}`;
    if (id) void AsyncStorage.setItem(key, id).catch(() => undefined);
    else void AsyncStorage.removeItem(key).catch(() => undefined);
    void hapticTabSelect();
  }, [owner]);
  const [smartAvailable, setSmartAvailable] = useState<boolean | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [menuFor, setMenuFor] = useState<ChatConversation | null>(null);
  const [renameText, setRenameText] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const coachMenuSessionRef = useRef<{ owner: string | undefined; epoch: number; id: string } | null>(null);
  const renameDraftRef = useRef('');
  const renameFlightRef = useRef(new Set<string>());
  const [photo, setPhoto] = useState<AttachedPhoto | null>(null);
  const handleCompactRemovePhoto = useCallback(() => setPhoto(current => current === photo ? null : current), [photo]);
  const [busy, setBusy] = useState(false);
  const thinkingVolume = useStableAnimatedValue(0);
  const reducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [failedSend, setFailedSend] = useState<PendingSend | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  const [healthSleepHours, setHealthSleepHours] = useState<number | null>(null);
  const healthScopeRef = useRef<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [coachBodySize, setCoachBodySize] = useState({ width: 0, height: 0 });
  const [coachNormalMeasure, setCoachNormalMeasure] = useState<{ key: string; header?: number; photo?: number; note?: number } | null>(null);
  const coachMeasureOwnerRef = useRef({ key: '', compact: false });
  const keyboardDurationRef = useRef(240);
  const composerPadding = useStableAnimatedValue(18);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voiceOpenRef = useRef(voiceOpen);
  voiceOpenRef.current = voiceOpen;
  const [voiceContext, setVoiceContext] = useState('');
  const [actionCards, setActionCards] = useState<Record<string, ActionCardState>>({});
  const [memories, setMemories] = useState<CoachMemory[]>([]);
  const memoryListEpochRef = useRef(0);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [editingMemory, setEditingMemory] = useState<CoachMemory | null>(null);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const memorySaveRef = useRef<symbol | null>(null);
  const memoryDraftRevisionRef = useRef(0);
  const memoryOwnerEpochRef = useRef(0);
  const [voiceActionMessageId, setVoiceActionMessageId] = useState<string | null>(null);
  const [weather, setWeather] = useState<IndoreWeather | null>(() => peekIndoreWeather());
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState('');
  const loadingMoreRef = useRef(false);
  const loadingMoreTokenRef = useRef(0);
  const scrollRef = useRef<FlatList<{ message: ChatMessage; day: string; showDay: boolean }> | null>(null);
  const coachAtBottomRef = useRef(true);
  const coachInvertedRef = useRef(false);
  const coachGestureRef = useRef(false);
  const edgeScroll = useScrollEdgeHaptics();
  const drawerScroll = useScrollEdgeHaptics();
  const sendingRef = useRef(false);
  const messagePhotoThumbsRef = useRef<Map<string, string>>(new Map());
  const composerRef = useRef<CoachComposerHandle | null>(null);
  const conversationDraftsRef = useRef(new Map<string | null, string>());
  const switchCoachDraft = useCallback((next: string | null, discardPrevious = false) => {
    const previous = activeIdRef.current;
    if (previous === next && !discardPrevious) return;
    const drafts = conversationDraftsRef.current;
    const text = composerRef.current?.getDraft() ?? '';
    if (!discardPrevious && text) drafts.set(previous, text);
    else drafts.delete(previous);
    composerRef.current?.replaceDraft(drafts.get(next) ?? '');
    drafts.delete(next);
  }, []);
  const appliedInitialPromptRef = useRef<string | null>(null);
  // Initial history adoption keeps the startup draft, but any manual
  // conversation switch must invalidate a delayed route prompt.
  const promptNavigationRef = useRef(0);
  useEffect(() => {
    const prompt = initialPrompt?.trim();
    if (!prompt || appliedInitialPromptRef.current === prompt) return;
    appliedInitialPromptRef.current = prompt;
    const ownerAtPrompt = ownerRef.current;
    const intent = promptNavigationRef.current;
    const timer = setTimeout(() => {
      if (ownerRef.current === ownerAtPrompt && promptNavigationRef.current === intent) {
        composerRef.current?.append(prompt);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [initialPrompt]);
  const sendRef = useRef<(text: string, retry?: PendingSend) => Promise<void>>(async () => undefined);
  const dictationRef = useRef<() => Promise<void>>(async () => undefined);
  const attachRef = useRef<(fromCamera: boolean) => Promise<void>>(async () => undefined);
  const localMessagesRef = useRef<Map<string, ChatMessage[]>>(new Map());
  const actionBusyRef = useRef<Set<string>>(new Set());
  const lastAssistantMessageIdRef = useRef<string | null>(null);
  const voiceBaseConversationRef = useRef<string | null>(null);
  const voiceOpeningRef = useRef<{ owner: string | undefined; ownerEpoch: number; intent: number; base: string | null; lastResult: CoachVoiceResult | null } | null>(null);
  const voiceHandledActionAtRef = useRef(0);
  const drawerAnim = useStableAnimatedValue(0);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const deleteCoachDictationFile = useCallback(async (uri: string) => {
    try {
      const { File } = await import('expo-file-system');
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch { /* best-effort cleanup of the owned recording */ }
  }, []);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const diaryRef = useRef(n);
  diaryRef.current = n;
  const memoriesRef = useRef(memories);
  memoriesRef.current = memories;
  const previousOwnerRef = useRef(owner);
  const recordingRef = useRef(false);
  const focusedRef = useRef(true);
  const dictationBusyRef = useRef(false);
  const attachmentBusyRef = useRef(false);
  const conversationIntentRef = useRef(0);
  const newChatBusyRef = useRef<number | null>(null);
  const dictationJobRef = useRef<number | null>(null);
  const dictationGenerationRef = useRef(0);
  const dictationNativeStartingRef = useRef(false);
  const activeDictationUriRef = useRef<string | null>(null);
  const dictationCleanupRef = useRef<Promise<void> | null>(null);
  const dictationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelDictation = useCallback(() => {
    dictationGenerationRef.current += 1;
    if (dictationTimerRef.current) clearTimeout(dictationTimerRef.current);
    dictationTimerRef.current = null;
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    setVoiceNote('');
    const priorUri = readCoachDictationUri(recorder, activeDictationUriRef.current);
    activeDictationUriRef.current = null;
    const cleanup = stopCoachDictation(recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }))
      .catch(() => undefined)
      .finally(async () => {
        const uri = readCoachDictationUri(recorder, priorUri);
        if (uri) await deleteCoachDictationFile(uri);
      });
    dictationCleanupRef.current = cleanup;
    void cleanup.finally(() => {
      if (dictationCleanupRef.current === cleanup) dictationCleanupRef.current = null;
    });
  }, [recorder, deleteCoachDictationFile]);
  const invalidateCoachComposer = useCallback((adoptingStartupDraft = false) => {
    if (!adoptingStartupDraft) promptNavigationRef.current += 1;
    conversationIntentRef.current += 1;
    cancelDictation();
    if (dictationJobRef.current !== null) {
      dictationJobRef.current = null;
      setBusy(false);
      setVoiceNote('');
    }
    return conversationIntentRef.current;
  }, [cancelDictation]);
  const [screenFocused, setScreenFocused] = useState(true);
  const [coachScrolling, setCoachScrolling] = useState(false);
  coachGestureRef.current = coachScrolling;
  const coachViewport = useMemo(() => createCoachViewportFollow({
    getState: () => ({
      owner: ownerRef.current,
      conversation: activeIdRef.current,
      inverted: coachInvertedRef.current,
      focused: focusedRef.current,
      atBottom: coachAtBottomRef.current,
      scrolling: coachGestureRef.current,
    }),
    request: callback => requestAnimationFrame(callback),
    cancel: handle => cancelAnimationFrame(handle),
    scroll: inverted => {
      if (inverted) scrollRef.current?.scrollToOffset({ offset: 0, animated: false });
      else scrollRef.current?.scrollToEnd({ animated: false });
    },
  }), []);
  const cancelCoachScroll = coachViewport.cancel;
  const coachScrollResumeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (coachScrollResumeRef.current) clearTimeout(coachScrollResumeRef.current);
    cancelCoachScroll();
  }, [cancelCoachScroll]);

  const ownsChatChrome = !onBack;
  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    setScreenFocused(true);
    aiProcessing.setAiCoachChatOpen(true);
    // Nested Coach is presented by RoomChatScreen; the parent owns
    // tab chrome so our passive cleanup cannot undo its next DM layout.
    if (ownsChatChrome) {
      setChatImmersive(true);
      setChatFullBleed(true);
    }
    return () => {
      focusedRef.current = false;
      cancelCoachScroll();
      setScreenFocused(false);
      setCoachScrolling(false);
      coachGestureRef.current = false;
      if (coachScrollResumeRef.current) clearTimeout(coachScrollResumeRef.current);
      aiProcessing.setAiCoachChatOpen(false);
      if (ownsChatChrome) {
        setChatImmersive(false);
        setChatFullBleed(false);
      }
      cancelDictation();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiProcessing, cancelDictation, ownsChatChrome]));

  const closeCoachMenu = useCallback(() => {
    coachMenuSessionRef.current = null;
    renameDraftRef.current = '';
    setMenuFor(null);
    setRenameText('');
    setRenameBusy(false);
  }, []);
  const openCoachMenu = (conversation: ChatConversation) => {
    const session = { owner: ownerRef.current, epoch: memoryOwnerEpochRef.current, id: conversation.id };
    coachMenuSessionRef.current = session;
    renameDraftRef.current = conversation.title;
    setMenuFor(conversation);
    setRenameText(conversation.title);
    setRenameBusy(renameFlightRef.current.has(JSON.stringify([session.epoch, session.id])));
  };
  const changeCoachRenameDraft = (text: string) => {
    if (!coachMenuSessionRef.current) return;
    renameDraftRef.current = text;
    setRenameText(text);
  };
  const saveCoachChatName = async () => {
    const session = coachMenuSessionRef.current;
    const name = renameDraftRef.current.trim();
    if (!session || !name || ownerRef.current !== session.owner || memoryOwnerEpochRef.current !== session.epoch) return;
    const key = JSON.stringify([session.epoch, session.id]);
    if (renameFlightRef.current.has(key)) return;
    renameFlightRef.current.add(key);
    setRenameBusy(true);
    const sameOwner = () => ownerRef.current === session.owner && memoryOwnerEpochRef.current === session.epoch;
    const current = () => sameOwner() && coachMenuSessionRef.current === session;
    try {
      const updated = await oracleRenameChatConversation(session.id, name);
      if (!sameOwner()) return;
      conversationListEpochRef.current += 1;
      setConversations(items => items.map(item => item.id === updated.id ? updated : item));
      // Closing/reopening a sheet or editing its draft is a newer
      // intent. A late completion may update its list row only.
      if (current() && renameDraftRef.current.trim() === name) closeCoachMenu();
    } catch (e) {
      if (current() && renameDraftRef.current.trim() === name) setError(e instanceof Error ? e.message : 'The name could not be changed.');
    } finally {
      renameFlightRef.current.delete(key);
      const active = coachMenuSessionRef.current;
      if (active && sameOwner() && active.epoch === session.epoch && active.id === session.id) setRenameBusy(false);
    }
  };

  // A different account must never inherit this screen's chats, memories,
  // action cards or attached photo. In-flight replies check ownerRef too.
  useEffect(() => {
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    conversationListEpochRef.current += 1;
    memoryListEpochRef.current += 1;
    conversationDraftsRef.current.clear();
    invalidateCoachComposer();
    cancelCoachScroll();
    coachAtBottomRef.current = true;
    activeIdRef.current = null;
    setActiveId(null);
    setConversations([]);
    setMessages([]);
    setMemories([]);
    setActionCards({});
    localMessagesRef.current.clear();
    messagePhotoThumbsRef.current.clear();
    actionBusyRef.current.clear();
    setPhoto(null);
    setFailedSend(null);
    setError('');
    setVoiceNote('');
    setVoiceOpen(false);
    setVoiceContext('');
    setVoiceActionMessageId(null);
    voiceBaseConversationRef.current = null;
    voiceOpeningRef.current = null;
    voiceHandledActionAtRef.current = 0;
    lastAssistantMessageIdRef.current = null;
    setHasMoreHistory(false);
    setHistoryLoadError('');
    setLoading(false);
    loadingMoreTokenRef.current += 1;
    setLoadingMore(false);
    loadingMoreRef.current = false;
    setSteps(null);
    setHealthSleepHours(null);
    memoryOwnerEpochRef.current += 1;
    renameFlightRef.current.clear();
    memoryDraftRevisionRef.current += 1;
    memorySaveRef.current = null;
    setMemoryDraft('');
    setEditingMemory(null);
    setMemoryBusy(false);
    setDrawer(false);
    setDrawerSearch('');
    setMemoryOpen(false);
    closeCoachMenu();
    setMode('fast');
    setSmartAvailable(null);
    setAiThemeId(null);
    setWeather(null);
    cancelDictation();
    sendingRef.current = false;
    setBusy(false);
    composerRef.current?.clear();
  }, [owner, cancelCoachScroll, cancelDictation, invalidateCoachComposer, closeCoachMenu]);

  // Android pauses Expo recorders on background rather than releasing them.
  // A permission prompt may temporarily background the activity before prepare.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background' && (recordingRef.current || dictationNativeStartingRef.current)) cancelDictation();
    });
    return () => { sub.remove(); cancelDictation(); };
  }, [cancelDictation]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', event => {
      keyboardDurationRef.current = chatKeyboardAnimationDuration(Platform.OS, event.duration);
      setKeyboardOpen(true);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', event => {
      keyboardDurationRef.current = chatKeyboardAnimationDuration(Platform.OS, event.duration);
      setKeyboardOpen(false);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    const target = keyboardOpen ? 8 : Math.max(14, insets.bottom + 8);
    composerPadding.stopAnimation();
    composerPadding.setValue(target);
  }, [composerPadding, insets.bottom, keyboardOpen]);

  useEffect(() => {
    const animation = reducedMotion
      ? Animated.timing(drawerAnim, { toValue: drawer ? 1 : 0, duration: 0, useNativeDriver: true })
      : Animated.spring(drawerAnim, { toValue: drawer ? 1 : 0, damping: 22, stiffness: 210, mass: 0.9, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [drawer, drawerAnim, reducedMotion]);

  const refreshConversations = useCallback(async (force = false) => {
    const ownerAtStart = ownerRef.current;
    const epoch = ++conversationListEpochRef.current;
    const currentRequest = () => ownerRef.current === ownerAtStart && conversationListEpochRef.current === epoch;
    try {
      const result = await oracleChatConversations({ force });
      if (!currentRequest()) return [];
      setConversations(current => (plainValuesEqual(current, result.conversations) ? current : result.conversations));
      setSmartAvailable(result.smartAvailable);
      return result.conversations;
    } catch (error) {
      if (!currentRequest()) return [];
      throw error;
    }
  }, []);

  const refreshMemories = useCallback(async (force = false) => {
    const ownerAtStart = ownerRef.current;
    const epoch = ++memoryListEpochRef.current;
    const currentRequest = () => ownerRef.current === ownerAtStart && memoryListEpochRef.current === epoch;
    try {
      const result = await oracleListCoachMemories({ force });
      if (!currentRequest()) return [];
      setMemories(current => (plainValuesEqual(current, result) ? current : result));
      return result;
    } catch (error) {
      if (!currentRequest()) return [];
      throw error;
    }
  }, []);

  const openConversation = useCallback(async (id: string, adoptUnassignedDraft = false) => {
    const ownerAtOpen = ownerRef.current;
    const adoptingStartupDraft = adoptUnassignedDraft && activeIdRef.current === null && !conversationDraftsRef.current.has(id);
    const intent = invalidateCoachComposer(adoptingStartupDraft);
    const current = () => conversationIntentRef.current === intent && activeIdRef.current === id && ownerRef.current === ownerAtOpen;
    cancelCoachScroll();
    coachAtBottomRef.current = true;
    if (!adoptingStartupDraft) switchCoachDraft(id);
    activeIdRef.current = id;
    setActiveId(id);
    setDrawer(false);
    setLoading(true);
    setHasMoreHistory(false);
    setHistoryLoadError('');
    loadingMoreTokenRef.current += 1;
    setLoadingMore(false);
    loadingMoreRef.current = false;
    setError('');
    setFailedSend(null);
    setPhoto(null);
    // Never show the previous conversation's messages or action cards
    // under this conversation while it loads or if loading fails.
    setMessages([]);
    setActionCards({});
    setVoiceActionMessageId(null);
    try {
      const result = await oracleChatConversationMessages(id, { limit: 20 });
      if (!current()) return;
      setHasMoreHistory(result.hasMore);
      setMessages(mergeChatMessages(result.messages, localMessagesRef.current.get(id) ?? []));
    } catch (e) {
      if (!current()) return;
      setError(e instanceof Error ? e.message : 'That chat could not be opened.');
    } finally {
      if (current()) setLoading(false);
    }
  }, [cancelCoachScroll, invalidateCoachComposer, switchCoachDraft]);

  const loadEarlierMessages = useCallback(async () => {
    if (!signedIn || !activeId || !hasMoreHistory || loadingMoreRef.current || !messages.length) return;
    loadingMoreRef.current = true;
    const loadingMoreToken = loadingMoreTokenRef.current + 1;
    loadingMoreTokenRef.current = loadingMoreToken;
    setLoadingMore(true);
    setHistoryLoadError('');
    const targetId = activeId;
    const ownerAtLoad = ownerRef.current;
    const intentAtLoad = conversationIntentRef.current;
    const before = messages[0]!.createdAt;
    const beforeId = messages[0]!.id;
    const currentRequest = () => activeIdRef.current === targetId && ownerRef.current === ownerAtLoad
      && conversationIntentRef.current === intentAtLoad && loadingMoreTokenRef.current === loadingMoreToken;
    try {
      const result = await oracleChatConversationMessages(targetId, { limit: 20, before, beforeId });
      if (!currentRequest()) return;
      if (result.hasMore) {
        // An empty or entirely repeated page cannot advance the cursor.
        // Pause automatic pagination and make the failure retryable.
        const known = new Set(messages.map(message => message.id));
        if (!result.messages.some(message => message.createdAt <= before && !known.has(message.id))) {
          throw new Error('Earlier history did not advance.');
        }
      }
      setHasMoreHistory(result.hasMore);
      if (result.messages.length) {
        setMessages(current => activeIdRef.current === targetId && ownerRef.current === ownerAtLoad
          && conversationIntentRef.current === intentAtLoad ? mergeChatMessages(result.messages, current) : current);
      }
    } catch {
      if (currentRequest()) setHistoryLoadError('Could not load earlier messages. Tap to retry.');
    } finally {
      if (loadingMoreTokenRef.current === loadingMoreToken) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [activeId, hasMoreHistory, messages, signedIn]);

  useFocusEffect(useCallback(() => {
    let active = true;
    const healthScope = `${owner ?? 'guest'}:${today}`;
    if (healthScopeRef.current !== healthScope) {
      healthScopeRef.current = healthScope;
      setSteps(null);
      setHealthSleepHours(null);
    }
    void getHealthStatus(owner).then(async status => {
      if (!active) return;
      if (!status.enabled) {
        setSteps(null);
        setHealthSleepHours(null);
        return;
      }
      const calendarToday = localDate();
      const [diarySummary, calendarSummary] = await Promise.all([
        readHealthSummary(today, owner).catch(() => null),
        calendarToday === today ? Promise.resolve(null) : readHealthSummary(calendarToday, owner).catch(() => null),
      ]);
      if (!active) return;
      setSteps(calendarSummary?.steps ?? diarySummary?.steps ?? null);
      setHealthSleepHours(diarySummary?.sleepMinutes != null ? Math.round(diarySummary.sleepMinutes / 6) / 10 : null);
    }).catch(() => { if (active) { setSteps(null); setHealthSleepHours(null); } });
    // Cached weather service: focus returns inside the memory window
    // reuse the Home weather read instead of a fresh network fetch.
    void loadCachedIndoreWeather()
      .then(cached => { if (active && cached) setWeather(current => current ?? cached); })
      .catch(() => undefined);
    void getIndoreWeather()
      .then(body => { if (active) setWeather(body); })
      .catch(() => undefined);
    if (signedIn) {
      void refreshMemories().catch(() => undefined);
      const listIntent = conversationIntentRef.current;
      const listOwner = ownerRef.current;
      const ownsLoading = !activeIdRef.current;
      const currentList = () => active && ownerRef.current === listOwner && conversationIntentRef.current === listIntent;
      if (ownsLoading) setLoading(true);
      const listRequest = refreshConversations();
      const listEpoch = conversationListEpochRef.current;
      const currentListRequest = () => currentList() && conversationListEpochRef.current === listEpoch;
      void listRequest
        .then(async list => {
          if (!currentListRequest()) return;
          if (list.length && !activeIdRef.current) await openConversation(list[0]!.id, true);
        })
        .catch(e => { if (currentListRequest() && ownsLoading) setError(e instanceof Error ? e.message : 'Chats could not be loaded.'); })
        .finally(() => { if (currentList() && ownsLoading) setLoading(false); });
    }
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, signedIn, today]));

  const catalogueReady = useFoodCatalogueReady();
  // catalogueReady is a real dependency: microSummary reads the lazily
  // loaded catalogue for fiber, so the coach summary must refresh once
  // it lands instead of keeping the entries only fiber total.
  const todayMicro = useMemo(() => {
    const todayLogs = n.logs.filter(log => log.date === today);
    return { todayLogs, summary: microSummary(todayLogs) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n.logs, today, catalogueReady]);
  const buildCurrentContext = () => {
    const store = getStore();
    const sleepHours = store.sleepLogs.find(log => log.date === today)?.hours ?? healthSleepHours;
    return buildChatContext({
      today, now: Date.now(), profile: n.profile, goals: n.goals,
      dynamicCalories: { enabled: store.dynamicCaloriesEnabled, baseCalories: store.baseGoals.calories, extraCalories: store.dynamicExtraCalories, baselineSteps: store.dynamicBaselineSteps, steps: store.dynamicSteps },
      logs: n.logs, waterLogs: n.waterLogs,
      weights: n.weights, sleepLogs: store.sleepLogs, streak: n.streak, steps, sleepHours,
      savedFoods: store.savedFoods, routines: store.routines, bodyLogs: store.bodyLogs,
      memories: memories.map(memory => memory.text), weather,
      fiberG: (() => {
        const row = todayMicro.summary.rows.find(item => item.key === 'fiber_g');
        return todayMicro.todayLogs.length && row && !row.known ? null : todayMicro.summary.fiberG;
      })(),
      fiberCoveragePct: todayMicro.summary.rows.find(item => item.key === 'fiber_g')?.coveragePct ?? 0,
    });
  };

  // Water, steps and calorie updates don't change the historical weight range.
  const { weights } = n;
  const { weight: profileWeight, startWeight: profileStartWeight } = n.profile;
  const { latestWeight, startWeight } = useMemo(() => {
    // Match Progress and account sync: ignore invalid restored dates and
    // weights while retaining the last valid same-day measurement.
    const bounds = weightHistoryBounds(weights, today);
    const latestWeight = bounds.last ?? profileWeight;
    const startWeight = isValidWeightKg(profileStartWeight)
      ? profileStartWeight
      : bounds.first ?? profileWeight;
    return { latestWeight, startWeight };
  }, [weights, profileWeight, profileStartWeight, today]);

  // Step/goal/profile changes aren't food or water diary changes.
  // Keep those expensive diary totals independently memoized.
  const todayMacros = useMemo(() => sumMacros(todayMicro.todayLogs), [todayMicro.todayLogs]);
  const todayWaterMl = useMemo(() => waterTotalMlForDay(n.waterLogs, todayMicro.todayLogs, today),
    [n.waterLogs, todayMicro.todayLogs, today]);
  const todayWaterFloor = useMemo(() => waterIsFloor(todayMicro.todayLogs), [todayMicro.todayLogs]);
  const { coachSummary, coachJourneyDone } = useMemo(() => {
    // A custom profile goal wins over a stale saved goal, the
    // same source Home uses.
    const fiberGoal = resolveFiberGoalG(n.profile, n.goals);
    const waterGoal = resolveWaterGoalMl(n.profile, n.goals);
    const summary = buildAiCoachDaySummary({
      calories: todayMacros.calories,
      calorieGoal: n.goals.calories,
      protein: todayMacros.protein,
      proteinGoal: n.goals.protein,
      fiber: todayMicro.summary.fiberG,
      fiberGoal,
      fiberCoveragePct: todayMicro.todayLogs.length
        ? todayMicro.summary.rows.find(item => item.key === 'fiber_g')?.coveragePct ?? 0
        : 100,
      waterMl: todayWaterMl,
      waterGoalMl: waterGoal,
      waterIsFloor: todayWaterFloor,
      steps,
      stepsGoal: n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000,
      weightKg: latestWeight,
      goalWeightKg: n.profile.targetWeight,
      streakDays: n.streak.current,
    });
    return {
      coachSummary: summary,
      coachJourneyDone: journeyProgress(startWeight, latestWeight, n.profile.targetWeight, n.profile.goal),
    };
  }, [n.goals, n.profile, n.streak.current, latestWeight, startWeight, steps, todayMicro, todayMacros, todayWaterMl, todayWaterFloor]);

  // The empty list becomes inverted after the first send. Read the committed
  // orientation on the frame, rather than closing over the old message count.
  // Coalesce optimistic/assistant updates and cancel on explicit user scroll.
  const scrollToEnd = useCallback((force = false) => {
    if (force) coachAtBottomRef.current = true;
    coachViewport.schedule();
  }, [coachViewport]);

  useEffect(() => {
    if (keyboardOpen && coachAtBottomRef.current) scrollToEnd();
  }, [keyboardOpen, scrollToEnd]);

  const handleComposerSend = useCallback((text: string) => { void sendRef.current(text); }, []);
  const handleQuickAction = useCallback((prompt: string) => { void hapticTabSelect(); void sendRef.current(prompt); }, []);
  const handleToggleDictation = useCallback(() => { void dictationRef.current(); }, []);
  const canUseCoachTools = useCallback(() => focusedRef.current, []);
  const handleAttachPress = useCallback(() => {
    const selectionOwner = ownerRef.current;
    const selectionIntent = conversationIntentRef.current;
    const current = () => focusedRef.current && ownerRef.current === selectionOwner && conversationIntentRef.current === selectionIntent;
    if (!current()) return;
    Alert.alert('Send a photo', 'Ask your coach about the food in your photo.', [
      { text: 'Gallery', onPress: () => { if (current()) void attachRef.current(false); } },
      { text: 'Camera', onPress: () => { if (current()) void attachRef.current(true); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, []);
  const handlePasteEmpty = useCallback(() => setVoiceNote('Your clipboard is empty'), []);
  // Latest context builder behind a ref, like send and dictation, so
  // the voice handler identity never changes and the memoised
  // composer does not rerender for it on every screen render. The ref
  // is refreshed each render, so voice still opens with fresh context.
  const buildContextRef = useRef(buildCurrentContext);
  buildContextRef.current = buildCurrentContext;
  const handleVoicePress = useCallback(() => {
    if (recordingRef.current || dictationBusyRef.current || dictationCleanupRef.current) { setVoiceNote('Stop dictation first, then start voice chat 🎤'); return; }
    if (voiceOpeningRef.current) return;
    voiceBaseConversationRef.current = activeIdRef.current;
    voiceOpeningRef.current = {
      owner: ownerRef.current, ownerEpoch: memoryOwnerEpochRef.current,
      intent: conversationIntentRef.current, base: activeIdRef.current, lastResult: null,
    };
    voiceHandledActionAtRef.current = 0;
    setVoiceContext(buildContextRef.current());
    setVoiceOpen(true);
    void hapticStrongSelection();
  }, []);

  async function newChat() {
    const epoch = memoryOwnerEpochRef.current;
    if (sendingRef.current || busy || newChatBusyRef.current === epoch) return;
    const ownerAtStart = ownerRef.current;
    const sameOwner = () => ownerRef.current === ownerAtStart && memoryOwnerEpochRef.current === epoch;
    const intent = invalidateCoachComposer();
    const current = () => conversationIntentRef.current === intent && sameOwner();
    newChatBusyRef.current = epoch;
    setDrawer(false);
    setError('');
    try {
      const conversation = await oracleCreateChatConversation();
      if (!sameOwner()) return;
      localMessagesRef.current.delete(conversation.id);
      conversationListEpochRef.current += 1;
      setConversations(items => [conversation, ...items.filter(item => item.id !== conversation.id)]);
      if (!current()) return;
      cancelCoachScroll();
      coachAtBottomRef.current = true;
      setLoading(false);
      switchCoachDraft(conversation.id);
      activeIdRef.current = conversation.id;
      setActiveId(conversation.id);
      setMessages([]);
      setActionCards({});
      setVoiceActionMessageId(null);
      setHasMoreHistory(false);
      setHistoryLoadError('');
      setFailedSend(null);
      setPhoto(null);
      composerRef.current?.clear();
    } catch (e) {
      if (!current()) return;
      if (loading && activeIdRef.current) await openConversation(activeIdRef.current);
      if (sameOwner()) setError(e instanceof Error ? e.message : 'A new chat could not be created.');
    } finally {
      if (newChatBusyRef.current === epoch) newChatBusyRef.current = null;
    }
  }

  function isVisibleConversation(key: string): boolean {
    return activeIdRef.current === key || (key === 'local-new' && activeIdRef.current === null);
  }

  function appendLocalMessages(incoming: ChatMessage[], key: string, ownerAtStart?: string) {
    if (ownerAtStart !== undefined && ownerRef.current !== ownerAtStart) return;
    localMessagesRef.current.set(key, mergeChatMessages(localMessagesRef.current.get(key) ?? [], incoming));
    if (!isVisibleConversation(key)) return;
    setMessages(current => mergeChatMessages(current, incoming));
    scrollToEnd();
  }

  function appendActionReply(reply: ChatMessage, card: ActionCardState, key: string, ownerAtStart?: string) {
    if (ownerAtStart !== undefined && ownerRef.current !== ownerAtStart) return;
    if (isVisibleConversation(key)) {
      setActionCards(current => ({ ...current, [reply.id]: card }));
    }
    appendLocalMessages([reply], key, ownerAtStart);
  }

  function assistantMessage(content: string): ChatMessage {
    const clientMessageId = newClientId();
    lastAssistantMessageIdRef.current = `local-action-${clientMessageId}`;
    return {
      id: `local-action-${clientMessageId}`,
      clientMessageId: `${clientMessageId}:action`,
      role: 'assistant',
      content,
      createdAt: Date.now(),
    };
  }

  async function ensureActionConversationKey(startKey: string): Promise<string> {
    if (startKey !== 'local-new') return startKey;
    const ownerAtStart = ownerRef.current;
    const epoch = memoryOwnerEpochRef.current;
    const intent = conversationIntentRef.current;
    try {
      const conversation = await oracleCreateChatConversation();
      if (ownerRef.current !== ownerAtStart || memoryOwnerEpochRef.current !== epoch) return startKey;
      const local = localMessagesRef.current.get(startKey) ?? [];
      if (local.length) localMessagesRef.current.set(conversation.id, mergeChatMessages(localMessagesRef.current.get(conversation.id) ?? [], local));
      localMessagesRef.current.delete(startKey);
      const draft = conversationDraftsRef.current.get(null);
      if (draft) { conversationDraftsRef.current.set(conversation.id, draft); conversationDraftsRef.current.delete(null); }
      conversationListEpochRef.current += 1;
      setConversations(current => current.some(item => item.id === conversation.id) ? current : [conversation, ...current]);
      if (conversationIntentRef.current === intent && activeIdRef.current === null) {
        activeIdRef.current = conversation.id;
        setActiveId(conversation.id);
      }
      return conversation.id;
    } catch {
      return startKey;
    }
  }


  function normalizedMatch(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function matchingSavedMeals(query: string): SavedFood[] {
    const savedFoods = getStore().savedFoods;
    const clean = normalizedMatch(query.replace(/\b(saved meal|saved food|mera meal|my meal)\b/gi, ' '));
    if (!clean) return savedFoods.length === 1 ? [...savedFoods] : [];
    const exact: SavedFood[] = [];
    const contains: SavedFood[] = [];
    const normalized: { item: SavedFood; name: string }[] = [];
    // Normalize each candidate once. Exact matches still outrank all
    // substring matches; only build token matches if neither tier exists.
    for (const item of savedFoods) {
      const name = normalizedMatch(item.name);
      if (name === clean) exact.push(item);
      else if (name.includes(clean) || clean.includes(name)) contains.push(item);
      else if (!exact.length && !contains.length) normalized.push({ item, name });
    }
    if (exact.length) return exact;
    if (contains.length) return contains;
    const tokens = new Set(clean.split(' ').filter(token => token.length > 2));
    if (!tokens.size) return [];
    return normalized.filter(({ name }) => name.split(' ').some(token => tokens.has(token))).map(({ item }) => item);
  }
  function matchingFoodLogs(query: string, meal?: MealType): FoodLog[] {
    const clean = normalizedMatch(query);
    const fresh = diaryRef.current;
    const exact: FoodLog[] = [];
    const contains: FoodLog[] = [];
    for (const log of fresh.logs) {
      if (log.date !== fresh.todayDate || (meal && log.meal !== meal)) continue;
      const name = normalizedMatch(log.name);
      if (name === clean) exact.push(log);
      else if (!exact.length && (name.includes(clean) || clean.includes(name))) contains.push(log);
    }
    return exact.length ? exact : contains;
  }
  async function saveMemoryDraft() {
    const text = memoryDraft.trim();
    if (!text || memoryBusy || memorySaveRef.current) return;
    if (text.length > 1000) {
      setError('Keep the memory under 1,000 characters. Nothing was saved.');
      return;
    }
    const ownerAtStart = ownerRef.current;
    const revision = memoryDraftRevisionRef.current;
    const token = Symbol('memory-save');
    memorySaveRef.current = token;
    const currentRequest = () => ownerRef.current === ownerAtStart && memorySaveRef.current === token;
    setMemoryBusy(true);
    try {
      if (editingMemory) {
        const updated = await oracleUpdateCoachMemory(editingMemory.id, text);
        if (!currentRequest()) return;
        memoryListEpochRef.current += 1;
        setMemories(current => current.map(memory => memory.id === updated.id ? updated : memory));
      } else {
        const created = await oracleCreateCoachMemory(text);
        if (!currentRequest()) return;
        memoryListEpochRef.current += 1;
        setMemories(current => [created, ...current.filter(memory => memory.id !== created.id)]);
      }
      if (memoryDraftRevisionRef.current === revision) {
        setMemoryDraft('');
        setEditingMemory(null);
      }
      void hapticStrongSelection();
    } catch (e) {
      if (!currentRequest()) return;
      setError(e instanceof Error ? e.message : 'That memory could not be saved.');
    } finally {
      if (currentRequest()) {
        memorySaveRef.current = null;
        setMemoryBusy(false);
      }
    }
  }
  async function deleteMemory(memory: CoachMemory, ownerAtStart = ownerRef.current, epoch = memoryOwnerEpochRef.current) {
    const currentRequest = () => ownerRef.current === ownerAtStart && memoryOwnerEpochRef.current === epoch;
    if (!currentRequest()) return;
    try {
      await oracleDeleteCoachMemory(memory.id);
      if (!currentRequest()) return;
      memoryListEpochRef.current += 1;
      setMemories(current => current.filter(item => item.id !== memory.id));
      void hapticDelete();
    } catch (e) {
      if (!currentRequest()) return;
      setError(e instanceof Error ? e.message : 'That memory could not be deleted.');
    }
  }

  async function handleChatAction(action: ChatAction, key: string, ownerAtStart: string | undefined, epoch: number) {
    const sessionCurrent = () => ownerRef.current === ownerAtStart && memoryOwnerEpochRef.current === epoch;
    if (!sessionCurrent()) return;
    const actionToday = diaryRef.current.todayDate;
    if (action.kind === 'invalid_action') {
      appendLocalMessages([assistantMessage(action.message)], key, ownerAtStart);
      return;
    }
    if (action.kind === 'add_water') {
      try {
        if (!sessionCurrent()) return;
        const entry = await n.addWater(action.amountMl, actionToday);
        if (!sessionCurrent()) return;
        const fresh = diaryRef.current;
        const counted = fresh.waterLogs.some(log => log.id === entry.id);
        const totalMl = waterTotalMlForDay(fresh.waterLogs, fresh.logs, actionToday) + (counted ? 0 : action.amountMl);
        const reply = assistantMessage(`Done. Added ${waterText(action.amountMl)} of water. Your total for today is now ${waterText(totalMl)}, including water from food.`);
        appendActionReply(reply, { kind: 'water', status: 'done', amountMl: action.amountMl, totalMl, waterLogId: entry.id, waterLog: entry, date: actionToday }, key, ownerAtStart);
      } catch {
        if (!sessionCurrent()) return;
        appendLocalMessages([assistantMessage('Water could not be added, so nothing was saved. Please try again in a little while, for example: add 250 ml water.')], key, ownerAtStart);
      }
      return;
    }
    if (action.kind === 'add_food') {
      try {
        const catalogue = await loadIndianFoods();
        if (!sessionCurrent()) return;
        const found = searchIndianFoods(action.query, catalogue, getStore().recentFoods, 5)[0];
        if (!found) {
          appendLocalMessages([assistantMessage(`"${action.query}" was not found in the food list, so nothing was added. Try a clearer name, or search for it on the Log screen. I will not make up nutrition numbers.`)], key, ownerAtStart);
          return;
        }
        if (action.grams && !(found.servingGrams && found.servingGrams > 0) && !found.nutritionPer100g) {
          appendLocalMessages([assistantMessage(`I found ${found.name} but its serving weight is unknown so I cannot work out ${action.grams} g honestly. Nothing was added. Tell me the serving count instead or add it from the Log screen with label numbers.`)], key, ownerAtStart);
          return;
        }
        const food = scaleChatFood(found, action.quantity, action.grams);
        const reply = assistantMessage(`Add this one? Check the nutrition below. It will go into your diary under ${MEAL_LABELS[action.meal]} only after you tap Confirm.`);
        appendActionReply(reply, { kind: 'food', status: 'pending', food, meal: action.meal, date: actionToday }, key, ownerAtStart);
      } catch {
        if (!sessionCurrent()) return;
        appendLocalMessages([assistantMessage('Food search did not work, so nothing was added. Please try again in a little while.')], key, ownerAtStart);
      }
      return;
    }
    if (action.kind === 'log_weight') {
      const previousWeightKg = diaryRef.current.weights.find(log => log.date === actionToday)?.weight;
      try {
        if (!sessionCurrent()) return;
        await n.addWeight(action.weightKg, actionToday);
        if (!sessionCurrent()) return;
        const reply = assistantMessage(`Done. Logged today's weight as ${weightText(action.weightKg)}.`);
        appendActionReply(reply, { kind: 'weight', status: 'done', weightKg: action.weightKg, previousWeightKg, date: actionToday }, key, ownerAtStart);
      } catch {
        if (!sessionCurrent()) return;
        appendLocalMessages([assistantMessage('Weight could not be logged, so nothing was changed. Please try again in a little while.')], key, ownerAtStart);
      }
      return;
    }

    if (action.kind === 'add_saved_meal') {
      const savedFoods = getStore().savedFoods;
      const matches = matchingSavedMeals(action.query);
      if (!matches.length) {
        appendLocalMessages([assistantMessage(savedFoods.length
          ? `I could not find that saved meal, so nothing was added. Your saved meals are ${savedFoods.map(item => item.name).join(', ')}.`
          : 'You do not have any saved meals yet, so nothing was added.')], key, ownerAtStart);
        return;
      }
      if (matches.length > 1) {
        appendLocalMessages([assistantMessage(`I found more than one saved meal: ${matches.map(item => item.name).join(', ')}. Tell me the exact name and I will add it.`)], key, ownerAtStart);
        return;
      }
      const savedMeal = matches[0]!;
      const food = combineFoods(savedMeal.name, savedMeal.foods);
      const meal = action.meal ?? savedMeal.meal;
      const reply = assistantMessage(`Add your saved meal ${savedMeal.name} to ${MEAL_LABELS[meal]}? Check the nutrition below, then tap Confirm.`);
      appendActionReply(reply, { kind: 'savedMeal', status: 'pending', savedMeal, food, meal, date: actionToday }, key, ownerAtStart);
      return;
    }
    if (action.kind === 'delete_food') {
      const matches = matchingFoodLogs(action.query, action.meal);
      const names = [...new Set(matches.map(log => log.name))];
      if (!matches.length) {
        appendLocalMessages([assistantMessage(`I could not find ${action.query} in today's diary, so nothing was deleted.`)], key, ownerAtStart);
        return;
      }
      if (names.length > 1) {
        appendLocalMessages([assistantMessage(`I found more than one match today: ${names.join(', ')}. Tell me the exact food name.`)], key, ownerAtStart);
        return;
      }
      const log = latestByCreatedAt(matches)!;
      const reply = assistantMessage(`Delete ${log.name} from ${MEAL_LABELS[log.meal]}? It has ${Math.round(log.macros.calories)} kcal. Tap Confirm delete only if this is the right entry.`);
      appendActionReply(reply, { kind: 'deleteFood', status: 'pending', log, date: log.date }, key, ownerAtStart);
      return;
    }
    if (action.kind === 'edit_food') {
      const matches = matchingFoodLogs(action.query, action.meal);
      const names = [...new Set(matches.map(log => log.name))];
      if (!matches.length) {
        appendLocalMessages([assistantMessage(`I could not find ${action.query} in today's diary, so nothing was changed.`)], key, ownerAtStart);
        return;
      }
      if (names.length > 1) {
        appendLocalMessages([assistantMessage(`I found more than one match today: ${names.join(', ')}. Tell me the exact food name.`)], key, ownerAtStart);
        return;
      }
      const log = latestByCreatedAt(matches)!;
      const nextFood = scaleChatFoodEdit(log, action);
      if (!nextFood) {
        appendLocalMessages([assistantMessage('I do not know the stored quantity for that entry, so nothing was changed. Try a gram amount like change paneer to 200 g, or say double or half.')], key, ownerAtStart);
        return;
      }
      const reply = assistantMessage(`Change ${log.name} from ${Math.round(log.macros.calories)} kcal to ${Math.round(nextFood.macros.calories)} kcal? Tap Confirm change only if this looks right.`);
      appendActionReply(reply, { kind: 'editFood', status: 'pending', log, nextFood, date: log.date }, key, ownerAtStart);
      return;
    }
    if (action.kind === 'delete_latest_water') {
      const entry = latestByCreatedAt(diaryRef.current.waterLogs.filter(log => log.date === actionToday));
      if (!entry) {
        appendLocalMessages([assistantMessage('There is no water entry today, so nothing was deleted.')], key, ownerAtStart);
        return;
      }
      const reply = assistantMessage(`Delete your latest water entry of ${waterText(entry.amountMl)}? Tap Confirm delete only if this is right.`);
      appendActionReply(reply, { kind: 'deleteWater', status: 'pending', waterLogId: entry.id, waterLog: entry, amountMl: entry.amountMl, date: entry.date }, key, ownerAtStart);
      return;
    }
    if (action.kind === 'delete_weight') {
      const entry = diaryRef.current.weights.find(log => log.date === actionToday);
      if (!entry) {
        appendLocalMessages([assistantMessage('There is no weight entry today, so nothing was deleted.')], key, ownerAtStart);
        return;
      }
      const reply = assistantMessage(`Delete today's weight entry of ${weightText(entry.weight)}? Tap Confirm delete only if this is right.`);
      appendActionReply(reply, { kind: 'deleteWeight', status: 'pending', weightKg: entry.weight, date: entry.date }, key, ownerAtStart);
      return;
    }
    if (action.kind === 'remember_memory') {
      try {
        if (!sessionCurrent()) return;
        const memory = await oracleCreateCoachMemory(action.text);
        if (!sessionCurrent()) return;
        memoryListEpochRef.current += 1;
        setMemories(current => [memory, ...current.filter(item => item.id !== memory.id)]);
        const reply = assistantMessage(`Saved to Coach memory: ${memory.text}`);
        appendActionReply(reply, { kind: 'memory', status: 'done', memory }, key, ownerAtStart);
      } catch {
        if (!sessionCurrent()) return;
        appendLocalMessages([assistantMessage('That memory could not be saved, so I will not claim to remember it. Please try again.')], key, ownerAtStart);
      }
      return;
    }
    if (action.kind === 'forget_memory') {
      const clean = normalizedMatch(action.text);
      const matches = memoriesRef.current.filter(memory => {
        const text = normalizedMatch(memory.text);
        return text === clean || text.includes(clean) || clean.includes(text);
      });
      if (!matches.length) {
        appendLocalMessages([assistantMessage('I could not find that memory, so nothing was deleted.')], key, ownerAtStart);
        return;
      }
      if (matches.length > 1) {
        appendLocalMessages([assistantMessage(`I found more than one matching memory: ${matches.map(memory => memory.text).join(' | ')}. Open Coach memory and delete the exact one.`)], key, ownerAtStart);
        return;
      }
      const reply = assistantMessage(`Forget this memory? ${matches[0]!.text} Tap Confirm delete only if this is the right memory.`);
      appendActionReply(reply, { kind: 'forgetMemory', status: 'pending', memory: matches[0]!, date: actionToday }, key, ownerAtStart);
      return;
    }
    const previousStepsGoal = diaryRef.current.profile.dailyStepsGoal;
    try {
      if (!sessionCurrent()) return;
      await n.updateProfile({ dailyStepsGoal: action.stepsGoal });
      if (!sessionCurrent()) return;
      const reply = assistantMessage(`Done. Set your daily steps goal to ${action.stepsGoal.toLocaleString()} steps.`);
      appendActionReply(reply, { kind: 'steps', status: 'done', stepsGoal: action.stepsGoal, previousStepsGoal }, key, ownerAtStart);
    } catch {
      if (!sessionCurrent()) return;
      appendLocalMessages([assistantMessage('Your steps goal could not be set, so nothing was changed. Please try again in a little while.')], key, ownerAtStart);
    }
  }

  async function sendLocalAction(message: string, action: ChatAction, fromSplit = false) {
    const ownerAtStart = ownerRef.current;
    const epoch = memoryOwnerEpochRef.current;
    const sessionCurrent = () => ownerRef.current === ownerAtStart && memoryOwnerEpochRef.current === epoch;
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    if (!fromSplit) composerRef.current?.clear();
    setFailedSend(null);
    const clientMessageId = newClientId();
    const optimistic: ChatMessage = {
      id: `local-${clientMessageId}`, clientMessageId,
      role: 'user', content: message, createdAt: Date.now(),
    };
    const startKey = activeIdRef.current ?? 'local-new';
    if (!fromSplit) appendLocalMessages([optimistic], startKey, ownerAtStart);
    scrollToEnd(true);
    try {
      const key = await ensureActionConversationKey(startKey);
      if (!sessionCurrent()) return;
      await handleChatAction(action, key, ownerAtStart, epoch);
      if (sessionCurrent() && (action.kind === 'remember_memory' || action.kind === 'forget_memory')) {
        void refreshMemories(true).catch(() => undefined);
      }
    } catch {
      if (!sessionCurrent()) return;
      appendLocalMessages([assistantMessage('That action could not be completed, so nothing was added or changed. Please try again in a little while.')], startKey, ownerAtStart);
    } finally {
      if (sessionCurrent()) {
        sendingRef.current = false;
        setBusy(false);
        scrollToEnd();
      }
    }
  }

  async function confirmFoodAction(messageId: string, card: Extract<ActionCardState, { kind: 'food' }>) {
    if (card.status !== 'pending' && card.status !== 'error') return;
    if (actionBusyRef.current.has(messageId)) return;
    const ownerAtStart = ownerRef.current;
    const convAtStart = activeIdRef.current ?? 'local-new';
    actionBusyRef.current.add(messageId);
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'busy' } }));
    try {
      if (card.date !== diaryRef.current.todayDate) throw new Error('stale card');
      const log = await n.addFood(card.food, card.meal, card.date, { waitForSave: true });
      const fresh = diaryRef.current;
      const alreadyCounted = fresh.logs.some(item => item.id === log.id);
      const todayTotal = sumMacros(fresh.logs.filter(item => item.date === card.date));
      const calories = Math.round(todayTotal.calories + (alreadyCounted ? 0 : log.macros.calories));
      const protein = trimNumber(todayTotal.protein + (alreadyCounted ? 0 : log.macros.protein));
      if (ownerRef.current !== ownerAtStart) return;
      const doneReply = assistantMessage(`Done. Added ${card.food.name} to ${MEAL_LABELS[card.meal]}. It has ${Math.round(log.macros.calories)} kcal and ${trimNumber(log.macros.protein)} g of protein. Your total for today is now ${calories.toLocaleString()} kcal and ${protein} g of protein.`);
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [doneReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'done', foodLogId: log.id, addedLog: log } }));
      appendLocalMessages([doneReply], convAtStart);
      if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
    } catch {
      if (ownerRef.current !== ownerAtStart) return;
      const errReply = assistantMessage(`${card.food.name} could not be added, so nothing went into your diary. Tap Confirm on the card to try again.`);
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [errReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'error' } }));
      appendLocalMessages([errReply], convAtStart);
      if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
    } finally {
      actionBusyRef.current.delete(messageId);
      if (ownerRef.current === ownerAtStart && (activeIdRef.current ?? 'local-new') === convAtStart) scrollToEnd();
    }
  }


  async function confirmCoachAction(messageId: string, card: ActionCardState) {
    if (card.kind === 'food') { await confirmFoodAction(messageId, card); return; }
    if (!('status' in card) || (card.status !== 'pending' && card.status !== 'error')) return;
    if (actionBusyRef.current.has(messageId)) return;
    const ownerAtStart = ownerRef.current;
    const convAtStart = activeIdRef.current ?? 'local-new';
    actionBusyRef.current.add(messageId);
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'busy' } as ActionCardState }));
    try {
      let replyText = '';
      let nextCard = card;
      const fresh = diaryRef.current;
      if (card.kind === 'savedMeal') {
        const currentSaved = getStore().savedFoods.find(item => item.id === card.savedMeal.id);
        if (card.date !== fresh.todayDate || !sameCoachSavedMeal(currentSaved, card.savedMeal)) throw new Error('stale card');
        const log = await n.addSavedFood(card.savedMeal.id, card.date, { meal: card.meal, waitForSave: true });
        const after = diaryRef.current;
        const counted = after.logs.some(item => item.id === log.id);
        const total = sumMacros(after.logs.filter(item => item.date === card.date));
        const calories = Math.round(total.calories + (counted ? 0 : log.macros.calories));
        nextCard = { ...card, status: 'done', foodLogId: log.id, addedLog: log };
        replyText = `Done. Added your saved meal ${card.savedMeal.name} to ${MEAL_LABELS[card.meal]}. It has ${Math.round(log.macros.calories)} kcal and ${trimNumber(log.macros.protein)} g of protein. Your total for today is now ${calories.toLocaleString()} kcal.`;
      } else if (card.kind === 'deleteFood') {
        const current = fresh.logs.find(log => log.id === card.log.id);
        if (card.date !== card.log.date || !sameFoodLogEntry(current, card.log)) throw new Error('stale card');
        await n.deleteFood(card.log.id);
        nextCard = { ...card, status: 'done' };
        replyText = `Done. Deleted ${card.log.name} from ${MEAL_LABELS[card.log.meal]}.`;
      } else if (card.kind === 'editFood') {
        const current = fresh.logs.find(log => log.id === card.log.id);
        if (card.date !== card.log.date || !sameFoodLogEntry(current, card.log)) throw new Error('stale card');
        const editedLog = await n.updateFoodLog(card.log.id, card.nextFood);
        nextCard = { ...card, status: 'done', editedLog };
        replyText = `Done. Changed ${card.log.name} to ${Math.round(card.nextFood.macros.calories)} kcal and ${trimNumber(card.nextFood.macros.protein)} g of protein.`;
      } else if (card.kind === 'deleteWater') {
        const currentWater = fresh.waterLogs.find(log => log.id === card.waterLogId);
        if (!currentWater || currentWater.amountMl !== card.amountMl || currentWater.date !== card.date
          || (card.waterLog && currentWater.createdAt !== card.waterLog.createdAt)) throw new Error('stale card');
        await n.deleteWater(card.waterLogId);
        nextCard = { ...card, status: 'done' };
        replyText = `Done. Deleted ${waterText(card.amountMl)} of water.`;
      } else if (card.kind === 'forgetMemory') {
        if (!memoriesRef.current.some(memory => memory.id === card.memory.id && memory.text === card.memory.text)) throw new Error('stale card');
        await oracleDeleteCoachMemory(card.memory.id);
        if (ownerRef.current === ownerAtStart) {
          memoryListEpochRef.current += 1;
          setMemories(current => current.filter(memory => memory.id !== card.memory.id));
        }
        nextCard = { ...card, status: 'done' };
        replyText = `Done. Forgot this memory: ${card.memory.text}`;
      } else if (card.kind === 'deleteWeight') {
        const current = fresh.weights.find(log => log.date === card.date);
        if (!current || current.weight !== card.weightKg) throw new Error('stale card');
        await n.deleteWeight(card.date);
        nextCard = { ...card, status: 'done' };
        replyText = `Done. Deleted today's weight entry of ${weightText(card.weightKg)}.`;
      }
      if (ownerRef.current !== ownerAtStart) return;
      const doneReply = assistantMessage(replyText);
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [doneReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: nextCard }));
      appendLocalMessages([doneReply], convAtStart);
      if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
    } catch {
      if (ownerRef.current !== ownerAtStart) return;
      const errReply = assistantMessage('That action could not be completed, so nothing was added, changed or deleted. Tap Confirm to try again.');
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [errReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'error' } as ActionCardState }));
      appendLocalMessages([errReply], convAtStart);
      if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
    } finally {
      actionBusyRef.current.delete(messageId);
      if (ownerRef.current === ownerAtStart && (activeIdRef.current ?? 'local-new') === convAtStart) scrollToEnd();
    }
  }

  function cancelCoachAction(messageId: string, card: ActionCardState) {
    if (card.kind === 'food') { cancelFoodAction(messageId, card); return; }
    if (actionBusyRef.current.has(messageId)) return;
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'cancelled' } as ActionCardState }));
    appendLocalMessages([assistantMessage('Okay, nothing was added, changed or deleted.')], activeIdRef.current ?? 'local-new');
    if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
  }

  function cancelFoodAction(messageId: string, card: Extract<ActionCardState, { kind: 'food' }>) {
    if (actionBusyRef.current.has(messageId)) return;
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'cancelled' } }));
    appendLocalMessages([assistantMessage(`Okay, ${card.food.name} was not added.`)], activeIdRef.current ?? 'local-new');
    if (voiceOpenRef.current) setVoiceActionMessageId(messageId);
  }

  async function undoAction(messageId: string, card: ActionCardState) {
    if (actionBusyRef.current.has(messageId)) return;
    const ownerAtStart = ownerRef.current;
    const convAtStart = activeIdRef.current ?? 'local-new';
    actionBusyRef.current.add(messageId);
    setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'busy' } as ActionCardState }));
    try {
      let replyText = '';
      const fresh = diaryRef.current;
      if (card.kind === 'water') {
        const currentWater = fresh.waterLogs.find(log => log.id === card.waterLogId);
        if (!fresh.waterLogs.some(log => log.id === card.waterLogId) || !currentWater
          || currentWater.amountMl !== card.amountMl || currentWater.date !== card.date
          || (card.waterLog && currentWater.createdAt !== card.waterLog.createdAt)) throw new Error('stale card');
        await n.deleteWater(card.waterLogId);
        const after = diaryRef.current;
        const stillCounted = after.waterLogs.some(log => log.id === card.waterLogId);
        const totalMl = Math.max(0, waterTotalMlForDay(after.waterLogs, after.logs, card.date) - (stillCounted ? card.amountMl : 0));
        replyText = `Undone. Removed ${waterText(card.amountMl)} of water. Your total for today is now ${waterText(totalMl)}, including water from food.`;
      } else if (card.kind === 'food') {
        if (!card.foodLogId || !fresh.logs.some(log => log.id === card.foodLogId)) throw new Error('missing food log');
        const current = fresh.logs.find(log => log.id === card.foodLogId);
        const expected = card.addedLog ?? (current
          ? { ...card.food, id: current.id, date: card.date, meal: card.meal, createdAt: current.createdAt }
          : undefined);
        if (!sameFoodLogEntry(current, card.addedLog ?? expected)) throw new Error('stale card');
        await n.deleteFood(card.foodLogId);
        replyText = `Undone. Removed ${card.food.name} from your diary.`;
      } else if (card.kind === 'savedMeal') {
        if (!card.foodLogId || !fresh.logs.some(log => log.id === card.foodLogId)) throw new Error('missing saved meal log');
        const current = fresh.logs.find(log => log.id === card.foodLogId);
        const expected = card.addedLog ?? (current
          ? { ...card.food, id: current.id, date: card.date, meal: card.meal, createdAt: current.createdAt }
          : undefined);
        if (!sameFoodLogEntry(current, card.addedLog ?? expected)) throw new Error('stale card');
        await n.deleteFood(card.foodLogId);
        replyText = `Undone. Removed your saved meal ${card.savedMeal.name} from your diary.`;
      } else if (card.kind === 'deleteFood') {
        if (fresh.logs.some(log => log.id === card.log.id)) throw new Error('already restored');
        await n.addFood(card.log, card.log.meal, card.log.date, { waitForSave: true });
        replyText = `Undone. Restored ${card.log.name} to ${MEAL_LABELS[card.log.meal]}.`;
      } else if (card.kind === 'editFood') {
        const current = fresh.logs.find(log => log.id === card.log.id);
        if (!sameFoodLogEntry(current, card.editedLog ?? mergeFoodLogUpdate(card.log, card.nextFood))) throw new Error('stale card');
        await n.updateFoodLog(card.log.id, card.log);
        replyText = `Undone. Restored ${card.log.name} to ${Math.round(card.log.macros.calories)} kcal.`;
      } else if (card.kind === 'deleteWater') {
        await n.addWater(card.amountMl, card.date);
        replyText = `Undone. Restored ${waterText(card.amountMl)} of water.`;
      } else if (card.kind === 'deleteWeight') {
        if (fresh.weights.some(log => log.date === card.date)) throw new Error('already restored');
        await n.addWeight(card.weightKg, card.date);
        replyText = `Undone. Restored today's weight to ${weightText(card.weightKg)}.`;
      } else if (card.kind === 'forgetMemory') {
        if (memoriesRef.current.some(memory => memory.id === card.memory.id)) throw new Error('already restored');
        const restored = await oracleCreateCoachMemory(card.memory.text);
        if (ownerRef.current === ownerAtStart) {
          memoryListEpochRef.current += 1;
          setMemories(current => [restored, ...current.filter(memory => memory.id !== restored.id)]);
        }
        replyText = 'Undone. That memory was restored.';
      } else if (card.kind === 'memory') {
        if (!memoriesRef.current.some(memory => memory.id === card.memory.id && memory.text === card.memory.text)) throw new Error('stale card');
        await oracleDeleteCoachMemory(card.memory.id);
        if (ownerRef.current === ownerAtStart) {
          memoryListEpochRef.current += 1;
          setMemories(current => current.filter(memory => memory.id !== card.memory.id));
        }
        replyText = 'Undone. That memory was deleted.';
      } else if (card.kind === 'weight') {
        const current = fresh.weights.find(log => log.date === card.date);
        if (!current || current.weight !== card.weightKg) throw new Error('stale card');
        if (card.previousWeightKg !== undefined) await n.addWeight(card.previousWeightKg, card.date);
        else await n.deleteWeight(card.date);
        replyText = card.previousWeightKg !== undefined
          ? `Undone. Restored today's weight to ${weightText(card.previousWeightKg)}.`
          : 'Undone. Removed the weight log for today.';
      } else {
        if (fresh.profile.dailyStepsGoal !== card.stepsGoal) throw new Error('stale card');
        await n.updateProfile({ dailyStepsGoal: card.previousStepsGoal });
        replyText = card.previousStepsGoal !== undefined
          ? `Undone. Restored your daily steps goal to ${card.previousStepsGoal.toLocaleString()} steps.`
          : 'Undone. Removed the steps goal change.';
      }
      if (ownerRef.current !== ownerAtStart) return;
      const doneReply = assistantMessage(replyText);
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [doneReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: { ...card, status: 'undone' } as ActionCardState }));
      appendLocalMessages([doneReply], convAtStart);
    } catch {
      if (ownerRef.current !== ownerAtStart) return;
      const errReply = assistantMessage('Undo did not work, so nothing was changed. Tap Undo on the card to try again.');
      if ((activeIdRef.current ?? 'local-new') !== convAtStart) {
        localMessagesRef.current.set(convAtStart, mergeChatMessages(localMessagesRef.current.get(convAtStart) ?? [], [errReply]));
        return;
      }
      setActionCards(current => ({ ...current, [messageId]: card }));
      appendLocalMessages([errReply], convAtStart);
    } finally {
      actionBusyRef.current.delete(messageId);
      if (ownerRef.current === ownerAtStart && (activeIdRef.current ?? 'local-new') === convAtStart) scrollToEnd();
    }
  }

  async function send(text: string, retry?: PendingSend, fromSplit = false) {
    const message = (retry?.content ?? text).trim().slice(0, 1000);
    const selectedPhoto = retry ? retry.photo : fromSplit ? null : photo;
    if ((!message && !selectedPhoto) || sendingRef.current || !signedIn) return;
    if (retry && retry.conversationId !== activeIdRef.current) return;
    if (!retry) {
      // A clear diary command must run in the app even if a photo is still
      // attached. Sending it to the model lets the model claim it logged
      // water or food when nothing was actually saved.
      const action = parseChatAction(message, { glassSizeMl: n.appSettings.glassSizeMl });
      if (action) {
        if (!fromSplit) setPhoto(null);
        const ownerAtAction = ownerRef.current;
        const actionIntent = conversationIntentRef.current;
        await sendLocalAction(message, action, fromSplit);
        if ((action.kind === 'remember_memory' || action.kind === 'forget_memory')
          && action.followUp && ownerRef.current === ownerAtAction && conversationIntentRef.current === actionIntent) {
          await send(action.followUp, undefined, true);
        }
        return;
      }
    }
    sendingRef.current = true;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    if (!retry && !fromSplit) composerRef.current?.clear();
    const pending: PendingSend = retry ?? {
      clientMessageId: newClientId(),
      content: message || 'What is in this photo? How does this food look?',
      conversationId: activeIdRef.current,
      mode, context: buildCurrentContext(),
      photo: selectedPhoto,
    };
    setFailedSend(null);
    if (pending.photo) {
      messagePhotoThumbsRef.current.delete(pending.clientMessageId);
      messagePhotoThumbsRef.current.set(pending.clientMessageId, pending.photo.uri);
      while (messagePhotoThumbsRef.current.size > 8) {
        const oldest = messagePhotoThumbsRef.current.keys().next().value;
        if (!oldest) break;
        messagePhotoThumbsRef.current.delete(oldest);
      }
    }
    const optimistic: ChatMessage = {
      id: `local-${pending.clientMessageId}`, clientMessageId: pending.clientMessageId,
      role: 'user', content: pending.content, createdAt: Date.now(),
    };
    const conversationId = pending.conversationId;
    const ownerAtSend = ownerRef.current;
    const sendIntent = conversationIntentRef.current;
    if (!retry && !fromSplit) appendLocalMessages([optimistic], conversationId ?? 'local-new', ownerAtSend);
    scrollToEnd(true);
    const chatContext = pending.context;
    const chatMode = pending.mode;
    const attachedPhoto = pending.photo;
    const finishSend = () => {
      if (ownerRef.current !== ownerAtSend) return;
      sendingRef.current = false;
      setBusy(false);
      scrollToEnd();
    };
    const started = aiProcessing.startAiJob({
      ownerKey: ownerAtSend ?? 'guest',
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
      resultRoute: '/chat?coach=1',
      task: signal => oracleSendChat(pending.content, chatContext, conversationId ?? 'new', pending.clientMessageId, {
        conversationId: conversationId ?? undefined,
        mode: chatMode,
        image: attachedPhoto ? { mimeType: attachedPhoto.mimeType, dataBase64: attachedPhoto.base64 } : undefined,
        signal,
      }),
      onResult: result => {
        if (ownerRef.current !== ownerAtSend) return;
        const incoming = result.messages.length ? result.messages : [
          { ...optimistic, id: `server-${pending.clientMessageId}` },
          { id: `local-reply-${pending.clientMessageId}`, clientMessageId: `${pending.clientMessageId}:reply`, role: 'assistant' as const, content: result.reply, createdAt: Date.now() },
        ];
        const targetId = result.conversationId ?? conversationId;
        const stillHere = (conversationId !== null && activeIdRef.current === conversationId)
          || (conversationId === null && activeIdRef.current === null && sendIntent === conversationIntentRef.current)
          || (targetId !== null && activeIdRef.current === targetId);
        if (targetId) {
          localMessagesRef.current.set(targetId, mergeChatMessages(localMessagesRef.current.get(targetId) ?? [], incoming));
        }
        if (result.conversationId && !conversationId) {
          // A local-new chat gets its server identity even if the user
          // switched tabs before the reply arrived. Move stored draft
          // and optimistic history to the actual conversation now.
          const draft = conversationDraftsRef.current.get(null);
          if (draft) { conversationDraftsRef.current.set(result.conversationId, draft); conversationDraftsRef.current.delete(null); }
          const local = localMessagesRef.current.get('local-new') ?? [];
          if (local.length) {
            localMessagesRef.current.set(result.conversationId, mergeChatMessages(localMessagesRef.current.get(result.conversationId) ?? [], local));
            localMessagesRef.current.delete('local-new');
          }
        }
        if (!stillHere) {
          // The reply belongs to the conversation it was sent in, not the
          // one now on screen. It is kept locally and in server history.
          finishSend();
          void refreshConversations(true).catch(() => undefined);
          void refreshMemories(true).catch(() => undefined);
          return;
        }
        if (result.conversationId) {
          activeIdRef.current = result.conversationId;
          setActiveId(result.conversationId);
        }
        if (typeof result.smartAvailable === 'boolean') {
          conversationListEpochRef.current += 1;
          setSmartAvailable(result.smartAvailable);
        }
        if (chatMode === 'smart' && result.smartAvailable === false) {
          setVoiceNote('Smart mode is not on yet, so Fast mode answered instead 🐣');
        }
        setMessages(current => mergeChatMessages(current, incoming));
        if (sendIntent === conversationIntentRef.current) {
          setPhoto(current => current === attachedPhoto ? null : current);
          setFailedSend(null);
        }
        finishSend();
        void refreshConversations(true).catch(() => undefined);
        void refreshMemories(true).catch(() => undefined);
      },
      onError: sendError => {
        if (ownerRef.current !== ownerAtSend) return;
        if (sendIntent === conversationIntentRef.current && (activeIdRef.current === conversationId || (!conversationId && activeIdRef.current === null))) {
          setError(sendError.message || 'AI Coach could not reply. Tap Send again.');
          setFailedSend(pending);
        }
        finishSend();
        void refreshMemories(true).catch(() => undefined);
      },
      onCancel: () => {
        if (ownerRef.current !== ownerAtSend) return;
        if (sendIntent === conversationIntentRef.current && (activeIdRef.current === conversationId || (!conversationId && activeIdRef.current === null))) {
          setError('The AI reply was cancelled. Tap Send again.');
          setFailedSend(pending);
        }
        finishSend();
      },
    });
    if (!started && ownerRef.current === ownerAtSend) {
      if (sendIntent === conversationIntentRef.current) {
        setFailedSend(pending);
        setError('AI Coach could not start. Tap Send again.');
      }
      finishSend();
    }
  }

  sendRef.current = send;

  async function attachPhoto(fromCamera: boolean) {
    if (attachmentBusyRef.current) return;
    attachmentBusyRef.current = true;
    const ownerAtStart = ownerRef.current;
    const intent = conversationIntentRef.current;
    const conversation = activeIdRef.current;
    const current = () => ownerRef.current === ownerAtStart
      && conversationIntentRef.current === intent && activeIdRef.current === conversation;
    try {
      // The system single-photo picker grants access to selected photos.
      // Only camera capture needs an upfront permission request.
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!current()) return;
        if (!permission.granted) { setError('Camera permission was not granted.'); return; }
      }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, exif: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, exif: true });
      if (!current()) return;
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri) return;
      const base64 = await preparePhotoBase64(asset.uri, asset.width, asset.height, 1024, asset.exif);
      if (!current()) return;
      if (Math.ceil(base64.length * 3 / 4) > 4 * 1024 * 1024) { setError('Please keep the photo under 4 MB.'); return; }
      setPhoto({ uri: `data:image/jpeg;base64,${base64}`, base64, mimeType: 'image/jpeg' });
    } catch {
      if (current()) setError('That photo could not be attached 🐣 Please try again.');
    } finally {
      attachmentBusyRef.current = false;
    }
  }

  attachRef.current = attachPhoto;

  async function toggleDictation() {
    if (dictationBusyRef.current || dictationCleanupRef.current) return;
    dictationBusyRef.current = true;
    const ownerAtStart = ownerRef.current;
    const generation = dictationGenerationRef.current;
    let disposableUri: string | null = null;
    let ownsStoppedTake = false;
    const stillCurrent = () => ownerRef.current === ownerAtStart && focusedRef.current
      && generation === dictationGenerationRef.current;
    try {
      if (recordingRef.current) {
        recordingRef.current = false;
        setRecording(false);
        if (dictationTimerRef.current) clearTimeout(dictationTimerRef.current);
        dictationTimerRef.current = null;
        ownsStoppedTake = true;
        disposableUri = readCoachDictationUri(recorder, activeDictationUriRef.current);
        activeDictationUriRef.current = null;
        await stopCoachDictation(recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }));
        disposableUri = readCoachDictationUri(recorder, disposableUri);
        if (!stillCurrent()) return;
        if (!disposableUri) { setVoiceNote(''); setError('No audio was recorded 🐣'); return; }
        const recordedUri = disposableUri;
        setBusy(true);
        setVoiceNote('Writing down your voice…');
        const intent = conversationIntentRef.current;
        const conversation = activeIdRef.current;
        dictationJobRef.current = intent;
        const currentJob = () => ownerRef.current === ownerAtStart
          && conversationIntentRef.current === intent && activeIdRef.current === conversation
          && dictationJobRef.current === intent;
        const started = aiProcessing.startAiJob({
          ownerKey: ownerAtStart ?? 'guest',
          key: aiJobKey('ai-chat-dictation', `${recordedUri}-${Date.now()}`),
          title: 'Writing down your voice',
          detail: 'Turning your recording into words.',
          statuses: ['Hang tight. Listening to you.', 'Writing your words clearly.', 'Almost there.'],
          readyLabel: 'Your dictation is ready',
          showAfterMs: 2200,
          resultRoute: '/chat?coach=1',
          task: async signal => {
            const payload = await consumeCoachDictationAudio(recordedUri, uri => audioUriToPayload(uri, undefined, signal), deleteCoachDictationFile);
            return oracleTranscribeChatAudio(payload.mimeType, payload.audioBase64, signal);
          },
          onSkippedTask: () => deleteCoachDictationFile(recordedUri),
          onResult: transcript => {
            if (!currentJob()) return;
            dictationJobRef.current = null;
            if (transcript) composerRef.current?.append(transcript);
            setVoiceNote('');
            setBusy(false);
          },
          onError: () => {
            if (!currentJob()) return;
            dictationJobRef.current = null;
            setVoiceNote('');
            setError('Dictation did not work 🐣 Please type your message instead.');
            setBusy(false);
          },
          onCancel: () => {
            if (!currentJob()) return;
            dictationJobRef.current = null;
            setVoiceNote('');
            setError('Dictation was cancelled.');
            setBusy(false);
          },
        });
        if (started) { disposableUri = null; ownsStoppedTake = false; } // the job now owns deletion after reading
        if (!started && currentJob()) {
          dictationJobRef.current = null;
          setVoiceNote('');
          setBusy(false);
        }
        return;
      }
      if (busy || voiceOpen) return;
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!stillCurrent()) return;
      if (!permission.granted) { setError('Microphone permission was not granted.'); return; }
      const isActive = () => AppState.currentState === 'active';
      if (!await waitForRoomRecordingForeground(isActive, stillCurrent)) return;
      dictationNativeStartingRef.current = true;
      const previousUri = readCoachDictationUri(recorder);
      let preparedUri: string | null = null;
      const started = await startCoachDictation(
        recorder,
        () => setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
        () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }),
        () => stillCurrent() && isActive(),
        {
          // iOS SDK55 creates a fresh native recorder + UUID file when
          // explicit options are provided. Older takes cannot be reused
          // while their transcription is still reading or deleting.
          prepare: async () => {
            await recorder.prepareToRecordAsync(Platform.OS === 'ios' ? RecordingPresets.HIGH_QUALITY : undefined);
            preparedUri = readCoachDictationUri(recorder);
          },
          discardPrepared: async () => {
            const uri = readCoachDictationUri(recorder, preparedUri);
            if (uri && uri !== previousUri) await deleteCoachDictationFile(uri);
          },
        },
      );
      if (!started) return;
      if (!stillCurrent() || !isActive()) {
        ownsStoppedTake = true;
        disposableUri = readCoachDictationUri(recorder, preparedUri);
        await stopCoachDictation(recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })).catch(() => undefined);
        disposableUri = readCoachDictationUri(recorder, disposableUri);
        return;
      }
      activeDictationUriRef.current = readCoachDictationUri(recorder, preparedUri);
      recordingRef.current = true;
      setRecording(true);
      setError('');
      setVoiceNote('Recording… tap the mic again and I will write it down 🎤');
      if (dictationTimerRef.current) clearTimeout(dictationTimerRef.current);
      dictationTimerRef.current = setTimeout(() => { void dictationRef.current(); }, 180000);
    } catch {
      recordingRef.current = false;
      setRecording(false);
      if (dictationTimerRef.current) clearTimeout(dictationTimerRef.current);
      dictationTimerRef.current = null;
      await stopCoachDictation(recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })).catch(() => undefined);
      if (stillCurrent()) {
        setBusy(false);
        setVoiceNote('');
        setError('Dictation did not work 🐣 Please type your message instead.');
      }
    } finally {
      const uri = ownsStoppedTake ? readCoachDictationUri(recorder, disposableUri) : null;
      if (uri) await deleteCoachDictationFile(uri);
      dictationNativeStartingRef.current = false;
      dictationBusyRef.current = false;
    }
  }

  dictationRef.current = toggleDictation;


  function handleVoiceTranscript(text: string): boolean {
    const action = parseChatAction(text, { glassSizeMl: n.appSettings.glassSizeMl });
    if (!action) return false;
    const ownerAtStart = ownerRef.current;
    const epoch = memoryOwnerEpochRef.current;
    const sessionCurrent = () => ownerRef.current === ownerAtStart && memoryOwnerEpochRef.current === epoch;
    const startKey = voiceBaseConversationRef.current ?? activeIdRef.current ?? 'local-new';
    voiceHandledActionAtRef.current = Date.now();
    void (async () => {
      const key = await ensureActionConversationKey(startKey);
      if (!sessionCurrent()) return;
      await handleChatAction(action, key, ownerAtStart, epoch);
      if (!sessionCurrent()) return;
      if ((action.kind === 'remember_memory' || action.kind === 'forget_memory') && action.followUp) {
        const followUpAction = parseChatAction(action.followUp, { glassSizeMl: n.appSettings.glassSizeMl });
        if (followUpAction) await handleChatAction(followUpAction, key, ownerAtStart, epoch);
      }
      if (!sessionCurrent()) return;
      setVoiceActionMessageId(lastAssistantMessageIdRef.current);
      void refreshMemories(true).catch(() => undefined);
    })().catch(() => {
      if (!sessionCurrent()) return;
      appendLocalMessages([assistantMessage('That action could not be completed, so nothing was added or changed.')], startKey, ownerAtStart);
      if (sessionCurrent()) setVoiceActionMessageId(lastAssistantMessageIdRef.current);
    });
    return true;
  }

  function filterVoiceMessages(messages: ChatMessage[], handledAt = voiceHandledActionAtRef.current): ChatMessage[] {
    if (!handledAt) return messages;
    return messages.filter(message => {
      if (message.role !== 'assistant') return true;
      if (message.createdAt < handledAt - 5000 || message.createdAt > handledAt + 120000) return true;
      return !/\b(cannot|can not|can't|unable|not added|not logged|not deleted|not changed|i added|i logged|i deleted|i changed|i set|added it|logged it)\b/i.test(message.content);
    });
  }

  function applyVoiceResult(result: CoachVoiceResult) {
    if (result.accountId && result.accountId !== ownerRef.current) return;
    const opening = voiceOpeningRef.current;
    const ownerAtStart = ownerRef.current;
    if (!opening || opening.owner !== ownerAtStart || opening.ownerEpoch !== memoryOwnerEpochRef.current) return;
    // The ended event and graceful-close callback share the same immutable
    // result object. Merge and refresh it once, not twice.
    if (opening.lastResult === result) return;
    opening.lastResult = result;
    const sameIntent = conversationIntentRef.current === opening.intent;
    const targetId = result.conversationId ?? (sameIntent ? activeIdRef.current : opening.base);
    const stillHere = sameIntent && (!targetId
      || activeIdRef.current === targetId
      || activeIdRef.current === null
      || activeIdRef.current === opening.base);
    const handledAt = voiceHandledActionAtRef.current;
    if (result.conversationId && stillHere) {
      activeIdRef.current = result.conversationId;
      setActiveId(result.conversationId);
    }
    const incoming = filterVoiceMessages(result.messages, handledAt);
    if (incoming.length) {
      const key = targetId ?? 'local-new';
      localMessagesRef.current.set(key, mergeChatMessages(localMessagesRef.current.get(key) ?? [], incoming));
      if (stillHere && isVisibleConversation(key)) {
        setMessages(current => mergeChatMessages(current, incoming));
      }
    }
    if (result.conversation) {
      conversationListEpochRef.current += 1;
      setConversations(current => {
        const candidate = [
          result.conversation!,
          ...current.filter(item => item.id !== result.conversation!.id),
        ];
        return plainValuesEqual(current, candidate) ? current : candidate;
      });
    }
    if (targetId && !targetId.startsWith('local-')) {
      void oracleChatConversationMessages(targetId, { limit: 20 })
        .then(data => {
          if (ownerRef.current !== ownerAtStart || memoryOwnerEpochRef.current !== opening.ownerEpoch) return;
          const fetched = filterVoiceMessages(data.messages, handledAt);
          if (!fetched.length) return;
          localMessagesRef.current.set(targetId, mergeChatMessages(localMessagesRef.current.get(targetId) ?? [], fetched));
          if (activeIdRef.current === targetId) {
            setMessages(current => mergeChatMessages(current, fetched));
          }
        })
        .catch(() => undefined);
    }
    void refreshConversations(true).catch(() => undefined);
    void refreshMemories(true).catch(() => undefined);
    if (stillHere) scrollToEnd();
  }

  const voiceOpeningForRender = voiceOpeningRef.current;
  const firstName = firstNameFrom(n.profile.displayName);
  const visibleConversations = useMemo(() => {
    if (!drawer || !screenFocused) return conversations;
    const query = drawerSearch.trim().toLowerCase();
    return query ? conversations.filter(item => item.title.toLowerCase().includes(query)) : conversations;
  }, [conversations, drawerSearch, drawer, screenFocused]);
  function renderActionCard(messageId: string, card: ActionCardState | undefined) {
    if (!card) return null;
    const busyCard = card.status === 'busy';
    const undoButton = card.status === 'done' ? (
      <FeedbackPressable accessibilityLabel="Undo this action" disabled={busyCard} onPress={() => void undoAction(messageId, card)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, opacity: busyCard ? 0.55 : 1 }}>
        <Undo2 size={15} color={C.text} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Undo</Text>
      </FeedbackPressable>
    ) : null;
    return (
      <View style={{ marginTop: 8, backgroundColor: C.cardInner, borderColor: '#C98A4B', borderWidth: 1.5, borderRadius: 18, padding: 13, gap: 8 }}>
        {card.kind === 'water' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>💧 {waterText(card.amountMl)} water</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>Total today is {waterText(card.totalMl)}. Water from food is included.</Text>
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
                <FeedbackPressable accessibilityLabel={`Confirm add ${card.food.name}`} disabled={busyCard} onPress={() => void confirmFoodAction(messageId, card)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Check size={15} color={C.onAccent} />
                  <Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '900' }}>Confirm add</Text>
                </FeedbackPressable>
                <FeedbackPressable accessibilityLabel={`Cancel add ${card.food.name}`} disabled={busyCard} onPress={() => cancelFoodAction(messageId, card)}
                  style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Cancel</Text>
                </FeedbackPressable>
              </View>
            )}
            {card.status === 'cancelled' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Cancelled. Nothing went into your diary.</Text>}
            {card.status === 'error' && <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Could not add it. Tap Confirm to try again.</Text>}
          </>
        )}

        {(card.kind === 'savedMeal' || card.kind === 'deleteFood' || card.kind === 'editFood' || card.kind === 'deleteWater' || card.kind === 'deleteWeight' || card.kind === 'forgetMemory') && (
          <>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '900' }}>
              {card.kind === 'savedMeal' ? card.savedMeal.name
                : card.kind === 'deleteFood' ? `Delete ${card.log.name}`
                : card.kind === 'editFood' ? `Edit ${card.log.name}`
                : card.kind === 'deleteWater' ? `Delete ${waterText(card.amountMl)} water`
                : card.kind === 'forgetMemory' ? 'Forget memory' : `Delete weight ${weightText(card.weightKg)}`}
            </Text>
            <Text style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}>
              {card.kind === 'savedMeal' ? `${MEAL_LABELS[card.meal]} · ${card.food.serving}`
                : card.kind === 'deleteFood' ? `${MEAL_LABELS[card.log.meal]} · ${card.log.serving}`
                : card.kind === 'editFood' ? `${card.log.serving} to ${card.nextFood.serving}`
                : card.kind === 'deleteWater' ? 'Latest water entry today'
                : card.kind === 'forgetMemory' ? card.memory.text : 'Weight entry for today'}
            </Text>
            {(card.kind === 'savedMeal' || card.kind === 'deleteFood' || card.kind === 'editFood') && (
              <Text style={{ color: C.text, fontSize: 13, lineHeight: 19, fontWeight: '700' }}>
                {Math.round(card.kind === 'savedMeal' ? card.food.macros.calories : card.kind === 'editFood' ? card.nextFood.macros.calories : card.log.macros.calories)} kcal · Protein {trimNumber(card.kind === 'savedMeal' ? card.food.macros.protein : card.kind === 'editFood' ? card.nextFood.macros.protein : card.log.macros.protein)} g · Carbs {trimNumber(card.kind === 'savedMeal' ? card.food.macros.carbs : card.kind === 'editFood' ? card.nextFood.macros.carbs : card.log.macros.carbs)} g · Fat {trimNumber(card.kind === 'savedMeal' ? card.food.macros.fat : card.kind === 'editFood' ? card.nextFood.macros.fat : card.log.macros.fat)} g
              </Text>
            )}
            {(card.status === 'pending' || card.status === 'error') && (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <FeedbackPressable accessibilityLabel={card.kind === 'savedMeal' ? `Confirm add saved meal ${card.savedMeal.name}` : card.kind === 'editFood' ? 'Confirm change' : 'Confirm delete'} disabled={busyCard} onPress={() => void confirmCoachAction(messageId, card)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: card.kind === 'savedMeal' || card.kind === 'editFood' ? C.coral : C.danger, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Check size={15} color={C.onAccent} />
                  <Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '900' }}>{card.kind === 'savedMeal' ? 'Confirm add' : card.kind === 'editFood' ? 'Confirm change' : 'Confirm delete'}</Text>
                </FeedbackPressable>
                <FeedbackPressable accessibilityLabel="Cancel coach action" disabled={busyCard} onPress={() => cancelCoachAction(messageId, card)}
                  style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: busyCard ? 0.55 : 1 }}>
                  <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Cancel</Text>
                </FeedbackPressable>
              </View>
            )}
            {card.status === 'cancelled' && <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>Cancelled. Nothing changed.</Text>}
            {card.status === 'error' && <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Could not finish it. Tap Confirm to try again.</Text>}
          </>
        )}
        {card.kind === 'memory' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>Coach memory saved</Text>
            <Text style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}>{card.memory.text}</Text>
          </>
        )}
        {card.kind === 'weight' && (
          <>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>⚖️ Weight {weightText(card.weightKg)}</Text>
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
    void chatCalendarKey;
    let lastDay = '';
    let dayStart = Number.POSITIVE_INFINITY;
    let dayEnd = Number.NEGATIVE_INFINITY;
    let cachedDay = '';
    return messages.map(message => {
      if (message.createdAt < dayStart || message.createdAt >= dayEnd) {
        const date = new Date(message.createdAt);
        dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
        cachedDay = dayLabel(message.createdAt);
      }
      const day = cachedDay;
      const showDay = day !== lastDay;
      lastDay = day;
      return { message, day, showDay };
    });
  }, [messages, chatCalendarKey]);
  const isInverted = signedIn && messageItems.length > 0;
  coachInvertedRef.current = isInverted;
  // Commit the new list orientation before scheduling its first bottom anchor.
  useEffect(() => {
    if (isInverted) scrollToEnd();
  }, [isInverted, scrollToEnd]);
  const displayedMessageItems = useMemo(
    () => (isInverted ? [...messageItems].reverse() : messageItems),
    [isInverted, messageItems],
  );

  const renderMessageRow = useCallback((item: CoachMessageItem, actionCard: ActionCardState | undefined) => {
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
              <View style={{ backgroundColor: activeAiTheme ? activeAiTheme.txGrad[0] : C.text, overflow: 'hidden', borderRadius: 21, borderBottomRightRadius: 7, paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
                {activeAiTheme && <LinearGradient colors={activeAiTheme.txGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                {!!(message.clientMessageId && messagePhotoThumbsRef.current.get(message.clientMessageId)) && (
                  <Image
                    accessibilityLabel="Attached photo"
                    source={{ uri: messagePhotoThumbsRef.current.get(message.clientMessageId)! }}
                    style={{ width: 160, height: 120, borderRadius: 12 }}
                    resizeMode="cover"
                  />
                )}
                <Text style={{ color: activeAiTheme ? '#FFFFFF' : C.bg, fontSize: 15, lineHeight: 22, fontWeight: '500' }}>{message.content}</Text>
              </View>
              <Text style={{ color: C.muted, fontSize: 10, textAlign: 'right', marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
            </View>
            <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={34} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-end', maxWidth: '98%', minWidth: 0 }}>
            <View style={{ backgroundColor: activeAiTheme ? activeAiTheme.rxBg : C.cardInner, borderColor: activeAiTheme ? activeAiTheme.rxBorder : C.line, borderWidth: 1, borderRadius: 14, padding: 3 }}>
              <OrbitCoachBot state="listening" volume={thinkingVolume} reducedMotion={reducedMotion} size={38} active={false} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ backgroundColor: activeAiTheme ? activeAiTheme.rxBg : C.card, borderColor: activeAiTheme ? activeAiTheme.rxBorder : C.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 21, borderBottomLeftRadius: 7, paddingHorizontal: 16, paddingVertical: 12 }}>
                <CoachAssistantText content={message.content} messageId={message.id} activeAiTheme={activeAiTheme} themeMode={themeMode} />
              </View>
              {renderActionCard(message.id, actionCard)}
              <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>{timeLabel(message.createdAt)}</Text>
            </View>
          </View>
        )}
      </View>
    );
  // The row's own action card arrives as a prop, so this renderer stays
  // stable across card status changes and memoised rows can skip.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAiTheme, compactChat, n.appSettings.unitSystem, n.appSettings.waterUnit, n.profile.displayName, n.profile.profilePhotoDataUri, n.profile.profilePhotoUpdatedAt, n.user?.id, owner, reducedMotion, spriteId, themeMode, chatCalendarKey]);
  const renderMessage = useCallback(
    ({ item }: { item: CoachMessageItem }) => (
      <MemoCoachRow item={item} actionCard={actionCards[item.message.id]} renderRow={renderMessageRow} />
    ),
    [actionCards, renderMessageRow],
  );
  const deleteMemoryRef = useRef(deleteMemory);
  deleteMemoryRef.current = deleteMemory;
  const openCoachMenuRef = useRef(openCoachMenu);
  openCoachMenuRef.current = openCoachMenu;
  const renderMemoryItem = useCallback(({ item: memory }: { item: CoachMemory }) => (
    <View style={{ backgroundColor: isDarkUi ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)', borderColor: isDarkUi ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)', borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, flex: 1 }}>{memory.text}</Text>
      <FeedbackPressable accessibilityLabel={`Edit memory ${memory.text}`} onPress={() => { memoryDraftRevisionRef.current += 1; setEditingMemory(memory); setMemoryDraft(memory.text); }} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner }}><Pencil size={17} color={C.text} /></FeedbackPressable>
      <FeedbackPressable accessibilityLabel={`Delete memory ${memory.text}`} onPress={() => {
        const ownerAtPrompt = ownerRef.current;
        const epochAtPrompt = memoryOwnerEpochRef.current;
        Alert.alert('Delete this memory?', 'Your coach will stop using it in future chats.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => void deleteMemoryRef.current(memory, ownerAtPrompt, epochAtPrompt) },
        ]);
      }} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner }}><Trash2 size={17} color={C.danger} /></FeedbackPressable>
    </View>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [isDarkUi, themeMode]);
  const renderConversationItem = useCallback(({ item: conversation }: { item: ChatConversation }) => (
    <FeedbackPressable accessibilityLabel={`Open chat ${conversation.title}`}
      onPress={() => void openConversation(conversation.id)}
      style={{ backgroundColor: conversation.id === activeId ? C.cardInner : 'transparent', borderColor: conversation.id === activeId ? C.line : 'transparent', borderWidth: conversation.id === activeId ? 1.5 : 1, borderRadius: 18, padding: 13 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontWeight: '800', fontSize: 14, flex: 1 }}>{conversation.title}</Text>
        <Text style={{ color: C.muted, fontSize: 10 }}>{listTimeLabel(conversation.updatedAt)}</Text>
        <FeedbackPressable accessibilityLabel={`Chat options ${conversation.title}`} hitSlop={10} onPress={() => openCoachMenuRef.current(conversation)} style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.55 : 1 })}>
          <MoreVertical size={17} color={C.muted} />
        </FeedbackPressable>
      </View>
      {!!conversation.lastMessage && <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12, marginTop: 3 }}>{conversation.lastMessage}</Text>}
    </FeedbackPressable>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [activeId, openConversation, themeMode]);

  const handleCoachScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    edgeScroll(event);
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    coachAtBottomRef.current = isInverted
      ? contentOffset.y < 90
      : contentSize.height - layoutMeasurement.height - contentOffset.y < 90;
  }, [edgeScroll, isInverted]);

  // Both platforms measure the inner body after native resize and KAV
  // residual padding. Never subtract the IME again from this number.
  const coachMeasureKey = JSON.stringify([windowWidth, fontScale, keyboardOpen, insets.top, !!photo, voiceNote]);
  const normalMeasure = coachNormalMeasure?.key === coachMeasureKey ? coachNormalMeasure : null;
  const coachLayout = availableCoachKeyboardLayout({
    bodyHeight: Math.abs(coachBodySize.width - windowWidth) < 2 ? coachBodySize.height : 0,
    keyboardOpen, safeTop: insets.top, safeBottom: insets.bottom, fontScale,
    hasPhoto: !!photo, hasVoiceNote: !!voiceNote, smartFallback: mode === 'smart' && smartAvailable === false,
    normalHeaderHeight: normalMeasure?.header, normalPhotoHeight: normalMeasure?.photo, normalVoiceNoteHeight: normalMeasure?.note,
  });
  const compactHeight = coachLayout.compact;
  coachMeasureOwnerRef.current = { key: coachMeasureKey, compact: compactHeight };
  const rememberNormalHeight = (part: 'header' | 'photo' | 'note', height: number) => {
    // A compact/clipped measurement is not intrinsic normal geometry.
    if (compactHeight || coachMeasureOwnerRef.current.compact || coachMeasureOwnerRef.current.key !== coachMeasureKey || !Number.isFinite(height) || height <= 0) return;
    setCoachNormalMeasure(current => current?.key === coachMeasureKey && Math.abs((current[part] ?? 0) - height) < 1
      ? current : { ...(current?.key === coachMeasureKey ? current : {}), key: coachMeasureKey, [part]: height });
  };
  const compactToolsDetail = [
    photo ? 'Photo attached. You can replace or remove it from Photo options.' : '',
    voiceNote,
    mode === 'smart' && smartAvailable === false ? 'Smart is not on yet, so Fast will be used.' : '',
  ].filter(Boolean).join('\n\n');
  const dismissKeyboardTool = compactHeight && (!coachLayout.composerFits || coachLayout.upperBudget < coachLayout.headerHeight);
  const headerTextColor = activeAiTheme ? (activeAiTheme.isLight ? '#1E1B4B' : '#FFFFFF') : C.text;
  const headerPillDark = activeAiTheme ? !activeAiTheme.isLight : isDarkUi;

  const handleLoadEarlierMessages = useCallback(() => {
    void loadEarlierMessages();
  }, [loadEarlierMessages]);
  const handleRetryFailedSend = useCallback(() => {
    if (failedSend) void sendRef.current(failedSend.content, failedSend);
  }, [failedSend]);
  const listHeader = useMemo(() => (!signedIn ? (
    <Card>
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
        <OrbitCoachBot state="listening" volume={thinkingVolume} reducedMotion={reducedMotion} size={74} active={screenFocused} />
        <Text style={[s.label, { textAlign: 'center' }]}>Please sign in first</Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>AI Coach uses a summary of your private diary, so you need to sign in with your Oakawol email account.</Text>
      </View>
    </Card>
  ) : isInverted ? (
    <View style={{ gap: 12 }}>
      {busy && (
        <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
          <OrbitCoachBot state="thinking" volume={thinkingVolume} reducedMotion={reducedMotion} size={62} active={screenFocused} />
          <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Text style={s.sub}>Thinking</Text>
            <ThinkingDots color={C.coral} />
          </View>
        </View>
      )}
      {!!error && (
        <Card>
          <FeedbackBanner kind="error" message={error} />
          {!!failedSend && <Button title="Send again" secondary disabled={busy} onPress={handleRetryFailedSend} />}
        </Card>
      )}
    </View>
  ) : (
    <View style={{ gap: 12 }}>
      <CoachPlanHeader themeMode={themeMode} coachSummary={coachSummary} journeyDone={coachJourneyDone} compactChat={compactChat} busy={busy} onQuickAction={handleQuickAction} />
      {loading && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          <ActivityIndicator color={C.coral} />
          <Text style={s.sub}>Loading your coach history…</Text>
        </View>
      )}
    </View>
  )), [busy, coachJourneyDone, coachSummary, compactChat, error, failedSend, handleQuickAction, handleRetryFailedSend, isInverted, loading, reducedMotion, screenFocused, signedIn, themeMode, thinkingVolume]);
  const listFooter = useMemo(() => (isInverted ? (
    <View style={{ gap: 12 }}>
      {hasMoreHistory ? (
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel={historyLoadError ? 'Retry earlier messages' : 'Load earlier messages'}
          disabled={loadingMore}
          onPress={handleLoadEarlierMessages}
          style={{ alignSelf: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          {loadingMore && <ActivityIndicator size="small" color={C.coral} />}
          <Text style={[s.sub, { fontSize: 12, fontWeight: '800' }]}>{loadingMore ? 'Loading earlier messages…' : historyLoadError ? 'Retry earlier messages' : 'Load earlier messages'}</Text>
        </FeedbackPressable>
      ) : (
        <CoachPlanHeader themeMode={themeMode} coachSummary={coachSummary} journeyDone={coachJourneyDone} compactChat={compactChat} busy={busy} onQuickAction={handleQuickAction} />
      )}
    </View>
  ) : (
    <View style={{ gap: 12 }}>
      {signedIn && busy && (
        <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
          <OrbitCoachBot state="thinking" volume={thinkingVolume} reducedMotion={reducedMotion} size={62} active={screenFocused} />
          <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Text style={s.sub}>Thinking</Text>
            <ThinkingDots color={C.coral} />
          </View>
        </View>
      )}
      {!!error && (
        <Card>
          <FeedbackBanner kind="error" message={error} />
          {!!failedSend && signedIn && <Button title="Send again" secondary disabled={busy} onPress={handleRetryFailedSend} />}
        </Card>
      )}
    </View>
  )), [busy, coachJourneyDone, coachSummary, compactChat, error, failedSend, handleLoadEarlierMessages, handleRetryFailedSend, hasMoreHistory, historyLoadError, isInverted, loadingMore, reducedMotion, screenFocused, signedIn, themeMode, thinkingVolume]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const memoriesEmptyElement = useMemo(() => <Text style={s.sub}>No memories yet. Tell your coach what to remember, or add one here.</Text>, [themeMode]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const conversationsEmptyElement = useMemo(() => <EmptyState title="No coach chats yet" message="Tap New coach chat to start." />, [themeMode]);
  const conversationsFooterElement = useMemo(() => (
    <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 16, gap: 6, marginTop: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Sparkles size={15} color="#F59E0B" />
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>Your old AI Chat history</Text>
      </View>
      <Text style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}>All previous chats stay here after the name changes to AI Coach.</Text>
    </View>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [themeMode]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: activeAiTheme ? activeAiTheme.bgColors[0] : C.bg }} behavior="padding">
      <View style={{ flex: 1, minHeight: 0 }} onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        setCoachBodySize(current => Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1 ? current : { width, height });
      }}>
      {activeAiTheme && <AnimatedChatWallpaper theme={activeAiTheme} paused={!screenFocused || coachScrolling} />}
      <View style={{ flex: 1, minHeight: 0, overflow: compactHeight ? 'hidden' : 'visible' }}>
      <View onLayout={event => rememberNormalHeight('header', event.nativeEvent.layout.height)} style={{ flexDirection: 'row', alignItems: 'center', ...(compactHeight ? { height: coachLayout.headerHeight, flexShrink: 0 } : {}), paddingHorizontal: compactChat ? 8 : 14, paddingTop: insets.top + (keyboardOpen ? 4 : 8), paddingBottom: keyboardOpen ? 5 : 8, gap: tinyChat ? 6 : compactChat ? 8 : 10, backgroundColor: activeAiTheme ? 'transparent' : C.bg, overflow: 'hidden', borderBottomColor: activeAiTheme ? activeAiTheme.rxBorder : C.line, borderBottomWidth: StyleSheet.hairlineWidth }}>
        <FeedbackPressable accessibilityLabel="Back to Social" onPress={() => { Keyboard.dismiss(); if (onBack) onBack(); else router.navigate('/chat' as never); }} style={{ width: 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: activeAiTheme ? (headerPillDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)') : 'transparent', borderColor: headerPillDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)', borderWidth: activeAiTheme ? StyleSheet.hairlineWidth : 0 }}>
          <ArrowLeft size={21} color={headerTextColor} />
        </FeedbackPressable>
        <View style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 22, padding: 2, borderWidth: 2, borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <OrbitCoachBot state={busy ? 'thinking' : 'listening'} volume={thinkingVolume} reducedMotion={reducedMotion} size={38} active={screenFocused && !coachScrolling && !keyboardOpen} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} maxFontSizeMultiplier={compactHeight ? 1.2 : undefined} style={{ color: headerTextColor, fontSize: compactHeight ? 16 : 20, lineHeight: compactHeight ? 18 : 24, fontWeight: '700', letterSpacing: -0.4 }}>AI Coach</Text>
          <FeedbackPressable
            accessibilityLabel={mode === 'fast' ? 'Fast mode. Tap to switch to Smart mode' : 'Smart mode. Tap to switch to Fast mode'}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 12 }}
            onPress={() => { setMode(current => current === 'fast' ? 'smart' : 'fast'); void hapticTabSelect(); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 1 }}
          >
            {mode === 'fast' ? <Zap size={12} color={headerTextColor} /> : <Sparkles size={12} color={headerTextColor} />}
            <Text numberOfLines={compactHeight ? 1 : undefined} maxFontSizeMultiplier={compactHeight ? 1.2 : undefined} style={{ color: headerTextColor, fontSize: compactHeight ? 11 : 12, lineHeight: compactHeight ? 13 : 15, fontWeight: '800' }}>
              {mode === 'fast' ? 'Fast' : 'Smart'}
            </Text>
            <ChevronDown size={12} color={activeAiTheme ? (activeAiTheme.isLight ? 'rgba(30,27,75,0.65)' : 'rgba(255,255,255,0.72)') : C.muted} />
          </FeedbackPressable>
        </View>
        <FeedbackPressable accessibilityLabel="Open coach history" onPress={() => setDrawer(true)} style={{ width: 40, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: activeAiTheme ? (headerPillDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)') : 'transparent', borderColor: headerPillDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)', borderWidth: activeAiTheme ? StyleSheet.hairlineWidth : 0 }}>
          <Menu size={20} color={headerTextColor} />
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="New coach chat" onPress={() => void newChat()} style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 20, overflow: 'hidden' }}>
          <View style={{ backgroundColor: C.text, flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={21} color={C.bg} />
          </View>
        </FeedbackPressable>
      </View>

      {!compactHeight && mode === 'smart' && smartAvailable === false && (
        <Text style={{ color: C.muted, fontSize: 11, paddingHorizontal: 16, paddingBottom: 4 }}>Smart is not on yet, so Fast will be used</Text>
      )}

      <FlatList
        ref={scrollRef}
        data={signedIn ? displayedMessageItems : []}
        inverted={isInverted}
        keyExtractor={messageKeyExtractor}
        renderItem={renderMessage}
        style={{ flex: 1, backgroundColor: activeAiTheme ? 'transparent' : C.bg }}
        contentContainerStyle={{ paddingHorizontal: compactChat ? 12 : 16, paddingTop: 14, paddingBottom: 20, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScroll={handleCoachScroll}
        onLayout={() => { if (keyboardOpen) scrollToEnd(); }}
        onContentSizeChange={() => { if (keyboardOpen) scrollToEnd(); }}
        onScrollBeginDrag={() => {
          coachGestureRef.current = true;
          cancelCoachScroll();
          if (coachScrollResumeRef.current) clearTimeout(coachScrollResumeRef.current);
          setCoachScrolling(true);
        }}
        onScrollEndDrag={() => {
          // A fling continues as momentum after the finger lifts. Wait a
          // beat: onMomentumScrollBegin cancels this resume, so the
          // wallpaper stays paused for the whole fling, while a slow drag
          // with no momentum still resumes.
          if (coachScrollResumeRef.current) clearTimeout(coachScrollResumeRef.current);
          coachScrollResumeRef.current = setTimeout(() => setCoachScrolling(false), 120);
        }}
        onMomentumScrollBegin={() => {
          coachGestureRef.current = true;
          cancelCoachScroll();
          if (coachScrollResumeRef.current) clearTimeout(coachScrollResumeRef.current);
          setCoachScrolling(true);
        }}
        onMomentumScrollEnd={() => {
          if (coachScrollResumeRef.current) {
            clearTimeout(coachScrollResumeRef.current);
            coachScrollResumeRef.current = null;
          }
          setCoachScrolling(false);
        }}
        scrollEventThrottle={64}
        bounces
        initialNumToRender={Platform.OS === 'android' ? 6 : 12}
        maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 8}
        windowSize={Platform.OS === 'android' ? 3 : 5}
        updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}
        removeClippedSubviews={false}
        onEndReached={isInverted && hasMoreHistory && !historyLoadError ? handleLoadEarlierMessages : undefined}
        onEndReachedThreshold={0.2}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
      />
      </View>
      {signedIn && (
        <Animated.View style={{ flexShrink: 0, paddingHorizontal: compactChat ? 8 : 12, paddingTop: keyboardOpen ? 4 : 8, paddingBottom: compactHeight ? 8 : composerPadding, backgroundColor: C.bg, borderTopColor: C.line, borderTopWidth: StyleSheet.hairlineWidth }}>
          {!!voiceNote && !coachLayout.voiceNoteOverlay && <Text onLayout={event => rememberNormalHeight('note', event.nativeEvent.layout.height + 6)}
            numberOfLines={compactHeight ? 1 : undefined} style={{ color: C.muted, fontSize: 11, ...(compactHeight ? { lineHeight: 15, maxHeight: coachLayout.voiceNoteHeight - 4, includeFontPadding: false } : {}), textAlign: 'center', marginBottom: compactHeight ? 4 : 6 }}>{voiceNote}</Text>}
          {!!photo && !coachLayout.photoOverlay && (
            <View onLayout={event => rememberNormalHeight('photo', event.nativeEvent.layout.height + 8)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: compactHeight ? 4 : 8, ...(compactHeight ? { height: coachLayout.photoHeight - 4, overflow: 'hidden' } : {}) }}>
              <FastImage uri={photo.uri} style={{ width: compactHeight ? 36 : 54, height: compactHeight ? 36 : 54, borderRadius: 14 }} resizeMode="cover" />
              <Text numberOfLines={compactHeight ? 1 : undefined} style={{ color: C.text, fontSize: 13, ...(compactHeight ? { lineHeight: 17 } : {}), flex: 1 }}>{compactHeight ? 'Photo attached' : 'Photo attached. Write your question and send it 📷'}</Text>
              <FeedbackPressable accessibilityLabel="Remove photo" hitSlop={12} onPress={() => setPhoto(null)} style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}><X size={19} color={C.muted} /></FeedbackPressable>
            </View>
          )}
          <CoachComposer
            key={owner ?? 'guest'}
            ref={composerRef}
            themeMode={themeMode}
            busy={busy}
            recording={recording}
            hasPhoto={!!photo}
            tinyChat={tinyChat}
            keyboardOpen={keyboardOpen}
            inputMaxHeight={coachLayout.inputMaxHeight}
            compactTools={coachLayout.toolsOverlay}
            dismissKeyboardTool={dismissKeyboardTool}
            compactToolsDetail={compactHeight ? compactToolsDetail : ''}
            onRemovePhoto={handleCompactRemovePhoto}
            canUseTools={canUseCoachTools}
            onSend={handleComposerSend}
            onAttachPress={handleAttachPress}
            onPasteEmpty={handlePasteEmpty}
            onToggleDictation={handleToggleDictation}
            onVoicePress={handleVoicePress}
          />
        </Animated.View>
      )}
      </View>

      <AiCoachVoiceModal
        focused={screenFocused}
        key={owner ?? 'guest'}
        visible={voiceOpen}
        accountId={n.user?.id}
        context={voiceContext}
        conversationId={activeId}
        onConversation={result => { if (voiceOpeningForRender && voiceOpeningRef.current === voiceOpeningForRender) applyVoiceResult(result); }}
        onUserTranscript={handleVoiceTranscript}
        actionOverlay={voiceActionMessageId ? renderActionCard(voiceActionMessageId, actionCards[voiceActionMessageId]) : null}
        onClose={result => {
          if (!voiceOpeningForRender || voiceOpeningRef.current !== voiceOpeningForRender) return;
          applyVoiceResult(result);
          voiceOpeningRef.current = null;
          setVoiceOpen(false);
          setVoiceActionMessageId(null);
        }}
      />


      <Modal visible={screenFocused && memoryOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setMemoryOpen(false)}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }} behavior={chatKeyboardBehavior(Platform.OS)}>
          <FeedbackPressable feedback={false} accessibilityLabel="Close coach memory" onPress={() => setMemoryOpen(false)} style={{ flex: 1 }} />
          <View style={{ overflow: 'hidden', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: StyleSheet.hairlineWidth, borderColor: isDarkUi ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)', maxHeight: '92%', paddingHorizontal: 18, paddingTop: 20, gap: 13, paddingBottom: Math.max(24, insets.bottom + 16) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}><Brain size={22} color={C.text} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>Coach memory</Text>
                <Text style={{ color: C.muted, fontSize: 12, lineHeight: 17 }}>Shared across voice and text chats. You control every memory.</Text>
              </View>
              <FeedbackPressable accessibilityLabel="Close coach memory" onPress={() => setMemoryOpen(false)} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}><X size={19} color={C.muted} /></FeedbackPressable>
            </View>
            <TextInput accessibilityLabel="Memory text" value={memoryDraft} onChangeText={text => { memoryDraftRevisionRef.current += 1; setMemoryDraft(text); }} placeholder="Add a preference or routine" placeholderTextColor={C.muted} multiline
              style={{ color: C.text, backgroundColor: C.cardInner, borderColor: memoryDraft.trim().length > 1000 ? C.danger : C.line, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, fontSize: 15, minHeight: 54 }} />
            <Text style={{ color: memoryDraft.trim().length > 1000 ? C.danger : C.muted, fontSize: 11, textAlign: 'right' }}>
              {memoryDraft.trim().length} / 1000{memoryDraft.trim().length > 1000 ? ' Keep it under 1,000 characters. Nothing was cut.' : ''}
            </Text>
            <FeedbackPressable accessibilityLabel={editingMemory ? 'Save memory' : 'Add memory'} disabled={memoryBusy || !memoryDraft.trim() || memoryDraft.trim().length > 1000} onPress={() => void saveMemoryDraft()}
              style={{ backgroundColor: C.text, borderRadius: 999, paddingVertical: 14, alignItems: 'center', opacity: memoryBusy || !memoryDraft.trim() || memoryDraft.trim().length > 1000 ? 0.5 : 1 }}>
              <Text style={{ color: C.bg, fontWeight: '700' }}>{editingMemory ? 'Save memory' : 'Add memory'}</Text>
            </FeedbackPressable>
            {editingMemory ? <FeedbackPressable accessibilityLabel="Cancel memory edit" onPress={() => { memoryDraftRevisionRef.current += 1; setEditingMemory(null); setMemoryDraft(''); }} style={{ alignItems: 'center', paddingVertical: 6 }}><Text style={{ color: C.muted, fontWeight: '800' }}>Cancel edit</Text></FeedbackPressable> : null}
            <FlatList
              data={memories}
              keyExtractor={memoryKeyExtractor}
              initialNumToRender={8}
              maxToRenderPerBatch={6}
              windowSize={5}
              updateCellsBatchingPeriod={32}
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ gap: 9, paddingBottom: 12 }}
              ListEmptyComponent={memoriesEmptyElement}
              renderItem={renderMemoryItem}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={screenFocused && drawer} transparent statusBarTranslucent animationType="none" onRequestClose={() => setDrawer(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <Animated.View style={{ width: '86%', maxWidth: 340, overflow: 'hidden', paddingTop: insets.top + 18, paddingBottom: insets.bottom + 16, backgroundColor: C.card, borderRightColor: C.line, borderRightWidth: StyleSheet.hairlineWidth, paddingHorizontal: 18, gap: 14, transform: [{ translateX: drawerAnim.interpolate({ inputRange: [0, 1], outputRange: [-350, 0] }) }] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, padding: 2, borderWidth: 2, borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <OrbitCoachBot state="listening" volume={thinkingVolume} reducedMotion={reducedMotion} size={46} active={false} />
                <View style={{ position: 'absolute', right: -1, bottom: 1, width: 14, height: 14, borderRadius: 7, backgroundColor: C.text, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
                  <Sparkles size={8} color={C.bg} />
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: C.text, fontSize: 21, lineHeight: 25, fontWeight: '900' }}>AI Coach</Text>
                <Text style={{ color: '#22C55E', fontSize: 11, lineHeight: 15, fontWeight: '800' }}>History preserved</Text>
              </View>
              <FeedbackPressable accessibilityLabel="Close coach history" onPress={() => setDrawer(false)} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1 }}>
                <X size={19} color={C.muted} />
              </FeedbackPressable>
            </View>
            <FeedbackPressable accessibilityLabel="New coach chat" onPress={() => void newChat()} style={{ borderRadius: 999, overflow: 'hidden' }}>
              <View style={{ backgroundColor: C.text, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Plus size={18} color={C.bg} />
                <Text style={{ color: C.bg, fontSize: 14, fontWeight: '700' }}>New coach chat</Text>
              </View>
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel="Coach memory" onPress={() => { setDrawer(false); setMemoryOpen(true); void refreshMemories().catch(() => undefined); }} style={{ minHeight: 50, borderRadius: 999, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Brain size={18} color={C.text} />
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>Coach memory</Text>
              <Text style={{ color: C.muted, fontSize: 12, fontWeight: '800' }}>{memories.length}</Text>
            </FeedbackPressable>
            <View style={{ gap: 6 }}>
              <Text style={{ color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.4 }}>CHAT WALLPAPER</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
                <FeedbackPressable
                  accessibilityLabel="Wallpaper Default"
                  onPress={() => selectAiTheme(null)}
                  style={{ width: 78, height: 76, borderRadius: 14, borderWidth: 1.5, borderColor: !aiThemeId ? '#22C55E' : C.line, backgroundColor: C.bg, justifyContent: 'space-between', padding: 7 }}
                >
                  <View style={{ width: '100%', gap: 4, marginTop: 2 }}>
                    <View style={{ alignSelf: 'flex-start', width: '64%', height: 10, borderRadius: 5, backgroundColor: C.card, borderWidth: 1, borderColor: C.line }} />
                    <View style={{ alignSelf: 'flex-end', width: '70%', height: 10, borderRadius: 5, overflow: 'hidden' }}>
                      <View style={{ flex: 1, backgroundColor: C.text }} />
                    </View>
                  </View>
                  <Text style={{ color: C.text, fontSize: 10.5, fontWeight: '800', textAlign: 'center' }}>Default</Text>
                </FeedbackPressable>
                {drawer && screenFocused && ANIMATED_CHAT_THEMES.map(item => (
                  <FeedbackPressable
                    key={item.id}
                    accessibilityLabel={`AI Wallpaper ${item.label}`}
                    onPress={() => selectAiTheme(item.id)}
                    style={{ width: 84, height: 76, borderRadius: 14, overflow: 'hidden', borderWidth: 1.5, borderColor: aiThemeId === item.id ? '#22C55E' : C.line, justifyContent: 'space-between', padding: 7 }}
                  >
                    <LinearGradient colors={item.bgColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
                    <View style={{ width: '100%', gap: 4, marginTop: 2 }}>
                      <View style={{ alignSelf: 'flex-start', width: '64%', height: 10, borderRadius: 5, backgroundColor: item.rxBg, borderWidth: 1, borderColor: item.rxBorder }} />
                      <View style={{ alignSelf: 'flex-end', width: '70%', height: 10, borderRadius: 5, overflow: 'hidden' }}>
                        <LinearGradient colors={item.txGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
                      </View>
                    </View>
                    <Text numberOfLines={1} style={{ color: item.isLight ? '#1E1B4B' : '#FFFFFF', fontSize: 10.5, fontWeight: '800', textAlign: 'center' }}>{item.label}</Text>
                  </FeedbackPressable>
                ))}
              </ScrollView>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 }}>
              <Search size={16} color={C.muted} />
              <TextInput accessibilityLabel="Search coach history" value={drawerSearch} onChangeText={setDrawerSearch} placeholder="Search history"
                placeholderTextColor={C.muted} style={{ flex: 1, color: C.text, fontSize: 14 }} />
            </View>
            <FlatList
              data={visibleConversations}
              keyExtractor={conversationKeyExtractor}
              onScroll={drawerScroll}
              scrollEventThrottle={64}
              bounces
              initialNumToRender={10}
              maxToRenderPerBatch={6}
              windowSize={5}
        updateCellsBatchingPeriod={16}
              removeClippedSubviews={false}
              contentContainerStyle={{ gap: 8, paddingBottom: 30 }}
              ListEmptyComponent={conversationsEmptyElement}
              ListFooterComponent={conversationsFooterElement}
              renderItem={renderConversationItem}
            />
          </Animated.View>
          <FeedbackPressable feedback={false} accessibilityLabel="Close coach history" onPress={() => setDrawer(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} />
        </View>
      </Modal>

      <Modal visible={screenFocused && !!menuFor} transparent statusBarTranslucent animationType="slide" onRequestClose={closeCoachMenu}>
        <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.52)' }} behavior={chatKeyboardBehavior(Platform.OS)}>
          <FeedbackPressable feedback={false} accessibilityLabel="Close chat options" onPress={closeCoachMenu} style={{ flex: 1 }} />
          <View style={{ overflow: 'hidden', backgroundColor: Platform.OS === 'android' ? (isDarkUi ? 'rgba(20,20,28,0.97)' : 'rgba(255,255,255,0.97)') : isDarkUi ? 'rgba(20,20,28,0.86)' : 'rgba(255,255,255,0.92)', borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: StyleSheet.hairlineWidth, borderColor: isDarkUi ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)', maxHeight: '92%', paddingHorizontal: 18, paddingTop: 20, gap: 13, paddingBottom: Math.max(24, insets.bottom + 16) }}>
            <GuardedBlurView androidParentSurface intensity={65} tint={isDarkUi ? 'dark' : 'light'} fallbackColor={C.card} />
            <Text style={{ color: C.text, fontSize: 19, fontWeight: '900' }}>Rename chat</Text>
            <TextInput accessibilityLabel="Chat title" value={renameText} onChangeText={changeCoachRenameDraft} maxLength={80}
              placeholder="Chat name" placeholderTextColor={C.muted}
              style={{ color: C.text, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, fontSize: 15 }} />
            <FeedbackPressable accessibilityLabel="Save chat name" accessibilityState={{ disabled: renameBusy, busy: renameBusy }} disabled={renameBusy} onPress={() => void saveCoachChatName()} style={{ backgroundColor: C.coral, borderRadius: 999, paddingVertical: 14, alignItems: 'center', opacity: renameBusy ? 0.6 : 1 }}>
              <Text style={{ color: C.onAccent, fontWeight: '800' }}>Save name</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel="Delete chat" onPress={() => {
              if (!menuFor) return;
              const session = coachMenuSessionRef.current;
              if (!session || session.id !== menuFor.id || session.owner !== ownerRef.current || session.epoch !== memoryOwnerEpochRef.current) return;
              const target = menuFor;
              Alert.alert('Delete this chat?', 'This chat and its messages will be removed.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
                  const sameOwner = () => ownerRef.current === session.owner && memoryOwnerEpochRef.current === session.epoch;
                  if (coachMenuSessionRef.current !== session || !sameOwner()) return;
                  try {
                    await oracleDeleteChatConversation(target.id);
                    if (!sameOwner()) return;
                    localMessagesRef.current.delete(target.id);
                    conversationDraftsRef.current.delete(target.id);
                    void hapticDelete();
                    conversationListEpochRef.current += 1;
                    setConversations(current => current.filter(item => item.id !== target.id));
                    if (activeIdRef.current === target.id) {
                      invalidateCoachComposer();
                      cancelCoachScroll();
                      coachAtBottomRef.current = true;
                      setLoading(false);
                      loadingMoreTokenRef.current += 1;
                      loadingMoreRef.current = false;
                      setLoadingMore(false);
                      setPhoto(null);
                      switchCoachDraft(null, true);
                      activeIdRef.current = null;
                      setActiveId(null);
                      setMessages([]);
                      setActionCards({});
                      setVoiceActionMessageId(null);
                      setHasMoreHistory(false);
                      setHistoryLoadError('');
                      setFailedSend(null);
                    }
                    if (coachMenuSessionRef.current === session) closeCoachMenu();
                  } catch (e) {
                    if (!sameOwner() || coachMenuSessionRef.current !== session) return;
                    setError(e instanceof Error ? e.message : 'The chat could not be deleted.');
                  }
                })() },
              ]);
            }} style={{ backgroundColor: C.cardInner, borderRadius: 999, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.danger, fontWeight: '800' }}>Delete chat</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel="Close chat options" onPress={closeCoachMenu} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 999, borderWidth: 1.5, borderColor: '#C98A4B', backgroundColor: C.cardInner }}>
              <Text style={{ color: C.text, fontWeight: '900' }}>Close</Text>
            </FeedbackPressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}
