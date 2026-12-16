import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Alert, Animated, Easing, KeyboardAvoidingView, Linking, Modal, Platform, Pressable,
  Share, Text, TextInput, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Camera, Captions, Check, Image as ImageIcon, Mic, MicOff, Plus, Send, Settings2, Share2, X } from 'lucide-react-native';
import PhaseOneAnimation from './PhaseOneAnimation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  appendCaption, base64ToBytes, bytesToBase64, captionWordVisual, coachVoiceHeading,
  coachVoiceNativeLoadMessage, coachVoiceStatus, coachVoiceSubtitle, isEchoCaption,
  isNormalVoiceLevel, mergeTranscriptText, nextCaptionWordIndex, normalizeCaptionSpacing,
  pcm16Level, splitCaptionWords, subtractEchoReference,
  initializeCoachVoiceAudio, loadCoachVoiceExpoAudio, loadCoachVoiceNativeAudio,
  COACH_VOICE_START_FAILED_MESSAGE,
  type CoachVoiceAudioMode, type CoachVoiceState,
} from '../shared/coachVoice';
import { CALORIE_API_URL, oracleSessionToken, type ChatConversation, type ChatMessage } from '../src/lib/oracleAuth';
import { hapticStrongSelection } from '../src/utils/haptics';
import { preparePhotoBase64 } from '../src/services/preparePhoto';
import { C } from './ui';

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
  conversationId: string | null;
  conversation: ChatConversation | null;
  messages: ChatMessage[];
}

interface Props {
  visible: boolean;
  context: string;
  conversationId: string | null;
  onClose: (result: CoachVoiceResult) => void;
  onConversation: (result: CoachVoiceResult) => void;
}

const VOICES = [
  { label: 'Warm', value: 'Aoede' },
  { label: 'Bright', value: 'Kore' },
  { label: 'Calm', value: 'Charon' },
] as const;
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


const CLOUD_LAYERS = [
  { left: 8, top: 58, width: 210, height: 92, color: 'rgba(37,99,235,0.62)', factorX: -0.72, factorY: 0.42, rotate: '-8deg' },
  { left: 58, top: 34, width: 224, height: 104, color: 'rgba(0,210,255,0.52)', factorX: 0.58, factorY: -0.5, rotate: '5deg' },
  { left: 104, top: 66, width: 196, height: 92, color: 'rgba(130,90,255,0.48)', factorX: -0.44, factorY: 0.66, rotate: '9deg' },
  { left: 28, top: 88, width: 238, height: 96, color: 'rgba(255,90,190,0.34)', factorX: 0.4, factorY: 0.3, rotate: '-4deg' },
  { left: 76, top: 52, width: 190, height: 96, color: 'rgba(90,190,255,0.58)', factorX: -0.28, factorY: -0.38, rotate: '3deg' },
  { left: 116, top: 42, width: 164, height: 86, color: 'rgba(190,235,255,0.56)', factorX: 0.24, factorY: 0.24, rotate: '-6deg' },
] as const;

function SoftCloudMorph({ cloud, breathe, volume, state }: {
  cloud: Animated.Value;
  breathe: Animated.Value;
  volume: Animated.Value;
  state: CoachVoiceState;
}) {
  const energy = state === 'speaking' ? 1 : state === 'listening' ? 0.58 : state === 'thinking' ? 0.34 : 0.46;
  const scaleX = Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.035] }),
    Animated.multiply(volume, 0.1 * energy),
  );
  const scaleY = Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1.025, 0.965] }),
    Animated.multiply(volume, 0.16 * energy),
  );
  const cloudX = cloud.interpolate({ inputRange: [0, 1], outputRange: [-30, 30] });
  const cloudY = cloud.interpolate({ inputRange: [0, 1], outputRange: [9, -12] });
  const turn = cloud.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '2deg'] });
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 320, height: 202, transform: [{ scaleX }, { scaleY }, { rotate: turn }] }}
    >
      <LinearGradient
        colors={['rgba(59,130,246,0)', 'rgba(59,130,246,0.24)', 'rgba(147,197,253,0.1)', 'rgba(59,130,246,0)']}
        locations={[0, 0.38, 0.68, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 22, height: 158, borderRadius: 999 }}
      />
      {CLOUD_LAYERS.map((layer, index) => (
        <Animated.View
          key={index}
          style={{
            position: 'absolute', left: layer.left, top: layer.top,
            width: layer.width, height: layer.height, borderRadius: 999, overflow: 'hidden',
            transform: [
              { translateX: Animated.multiply(cloudX, layer.factorX) },
              { translateY: Animated.multiply(cloudY, layer.factorY) },
              { rotate: layer.rotate },
            ],
          }}
        >
          <LinearGradient
            colors={['rgba(255,255,255,0)', layer.color, 'rgba(255,255,255,0)']}
            locations={[0, 0.52, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ flex: 1 }}
          />
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.2)', 'rgba(255,255,255,0)']}
            locations={[0, 0.5, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
        </Animated.View>
      ))}
      <LinearGradient
        colors={['rgba(190,235,255,0)', 'rgba(190,235,255,0.72)', 'rgba(255,255,255,0.34)', 'rgba(190,235,255,0)']}
        locations={[0, 0.42, 0.62, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ position: 'absolute', left: 76, top: 58, width: 178, height: 82, borderRadius: 999 }}
      />
    </Animated.View>
  );
}

