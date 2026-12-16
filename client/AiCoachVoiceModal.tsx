import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Animated, KeyboardAvoidingView, Linking, Modal, Platform, Pressable,
  Share, Text, TextInput, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Camera, Captions, Image as ImageIcon, Mic, MicOff, Plus, Send, Settings2, Share2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  appendCaption, base64ToBytes, bytesToBase64, coachVoiceNativeLoadMessage, coachVoiceStatus,
  initializeCoachVoiceAudio, loadCoachVoiceExpoAudio, loadCoachVoiceNativeAudio,
  COACH_VOICE_START_FAILED_MESSAGE,
  type CoachVoiceAudioMode, type CoachVoiceState,
} from '../shared/coachVoice';
import { CALORIE_API_URL, oracleSessionToken, type ChatConversation, type ChatMessage } from '../src/lib/oracleAuth';
import { hapticStrongSelection } from '../src/utils/haptics';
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

export default function AiCoachVoiceModal({ visible, context, conversationId, onClose, onConversation }: Props) {
  const insets = useSafeAreaInsets();
  const dark = C.bg === '#000000';
  const [state, setState] = useState<CoachVoiceState>('connecting');
  const [caption, setCaption] = useState('');
  const [captionRole, setCaptionRole] = useState<'user' | 'assistant'>('assistant');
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

  const orbScale = useMemo(() => Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.045] }),
    volume.interpolate({ inputRange: [0, 1], outputRange: [0, 0.13] }),
  ), [breathe, volume]);
  const cloudX = cloud.interpolate({ inputRange: [0, 1], outputRange: [-34, 34] });
  const cloudY = cloud.interpolate({ inputRange: [0, 1], outputRange: [10, -14] });

  useEffect(() => {
    if (!visible) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1900, useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: 1900, useNativeDriver: true }),
    ]));
    const b = Animated.loop(Animated.sequence([
      Animated.timing(cloud, { toValue: 1, duration: 5200, useNativeDriver: true }),
      Animated.timing(cloud, { toValue: 0, duration: 5200, useNativeDriver: true }),
    ]));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, [breathe, cloud, visible]);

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
        try { nativeRef.current?.playPCMData(base64ToBytes(payload.data)); } catch { /* native gone */ }
        setState('speaking');
        return;
      }
      if (type === 'caption' && typeof payload.text === 'string') {
        const role = payload.role === 'user' ? 'user' : 'assistant';
        const base = role === captionRoleRef.current ? captionRef.current : '';
        const next = appendCaption(base, payload.text, payload.typed === true);
        captionRoleRef.current = role;
        captionRef.current = next;
        setCaptionRole(role);
        setCaption(next);
        if (payload.final === true) transcriptRef.current.push(`${role === 'user' ? 'You' : 'Coach'}: ${payload.text}`);
        return;
      }
      if (type === 'interrupted') {
        try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
        setState('listening');
        void hapticStrongSelection();
        return;
      }
      if (type === 'turn_complete') {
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
  }, [finishClose, onConversation]);

  const start = useCallback(async () => {
    const generation = startGenerationRef.current + 1;
    startGenerationRef.current = generation;
    manualCloseRef.current = false;
    closeFinishedRef.current = false;
    reconnectsRef.current = 0;
    captionRef.current = '';
    captionRoleRef.current = 'assistant';
    setCaption('');
    setCaptionRole('assistant');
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
        micBufferRef.current.push(bytes);
        micBytesRef.current += bytes.length;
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
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, base64: true });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.base64) return;
      if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) {
        Alert.alert('Photo too large', 'Please choose a photo under 4 MB.');
        return;
      }
      const mimeType = asset.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType)
        ? asset.mimeType : 'image/jpeg';
      sendSocket({ type: 'image', mimeType, data: asset.base64 });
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
    setCaption('');
    await connect(true);
  };

  const surface = dark ? '#1C1C1E' : '#F2F2F7';
  const surfaceText = dark ? '#FFFFFF' : '#111111';
  const mutedText = dark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.55)';
  const status = coachVoiceStatus(state, muted);
  const showCaption = captionsOn && caption && state !== 'error' && state !== 'permission';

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
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: surface, opacity: captionsOn ? 1 : 0.45 }}
            >
              <Captions size={21} color={surfaceText} />
            </Pressable>
            <Pressable
              accessibilityLabel="Voice settings"
              onPress={() => setSettingsOpen(true)}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: surface }}
            >
              <Settings2 size={21} color={surfaceText} />
            </Pressable>
          </View>

          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Pressable
              accessibilityLabel="Interrupt coach"
              onPress={() => {
                try { nativeRef.current?.bargeIn(); } catch { /* gone */ }
                if (state === 'speaking') setState('listening');
                void hapticStrongSelection();
              }}
            >
              <Animated.View style={{
                width: 286, height: 286, alignItems: 'center', justifyContent: 'center',
                transform: [{ scale: orbScale }],
              }}>
                <LinearGradient
                  colors={['rgba(59,130,246,0.34)', 'rgba(147,197,253,0.16)', 'rgba(255,255,255,0)']}
                  locations={[0, 0.58, 1]}
                  start={{ x: 0.5, y: 0.5 }}
                  end={{ x: 1, y: 1 }}
                  style={{ position: 'absolute', width: 286, height: 286, borderRadius: 143 }}
                />
                <Animated.View style={{
                  width: 238, height: 238, borderRadius: 119, overflow: 'hidden',
                  shadowColor: '#2563EB', shadowOffset: { width: 0, height: 18 },
                  shadowOpacity: dark ? 0.5 : 0.24, shadowRadius: 42, elevation: 18,
                  backgroundColor: '#60A5FA',
                }}>
                  <LinearGradient
                    colors={['#1D4ED8', '#3B82F6', '#93C5FD', '#DBEAFE']}
                    locations={[0, 0.34, 0.68, 1]}
                    start={{ x: 0.22, y: 0 }}
                    end={{ x: 0.78, y: 1 }}
                    style={{ flex: 1 }}
                  >
                    <Animated.View style={{
                      position: 'absolute', left: -58, right: -18, bottom: -34, height: 142,
                      borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.16)',
                      transform: [{ translateX: cloudX }, { translateY: cloudY }],
                    }} />
                    <Animated.View style={{
                      position: 'absolute', left: -24, right: -52, bottom: -18, height: 128,
                      borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.2)',
                      transform: [{ translateX: Animated.multiply(cloudX, -0.72) }, { translateY: Animated.multiply(cloudY, -0.55) }],
                    }} />
                    <Animated.View style={{
                      position: 'absolute', left: 8, right: -34, bottom: 4, height: 108,
                      borderRadius: 84, backgroundColor: 'rgba(255,255,255,0.24)',
                      transform: [{ translateX: Animated.multiply(cloudX, 0.58) }, { translateY: Animated.multiply(cloudY, 0.72) }],
                    }} />
                    <Animated.View style={{
                      position: 'absolute', left: -38, right: 28, bottom: 20, height: 92,
                      borderRadius: 80, backgroundColor: 'rgba(239,246,255,0.28)',
                      transform: [{ translateX: Animated.multiply(cloudX, -0.42) }],
                    }} />
                    <Animated.View style={{
                      position: 'absolute', left: 34, right: -8, bottom: 38, height: 72,
                      borderRadius: 72, backgroundColor: 'rgba(255,255,255,0.22)',
                      transform: [{ translateX: Animated.multiply(cloudX, 0.34) }, { translateY: Animated.multiply(cloudY, -0.4) }],
                    }} />
                    <LinearGradient
                      colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0.42)']}
                      locations={[0, 0.58, 1]}
                      start={{ x: 0.5, y: 0.34 }}
                      end={{ x: 0.5, y: 1 }}
                      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
                    />
                    <View style={{
                      position: 'absolute', left: 42, top: 28, width: 72, height: 42,
                      borderRadius: 36, backgroundColor: 'rgba(255,255,255,0.2)',
                      transform: [{ rotate: '-18deg' }],
                    }} />
                  </LinearGradient>
                </Animated.View>
              </Animated.View>
            </Pressable>
          </View>

          <View style={{ minHeight: 76, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
            {showCaption ? (
              <Text accessibilityLiveRegion="polite" style={{ color: surfaceText, fontSize: 19, lineHeight: 26, textAlign: 'center', fontWeight: '600' }}>
                {caption}
              </Text>
            ) : (
              <Text style={{ color: mutedText, fontSize: 15, lineHeight: 21, textAlign: 'center', fontWeight: '600' }}>
                {endingSoon ? 'Voice chat will end soon' : status}
              </Text>
            )}
            {!!showCaption && (
              <Text style={{ color: mutedText, fontSize: 12, marginTop: 7 }}>{status}</Text>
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
                style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#FFFFFF' : '#111111' }}
              >
                <X size={27} color={dark ? '#111111' : '#FFFFFF'} />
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
                style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#FFFFFF' : '#111111' }}
              >
                <X size={28} color={dark ? '#111111' : '#FFFFFF'} />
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
