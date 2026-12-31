import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Alert, Animated, AppState, Easing, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable,
  Share, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { requireOptionalNativeModule } from 'expo-modules-core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '../shared/sha256';
import Camera from 'lucide-react-native/icons/camera';
import ImageIcon from 'lucide-react-native/icons/image';
import Mic from 'lucide-react-native/icons/mic';
import MicOff from 'lucide-react-native/icons/mic-off';
import Plus from 'lucide-react-native/icons/plus';
import Send from 'lucide-react-native/icons/send';
import Settings2 from 'lucide-react-native/icons/settings-2';
import Share2 from 'lucide-react-native/icons/share-2';
import X from 'lucide-react-native/icons/x';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  appendCaption, appendCoachTranscriptEntry, base64ToBytes, bytesToBase64, coachVoiceNativeLoadMessage, isEchoCaption,
  nextAssistantPlaybackWindow, normalizeCaptionSpacing,
  collectCoachEchoChunks, pcm16Level, shouldLocalBargeIn, subtractEchoReference,
  loadCoachVoiceExpoAudio, loadCoachVoiceNativeAudio,
  COACH_VOICE_START_FAILED_MESSAGE, cleanCoachVoiceConversation, cleanCoachVoiceMessages, isCoachVoiceState,
  type CoachVoiceAudioMode, type CoachVoiceState,
} from '../shared/coachVoice';
import { CALORIE_API_URL, oracleSessionToken as readStoredSessionToken, type ChatConversation, type ChatMessage } from '../src/lib/oracleAuth';
import { hapticStrongSelection } from '../src/utils/haptics';
import { preparePhotoBase64 } from '../src/services/preparePhoto';
import { C } from './ui';
import OrbitCoachBot from './OrbitCoachBot';
import { FeedbackPressable } from './Motion';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';
import { beginLiveVoiceCapture, type LiveVoiceCapture } from '../shared/liveVoiceCapture';
import { registerCoachVoiceListener } from '../shared/coachVoiceListeners';
import { waitForRoomRecordingForeground } from '../shared/roomRecording';
import { runUntilInterrupted } from '../src/lib/requestDeadline';

type NativeAudio = {
  initialize: () => Promise<unknown>;
  tearDown: () => unknown;
  toggleRecording: (on: boolean) => boolean;
  playPCMData: (data: Uint8Array) => unknown;
  bargeIn: () => unknown;
  addExpoTwoWayAudioEventListener: (name: string, handler: (event: { data: unknown }) => void) => { remove?: () => void } | undefined;
};

type ExpoAudio = {
  AudioModule: {
    requestRecordingPermissionsAsync: () => Promise<{ granted: boolean; canAskAgain?: boolean }>;
  };
  setAudioModeAsync: (mode: Partial<CoachVoiceAudioMode>) => Promise<void>;
};

export interface CoachVoiceResult {
  accountId?: string;
  conversationId: string | null;
  conversation: ChatConversation | null;
  messages: ChatMessage[];
}

type VoicePhotoOwner = { accountId?: string; conversationId: string | null; opening: number };
type PendingVoicePhoto = VoicePhotoOwner & { data: string; socketGeneration: number };

interface Props {
  visible: boolean;
  focused?: boolean;
  accountId?: string;
  context: string;
  conversationId: string | null;
  onClose: (result: CoachVoiceResult) => void;
  onConversation: (result: CoachVoiceResult) => void;
  onUserTranscript?: (text: string) => boolean | void;
  actionOverlay?: React.ReactNode;
}

const VOICES = [
  { label: 'Warm', value: 'Aoede' },
  { label: 'Bright', value: 'Kore' },
  { label: 'Calm', value: 'Charon' },
] as const;
const voiceSettingsKey = (accountId?: string) => `oakawol.coachVoice.v1.${sha256(accountId || 'guest').slice(0, 24)}`;
// Keep at most one in-flight store write and one desired value per account.
// Immediate reopen uses the latest choice, even before the first write settles.
const pendingVoiceSettings = new Map<string, { latest: string }>();
function persistVoiceSettings(key: string, value: string) {
  const pending = pendingVoiceSettings.get(key);
  if (pending) { pending.latest = value; return; }
  const lane = { latest: value };
  pendingVoiceSettings.set(key, lane);
  void (async () => {
    for (;;) {
      const snapshot = lane.latest;
      try { await AsyncStorage.setItem(key, snapshot); } catch { /* optional */ }
      if (lane.latest === snapshot) break;
    }
    pendingVoiceSettings.delete(key);
  })();
}
const LANGUAGES = [
  { label: 'Auto', value: 'auto' },
  { label: 'Hindi', value: 'hindi' },
  { label: 'English', value: 'english' },
] as const;

function loadNativeAudio() {
  return loadCoachVoiceNativeAudio(requireOptionalNativeModule, () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@equationalapplications/expo-two-way-audio') as NativeAudio;
  }, audio => Boolean(
    audio
    && typeof audio.initialize === 'function'
    && typeof audio.tearDown === 'function'
    && typeof audio.toggleRecording === 'function'
    && typeof audio.playPCMData === 'function'
    && typeof audio.bargeIn === 'function'
    && typeof audio.addExpoTwoWayAudioEventListener === 'function',
  ));
}

function loadExpoAudio() {
  return loadCoachVoiceExpoAudio(requireOptionalNativeModule, () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-audio') as ExpoAudio;
  }, audio => Boolean(
    audio
    && typeof audio.AudioModule?.requestRecordingPermissionsAsync === 'function'
    && typeof audio.setAudioModeAsync === 'function',
  ));
}