function CaptionWord({ word, age, dark, reducedMotion }: {
  word: string;
  age: number;
  dark: boolean;
  reducedMotion: boolean;
}) {
  const visual = captionWordVisual(age);
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: reducedMotion ? 0 : 360,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [age, progress, reducedMotion]);
  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [visual.highlighted ? 0.35 : Math.min(1, visual.opacity + 0.28), visual.opacity] });
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [visual.highlighted ? 3 : visual.translateY + 5, visual.translateY] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [visual.highlighted ? 0.92 : visual.scale + 0.018, visual.scale] });
  return (
    <Animated.View
      style={{
        opacity,
        transform: [{ translateY }, { scale }],
        borderRadius: 9,
        paddingHorizontal: visual.highlighted ? 7 : 2,
        paddingVertical: 2,
        backgroundColor: visual.highlighted ? '#3791FF' : 'transparent',
      }}
    >
      <Text
        style={{
          color: visual.highlighted ? '#FFFFFF' : dark ? '#FFFFFF' : '#0F121C',
          fontSize: 20,
          lineHeight: 25,
          fontWeight: '800',
          textShadowColor: age > 0 ? dark ? 'rgba(255,255,255,0.5)' : 'rgba(15,18,28,0.36)' : 'transparent',
          textShadowOffset: { width: 0, height: age > 0 ? -2 : 0 },
          textShadowRadius: age > 0 ? Math.min(10, 2 + age * 2) : 0,
        }}
      >
        {word}
      </Text>
    </Animated.View>
  );
}

export default function AiCoachVoiceModal({ visible, context, conversationId, onClose, onConversation }: Props) {
  const insets = useSafeAreaInsets();
  const dark = C.bg === '#000000';
  const [state, setState] = useState<CoachVoiceState>('connecting');
  const [caption, setCaption] = useState('');
  const [captionRole, setCaptionRole] = useState<'user' | 'assistant'>('assistant');
  const [assistantCaption, setAssistantCaption] = useState('');
  const [userCaption, setUserCaption] = useState('');
  const [captionWordIndex, setCaptionWordIndex] = useState(0);
  const [captionTurn, setCaptionTurn] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [plusOpen, setPlusOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  const [voiceName, setVoiceName] = useState<string>('Aoede');
  const [language, setLanguage] = useState<string>('auto');
  const [endingSoon, setEndingSoon] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const nativeRef = useRef<NativeAudio | null>(null);
  const expoAudioRef = useRef<ExpoAudio | null>(null);
  const audioModeSetRef = useRef(false);
  const audioModeChainRef = useRef<Promise<void>>(Promise.resolve());
  const startGenerationRef = useRef(0);
  const subscriptionsRef = useRef<Array<{ remove?: () => void }>>([]);
  const readyRef = useRef(false);
  const mutedRef = useRef(false);
  const manualCloseRef = useRef(false);
  const reconnectsRef = useRef(0);
  const socketGenerationRef = useRef(0);
  const captionRef = useRef('');
  const captionRoleRef = useRef<'user' | 'assistant'>('assistant');
  const assistantCaptionRef = useRef('');
  const userCaptionRef = useRef('');
  const assistantTurnClosedRef = useRef(true);
  const userTurnClosedRef = useRef(true);
  const assistantCompleteRef = useRef(false);
  const [assistantComplete, setAssistantComplete] = useState(false);
  const stateRef = useRef<CoachVoiceState>('connecting');
  const speakingUntilRef = useRef(0);
  const lastAssistantCaptionRef = useRef('');
  const lastAssistantAtRef = useRef(0);
  const echoReferenceRef = useRef<Uint8Array>(new Uint8Array());
  const suppressAssistantAudioUntilRef = useRef(0);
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
  const volume = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const cloud = useRef(new Animated.Value(0)).current;
  const contextRef = useRef(context);
  contextRef.current = context;
  const voiceRef = useRef(voiceName);
  voiceRef.current = voiceName;
  const languageRef = useRef(language);
  languageRef.current = language;


  useEffect(() => {
    if (!visible || reducedMotion) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    const b = Animated.loop(Animated.sequence([
      Animated.timing(cloud, { toValue: 1, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(cloud, { toValue: 0, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, [breathe, cloud, reducedMotion, visible]);

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (alive) setReducedMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { alive = false; subscription.remove(); };
  }, []);

  const captionWords = useMemo(() => splitCaptionWords(assistantCaption), [assistantCaption]);
  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => {
    if (!visible || !captionWords.length) return;
    if (captionWordIndex >= captionWords.length + 2) {
      const clearTimer = setTimeout(() => {
        assistantCaptionRef.current = '';
        setAssistantCaption('');
        setCaptionWordIndex(0);
        assistantCompleteRef.current = false;
        setAssistantComplete(false);
      }, reducedMotion ? 0 : 520);
      return () => clearTimeout(clearTimer);
    }
    if (reducedMotion && !assistantComplete && state === 'speaking') {
      setCaptionWordIndex(Math.max(0, captionWords.length - 1));
      return;
    }
    const shouldAdvance = assistantComplete || state === 'speaking' || state === 'listening' || state === 'thinking';
    if (!shouldAdvance) return;
    const nextIndex = nextCaptionWordIndex(captionWordIndex, captionWords.length, state, assistantComplete);
    if (nextIndex === captionWordIndex) return;
    const timer = setTimeout(() => setCaptionWordIndex(nextIndex), assistantComplete ? 300 : 310);
    return () => clearTimeout(timer);
  }, [assistantComplete, captionWordIndex, captionWords.length, reducedMotion, state, visible]);

  const sendSocket = useCallback((payload: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(payload));
    return true;
  }, []);

  const flushMic = useCallback(() => {
    if (!readyRef.current || mutedRef.current || !micBytesRef.current) return;
    const joined = new Uint8Array(micBytesRef.current);
    let offset = 0;
    for (const chunk of micBufferRef.current) { joined.set(chunk, offset); offset += chunk.length; }
    micBufferRef.current = [];
    micBytesRef.current = 0;
    sendSocket({ type: 'audio', data: bytesToBase64(joined) });
  }, [sendSocket]);

  const rememberTranscript = useCallback((role: 'user' | 'assistant', text: string) => {
    const clean = normalizeCaptionSpacing(text);
    if (!clean) return;
    const label = role === 'user' ? 'You' : 'Coach';
    const entries = transcriptRef.current;
    const last = entries[entries.length - 1] || '';
    if (last.startsWith(`${label}: `)) {
      entries[entries.length - 1] = `${label}: ${mergeTranscriptText(last.slice(label.length + 2), clean)}`;
    } else if (!entries.includes(`${label}: ${clean}`)) {
      entries.push(`${label}: ${clean}`);
    }
  }, []);

  const releasePendingUserCaption = useCallback(() => {
    if (pendingUserTimerRef.current) clearTimeout(pendingUserTimerRef.current);
    pendingUserTimerRef.current = null;
    const candidate = pendingUserCaptionRef.current;
    const final = pendingUserFinalRef.current;
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    if (!candidate || isEchoCaption(candidate, lastAssistantCaptionRef.current)) return;
    userCaptionRef.current = candidate;
    userTurnClosedRef.current = final;
    setUserCaption(candidate);
    captionRef.current = candidate;
    setCaptionRole('user');
    setCaption(candidate);
    if (final) rememberTranscript('user', candidate);
  }, [rememberTranscript]);

  // Audio mode changes are serialised so a reset queued by stop can never
  // land after the next start has set recording mode under a live engine.
  const queueAudioMode = useCallback((mode: Partial<CoachVoiceAudioMode>) => {
    const audio = expoAudioRef.current;
    if (!audio) return Promise.resolve();
    const next = audioModeChainRef.current.then(() => audio.setAudioModeAsync(mode));
    audioModeChainRef.current = next.catch(() => undefined);
    return next;
  }, []);

  const stopNative = useCallback(() => {
    for (const sub of subscriptionsRef.current) { try { sub.remove?.(); } catch { /* gone */ } }
    subscriptionsRef.current = [];
    try { nativeRef.current?.toggleRecording(false); } catch { /* gone */ }
    try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
    try { nativeRef.current?.tearDown(); } catch { /* gone */ }
    nativeRef.current = null;
    readyRef.current = false;
    micBufferRef.current = [];
    micBytesRef.current = 0;
    if (audioModeSetRef.current) {
      audioModeSetRef.current = false;
      void queueAudioMode({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }
  }, [queueAudioMode]);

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
    onClose(resultRef.current);
  }, [onClose, stopNative]);

  const connect = useCallback(async (reconnecting = false) => {
    const generation = socketGenerationRef.current + 1;
    socketGenerationRef.current = generation;
    const token = await oracleSessionToken();
    if (generation !== socketGenerationRef.current) return;
    if (!token) {
      setState('error');
      setError('Sign in again to use voice chat.');
      return;
    }
    setState(reconnecting ? 'reconnecting' : 'connecting');
    setError('');
    const url = `${CALORIE_API_URL.replace(/^http/, 'ws')}/chat/voice/socket`;
    const socket = new WebSocket(url);
    socketRef.current = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: 'auth', token, context: contextRef.current,
        conversationId: activeConversationRef.current,
        voiceName: voiceRef.current, language: languageRef.current,
      }));
    };
    socket.onmessage = event => {
      let payload: Record<string, unknown>;
      try { payload = JSON.parse(String(event.data)) as Record<string, unknown>; } catch { return; }
      const type = String(payload.type || '');
      const stale = generation !== socketGenerationRef.current;
      if (stale && type !== 'ended' && type !== 'error') return;
      if (type === 'connecting' && typeof payload.conversationId === 'string') {
        activeConversationRef.current = payload.conversationId;
        return;
      }
      if (type === 'ready') {
        readyRef.current = true;
        reconnectsRef.current = 0;
        if (typeof payload.conversationId === 'string') activeConversationRef.current = payload.conversationId;
        if (payload.conversation) {
          resultRef.current = {
            conversationId: activeConversationRef.current,
            conversation: payload.conversation as ChatConversation,
            messages: resultRef.current.messages,
          };
          onConversation(resultRef.current);
        }
        setState('listening');
        void hapticStrongSelection();
        return;
      }
      if (type === 'state' && typeof payload.state === 'string') {
        setState(payload.state as CoachVoiceState);
        return;
      }
      if (type === 'audio' && typeof payload.data === 'string') {
        const bytes = base64ToBytes(payload.data);
        const reference = new Uint8Array(echoReferenceRef.current.length + bytes.length);
        reference.set(echoReferenceRef.current);
        reference.set(bytes, echoReferenceRef.current.length);
        echoReferenceRef.current = reference.slice(-96000);
        if (Date.now() < suppressAssistantAudioUntilRef.current) return;
        try { nativeRef.current?.playPCMData(bytes); } catch { /* native gone */ }
        speakingUntilRef.current = Math.max(
          speakingUntilRef.current,
          Date.now() + Math.ceil(bytes.length / 32) + 350,
        );
        setState('speaking');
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
          setUserCaption(candidate);
          captionRef.current = candidate;
          if (payload.final === true) rememberTranscript('user', candidate);
        } else {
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
            setUserCaption('');
          }
          setAssistantCaption(next);
          if (freshTurn) {
            assistantCompleteRef.current = false;
            setAssistantComplete(false);
            setCaptionTurn(turn => turn + 1);
            setCaptionWordIndex(0);
          }
          if (payload.final === true) rememberTranscript('assistant', next);
          captionRef.current = next;
        }
        captionRoleRef.current = role;
        setCaptionRole(role);
        setCaption(captionRef.current);
        return;
      }
      if (type === 'interrupted') {
        assistantTurnClosedRef.current = true;
        assistantCompleteRef.current = true;
        setAssistantComplete(true);
        speakingUntilRef.current = 0;
        rememberTranscript('assistant', assistantCaptionRef.current);
        releasePendingUserCaption();
        try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
        setState('listening');
        void hapticStrongSelection();
        return;
      }
      if (type === 'turn_complete') {
        assistantTurnClosedRef.current = true;
        assistantCompleteRef.current = true;
        setAssistantComplete(true);
        speakingUntilRef.current = Math.max(speakingUntilRef.current, Date.now() + 500);
        lastAssistantAtRef.current = Date.now();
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
        if (!stale) readyRef.current = false;
        if (typeof payload.conversationId === 'string') activeConversationRef.current = payload.conversationId;
        const incoming = Array.isArray(payload.messages) ? payload.messages as ChatMessage[] : [];
        const known = new Set(resultRef.current.messages.map(message => message.id));
        resultRef.current = {
          conversationId: activeConversationRef.current,
          conversation: (payload.conversation as ChatConversation | null) ?? resultRef.current.conversation,
          messages: [...resultRef.current.messages, ...incoming.filter(message => !known.has(message.id))],
        };
        onConversation(resultRef.current);
        if (manualCloseRef.current) {
          finishClose();
          return;
        }
        if (stale) return;
        const code = String(payload.code || '');
        if (!manualCloseRef.current && code === 'reconnect' && reconnectsRef.current < 2) {
          reconnectsRef.current += 1;
          setState('reconnecting');
          setTimeout(() => { if (!manualCloseRef.current) void connect(true); }, 750);
          return;
        }
        if (!manualCloseRef.current) {
          setState('error');
          setError(typeof payload.message === 'string' && payload.message
            ? payload.message
            : 'Voice chat ended. Tap Retry to talk again.');
        }
      }
    };
    socket.onerror = () => {
      if (generation !== socketGenerationRef.current) return;
      if (!manualCloseRef.current && !readyRef.current) {
        setState('error');
        setError('Voice chat could not connect. Check your internet and tap Retry.');
      }
    };
    socket.onclose = () => {
      if (generation !== socketGenerationRef.current) return;
      readyRef.current = false;
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [finishClose, onConversation, releasePendingUserCaption, rememberTranscript]);

  const start = useCallback(async () => {
    const generation = startGenerationRef.current + 1;
    startGenerationRef.current = generation;
    manualCloseRef.current = false;
    closeFinishedRef.current = false;
    reconnectsRef.current = 0;
    captionRef.current = '';
    captionRoleRef.current = 'assistant';
    assistantCaptionRef.current = '';
    userCaptionRef.current = '';
    assistantTurnClosedRef.current = true;
    userTurnClosedRef.current = true;
    assistantCompleteRef.current = false;
    setAssistantComplete(false);
    speakingUntilRef.current = 0;
    lastAssistantCaptionRef.current = '';
    lastAssistantAtRef.current = 0;
    echoReferenceRef.current = new Uint8Array();
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    setCaption('');
    setCaptionRole('assistant');
    setAssistantCaption('');
    setUserCaption('');
    setCaptionWordIndex(0);
    setError('');
    setEndingSoon(false);
    setMuted(false);
    mutedRef.current = false;
    setState('connecting');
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
    nativeRef.current = native;
    expoAudioRef.current = expoAudio;
    try {
      const initialized = await initializeCoachVoiceAudio({
        requestPermission: () => expoAudio.AudioModule.requestRecordingPermissionsAsync(),
        setAudioMode: async mode => {
          audioModeSetRef.current = true;
          await queueAudioMode(mode);
        },
        initialize: () => native.initialize(),
      });
      if (generation !== startGenerationRef.current) {
        stopNative();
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
      const micSub = native.addExpoTwoWayAudioEventListener('onMicrophoneData', event => {
        const data = event.data;
        const bytes = data instanceof Uint8Array ? data : Array.isArray(data) ? new Uint8Array(data as number[]) : null;
        if (!bytes?.length || mutedRef.current) return;
        const nowMs = Date.now();
        const assistantSpeaking = stateRef.current === 'speaking' || nowMs < speakingUntilRef.current;
        // Mic always listens. Only AI speaker echo is subtracted. Any normal
        // words in one clear chunk interrupt. No wake word is needed.
        const cleaned = assistantSpeaking
          ? subtractEchoReference(bytes, echoReferenceRef.current)
          : { bytes, residualLevel: pcm16Level(bytes) };
        micBufferRef.current.push(cleaned.bytes);
        micBytesRef.current += cleaned.bytes.length;
        if (assistantSpeaking && isNormalVoiceLevel(cleaned.residualLevel)) {
          speakingUntilRef.current = 0;
          suppressAssistantAudioUntilRef.current = nowMs + 1500;
          assistantTurnClosedRef.current = true;
          assistantCompleteRef.current = true;
          setAssistantComplete(true);
          try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
          setState('listening');
          void hapticStrongSelection();
          flushMic();
          return;
        }
        if (micBytesRef.current >= 3200) flushMic();
      });
      const inputSub = native.addExpoTwoWayAudioEventListener('onInputVolumeLevelData', event => {
        volume.setValue(Math.max(0, Math.min(1, Number(event.data) || 0)));
      });
      const outputSub = native.addExpoTwoWayAudioEventListener('onOutputVolumeLevelData', event => {
        volume.setValue(Math.max(0, Math.min(1, Number(event.data) || 0)));
      });
      const interruptionSub = native.addExpoTwoWayAudioEventListener('onAudioInterruption', event => {
        if (event.data === 'began' || event.data === 'blocked') {
          setState('error');
          setError('Voice chat was interrupted by another call or audio app. Tap Retry when you are free.');
        }
      });
      subscriptionsRef.current = [micSub, inputSub, outputSub, interruptionSub].filter(Boolean) as Array<{ remove?: () => void }>;
      if (native.toggleRecording(true) !== true) {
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
  }, [connect, flushMic, queueAudioMode, stopNative, volume]);

  useEffect(() => {
    if (!visible) return;
    activeConversationRef.current = conversationId;
    resultRef.current = { conversationId, conversation: null, messages: [] };
    transcriptRef.current = [];
    void start();
    return () => {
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
    // Start once for each opening. Context updates ride the next reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const close = useCallback(() => {
    if (manualCloseRef.current && closeTimerRef.current) return;
    manualCloseRef.current = true;
    void hapticStrongSelection();
    const sent = sendSocket({ type: 'end' });
    closeTimerRef.current = setTimeout(finishClose, sent ? 900 : 0);
  }, [finishClose, sendSocket]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    void hapticStrongSelection();
    try { nativeRef.current?.toggleRecording(!next); } catch { /* gone */ }
    if (next) {
      micBufferRef.current = [];
      micBytesRef.current = 0;
      sendSocket({ type: 'audio_end' });
    }
  };

  const sendAsk = () => {
    const text = askText.trim();
    if (!text || !readyRef.current) return;
    setAskText('');
    setAskOpen(false);
    sendSocket({ type: 'text', text });
    setState('thinking');
  };

  const sendPhoto = async (fromCamera: boolean) => {
    setPlusOpen(false);
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Photo permission needed', 'Allow camera or photo access to show food to your coach.');
        return;
      }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65, exif: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, exif: true });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri) return;
      if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) {
        Alert.alert('Photo too large', 'Please choose a photo under 4 MB.');
        return;
      }
      const data = await preparePhotoBase64(asset.uri, asset.width, asset.height, 1024, asset.exif);
      sendSocket({ type: 'image', mimeType: 'image/jpeg', data });
      setState('thinking');
    } catch {
      Alert.alert('Photo could not be sent', 'Please try again.');
    }
  };

  const shareTranscript = async () => {
    setPlusOpen(false);
    const text = transcriptRef.current.length
      ? transcriptRef.current.join('\n')
      : caption ? `${captionRole === 'user' ? 'You' : 'Coach'}: ${caption}` : 'AI Coach voice chat';
    await Share.share({ message: text });
  };

  const retry = async () => {
    startGenerationRef.current += 1;
    socketGenerationRef.current += 1;
    try { socketRef.current?.close(); } catch { /* gone */ }
    socketRef.current = null;
    stopNative();
    await start();
  };

  const applySettings = async () => {
    setSettingsOpen(false);
    manualCloseRef.current = false;
    void hapticStrongSelection();
    try { socketRef.current?.send(JSON.stringify({ type: 'end' })); } catch { /* gone */ }
    readyRef.current = false;
    captionRef.current = '';
    assistantCaptionRef.current = '';
    userCaptionRef.current = '';
    assistantTurnClosedRef.current = true;
    userTurnClosedRef.current = true;
    assistantCompleteRef.current = false;
    setAssistantComplete(false);
    speakingUntilRef.current = 0;
    lastAssistantCaptionRef.current = '';
    lastAssistantAtRef.current = 0;
    echoReferenceRef.current = new Uint8Array();
    pendingUserCaptionRef.current = '';
    pendingUserFinalRef.current = false;
    setCaption('');
    setAssistantCaption('');
    setUserCaption('');
    setCaptionWordIndex(0);
    await connect(true);
  };

  const surface = dark ? '#1C1C1E' : '#F2F2F7';
  const surfaceText = dark ? '#FFFFFF' : '#111111';
  const mutedText = dark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.55)';
  const status = coachVoiceStatus(state, muted);
  const heading = endingSoon ? 'Voice chat will end soon' : coachVoiceHeading(state, muted);
  const subtitle = endingSoon ? 'Finish your thought when you are ready' : coachVoiceSubtitle(state, muted);
  const showCaption = captionsOn && state !== 'error' && state !== 'permission';
  const visibleStart = Math.max(0, Math.min(captionWordIndex - 5, Math.max(0, captionWords.length - 12)));
  const visibleWords = captionWords.slice(visibleStart, visibleStart + 12);

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={close}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: dark ? '#000000' : '#FFFFFF' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={{ flex: 1, paddingTop: insets.top + 12, paddingBottom: Math.max(18, insets.bottom + 10), paddingHorizontal: 18 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Pressable
              accessibilityLabel={captionsOn ? 'Turn captions off' : 'Turn captions on'}
              onPress={() => { setCaptionsOn(value => !value); void hapticStrongSelection(); }}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: surface, opacity: captionsOn ? 1 : 0.45, zIndex: 2 }}
            >
              <Captions size={21} color={surfaceText} />
            </Pressable>
            <Text
              accessibilityRole="header"
              style={{ position: 'absolute', left: 64, right: 64, textAlign: 'center', color: surfaceText, fontSize: 16, fontWeight: '900' }}
            >
              AI Coach
            </Text>
            <Pressable
              accessibilityLabel="Voice settings"
              onPress={() => setSettingsOpen(true)}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: surface, zIndex: 2 }}
            >
              <Settings2 size={21} color={surfaceText} />
            </Pressable>
          </View>

          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 220 }}>
            <Pressable
              accessibilityLabel="Interrupt coach"
              onPress={() => {
                try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
                if (state === 'speaking') {
                  assistantTurnClosedRef.current = true;
                  assistantCompleteRef.current = true;
                  setAssistantComplete(true);
                  speakingUntilRef.current = 0;
                  setState('listening');
                }
                void hapticStrongSelection();
              }}
            >
              <SoftCloudMorph cloud={cloud} breathe={breathe} volume={volume} state={state} />
            </Pressable>
          </View>

          <View style={{ minHeight: 184, alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: 4 }}>
            {state === 'speaking' || state === 'listening' ? (
              <View
                accessible
                accessibilityLabel={state === 'speaking' ? 'Echo protected. Talk to interrupt' : 'Listening for your voice'}
                style={{
                  minHeight: 30, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
                  flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8,
                  backgroundColor: dark ? '#14532D' : '#DCFCE7',
                }}
              >
                <PhaseOneAnimation kind="aiThinking" size={30} active fallback={<Check size={15} color={dark ? '#BBF7D0' : '#166534'} />} />
                <Text style={{ color: dark ? '#BBF7D0' : '#166534', fontSize: 12, fontWeight: '900' }}>
                  {state === 'speaking' ? 'Echo protected · Talk to interrupt' : 'Listening for your voice'}
                </Text>
              </View>
            ) : null}
            <Text accessibilityLiveRegion="polite" style={{ color: surfaceText, fontSize: 16, lineHeight: 21, textAlign: 'center', fontWeight: '900' }}>
              {heading}
            </Text>
            <Text style={{ color: mutedText, fontSize: 12, lineHeight: 17, textAlign: 'center', fontWeight: '600', marginTop: 2 }}>
              {subtitle}
            </Text>
            <View
              accessible
              accessibilityLiveRegion="polite"
              accessibilityLabel={assistantCaption || status}
              style={{ minHeight: 72, width: '100%', alignItems: 'center', justifyContent: 'center', paddingTop: 10 }}
            >
              {showCaption && visibleWords.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 3, rowGap: 3, maxWidth: 350 }}>
                  {visibleWords.map((word, offset) => {
                    const index = visibleStart + offset;
                    return (
                      <CaptionWord
                        key={`${captionTurn}-${index}-${word}`}
                        word={word}
                        age={captionWordIndex - index}
                        dark={dark}
                        reducedMotion={reducedMotion}
                      />
                    );
                  })}
                </View>
              ) : showCaption && state === 'listening' ? (
                <Text style={{ color: surfaceText, fontSize: 19, lineHeight: 25, textAlign: 'center', fontWeight: '800' }}>I am listening…</Text>
              ) : showCaption && state === 'thinking' ? (
                <Text style={{ color: surfaceText, fontSize: 19, lineHeight: 25, textAlign: 'center', fontWeight: '800' }}>One moment…</Text>
              ) : null}
            </View>
            {showCaption && userCaption ? (
              <View
                accessible
                accessibilityLabel={`You said ${userCaption}`}
                style={{
                  maxWidth: 330, minHeight: 38, borderRadius: 999, backgroundColor: surface,
                  paddingHorizontal: 18, paddingVertical: 9, alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Text numberOfLines={2} style={{ color: surfaceText, fontSize: 14, lineHeight: 19, textAlign: 'center', fontWeight: '700' }}>
                  {userCaption}
                </Text>
              </View>
            ) : (
              <View style={{ minHeight: 38 }} />
            )}
          </View>

          {(state === 'error' || state === 'permission') && (
            <View style={{ backgroundColor: surface, borderRadius: 22, padding: 16, gap: 12, marginBottom: 14 }}>
              <Text style={{ color: surfaceText, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>{error}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {state === 'permission' && (
                  <Pressable
                    accessibilityLabel="Open phone settings"
                    onPress={() => void Linking.openSettings()}
                    style={{ flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#FFFFFF' : '#111111' }}
                  >
                    <Text style={{ color: dark ? '#111111' : '#FFFFFF', fontWeight: '900' }}>Open Settings</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityLabel="Retry voice chat"
                  onPress={() => void retry()}
                  style={{ flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>Retry</Text>
                </Pressable>
              </View>
            </View>
          )}

          {askOpen ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <View style={{ flex: 1, minHeight: 56, borderRadius: 999, backgroundColor: surface, paddingHorizontal: 18, justifyContent: 'center' }}>
                <TextInput
                  accessibilityLabel="Ask AI Coach"
                  autoFocus
                  value={askText}
                  onChangeText={value => setAskText(value.slice(0, 1000))}
                  placeholder="Ask AI Coach"
                  placeholderTextColor={mutedText}
                  returnKeyType="send"
                  onSubmitEditing={sendAsk}
                  style={{ color: surfaceText, fontSize: 16, paddingVertical: 12 }}
                />
              </View>
              <Pressable
                accessibilityLabel="Send typed question"
                onPress={sendAsk}
                style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
              >
                <Send size={22} color="#FFFFFF" />
              </Pressable>
              <Pressable
                accessibilityLabel="End voice chat"
                onPress={close}
                style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF4655' }}
              >
                <X size={27} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, height: 58, borderRadius: 999, backgroundColor: surface, flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 18 }}>
                <Pressable
                  accessibilityLabel="More voice options"
                  onPress={() => { setPlusOpen(true); void hapticStrongSelection(); }}
                  style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Plus size={22} color={mutedText} />
                </Pressable>
                <Pressable
                  accessibilityLabel="Ask AI Coach"
                  onPress={() => { setAskOpen(true); void hapticStrongSelection(); }}
                  style={{ flex: 1, height: 58, justifyContent: 'center' }}
                >
                  <Text style={{ color: mutedText, fontSize: 16 }}>Ask AI Coach</Text>
                </Pressable>
              </View>
              <Pressable
                accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
                onPress={toggleMute}
                style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: muted ? '#DC2626' : surface }}
              >
                {muted ? <MicOff size={24} color="#FFFFFF" /> : <Mic size={24} color={surfaceText} />}
              </Pressable>
              <Pressable
                accessibilityLabel="End voice chat"
                onPress={close}
                style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF4655' }}
              >
                <X size={28} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </View>

        <Modal visible={plusOpen} transparent animationType="slide" onRequestClose={() => setPlusOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' }} onPress={() => setPlusOpen(false)}>
            <View style={{ backgroundColor: dark ? '#111111' : '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: Math.max(24, insets.bottom + 14), gap: 10 }}>
              {[
                { label: 'Camera', icon: Camera, action: () => void sendPhoto(true) },
                { label: 'Photo', icon: ImageIcon, action: () => void sendPhoto(false) },
                { label: 'Share transcript', icon: Share2, action: () => void shareTranscript() },
              ].map(item => (
                <Pressable
                  key={item.label}
                  accessibilityLabel={item.label}
                  onPress={item.action}
                  style={{ minHeight: 58, borderRadius: 18, backgroundColor: surface, flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16 }}
                >
                  <item.icon size={22} color={surfaceText} />
                  <Text style={{ color: surfaceText, fontSize: 16, fontWeight: '800' }}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Modal>

        <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' }} onPress={() => setSettingsOpen(false)}>
            <Pressable style={{ backgroundColor: dark ? '#111111' : '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: Math.max(24, insets.bottom + 14), gap: 16 }}>
              <Text style={{ color: surfaceText, fontSize: 20, fontWeight: '900' }}>Voice settings</Text>
              <View style={{ gap: 8 }}>
                <Text style={{ color: mutedText, fontWeight: '800' }}>Voice</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {VOICES.map(item => (
                    <Pressable
                      key={item.value}
                      accessibilityLabel={`${item.label} voice`}
                      onPress={() => setVoiceName(item.value)}
                      style={{ flex: 1, minHeight: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: voiceName === item.value ? '#2563EB' : surface }}
                    >
                      <Text style={{ color: voiceName === item.value ? '#FFFFFF' : surfaceText, fontWeight: '900' }}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={{ gap: 8 }}>
                <Text style={{ color: mutedText, fontWeight: '800' }}>Language</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {LANGUAGES.map(item => (
                    <Pressable
                      key={item.value}
                      accessibilityLabel={`${item.label} language`}
                      onPress={() => setLanguage(item.value)}
                      style={{ flex: 1, minHeight: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: language === item.value ? '#2563EB' : surface }}
                    >
                      <Text style={{ color: language === item.value ? '#FFFFFF' : surfaceText, fontWeight: '900' }}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <Pressable
                accessibilityLabel="Apply voice settings"
                onPress={() => void applySettings()}
                style={{ minHeight: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563EB' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '900' }}>Apply and reconnect</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}