export default function AiCoachVoiceModal({ visible, focused = true, accountId, context, conversationId, onClose, onConversation, onUserTranscript, actionOverlay }: Props) {
  const insets = useSafeAreaInsets();
  const windowSize = useWindowDimensions();
  const botSize = Math.min(310, windowSize.width - 36, Math.max(220, windowSize.height * 0.38));
  const dark = C.bg === '#000000';
  const [state, setState] = useState<CoachVoiceState>('connecting');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [plusOpen, setPlusOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskTextState] = useState('');
  const askTextRef = useRef('');
  const setAskText = useCallback((text: string) => {
    askTextRef.current = text;
    setAskTextState(text);
  }, []);
  const [voiceName, setVoiceName] = useState<string>('Aoede');
  const [language, setLanguage] = useState<string>('auto');
  const [endingSoon, setEndingSoon] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<PendingVoicePhoto | null>(null);
  const pendingPhotoRef = useRef<PendingVoicePhoto | null>(null);
  const photoOpeningRef = useRef(0);
  const photoPickerIntentRef = useRef<VoicePhotoOwner | null>(null);
  const clearPendingPhoto = useCallback(() => {
    pendingPhotoRef.current = null;
    setPendingPhoto(null);
  }, []);

  const socketRef = useRef<WebSocket | null>(null);
  const nativeRef = useRef<NativeAudio | null>(null);
  const liveCaptureRef = useRef<LiveVoiceCapture | null>(null);
  const liveCleanupRef = useRef<Promise<void>>(Promise.resolve());
  const startGenerationRef = useRef(0);
  const subscriptionsRef = useRef<Array<{ remove?: () => void }>>([]);
  const readyRef = useRef(false);
  const mutedRef = useRef(false);
  const manualCloseRef = useRef(false);
  const reconnectsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fatalRef = useRef(false);
  const scheduleReconnectRef = useRef<(() => boolean) | null>(null);
  const lastVolumeAtRef = useRef(0);
  const socketGenerationRef = useRef(0);
  const captionRef = useRef('');
  const captionRoleRef = useRef<'user' | 'assistant'>('assistant');
  const assistantCaptionRef = useRef('');
  const userCaptionRef = useRef('');
  const assistantTurnClosedRef = useRef(true);
  const userTurnClosedRef = useRef(true);
  const assistantCompleteRef = useRef(false);
  const stateRef = useRef<CoachVoiceState>('connecting');
  const speakingUntilRef = useRef(0);
  const lastAssistantCaptionRef = useRef('');
  const lastAssistantAtRef = useRef(0);
  const echoReferenceRef = useRef<Array<{ startMs: number; endMs: number; bytes: Uint8Array }>>([]);
  const playbackEndRef = useRef(0);
  const echoTailUntilRef = useRef(0);
  const suppressAssistantAudioUntilRef = useRef(0);
  const suppressAssistantTurnRef = useRef(false);
  const suppressAssistantUntilRef = useRef(0);
  const pendingUserCaptionRef = useRef('');
  const pendingUserFinalRef = useRef(false);
  const pendingUserTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeFinishedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeConversationRef = useRef<string | null>(conversationId);
  const resultRef = useRef<CoachVoiceResult>({ conversationId, conversation: null, messages: [] });
  const transcriptRef = useRef<string[]>([]);
  const micBufferRef = useRef<Uint8Array[]>([]);
  const micBytesRef = useRef(0);
  const volume = useStableAnimatedValue(0);
  const contextRef = useRef(context);
  contextRef.current = context;
  // These are the applied session choices. Sheet edits stay drafts until Apply.
  const voiceRef = useRef(voiceName);
  const languageRef = useRef(language);
  const transcriptCallbackRef = useRef(onUserTranscript);
  transcriptCallbackRef.current = onUserTranscript;
  const lastActionTranscriptRef = useRef('');
  const lastActionAtRef = useRef(0);
  const typedActionKeyRef = useRef('');
  const startRunRef = useRef<{ promise: Promise<void>; generation: number } | null>(null);
  const lifecycleBusyRef = useRef<number | null>(null);
  const sharingOpeningRef = useRef<number | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const interruptedRef = useRef(false);
  const canRunVoice = useCallback(() => visibleRef.current && focusedRef.current
    && !interruptedRef.current && !manualCloseRef.current && AppState.currentState !== 'background', []);

  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenReadRef = useRef<AbortController | null>(null);
  const oracleSessionToken = useCallback(async () => {
    tokenReadRef.current?.abort();
    const controller = new AbortController();
    tokenReadRef.current = controller;
    try {
      // Recording has already started here. Do not keep the capture or a
      // later opening waiting forever on a stalled native session lookup.
      return await runUntilInterrupted(() => readStoredSessionToken(), 12000, controller.signal);
    } finally {
      if (tokenReadRef.current === controller) tokenReadRef.current = null;
    }
  }, []);


  useEffect(() => {
    if (!visible || !focused) return;
    let current = true;
    let changed = false;
    // A native setting change can arrive before the initial snapshot resolves.
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      if (current) setReducedMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current && !changed) setReducedMotion(value);
    }).catch(() => undefined);
    return () => { current = false; subscription.remove(); };
  }, [visible, focused]);

  useEffect(() => { stateRef.current = state; }, [state]);

  const plusHandoffRef = useRef<(() => void) | null>(null);
  const finishPlusHandoff = useCallback(() => {
    const action = plusHandoffRef.current;
    plusHandoffRef.current = null;
    action?.();
  }, []);
  const handoffPlusAction = useCallback((action: () => void) => {
    if (plusHandoffRef.current) return;
    const openingAtTap = photoOpeningRef.current;
    const ownerAtTap = accountRef.current;
    const pending = () => {
      if (!visibleRef.current || !focusedRef.current || photoOpeningRef.current !== openingAtTap || accountRef.current !== ownerAtTap) return;
      action();
    };
    plusHandoffRef.current = pending;
    setPlusOpen(false);
    // iOS must finish native modal dismissal before presenting camera/photo picker.
    if (Platform.OS !== 'ios') {
      requestAnimationFrame(() => {
        if (plusHandoffRef.current === pending) finishPlusHandoff();
      });
    }
  }, [finishPlusHandoff]);

  useEffect(() => {
    setAskText('');
    setAskOpen(false);
    plusHandoffRef.current = null;
    setPlusOpen(false);
    setSettingsOpen(false);
    setVoiceName('Aoede');
    voiceRef.current = 'Aoede';
    setLanguage('auto');
    languageRef.current = 'auto';
    setError('');
    setMuted(false);
    mutedRef.current = false;
    setEndingSoon(false);
    transcriptRef.current = [];
    captionRef.current = '';
    assistantCaptionRef.current = '';
    userCaptionRef.current = '';
    typedActionKeyRef.current = '';
    suppressAssistantTurnRef.current = false;
    suppressAssistantUntilRef.current = 0;
  }, [accountId, setAskText]);

  useEffect(() => {
    if (visible) return;
    clearPendingPhoto();
    setAskText('');
    setAskOpen(false);
    plusHandoffRef.current = null;
    setPlusOpen(false);
    setSettingsOpen(false);
  }, [visible, clearPendingPhoto, setAskText]);

  const sendSocket = useCallback((payload: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const flushMic = useCallback(() => {
    if (!readyRef.current || mutedRef.current || !micBytesRef.current) return;
    const liveSocket = socketRef.current as (WebSocket & { bufferedAmount?: number }) | null;
    if ((liveSocket?.bufferedAmount ?? 0) > 262144) {
      // Stale mic audio only adds delay. Drop it and stay live.
      micBufferRef.current = [];
      micBytesRef.current = 0;
      return;
    }
    const chunks = micBufferRef.current;
    let joined: Uint8Array;
    if (chunks.length === 1) {
      joined = chunks[0]!;
    } else {
      joined = new Uint8Array(micBytesRef.current);
      let offset = 0;
      for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
    }
    micBufferRef.current = [];
    micBytesRef.current = 0;
    if (!sendSocket({ type: 'audio', data: bytesToBase64(joined) })) {
      // Socket dropped mid-call. Reconnect instead of ending the call.
      readyRef.current = false;
      if (!manualCloseRef.current && !scheduleReconnectRef.current?.()) {
        setState('error');
        setError('Voice chat lost connection. Tap Retry to talk again.');
      }
    }
  }, [sendSocket]);

  const markHandledAction = useCallback(() => {
    suppressAssistantTurnRef.current = true;
    suppressAssistantUntilRef.current = Date.now() + 20000;
    suppressAssistantAudioUntilRef.current = Date.now() + 20000;
    assistantCaptionRef.current = '';
    if (!assistantTurnClosedRef.current) {
      const entries = transcriptRef.current;
      if (entries[entries.length - 1]?.startsWith('Coach: ')) entries.pop();
    }
    try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
    playbackEndRef.current = 0;
    speakingUntilRef.current = 0;
    echoTailUntilRef.current = 0;
  }, []);

  const rememberTranscript = useCallback((role: 'user' | 'assistant', text: string, typed = false) => {
    const clean = normalizeCaptionSpacing(text);
    if (!clean) return;
    // Mic captions were screened inside the playback window at ingress (or
    // on release from hold). Typed captions and later, genuine repetitions
    // must not disappear from the fallback transcript here.
    if (role === 'user' && (typed || clean === typedActionKeyRef.current)) {
      // The server marks its typed acknowledgements even if a newer
      // draft or command has changed the current key. A typed echo
      // is history only; the explicit send already handled the action.
    } else if (role === 'user'
      && (clean !== lastActionTranscriptRef.current || Date.now() - lastActionAtRef.current > 4000)) {
      typedActionKeyRef.current = '';
      lastActionTranscriptRef.current = clean;
      lastActionAtRef.current = Date.now();
      if (transcriptCallbackRef.current?.(clean)) markHandledAction();
    }
    const label = role === 'user' ? 'You' : 'Coach';
    transcriptRef.current = appendCoachTranscriptEntry(transcriptRef.current, label, clean);
  }, [markHandledAction]);

  const releasePendingUserCaption = useCallback(() => {
    if (pendingUserTimerRef.current) clearTimeout(pendingUserTimerRef.current);
    pendingUserTimerRef.current = null;
    const candidate = pendingUserCaptionRef.current;
    const final = pendingUserFinalRef.current;
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    if (manualCloseRef.current || !candidate || isEchoCaption(candidate, lastAssistantCaptionRef.current)) return;
    userCaptionRef.current = candidate;
    userTurnClosedRef.current = final;
    captionRef.current = candidate;
    if (final) rememberTranscript('user', candidate);
  }, [rememberTranscript]);

  const stopMicNow = useCallback(() => {
    mutedRef.current = true;
    micBufferRef.current = [];
    micBytesRef.current = 0;
    try { nativeRef.current?.toggleRecording(false); } catch { /* gone */ }
    try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
  }, []);

  const stopNative = useCallback(() => {
    tokenReadRef.current?.abort();
    tokenReadRef.current = null;
    if (pendingUserTimerRef.current) clearTimeout(pendingUserTimerRef.current);
    pendingUserTimerRef.current = null;
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    if (connectTimerRef.current) clearTimeout(connectTimerRef.current);
    connectTimerRef.current = null;
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    for (const sub of subscriptionsRef.current) { try { sub.remove?.(); } catch { /* gone */ } }
    subscriptionsRef.current = [];
    const capture = liveCaptureRef.current;
    liveCaptureRef.current = null;
    nativeRef.current = null;
    readyRef.current = false;
    micBufferRef.current = [];
    micBytesRef.current = 0;
    echoReferenceRef.current = [];
    playbackEndRef.current = 0;
    speakingUntilRef.current = 0;
    echoTailUntilRef.current = 0;
    if (capture) liveCleanupRef.current = capture.close();
  }, []);

  const finishClose = useCallback(() => {
    if (closeFinishedRef.current) return;
    closeFinishedRef.current = true;
    startGenerationRef.current += 1;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    socketGenerationRef.current += 1;
    try { socketRef.current?.close(); } catch { /* gone */ }
    socketRef.current = null;
    stopNative();
    if (!resultRef.current.messages.length && transcriptRef.current.length) {
      const baseTime = Date.now() - transcriptRef.current.length * 1000;
      const fallbackMessages: ChatMessage[] = transcriptRef.current.map((line, index) => {
        const isUser = line.startsWith('You: ');
        const content = line.replace(/^(You|Coach): /, '').trim();
        return {
          id: `local-voice-${baseTime}-${index}`,
          clientMessageId: `voice-${baseTime}-${index}`,
          role: isUser ? ('user' as const) : ('assistant' as const),
          content,
          createdAt: baseTime + index * 1000,
        };
      }).filter(item => item.content.length > 0);
      if (fallbackMessages.length) {
        resultRef.current = { ...resultRef.current, messages: fallbackMessages };
      }
    }
    onClose(resultRef.current);
  }, [onClose, stopNative]);

  const connect = useCallback(async (reconnecting = false) => {
    if (!canRunVoice()) return;
    const generation = socketGenerationRef.current + 1;
    socketGenerationRef.current = generation;
    const ownerAtConnect = accountRef.current;
    // Revoke ownership before native close can deliver its queued callbacks.
    const retireSocket = () => {
      const previousSocket = socketRef.current;
      socketRef.current = null;
      readyRef.current = false;
      if (connectTimerRef.current) clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
      try { previousSocket?.close(); } catch { /* gone */ }
    };
    retireSocket();
    scheduleReconnectRef.current = null;
    let token: string | null;
    try { token = await oracleSessionToken(); }
    catch {
      if (generation === socketGenerationRef.current && accountRef.current === ownerAtConnect && canRunVoice()) {
        stopNative();
        setState('error');
        setError('Voice chat could not access your session. Tap Retry to talk again.');
      }
      return;
    }
    if (generation !== socketGenerationRef.current || accountRef.current !== ownerAtConnect || !canRunVoice()) return;
    if (!token) {
      stopNative();
      setState('error');
      setError('Sign in again to use voice chat.');
      return;
    }
    const scheduleReconnect = () => {
      if (generation !== socketGenerationRef.current || accountRef.current !== ownerAtConnect
        || manualCloseRef.current || fatalRef.current || !canRunVoice()) return false;
      retireSocket();
      if (reconnectTimerRef.current) return true;
      if (reconnectsRef.current >= 10) return false;
      reconnectsRef.current += 1;
      readyRef.current = false;
      micBufferRef.current = [];
      micBytesRef.current = 0;
      setState('reconnecting');
      const delay = Math.min(5000, 600 * 2 ** Math.min(3, reconnectsRef.current - 1));
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!manualCloseRef.current && !fatalRef.current && canRunVoice()) void connect(true);
      }, delay);
      return true;
    };
    scheduleReconnectRef.current = () => {
      const retrying = scheduleReconnect();
      if (!retrying && generation === socketGenerationRef.current && canRunVoice()) stopNative();
      return retrying;
    };
    setState(reconnecting ? 'reconnecting' : 'connecting');
    setError('');
    const url = `${CALORIE_API_URL.replace(/^http/, 'ws')}/chat/voice/socket`;
    let socket: WebSocket;
    try { socket = new WebSocket(url); }
    catch {
      // Native WebSocket construction can throw before handlers exist.
      // A reconnect timer calls connect without an awaiting startup.
      if (scheduleReconnect()) return;
      stopNative();
      setState('error');
      setError('Voice chat could not connect. Check your internet and tap Retry.');
      return;
    }
    socketRef.current = socket;
    connectTimerRef.current = setTimeout(() => {
      if (generation !== socketGenerationRef.current || socketRef.current !== socket || readyRef.current || manualCloseRef.current) return;
      if (scheduleReconnect()) return;
      stopNative();
      setState('error');
      setError('Voice chat could not connect. Check your internet and tap Retry.');
    }, 12000);
    // A native error is not guaranteed to deliver a later close event. Retire
    // this socket before closing it, so synchronous/late close callbacks and
    // stale errors cannot compete with the next connection or its microphone.
    const loseSocket = () => {
      if (generation !== socketGenerationRef.current || accountRef.current !== ownerAtConnect || socketRef.current !== socket) return;
      const wasReady = readyRef.current;
      retireSocket();
      if (manualCloseRef.current || fatalRef.current || !canRunVoice()) return;
      if (scheduleReconnect()) return;
      stopNative();
      setState('error');
      setError(wasReady
        ? 'Voice chat lost connection. Tap Retry to talk again.'
        : 'Voice chat could not connect. Check your internet and tap Retry.');
    };
    socket.onopen = () => {
      if (generation !== socketGenerationRef.current || socketRef.current !== socket || accountRef.current !== ownerAtConnect || !canRunVoice()) {
        try { socket.close(); } catch { /* gone */ }
        return;
      }
      try {
        socket.send(JSON.stringify({
          type: 'auth', token, context: contextRef.current,
          conversationId: activeConversationRef.current,
          voiceName: voiceRef.current, language: languageRef.current,
        }));
      } catch { loseSocket(); }
    };
    socket.onmessage = event => {
      if (generation !== socketGenerationRef.current || accountRef.current !== ownerAtConnect || socketRef.current !== socket) return;
      let decoded: unknown;
      try { decoded = JSON.parse(String(event.data)); } catch { return; }
      if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) return;
      const payload = decoded as Record<string, unknown>;
      const type = String(payload.type || '');
      if (type === 'connecting' && typeof payload.conversationId === 'string') {
        if (manualCloseRef.current) return;
        activeConversationRef.current = payload.conversationId;
        return;
      }
      // During the graceful end handshake only the final persisted result is useful.
      if (manualCloseRef.current && type !== 'ended' && type !== 'error') return;
      if (type === 'ready') {
        readyRef.current = true;
        reconnectsRef.current = 0;
        if (connectTimerRef.current) clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
        if (typeof payload.conversationId === 'string') activeConversationRef.current = payload.conversationId;
        const conversation = cleanCoachVoiceConversation(payload.conversation, activeConversationRef.current);
        if (conversation) {
          resultRef.current = {
            accountId: ownerAtConnect,
            conversationId: activeConversationRef.current,
            conversation,
            messages: resultRef.current.messages,
          };
          onConversation(resultRef.current);
        }
        setError('');
        setState('listening');
        void hapticStrongSelection();
        return;
      }
      if (type === 'state' && isCoachVoiceState(payload.state)) {
        setState(payload.state);
        return;
      }
      if (type === 'audio' && typeof payload.data === 'string') {
        if (suppressAssistantTurnRef.current && Date.now() >= suppressAssistantUntilRef.current) {
          suppressAssistantTurnRef.current = false;
          suppressAssistantAudioUntilRef.current = 0;
        }
        if (suppressAssistantTurnRef.current) return;
        if (Date.now() < suppressAssistantAudioUntilRef.current) return;
        let bytes: Uint8Array;
        try { bytes = base64ToBytes(payload.data); } catch { return; }
        if (!bytes.length || bytes.length % 2 !== 0) return;
        const playback = nextAssistantPlaybackWindow(
          Date.now(), playbackEndRef.current, Math.ceil(bytes.length / 32), 700,
        );
        playbackEndRef.current = playback.endMs;
        speakingUntilRef.current = playback.speakingUntilMs;
        echoTailUntilRef.current = playback.speakingUntilMs;
        echoReferenceRef.current = [
          ...echoReferenceRef.current.filter(chunk => chunk.endMs >= Date.now() - 4000),
          { startMs: playback.startMs, endMs: playback.endMs, bytes },
        ];
        try { nativeRef.current?.playPCMData(bytes); } catch { /* native gone */ }
        if (stateRef.current !== 'speaking') setState('speaking');
        return;
      }
      if (type === 'caption' && typeof payload.text === 'string') {
        const role = payload.role === 'user' ? 'user' : 'assistant';
        if (role === 'user') {
          const candidate = appendCaption(pendingUserCaptionRef.current || (userTurnClosedRef.current ? '' : userCaptionRef.current), payload.text, payload.typed === true);
          const echoReference = assistantCaptionRef.current || lastAssistantCaptionRef.current;
          const echoWindow = stateRef.current === 'speaking'
            || Date.now() < speakingUntilRef.current
            || Date.now() - lastAssistantAtRef.current < 3000;
          if (payload.typed !== true && echoWindow && isEchoCaption(candidate, echoReference)) {
            pendingUserCaptionRef.current = '';
            pendingUserFinalRef.current = false;
            return;
          }
          if (payload.typed !== true
            && (stateRef.current === 'speaking' || Date.now() < speakingUntilRef.current)
            && (assistantCaptionRef.current || lastAssistantCaptionRef.current)) {
            pendingUserCaptionRef.current = candidate;
            pendingUserFinalRef.current = payload.final === true;
            if (pendingUserTimerRef.current) clearTimeout(pendingUserTimerRef.current);
            pendingUserTimerRef.current = setTimeout(() => releasePendingUserCaption(), 1200);
            return;
          }
          pendingUserCaptionRef.current = '';
          pendingUserFinalRef.current = false;
          userCaptionRef.current = candidate;
          userTurnClosedRef.current = payload.final === true;
          captionRef.current = candidate;
          if (payload.final === true) rememberTranscript('user', candidate, payload.typed === true);
        } else {
          if (suppressAssistantTurnRef.current && Date.now() < suppressAssistantUntilRef.current) {
            assistantTurnClosedRef.current = payload.final === true;
            return;
          }
          suppressAssistantTurnRef.current = false;
          const freshTurn = assistantTurnClosedRef.current;
          const base = freshTurn ? '' : assistantCaptionRef.current;
          const next = appendCaption(base, payload.text, payload.typed === true);
          assistantTurnClosedRef.current = false;
          assistantCaptionRef.current = next;
          lastAssistantCaptionRef.current = next;
          lastAssistantAtRef.current = Date.now();
          if (pendingUserCaptionRef.current && isEchoCaption(pendingUserCaptionRef.current, next)) {
            if (pendingUserTimerRef.current) clearTimeout(pendingUserTimerRef.current);
            pendingUserTimerRef.current = null;
            pendingUserCaptionRef.current = '';
            pendingUserFinalRef.current = false;
          }
          if (userCaptionRef.current && isEchoCaption(userCaptionRef.current, next)) {
            userCaptionRef.current = '';
            userTurnClosedRef.current = true;
          }
          if (freshTurn) {
            assistantCompleteRef.current = false;
          }
          if (payload.final === true) rememberTranscript('assistant', next);
          captionRef.current = next;
        }
        captionRoleRef.current = role;
        return;
      }
      if (type === 'interrupted') {
        suppressAssistantTurnRef.current = false;
        suppressAssistantUntilRef.current = 0;
        assistantTurnClosedRef.current = true;
        assistantCompleteRef.current = true;
        playbackEndRef.current = 0;
        echoTailUntilRef.current = 0;
        speakingUntilRef.current = 0;
        suppressAssistantAudioUntilRef.current = 0;
        echoReferenceRef.current = [];
        rememberTranscript('assistant', assistantCaptionRef.current);
        releasePendingUserCaption();
        try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
        setState('listening');
        void hapticStrongSelection();
        return;
      }
      if (type === 'turn_complete') {
        if (suppressAssistantTurnRef.current) {
          suppressAssistantTurnRef.current = false;
          suppressAssistantUntilRef.current = 0;
          suppressAssistantAudioUntilRef.current = 0;
          assistantCaptionRef.current = '';
          assistantTurnClosedRef.current = true;
          assistantCompleteRef.current = true;
          playbackEndRef.current = 0;
          speakingUntilRef.current = 0;
          echoTailUntilRef.current = 0;
          micBufferRef.current = [];
          micBytesRef.current = 0;
          releasePendingUserCaption();
          setState('listening');
          return;
        }
        assistantTurnClosedRef.current = true;
        assistantCompleteRef.current = true;
        suppressAssistantAudioUntilRef.current = 0;
        const nowMs = Date.now();
        playbackEndRef.current = Math.min(playbackEndRef.current, nowMs + 450);
        speakingUntilRef.current = Math.max(nowMs + 350, playbackEndRef.current + 250);
        echoTailUntilRef.current = speakingUntilRef.current;
        micBufferRef.current = [];
        micBytesRef.current = 0;
        lastAssistantAtRef.current = nowMs;
        rememberTranscript('assistant', assistantCaptionRef.current);
        releasePendingUserCaption();
        setState('listening');
        return;
      }
      if (type === 'ending_soon') {
        setEndingSoon(true);
        return;
      }
      if (type === 'ended' || type === 'error') {
        readyRef.current = false;
        if (typeof payload.conversationId === 'string') activeConversationRef.current = payload.conversationId;
        const incoming = cleanCoachVoiceMessages(payload.messages,
          resultRef.current.messages.map(message => message.id), activeConversationRef.current);
        const conversation = cleanCoachVoiceConversation(payload.conversation, activeConversationRef.current);
        resultRef.current = {
          accountId: ownerAtConnect,
          conversationId: activeConversationRef.current,
          conversation: conversation ?? resultRef.current.conversation,
          messages: [...resultRef.current.messages, ...incoming],
        };
        onConversation(resultRef.current);
        if (manualCloseRef.current) {
          finishClose();
          return;
        }
        const code = String(payload.code || '');
        if (!manualCloseRef.current && code === 'reconnect' && scheduleReconnect()) return;
        fatalRef.current = true;
        retireSocket();
        if (!manualCloseRef.current) {
          stopNative();
          setState('error');
          setError(typeof payload.message === 'string' && payload.message
            ? payload.message
            : 'Voice chat ended. Tap Retry to talk again.');
        }
      }
    };
    socket.onerror = () => { if (!manualCloseRef.current) loseSocket(); };
    socket.onclose = loseSocket;
  }, [canRunVoice, finishClose, onConversation, oracleSessionToken, releasePendingUserCaption, rememberTranscript, stopNative]);

  const start = useCallback(async () => {
    if (!canRunVoice()) return;
    const generation = startGenerationRef.current + 1;
    startGenerationRef.current = generation;
    manualCloseRef.current = false;
    closeFinishedRef.current = false;
    reconnectsRef.current = 0;
    fatalRef.current = false;
    lastActionTranscriptRef.current = '';
    lastActionAtRef.current = 0;
    typedActionKeyRef.current = '';
    suppressAssistantTurnRef.current = false;
    suppressAssistantUntilRef.current = 0;
    suppressAssistantAudioUntilRef.current = 0;
    captionRef.current = '';
    captionRoleRef.current = 'assistant';
    assistantCaptionRef.current = '';
    userCaptionRef.current = '';
    assistantTurnClosedRef.current = true;
    userTurnClosedRef.current = true;
    assistantCompleteRef.current = false;
    speakingUntilRef.current = 0;
    lastAssistantCaptionRef.current = '';
    lastAssistantAtRef.current = 0;
    echoReferenceRef.current = [];
    playbackEndRef.current = 0;
    echoTailUntilRef.current = 0;
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    setError('');
    setEndingSoon(false);
    setMuted(false);
    mutedRef.current = false;
    setState('connecting');
    const ownerAtStart = accountRef.current;
    const current = () => generation === startGenerationRef.current && accountRef.current === ownerAtStart && canRunVoice();
    await liveCleanupRef.current.catch(() => undefined);
    if (!current()) return;
    const nativeLoad = loadNativeAudio();
    if (nativeLoad.status !== 'ready') {
      setState('error');
      setError(coachVoiceNativeLoadMessage(nativeLoad));
      return;
    }
    const expoAudioLoad = loadExpoAudio();
    if (expoAudioLoad.status !== 'ready') {
      setState('error');
      setError(coachVoiceNativeLoadMessage(expoAudioLoad));
      return;
    }
    const native = nativeLoad.audio;
    const expoAudio = expoAudioLoad.audio;
    const capture = beginLiveVoiceCapture({
      stillCurrent: current,
      requestPermission: async () => {
        const permission = await expoAudio.AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) return permission;
        if (await waitForRoomRecordingForeground(() => AppState.currentState === 'active', current)) return permission;
        if (current()) throw new Error('Return to the app and retry voice recording.');
        return { granted: false };
      },
      setAudioMode: mode => expoAudio.setAudioModeAsync(mode),
      initialize: () => native.initialize(),
      interrupt: () => { try { native.toggleRecording(false); } catch { /* gone */ } try { native.bargeIn(); } catch { /* gone */ } },
      tearDown: () => native.tearDown(),
      restorePlayback: () => expoAudio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }),
    });
    if (!capture) {
      if (current()) { setState('error'); setError('Another recording is active. Tap Retry to talk again.'); }
      return;
    }
    nativeRef.current = native;
    liveCaptureRef.current = capture;
    try {
      const initialized = await capture.ready;
      if (!current() || initialized === 'cancelled') {
        if (liveCaptureRef.current === capture) stopNative();
        else void capture.close();
        return;
      }
      if (initialized === 'permission-denied') {
        stopNative();
        setState('permission');
        setError('Allow microphone access so your coach can hear you.');
        return;
      }
      if (initialized !== 'ready') {
        stopNative();
        setState('error');
        setError(COACH_VOICE_START_FAILED_MESSAGE);
        return;
      }
      const ownsCapture = () => current() && liveCaptureRef.current === capture;
      const listen = (name: string, handler: (event: { data: unknown }) => void) => registerCoachVoiceListener<{ data: unknown }>(
        ownsCapture,
        callback => native.addExpoTwoWayAudioEventListener(name, callback),
        sub => subscriptionsRef.current.push(sub),
        handler,
      );
      listen('onMicrophoneData', event => {
        const data = event.data;
        const bytes = data instanceof Uint8Array ? data : Array.isArray(data) ? new Uint8Array(data as number[]) : null;
        if (!bytes?.length || mutedRef.current) return;
        const nowMs = Date.now();
        const actualPlayback = nowMs < playbackEndRef.current;
        const echoWindow = actualPlayback || nowMs < echoTailUntilRef.current || nowMs < speakingUntilRef.current;
        if (echoWindow && !actualPlayback) {
          micBufferRef.current = [];
          micBytesRef.current = 0;
          return;
        }
        // Mic always listens. Only AI speaker echo is subtracted. Any normal
        // words in one clear chunk interrupt. No wake word is needed.
        let outgoing = bytes;
        let bargeIn = false;
        // With no speaker playback there is nothing to subtract. Pass the original
        // bytes straight through instead of scanning every listening frame in JS.
        if (actualPlayback) {
          const originalLevel = pcm16Level(bytes);
          const windowMs = Platform.OS === 'android' ? 900 : 1800;
          const referenceChunks = collectCoachEchoChunks(echoReferenceRef.current, nowMs, windowMs);
          let reference = referenceChunks[0]?.bytes;
          if (referenceChunks.length > 1) {
            const referenceBytes = referenceChunks.reduce((sum, chunk) => sum + chunk.bytes.length, 0);
            reference = new Uint8Array(referenceBytes);
            let referenceOffset = 0;
            for (const chunk of referenceChunks) {
              reference.set(chunk.bytes, referenceOffset);
              referenceOffset += chunk.bytes.length;
            }
          }
          const cleaned = reference?.length
            ? subtractEchoReference(bytes, reference, Platform.OS === 'android')
            : { bytes, echoRemoved: false, correlation: 0, residualLevel: originalLevel, delaySamples: 0 };
          bargeIn = shouldLocalBargeIn(cleaned, originalLevel);
          if (!bargeIn) {
            micBufferRef.current = [];
            micBytesRef.current = 0;
            return;
          }
          outgoing = cleaned.bytes;
        }
        micBufferRef.current.push(outgoing);
        micBytesRef.current += outgoing.length;
        while (micBytesRef.current > 9600 && micBufferRef.current.length > 1) {
          micBytesRef.current -= micBufferRef.current.shift()?.length ?? 0;
        }
        if (bargeIn) {
          playbackEndRef.current = 0;
          echoTailUntilRef.current = 0;
          speakingUntilRef.current = 0;
          suppressAssistantAudioUntilRef.current = nowMs + 450;
          echoReferenceRef.current = [];
          assistantTurnClosedRef.current = true;
          assistantCompleteRef.current = true;
          try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
          setState('listening');
          void hapticStrongSelection();
          flushMic();
          return;
        }
        if (micBytesRef.current >= (Platform.OS === 'android' ? 4800 : 3200)) flushMic();
      });
      const pushVolume = (value: unknown) => {
        const nowMs = Date.now();
        if (nowMs - lastVolumeAtRef.current < 90) return;
        lastVolumeAtRef.current = nowMs;
        volume.setValue(Math.max(0, Math.min(1, Number(value) || 0)));
      };
      listen('onInputVolumeLevelData', event => {
        pushVolume(event.data);
      });
      listen('onOutputVolumeLevelData', event => {
        pushVolume(event.data);
      });
      listen('onAudioInterruption', event => {
        if (event.data === 'began' || event.data === 'blocked') {
          // The OS took the audio session. Stop cleanly instead of leaving
          // a live socket and mic that may silently resume later.
          startGenerationRef.current += 1;
          socketGenerationRef.current += 1;
          try { socketRef.current?.close(); } catch { /* gone */ }
          socketRef.current = null;
          stopNative();
          setState('error');
          setError('Voice chat was interrupted by another call or audio app. Tap Retry when you are free.');
        }
      });
      if (!ownsCapture()) return;
      const recordingStarted = native.toggleRecording(true);
      if (!ownsCapture()) return;
      if (recordingStarted !== true) {
        stopNative();
        setState('error');
        setError(COACH_VOICE_START_FAILED_MESSAGE);
        return;
      }
      await connect(false);
    } catch {
      if (generation !== startGenerationRef.current) return;
      stopNative();
      setState('error');
      setError(COACH_VOICE_START_FAILED_MESSAGE);
    }
  }, [canRunVoice, connect, flushMic, stopNative, volume]);

  // One startup at a time. Apply and Retry queue behind the startup
  // already running instead of racing its native initialize and
  // connect. A startup made stale by close or account switch is
  // waited out, then a fresh startup runs for the new opening.
  const runStart = useCallback((): Promise<void> => {
    if (!canRunVoice()) return Promise.resolve();
    const existing = startRunRef.current;
    if (existing) {
      if (existing.generation === startGenerationRef.current) return existing.promise;
      return existing.promise.catch(() => undefined).then(() => runStart());
    }
    const promise = start();
    const entry = { promise, generation: startGenerationRef.current };
    startRunRef.current = entry;
    void promise.catch(() => undefined).finally(() => {
      if (startRunRef.current === entry) startRunRef.current = null;
    });
    return promise;
  }, [canRunVoice, start]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const preferencesRead = new AbortController();
    photoOpeningRef.current += 1;
    photoPickerIntentRef.current = null;
    clearPendingPhoto();
    manualCloseRef.current = false;
    // Closing belongs to the visible opening, not to native startup. The
    // previous call may have closed while the new settings read is pending.
    closeFinishedRef.current = false;
    interruptedRef.current = !focusedRef.current || AppState.currentState === 'background';
    if (interruptedRef.current) {
      setState('error');
      setError('Voice chat was paused. Tap Retry to talk again.');
    }
    const openingGeneration = startGenerationRef.current;
    activeConversationRef.current = conversationId;
    resultRef.current = { accountId, conversationId, conversation: null, messages: [] };
    transcriptRef.current = [];
    void (async () => {
      try {
        // Preferences are optional. A stalled native store must not prevent a call opening.
        const key = voiceSettingsKey(accountId);
        const raw = pendingVoiceSettings.get(key)?.latest
          ?? await runUntilInterrupted(() => AsyncStorage.getItem(key), 2000, preferencesRead.signal);
        if (cancelled || openingGeneration !== startGenerationRef.current || !canRunVoice()) return;
        const saved = raw ? JSON.parse(raw) as { voiceName?: string; language?: string } : null;
        if (saved?.voiceName && VOICES.some(item => item.value === saved.voiceName)) {
          setVoiceName(saved.voiceName);
          voiceRef.current = saved.voiceName;
        }
        if (saved?.language && LANGUAGES.some(item => item.value === saved.language)) {
          setLanguage(saved.language);
          languageRef.current = saved.language;
        }
      } catch { /* defaults stay */ }
      // Closing (or switching account) while settings load must not start
      // the microphone and socket after the modal has gone.
      if (cancelled || openingGeneration !== startGenerationRef.current || !canRunVoice()) return;
      await runStart();
    })();
    return () => {
      cancelled = true;
      preferencesRead.abort();
      photoOpeningRef.current += 1;
      photoPickerIntentRef.current = null;
      pendingPhotoRef.current = null;
      manualCloseRef.current = true;
      startGenerationRef.current += 1;
      socketGenerationRef.current += 1;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
      try { socketRef.current?.send(JSON.stringify({ type: 'end' })); } catch { /* gone */ }
      try { socketRef.current?.close(); } catch { /* gone */ }
      socketRef.current = null;
      stopNative();
    };
    // Start once for each opening and account. Context updates ride the
    // next reconnect; conversationId is captured at opening on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, accountId]);

  const interruptVoice = useCallback(() => {
    if (!visibleRef.current || interruptedRef.current) return;
    if (manualCloseRef.current && closeTimerRef.current) { finishClose(); return; }
    interruptedRef.current = true;
    fatalRef.current = true;
    startGenerationRef.current += 1;
    socketGenerationRef.current += 1;
    try { socketRef.current?.send(JSON.stringify({ type: 'end' })); } catch { /* gone */ }
    try { socketRef.current?.close(); } catch { /* gone */ }
    socketRef.current = null;
    stopNative();
    // Keep the transcript and conversation result. Returning to the
    // app must never silently restart the microphone or reconnect.
    setState('error');
    setError('Voice chat was paused. Tap Retry to talk again.');
  }, [finishClose, stopNative]);

  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', value => {
      if (value === 'background') interruptVoice();
    });
    return () => sub.remove();
  }, [interruptVoice, visible]);
  useEffect(() => {
    if (visible && !focused) interruptVoice();
  }, [focused, visible, interruptVoice]);

  const close = useCallback(() => {
    if (manualCloseRef.current && closeTimerRef.current) return;
    manualCloseRef.current = true;
    photoPickerIntentRef.current = null;
    clearPendingPhoto();
    stopMicNow();
    setAskText('');
    setAskOpen(false);
    plusHandoffRef.current = null;
    setPlusOpen(false);
    setSettingsOpen(false);
    void hapticStrongSelection();
    const sent = sendSocket({ type: 'end' });
    closeTimerRef.current = setTimeout(finishClose, sent ? 900 : 0);
  }, [clearPendingPhoto, finishClose, sendSocket, setAskText, stopMicNow]);

  const toggleMute = () => {
    const next = !muted;
    let toggled = false;
    try { toggled = nativeRef.current?.toggleRecording(!next) === true; } catch { toggled = false; }
    if (!toggled && !next) {
      setState('error');
      setError('Microphone could not restart. Tap Retry to talk again.');
      return;
    }
    setMuted(next);
    mutedRef.current = next;
    void hapticStrongSelection();
    if (next) {
      micBufferRef.current = [];
      micBytesRef.current = 0;
      sendSocket({ type: 'audio_end' });
    }
  };

  const sendAsk = () => {
    const text = askTextRef.current.trim();
    if (!text || !canRunVoice()) return;
    // Socket first. A failed send keeps the words and runs no local
    // action, so tapping Send again can still do both exactly once.
    if (!readyRef.current || !sendSocket({ type: 'text', text })) {
      setError('Voice chat is not connected yet. Your words are still here, tap Send again in a moment.');
      if (stateRef.current !== 'connecting' && stateRef.current !== 'reconnecting') {
        setState('error');
      }
      return;
    }
    // Consume this exact draft synchronously after a successful socket
    // send. The keyboard and button may both submit before React renders.
    // A newly entered identical draft is a distinct, explicit action.
    setAskText('');
    const clean = normalizeCaptionSpacing(text);
    if (clean) {
      typedActionKeyRef.current = clean;
      lastActionTranscriptRef.current = clean;
      lastActionAtRef.current = Date.now();
      if (transcriptCallbackRef.current?.(clean)) markHandledAction();
    }
    setAskOpen(false);
    setState('thinking');
  };

  const isPhotoOpeningCurrent = (owner: VoicePhotoOwner) => visibleRef.current && !manualCloseRef.current
    && accountRef.current === owner.accountId && photoOpeningRef.current === owner.opening
    && activeConversationRef.current === owner.conversationId;

  const sendPendingPhoto = () => {
    const pending = pendingPhotoRef.current;
    if (!pending) return;
    if (!isPhotoOpeningCurrent(pending)) {
      clearPendingPhoto();
      if (visibleRef.current && !manualCloseRef.current && accountRef.current === pending.accountId
        && photoOpeningRef.current === pending.opening) {
        Alert.alert('Photo not sent', 'The voice conversation changed. Choose the photo again.');
      }
      return;
    }
    if (pending.conversationId === null && socketGenerationRef.current !== pending.socketGeneration) {
      Alert.alert('Photo not sent', 'The original conversation was not confirmed. Discard this preview and choose the photo again.');
      return;
    }
    if (!canRunVoice() || !readyRef.current) {
      Alert.alert('Photo ready', 'Retry voice chat first, then send the photo.');
      return;
    }
    // Explicit send is the only way to move a selected photo across
    // a reconnect within this same modal opening and conversation.
    if (sendSocket({ type: 'image', mimeType: 'image/jpeg', data: pending.data })) {
      clearPendingPhoto();
      setState('thinking');
    } else {
      Alert.alert('Photo could not be sent', 'The photo is still selected. Please try again.');
    }
  };

  const sendPhoto = async (fromCamera: boolean) => {
    setPlusOpen(false);
    if (photoPickerIntentRef.current) return;
    if (pendingPhotoRef.current) {
      Alert.alert('Photo already selected', 'Send or discard the selected photo first.');
      return;
    }
    if (!canRunVoice() || !readyRef.current) {
      Alert.alert('Voice chat is not connected', 'Connect or Retry voice chat before choosing a photo.');
      return;
    }
    const intent: VoicePhotoOwner = {
      accountId: accountRef.current, conversationId: activeConversationRef.current, opening: photoOpeningRef.current,
    };
    photoPickerIntentRef.current = intent;
    const startAtTap = startGenerationRef.current;
    const socketAtTap = socketGenerationRef.current;
    const connectionAtTap = socketRef.current;
    const currentPicker = () => photoPickerIntentRef.current === intent && isPhotoOpeningCurrent(intent);
    const sameSession = () => currentPicker() && canRunVoice() && readyRef.current
      && startGenerationRef.current === startAtTap && socketGenerationRef.current === socketAtTap
      && socketRef.current === connectionAtTap;
    try {
      // Android's Photo Picker grants access to the chosen image;
      // broad photo-library access is neither needed nor required.
      if (fromCamera || Platform.OS !== 'android') {
        const permission = fromCamera
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!sameSession()) return;
        if (!permission.granted) {
          Alert.alert('Photo permission needed', 'Allow camera or photo access to show food to your coach.');
          return;
        }
      }
      if (!sameSession()) return;
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65, exif: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, exif: true });
      if (!currentPicker()) return;
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri) return;
      if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) {
        Alert.alert('Photo too large', 'Please choose a photo under 4 MB.');
        return;
      }
      const data = await preparePhotoBase64(asset.uri, asset.width, asset.height, 1024, asset.exif);
      if (!currentPicker()) return;
      if (!data || Math.ceil(data.length * 3 / 4) > 4 * 1024 * 1024) {
        Alert.alert('Photo too large', 'Please choose a photo under 4 MB.');
        return;
      }
      if (sameSession() && sendSocket({ type: 'image', mimeType: 'image/jpeg', data })) {
        setState('thinking');
        return;
      }
      // Android camera/gallery may background the app. Audio safety
      // still stops its microphone and reconnect loop. Keep only this
      // selected photo in the same opening/conversation as a draft;
      // returning or Retry never sends it automatically.
      const pending = { ...intent, data, socketGeneration: socketAtTap };
      pendingPhotoRef.current = pending;
      setPendingPhoto(pending);
    } catch {
      if (currentPicker()) Alert.alert('Photo could not be sent', 'Please try again.');
    } finally {
      if (photoPickerIntentRef.current === intent) photoPickerIntentRef.current = null;
    }
  };

  const shareTranscript = async () => {
    const opening = photoOpeningRef.current;
    const currentOpening = () => visibleRef.current && focusedRef.current && !manualCloseRef.current
      && photoOpeningRef.current === opening;
    if (!currentOpening() || sharingOpeningRef.current === opening) return;
    sharingOpeningRef.current = opening;
    const liveCaption = captionRef.current;
    const text = transcriptRef.current.length
      ? transcriptRef.current.join('\n')
      : liveCaption ? `${captionRoleRef.current === 'user' ? 'You' : 'Coach'}: ${liveCaption}` : 'AI Coach voice chat';
    try {
      await Share.share({ message: text });
    } catch {
      if (currentOpening()) Alert.alert('Could not share transcript', 'Please try again.');
    } finally {
      if (sharingOpeningRef.current === opening) sharingOpeningRef.current = null;
    }
  };

  const retry = async () => {
    const openingAtTap = photoOpeningRef.current;
    if (lifecycleBusyRef.current === openingAtTap || manualCloseRef.current || !visibleRef.current || !focusedRef.current || AppState.currentState !== 'active') return;
    lifecycleBusyRef.current = openingAtTap;
    const ownerAtTap = accountRef.current;
    try {
      // Queue behind a startup still running instead of tearing its
      // native engine down mid initialize and starting a second one.
      await startRunRef.current?.promise.catch(() => undefined);
      if (manualCloseRef.current || !visibleRef.current || !focusedRef.current || AppState.currentState !== 'active'
        || photoOpeningRef.current !== openingAtTap || accountRef.current !== ownerAtTap) return;
      interruptedRef.current = false;
      startGenerationRef.current += 1;
      socketGenerationRef.current += 1;
      try { socketRef.current?.close(); } catch { /* gone */ }
      socketRef.current = null;
      stopNative();
      await runStart();
    } finally {
      if (lifecycleBusyRef.current === openingAtTap) lifecycleBusyRef.current = null;
    }
  };

  const applySettingsOnce = async () => {
    setSettingsOpen(false);
    const accountAtStart = accountRef.current;
    const openingAtStart = photoOpeningRef.current;
    const currentOpening = () => canRunVoice() && !manualCloseRef.current
      && accountRef.current === accountAtStart && photoOpeningRef.current === openingAtStart;
    persistVoiceSettings(voiceSettingsKey(accountAtStart), JSON.stringify({ voiceName, language }));
    // Queue only behind this opening's startup, not a reopened call.
    if (!currentOpening()) return;
    await startRunRef.current?.promise.catch(() => undefined);
    if (!currentOpening()) return;
    voiceRef.current = voiceName;
    languageRef.current = language;
    manualCloseRef.current = false;
    fatalRef.current = false;
    reconnectsRef.current = 0;
    if (reconnectTimerRef.current) { clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
    if (connectTimerRef.current) { clearTimeout(connectTimerRef.current); connectTimerRef.current = null; }
    void hapticStrongSelection();
    try { socketRef.current?.send(JSON.stringify({ type: 'end' })); } catch { /* gone */ }
    socketGenerationRef.current += 1;
    try { socketRef.current?.close(); } catch { /* gone */ }
    socketRef.current = null;
    readyRef.current = false;
    captionRef.current = '';
    assistantCaptionRef.current = '';
    userCaptionRef.current = '';
    assistantTurnClosedRef.current = true;
    userTurnClosedRef.current = true;
    assistantCompleteRef.current = false;
    speakingUntilRef.current = 0;
    lastAssistantCaptionRef.current = '';
    lastAssistantAtRef.current = 0;
    echoReferenceRef.current = [];
    playbackEndRef.current = 0;
    echoTailUntilRef.current = 0;
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    if (!nativeRef.current) {
      await runStart();
      return;
    }
    await connect(true);
  };

  const applySettings = async () => {
    const openingAtTap = photoOpeningRef.current;
    if (lifecycleBusyRef.current === openingAtTap || !canRunVoice()) return;
    lifecycleBusyRef.current = openingAtTap;
    try {
      await applySettingsOnce();
    } finally {
      if (lifecycleBusyRef.current === openingAtTap) lifecycleBusyRef.current = null;
    }
  };

  // Coach mounts this modal even when hidden. Allocate the native waveform
  // graph once, on its first visible visit rather than on every Coach mount.
  const waveformRef = useRef<Animated.AnimatedInterpolation<number>[] | null>(null);
  if (visible && focused && waveformRef.current === null) {
    waveformRef.current = [0.35, 0.72, 0.48, 0.95, 0.58, 0.82, 0.42, 0.9, 0.55, 0.76, 0.4].map(base => volume.interpolate({
      inputRange: [0, 1],
      outputRange: [base * 0.45, base * 1.45],
      extrapolate: 'clamp',
    }));
  }
  const surface = dark ? '#1C1C1E' : '#F2F2F7';
  const surfaceText = dark ? '#FFFFFF' : '#111111';
  const mutedText = dark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.55)';
  const endingNotice = endingSoon ? 'Voice chat will end soon' : '';

  return (
    <Modal visible={visible && focused} animationType="fade" presentationStyle="fullScreen" onRequestClose={close}>
      {visible && focused && <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: dark ? '#000000' : '#FFFFFF' }}
        behavior={chatKeyboardBehavior(Platform.OS)}
      >
        <View style={{ flex: 1, paddingTop: insets.top + 12, paddingBottom: Math.max(18, insets.bottom + 10), paddingHorizontal: 18 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ width: 44, height: 44 }} />
            <View style={{ position: 'absolute', left: 58, right: 58, alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text accessibilityRole="header" style={{ color: surfaceText, fontSize: 20, fontWeight: '900' }}>AI Coach voice</Text>
                <View style={{ backgroundColor: '#EC4899', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>Coach</Text>
                </View>
              </View>
              <Text style={{ color: mutedText, fontSize: 12, fontWeight: '700', marginTop: 2 }}>Knows your full day</Text>
            </View>
            <FeedbackPressable
              accessibilityLabel="Voice settings"
              onPress={() => {
                setVoiceName(voiceRef.current);
                setLanguage(languageRef.current);
                setSettingsOpen(true);
              }}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: surface, zIndex: 2 }}
            >
              <Settings2 size={21} color={surfaceText} />
            </FeedbackPressable>
          </View>

          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 220 }}>
            <FeedbackPressable
              accessibilityLabel="Interrupt coach"
              onPress={() => {
                try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
                if (state === 'speaking') {
                  sendSocket({ type: 'interrupt' });
                  suppressAssistantAudioUntilRef.current = Date.now() + 450;
                  assistantTurnClosedRef.current = true;
                  assistantCompleteRef.current = true;
                  playbackEndRef.current = 0;
                  echoTailUntilRef.current = 0;
                  speakingUntilRef.current = 0;
                  setState('listening');
                }
                void hapticStrongSelection();
              }}
            >
              <OrbitCoachBot state={state} volume={volume} reducedMotion={reducedMotion} size={botSize} active={visible && focused} />
            </FeedbackPressable>
          </View>

          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginBottom: 8 }}>
            {waveformRef.current?.map((scaleY, index) => (
              <Animated.View key={index} style={{ width: 6, height: 28, borderRadius: 3, backgroundColor: index % 2 ? '#EC4899' : '#FACC15', transform: [{ scaleY }] }} />
            ))}
          </View>
          {actionOverlay ? <View style={{ marginBottom: 12 }}>{actionOverlay}</View> : null}
          {endingNotice ? (
            <Text accessibilityLiveRegion="polite" style={{ color: surfaceText, fontSize: 16, lineHeight: 21, textAlign: 'center', fontWeight: '900', marginBottom: 12 }}>
              {endingNotice}
            </Text>
          ) : null}

          {Boolean(error) && (state === 'connecting' || state === 'reconnecting') && (
            <View accessibilityLiveRegion="polite" style={{ backgroundColor: surface, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 12 }}>
              <Text style={{ color: surfaceText, fontSize: 13.5, lineHeight: 19, textAlign: 'center' }}>{error}</Text>
            </View>
          )}

          {(state === 'error' || state === 'permission') && (
            <View style={{ backgroundColor: surface, borderRadius: 22, padding: 16, gap: 12, marginBottom: 14 }}>
              <Text style={{ color: surfaceText, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>{error}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {state === 'permission' && (
                  <FeedbackPressable
                    accessibilityLabel="Open phone settings"
                    onPress={() => void Linking.openSettings()}
                    style={{ flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#FFFFFF' : '#111111' }}
                  >
                    <Text style={{ color: dark ? '#111111' : '#FFFFFF', fontWeight: '900' }}>Open Settings</Text>
                  </FeedbackPressable>
                )}
                <FeedbackPressable
                  accessibilityLabel="Retry voice chat"
                  onPress={() => void retry()}
                  style={{ flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>Retry</Text>
                </FeedbackPressable>
              </View>
            </View>
          )}

          {pendingPhoto && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: surface, borderRadius: 18, padding: 10, marginBottom: 12 }}>
              <Image accessibilityLabel="Selected photo preview" source={{ uri: `data:image/jpeg;base64,${pendingPhoto.data}` }}
                style={{ width: 48, height: 48, borderRadius: 10 }} resizeMode="cover" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: surfaceText, fontWeight: '800' }}>Photo selected</Text>
                <Text style={{ color: mutedText, fontSize: 12 }} numberOfLines={2}>
                  {readyRef.current && canRunVoice() ? 'Ready to send' : 'Retry voice chat, then send.'}
                </Text>
              </View>
              <FeedbackPressable accessibilityLabel="Send selected photo" onPress={sendPendingPhoto}
                style={{ backgroundColor: '#2563EB', borderRadius: 16, paddingVertical: 9, paddingHorizontal: 11 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Send</Text>
              </FeedbackPressable>
              <FeedbackPressable accessibilityLabel="Discard selected photo" onPress={clearPendingPhoto} hitSlop={8}>
                <X size={22} color={mutedText} />
              </FeedbackPressable>
            </View>
          )}

          {askOpen ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <View style={{ flex: 1, minHeight: 56, borderRadius: 999, backgroundColor: surface, paddingHorizontal: 18, justifyContent: 'center' }}>
                <TextInput
                  accessibilityLabel="Ask AI Coach"
                  autoFocus
                  value={askText}
                  onChangeText={value => {
                    const next = value.slice(0, 1000);
                    // An edited draft may release the untyped-echo
                    // key. Tagged server acknowledgements are always
                    // ignored as actions, regardless of later edits.
                    if (normalizeCaptionSpacing(next.trim()) !== typedActionKeyRef.current) typedActionKeyRef.current = '';
                    setAskText(next);
                  }}
                  placeholder="Ask AI Coach"
                  placeholderTextColor={mutedText}
                  returnKeyType="send"
                  onSubmitEditing={sendAsk}
                  style={{ color: surfaceText, fontSize: 16, paddingVertical: 12 }}
                />
              </View>
              <FeedbackPressable
                accessibilityLabel="Send typed question"
                onPress={sendAsk}
                style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
              >
                <Send size={22} color="#FFFFFF" />
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="End voice chat"
                onPress={close}
                style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF4655' }}
              >
                <X size={27} color="#FFFFFF" />
              </FeedbackPressable>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, height: 58, borderRadius: 999, backgroundColor: surface, flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 18 }}>
                <FeedbackPressable
                  accessibilityLabel="More voice options"
                  onPress={() => { plusHandoffRef.current = null; setPlusOpen(true); void hapticStrongSelection(); }}
                  style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Plus size={22} color={mutedText} />
                </FeedbackPressable>
                <FeedbackPressable
                  accessibilityLabel="Ask AI Coach"
                  onPress={() => { setAskOpen(true); void hapticStrongSelection(); }}
                  style={{ flex: 1, height: 58, justifyContent: 'center' }}
                >
                  <Text style={{ color: mutedText, fontSize: 16 }}>Ask AI Coach</Text>
                </FeedbackPressable>
              </View>
              <FeedbackPressable
                accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
                onPress={toggleMute}
                style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: muted ? '#DC2626' : surface }}
              >
                {muted ? <MicOff size={24} color="#FFFFFF" /> : <Mic size={24} color={surfaceText} />}
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="End voice chat"
                onPress={close}
                style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF4655' }}
              >
                <X size={28} color="#FFFFFF" />
              </FeedbackPressable>
            </View>
          )}
        </View>

        <Modal visible={visible && focused && plusOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => { plusHandoffRef.current = null; setPlusOpen(false); }} onDismiss={Platform.OS === 'ios' ? finishPlusHandoff : undefined}>
          {plusOpen && <FeedbackPressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' }} onPress={() => { plusHandoffRef.current = null; setPlusOpen(false); }}>
            <View style={{ backgroundColor: dark ? '#111111' : '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: Math.max(24, insets.bottom + 14), gap: 10 }}>
              {[
                { label: 'Ask AI Coach', icon: Send, action: () => { setPlusOpen(false); setAskOpen(true); } },
                { label: 'Camera', icon: Camera, action: () => handoffPlusAction(() => void sendPhoto(true)) },
                { label: 'Photo', icon: ImageIcon, action: () => handoffPlusAction(() => void sendPhoto(false)) },
                { label: 'Share transcript', icon: Share2, action: () => handoffPlusAction(() => void shareTranscript()) },
              ].map(item => (
                <FeedbackPressable
                  key={item.label}
                  accessibilityLabel={item.label}
                  onPress={item.action}
                  style={{ minHeight: 58, borderRadius: 18, backgroundColor: surface, flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16 }}
                >
                  <item.icon size={22} color={surfaceText} />
                  <Text style={{ color: surfaceText, fontSize: 16, fontWeight: '800' }}>{item.label}</Text>
                </FeedbackPressable>
              ))}
            </View>
          </FeedbackPressable>}
        </Modal>

        <Modal visible={visible && focused && settingsOpen} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
          {settingsOpen && <FeedbackPressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' }} onPress={() => setSettingsOpen(false)}>
            <Pressable style={{ backgroundColor: dark ? '#111111' : '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: Math.max(24, insets.bottom + 14), gap: 16 }}>
              <Text style={{ color: surfaceText, fontSize: 20, fontWeight: '900' }}>Voice settings</Text>
              <View style={{ gap: 8 }}>
                <Text style={{ color: mutedText, fontWeight: '800' }}>Voice</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {VOICES.map(item => (
                    <FeedbackPressable
                      key={item.value}
                      accessibilityLabel={`${item.label} voice`}
                      onPress={() => setVoiceName(item.value)}
                      style={{ flex: 1, minHeight: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: voiceName === item.value ? '#2563EB' : surface }}
                    >
                      <Text style={{ color: voiceName === item.value ? '#FFFFFF' : surfaceText, fontWeight: '900' }}>{item.label}</Text>
                    </FeedbackPressable>
                  ))}
                </View>
              </View>
              <View style={{ gap: 8 }}>
                <Text style={{ color: mutedText, fontWeight: '800' }}>Language</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {LANGUAGES.map(item => (
                    <FeedbackPressable
                      key={item.value}
                      accessibilityLabel={`${item.label} language`}
                      onPress={() => setLanguage(item.value)}
                      style={{ flex: 1, minHeight: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: language === item.value ? '#2563EB' : surface }}
                    >
                      <Text style={{ color: language === item.value ? '#FFFFFF' : surfaceText, fontWeight: '900' }}>{item.label}</Text>
                    </FeedbackPressable>
                  ))}
                </View>
              </View>
              <FeedbackPressable
                accessibilityLabel="Apply voice settings"
                onPress={() => void applySettings()}
                style={{ minHeight: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '900' }}>Apply and reconnect</Text>
              </FeedbackPressable>
            </Pressable>
          </FeedbackPressable>}
        </Modal>
      </KeyboardAvoidingView>}
    </Modal>
  );
}
