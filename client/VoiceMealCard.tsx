import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCoachDictationUri, startCoachDictation, stopCoachDictation } from '../shared/coachDictation';
import { ActivityIndicator, AppState, Keyboard, Linking, Platform, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { registerCoachVoiceListener } from '../shared/coachVoiceListeners';
import { beginLiveVoiceCapture, type LiveVoiceCapture } from '../shared/liveVoiceCapture';
import { waitForRoomRecordingForeground } from '../shared/roomRecording';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { requireOptionalNativeModule } from 'expo-modules-core';
import Check from 'lucide-react-native/icons/check';
import Mic from 'lucide-react-native/icons/mic';
import Pencil from 'lucide-react-native/icons/pencil';
import { audioUriToPayload, estimateVoiceMeal, OPENAI_VOICE_RECORDING_ERROR, transcribeVoiceMeal, type VoiceAudioPayload } from '../src/services/voiceMealLogger';
import { CALORIE_API_URL, oracleSessionToken } from '../src/lib/oracleAuth';
import { getScannerSettings } from '../src/lib/scannerSettings';
import {
  appendFinalTranscript, bytesToBase64, formatVoiceTimer, liveSendBufferAction, liveTranscriptText,
  pcm16ChunksToWavBase64, pcm16WaveformLevel,
} from '../shared/transcribeLive';
import { meteringToLevel } from '../shared/roomChatLogic';
import {
  loadCoachVoiceExpoAudio, loadCoachVoiceNativeAudio,
  type CoachVoiceAudioMode,
} from '../shared/coachVoice';
import type { Food, MealType, ScannerEstimate } from '../shared/types';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import { Card, Button, s, C } from './ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import IngredientBreakdown from './IngredientBreakdown';
import { hapticStrongSelection } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

type Stage = 'idle' | 'listening' | 'check' | 'ingredients' | 'fallback' | 'offline';
type NativeAudio = {
  initialize: () => Promise<unknown>;
  tearDown: () => unknown;
  toggleRecording: (on: boolean) => boolean;
  playPCMData: (data: Uint8Array) => unknown;
  bargeIn: () => unknown;
  addExpoTwoWayAudioEventListener: (name: string, handler: (event: { data: unknown }) => void) => { remove?: () => void } | undefined;
};
type ExpoAudio = {
  AudioModule: { requestRecordingPermissionsAsync: () => Promise<{ granted: boolean; canAskAgain?: boolean }> };
  setAudioModeAsync: (mode: Partial<CoachVoiceAudioMode>) => Promise<void>;
};

const MEALS: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'snack', label: 'Snacks' },
  { id: 'dinner', label: 'Dinner' },
];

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

function oneDecimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/**
 * Recorder state polling lives only in this child, mounted only for
 * the recorded fallback. The card itself must not re-render every
 * 100 ms while idle or while live transcription is running.
 */
function RecordedFallbackRecorderState({ recorder, onRecorderState }: {
  recorder: ReturnType<typeof useAudioRecorder>;
  onRecorderState: (metering: number | undefined, durationMillis: number) => void;
}) {
  const recorderState = useAudioRecorderState(recorder, 100);
  const { isRecording, metering, durationMillis } = recorderState;
  useEffect(() => {
    if (isRecording) onRecorderState(metering, durationMillis);
  }, [durationMillis, isRecording, metering, onRecorderState]);
  return null;
}

export default function VoiceMealCard({ meal, onMealChange, onAdd, onPreview }: {
  meal: MealType;
  onMealChange: (meal: MealType) => void;
  onAdd: (food: Food, meal: MealType) => void;
  onPreview: (food: Food) => void;
}) {
  useAppTheme();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [stage, setStage] = useState<Stage>('idle');
  const [typed, setTyped] = useState('');
  const [transcript, setTranscript] = useState('');
  const [editing, setEditing] = useState(false);
  const [estimate, setEstimate] = useState<ScannerEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(Array.from({ length: 28 }, () => 0.08));
  const [liveMode, setLiveMode] = useState(true);
  const [recordingState, setRecordingState] = useState<'starting' | 'recording' | 'analyzing'>('starting');
  const recordingStateRef = useRef(recordingState);
  recordingStateRef.current = recordingState;
  const rerecordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const parseBusyRef = useRef(false);
  const voiceRequestRef = useRef<AbortController | null>(null);
  const cancelVoiceRequest = useCallback(() => {
    voiceRequestRef.current?.abort();
    voiceRequestRef.current = null;
  }, []);
  const addedRef = useRef(false);
  const editedRef = useRef(false);
  const typedMealRef = useRef(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const focusedRef = useRef(false);
  const generationRef = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const nativeRef = useRef<NativeAudio | null>(null);
  const liveCaptureRef = useRef<LiveVoiceCapture | null>(null);
  const liveCleanupRef = useRef<Promise<void>>(Promise.resolve());
  const startRunRef = useRef<number | null>(null);
  const subscriptionsRef = useRef<Array<{ remove?: () => void }>>([]);
  const pcmChunksRef = useRef<Uint8Array[]>([]);
  const pcmBytesRef = useRef(0);
  const sendBufferRef = useRef<Uint8Array[]>([]);
  const sendBytesRef = useRef(0);
  const finalRef = useRef('');
  const interimRef = useRef('');
  const readyRef = useRef(false);
  const stoppingRef = useRef(false);
  const liveFinishedRef = useRef(false);
  const liveFailedRef = useRef(false);
  const fallbackStartedRef = useRef(false);
  const recordedPayloadRef = useRef<VoiceAudioPayload | null>(null);
  const pendingActionRef = useRef<'transcribe' | 'parse' | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const recordedOperationRef = useRef<Promise<unknown>>(Promise.resolve());
  const activeRecordedTakeRef = useRef<{ recorder: typeof recorder; priorUri: string | null; uri: string | null } | null>(null);
  const lastLevelAtRef = useRef(0);
  const pushLevel = useCallback((level: number) => {
    const now = Date.now();
    if (now - lastLevelAtRef.current < 75) return;
    lastLevelAtRef.current = now;
    setLevels(current => [...current.slice(-27), Math.max(0.06, Math.min(1, level))]);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const stopNative = useCallback(() => {
    for (const sub of subscriptionsRef.current) { try { sub.remove?.(); } catch { /* gone */ } }
    subscriptionsRef.current = [];
    const capture = liveCaptureRef.current;
    liveCaptureRef.current = null;
    nativeRef.current = null;
    readyRef.current = false;
    // The generation owns its captured engine and mode until late
    // initialization settles and teardown completes.
    if (capture) liveCleanupRef.current = capture.close();
  }, []);

  const closeSocket = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    try { socket?.close(); } catch { /* gone */ }
  }, []);

  const clearAudio = useCallback(() => {
    pcmChunksRef.current = [];
    pcmBytesRef.current = 0;
    sendBufferRef.current = [];
    sendBytesRef.current = 0;
    recordedPayloadRef.current = null;
  }, []);

  const discardRecordedUri = useCallback(async (uri: string) => {
    try {
      if (Platform.OS === 'web' && uri.startsWith('blob:')) { URL.revokeObjectURL(uri); return; }
      if (!uri.startsWith('file://')) return;
      const { File } = await import('expo-file-system');
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch { /* best effort; only our private recording */ }
  }, []);

  // A focus cleanup and unmount can both fire; do not release twice.
  const recordedCleanupRef = useRef<Promise<unknown> | null>(null);
  const cancelRecorded = useCallback(() => {
    if (recordedCleanupRef.current) return;
    const cleanup = recordedOperationRef.current.catch(() => undefined).then(async () => {
      const take = activeRecordedTakeRef.current;
      activeRecordedTakeRef.current = null;
      if (!take) return;
      try {
        await stopCoachDictation(take.recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }));
      } finally {
        const uri = readCoachDictationUri(take.recorder, take.uri);
        if (uri && uri !== take.priorUri) await discardRecordedUri(uri);
      }
    }).catch(() => undefined);
    recordedOperationRef.current = cleanup;
    recordedCleanupRef.current = cleanup;
    void cleanup.finally(() => {
      if (recordedCleanupRef.current === cleanup) recordedCleanupRef.current = null;
    });
  }, [discardRecordedUri]);

  const reset = useCallback(() => {
    generationRef.current += 1;
    cancelVoiceRequest();
    startRunRef.current = null;
    if (rerecordTimerRef.current) clearTimeout(rerecordTimerRef.current);
    rerecordTimerRef.current = null;
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    finishTimerRef.current = null;
    parseBusyRef.current = false;
    addedRef.current = false;
    editedRef.current = false;
    typedMealRef.current = false;
    clearTimer();
    closeSocket();
    stopNative();
    cancelRecorded();
    clearAudio();
    finalRef.current = '';
    interimRef.current = '';
    stoppingRef.current = false;
    liveFinishedRef.current = false;
    liveFailedRef.current = false;
    fallbackStartedRef.current = false;
    pendingActionRef.current = null;
    setStage('idle');
    setTranscript('');
    setEstimate(null);
    setEditing(false);
    setBusy(false);
    setError('');
    setSeconds(0);
    setLevels(Array.from({ length: 28 }, () => 0.08));
    setRecordingState('starting');
  }, [cancelRecorded, cancelVoiceRequest, clearAudio, clearTimer, closeSocket, stopNative]);

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    return () => {
      focusedRef.current = false;
      reset();
    };
  }, [reset]));

  useEffect(() => {
    const sub = AppState.addEventListener('change', value => {
      if (value === 'background' && (stage === 'listening' || startRunRef.current !== null || rerecordTimerRef.current !== null)) reset();
    });
    return () => sub.remove();
  }, [reset, stage]);

  const handleRecordedState = useCallback((metering: number | undefined, durationMillis: number) => {
    pushLevel(meteringToLevel(metering));
    setSeconds(Math.min(180, Math.floor((durationMillis || 0) / 1000)));
  }, [pushLevel]);

  const startTimer = useCallback((generation: number) => {
    clearTimer();
    startedAtRef.current = Date.now();
    setSeconds(0);
    timerRef.current = setInterval(() => {
      if (generation !== generationRef.current) return;
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setSeconds(Math.min(180, elapsed));
      if (elapsed < 2) pushLevel(0.16 + (Math.floor((Date.now() - startedAtRef.current) / 250) % 3) * 0.08);
      if (elapsed >= 180) void stopListeningRef.current();
    }, 250);
  }, [clearTimer, pushLevel]);

  const transcribeRecorded = useCallback(async (generation: number) => {
    if (generation !== generationRef.current || fallbackStartedRef.current) return;
    fallbackStartedRef.current = true;
    const request = new AbortController();
    voiceRequestRef.current = request;
    pendingActionRef.current = 'transcribe';
    setStage('fallback');
    setBusy(true);
    setError('');
    try {
      let payload = recordedPayloadRef.current;
      if (!payload && pcmChunksRef.current.length) {
        payload = { audioBase64: pcm16ChunksToWavBase64(pcmChunksRef.current), mimeType: 'audio/wav' };
        recordedPayloadRef.current = payload;
      }
      if (!payload) throw new Error('No recording is available. Please record your meal again.');
      const heard = await transcribeVoiceMeal(payload, request.signal);
      if (generation !== generationRef.current || !focusedRef.current) return;
      finalRef.current = heard;
      interimRef.current = '';
      setTranscript(heard);
      setEditing(false);
      setStage('check');
      pendingActionRef.current = null;
      clearAudio();
      void hapticStrongSelection();
    } catch (caught) {
      if (generation !== generationRef.current || !focusedRef.current) return;
      setStage('offline');
      setError(caught instanceof Error ? caught.message : 'Voice transcription could not finish. Tap Retry.');
    } finally {
      if (voiceRequestRef.current === request) voiceRequestRef.current = null;
      if (generation === generationRef.current) {
        setBusy(false);
        fallbackStartedRef.current = false;
      }
    }
  }, [clearAudio]);

  const finishLive = useCallback((generation: number, forceFallback = false) => {
    if (generation !== generationRef.current || liveFinishedRef.current) return;
    liveFinishedRef.current = true;
    if (finishTimerRef.current) { clearTimeout(finishTimerRef.current); finishTimerRef.current = null; }
    clearTimer();
    stopNative();
    closeSocket();
    const heard = liveTranscriptText(finalRef.current, interimRef.current).trim();
    if (!forceFallback && heard) {
      finalRef.current = heard;
      interimRef.current = '';
      setTranscript(heard);
      setStage('check');
      setBusy(false);
      clearAudio();
      void hapticStrongSelection();
      return;
    }
    if (pcmChunksRef.current.length || recordedPayloadRef.current) {
      void transcribeRecorded(generation);
      return;
    }
    generationRef.current += 1;
    setRecordingState('starting');
    recordingStateRef.current = 'starting';
    setStage('idle');
    setBusy(false);
    setError('No meal was understood. Please record again.');
  }, [clearAudio, clearTimer, closeSocket, stopNative, transcribeRecorded]);

  const liveText = useMemo(() => liveTranscriptText(finalRef.current, interimRef.current), [transcript, stage]);
  const displayText = stage === 'listening' ? (liveText || transcript) : transcript;
  const mealLabel = MEALS.find(item => item.id === meal)?.label ?? 'Lunch';

  useEffect(() => () => {
    generationRef.current += 1;
    cancelVoiceRequest();
    if (rerecordTimerRef.current) { clearTimeout(rerecordTimerRef.current); rerecordTimerRef.current = null; }
    if (finishTimerRef.current) { clearTimeout(finishTimerRef.current); finishTimerRef.current = null; }
    clearTimer();
    stopNative();
    closeSocket();
    cancelRecorded();
  }, [cancelRecorded, cancelVoiceRequest, clearTimer, closeSocket, stopNative]);

  const flushMic = useCallback(() => {
    const socket = socketRef.current;
    if (!readyRef.current || !socket || socket.readyState !== WebSocket.OPEN || !sendBytesRef.current) return;
    if (liveSendBufferAction({
      bufferedBytes: 0, chunkBytes: 0, socketBufferedBytes: socket.bufferedAmount,
    }) === 'fallback') {
      // Socket is behind. Stop live words and keep the full recording
      // for recorded transcription instead of dropping the middle.
      liveFailedRef.current = true;
      readyRef.current = false;
      sendBufferRef.current = [];
      sendBytesRef.current = 0;
      closeSocket();
      return;
    }
    const joined = new Uint8Array(sendBytesRef.current);
    let offset = 0;
    for (const chunk of sendBufferRef.current) { joined.set(chunk, offset); offset += chunk.length; }
    sendBufferRef.current = [];
    sendBytesRef.current = 0;
    try { socket.send(JSON.stringify({ type: 'audio', data: bytesToBase64(joined) })); }
    catch {
      liveFailedRef.current = true;
      readyRef.current = false;
      closeSocket();
    }
  }, [closeSocket]);

  const markLiveUnavailable = useCallback((generation: number) => {
    if (generation !== generationRef.current || stoppingRef.current || liveFailedRef.current) return;
    // Live words are optional. A socket, upstream or interruption failure
    // must never stop the microphone: PCM keeps recording on the phone and
    // Stop transcribes the recorded audio instead.
    liveFailedRef.current = true;
    readyRef.current = false;
    closeSocket();
  }, [closeSocket]);

  const startLive = useCallback(async (generation: number) => {
    const current = () => generation === generationRef.current && focusedRef.current && AppState.currentState !== 'background';
    await liveCleanupRef.current.catch(() => undefined);
    if (!current()) return true;
    const nativeLoad = loadNativeAudio();
    const expoLoad = loadExpoAudio();
    if (nativeLoad.status !== 'ready' || expoLoad.status !== 'ready') return false;
    const token = await oracleSessionToken();
    if (!token || !current()) return false;
    const native = nativeLoad.audio;
    const expoAudio = expoLoad.audio;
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
    if (!capture) throw new Error('Another recording is active. Please try again.');
    liveCaptureRef.current = capture;
    nativeRef.current = native;
    let initialized;
    try { initialized = await capture.ready; }
    catch (error) {
      if (liveCaptureRef.current === capture) stopNative();
      throw error;
    }
    if (!current() || initialized === 'cancelled') {
      if (liveCaptureRef.current === capture) stopNative();
      else void capture.close();
      return true;
    }
    if (initialized === 'permission-denied') {
      stopNative();
      throw new Error('Microphone access was declined. Type your meal below instead.');
    }
    if (initialized !== 'ready') { stopNative(); return false; }
    const captureCurrent = () => current() && liveCaptureRef.current === capture && capture.isCurrent();
    const listen = (name: string, handler: (event: { data: unknown }) => void) =>
      registerCoachVoiceListener<{ data: unknown }>(captureCurrent,
        callback => native.addExpoTwoWayAudioEventListener(name, callback),
        sub => subscriptionsRef.current.push(sub),
        handler);
    try {
      listen('onMicrophoneData', event => {
        if (generation !== generationRef.current || stoppingRef.current) return;
        const data = event.data;
        const bytes = data instanceof Uint8Array ? data : Array.isArray(data) &&
          data.every(value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255)
          ? new Uint8Array(data as number[]) : null;
        if (!bytes?.length) return;
        const copy = new Uint8Array(bytes);
        if (pcmBytesRef.current < 16000 * 2 * 180) {
          pcmChunksRef.current.push(copy);
          pcmBytesRef.current += copy.length;
        }
        if (!liveFailedRef.current) {
          const action = liveSendBufferAction({
            bufferedBytes: sendBytesRef.current,
            chunkBytes: copy.length,
            socketBufferedBytes: socketRef.current?.bufferedAmount ?? 0,
          });
          if (action === 'fallback') {
            // Never drop middle audio and resume later. Live words stop.
            // The full PCM recording stays for recorded transcription.
            markLiveUnavailable(generation);
            sendBufferRef.current = [];
            sendBytesRef.current = 0;
          } else {
            sendBufferRef.current.push(copy);
            sendBytesRef.current += copy.length;
          }
        }
        pushLevel(pcm16WaveformLevel(copy));
        if (sendBytesRef.current >= 3200) flushMic();
      });
      listen('onInputVolumeLevelData', () => {
        // Waveform level is already driven (throttled) from onMicrophoneData.
      });
      listen('onAudioInterruption', event => {
        if (generation === generationRef.current && (event.data === 'began' || event.data === 'blocked')) {
          // The OS took the microphone. Keep the words already recorded and
          // transcribe those instead of showing Recording with a dead mic.
          liveFailedRef.current = true;
          readyRef.current = false;
          closeSocket();
          clearTimer();
          stopNative();
          if (pcmChunksRef.current.length) {
            stoppingRef.current = true;
            setRecordingState('analyzing');
            void transcribeRecorded(generation);
          } else {
            generationRef.current += 1;
            setRecordingState('starting');
            recordingStateRef.current = 'starting';
            setStage('idle');
            setBusy(false);
            setError('Recording was interrupted by another call or audio app. Please record again.');
          }
        }
      });
      if (!captureCurrent()) return true;
      if (native.toggleRecording(true) !== true) { stopNative(); return false; }
      if (!captureCurrent()) return true;
    } catch (error) {
      if (liveCaptureRef.current === capture) stopNative();
      throw error;
    }
    setRecordingState('recording');
    recordingStateRef.current = 'recording';
    setBusy(false);
    void hapticStrongSelection();
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${CALORIE_API_URL.replace(/^http/, 'ws')}/scanner/voice/live/socket`);
    } catch {
      stopNative();
      return false;
    }
    socketRef.current = socket;
    socket.onopen = () => {
      if (generation !== generationRef.current || socketRef.current !== socket) return;
      try { socket.send(JSON.stringify({ type: 'auth', token })); } catch { markLiveUnavailable(generation); }
    };
    socket.onmessage = event => {
      if (generation !== generationRef.current || socketRef.current !== socket) return;
      let payload: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(String(event.data));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        payload = parsed as Record<string, unknown>;
      } catch { return; }
      const type = String(payload.type || '');
      if (type === 'ready') {
        readyRef.current = true;
        flushMic();
        void hapticStrongSelection();
        return;
      }
      if (type === 'interim' && typeof payload.text === 'string') {
        interimRef.current = payload.text;
        setTranscript(liveTranscriptText(finalRef.current, interimRef.current));
        return;
      }
      if (type === 'final' && typeof payload.text === 'string') {
        finalRef.current = appendFinalTranscript(finalRef.current, payload.text);
        interimRef.current = '';
        setTranscript(finalRef.current);
        return;
      }
      if (type === 'ended') {
        if (typeof payload.transcript === 'string' && payload.transcript.trim()) {
          finalRef.current = appendFinalTranscript(finalRef.current, payload.transcript);
        }
        if (stoppingRef.current) finishLive(generation, false);
        else markLiveUnavailable(generation);
        return;
      }
      if (type === 'error') markLiveUnavailable(generation);
    };
    socket.onerror = () => { if (socketRef.current === socket) markLiveUnavailable(generation); };
    socket.onclose = () => { if (socketRef.current === socket) markLiveUnavailable(generation); };
    return true;
  }, [clearTimer, closeSocket, finishLive, flushMic, markLiveUnavailable, pushLevel, stopNative, transcribeRecorded]);

  const startRecorded = useCallback(async (generation: number) => {
    const current = () => generation === generationRef.current && focusedRef.current && AppState.currentState !== 'background';
    await liveCleanupRef.current.catch(() => undefined);
    if (!current()) return;
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!current()) return;
    if (!permission.granted) throw new Error('Microphone access was declined. Type your meal below instead.');
    if (!await waitForRoomRecordingForeground(() => AppState.currentState === 'active', current)) {
      if (current()) throw new Error('Return to the app and retry voice recording.');
      return;
    }
    // Reset may run while Android prepares MediaRecorder. Serialize release
    // before the next start, and release even when record() was never called.
    const start = recordedOperationRef.current.catch(() => undefined).then(async () => {
      if (!current()) return false;
      const take = { recorder, priorUri: readCoachDictationUri(recorder), uri: null as string | null };
      const started = await startCoachDictation(recorder,
        () => setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
        () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }),
        () => current() && AppState.currentState === 'active',
        {
          prepare: async () => {
            await recorder.prepareToRecordAsync(Platform.OS === 'ios'
              ? { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true } : undefined);
            take.uri = readCoachDictationUri(recorder);
          },
          discardPrepared: async () => {
            const uri = readCoachDictationUri(recorder, take.uri);
            if (uri && uri !== take.priorUri) await discardRecordedUri(uri);
          },
        });
      if (started) activeRecordedTakeRef.current = take;
      return started;
    });
    recordedOperationRef.current = start;
    const started = await start;
    if (generation !== generationRef.current || !focusedRef.current || AppState.currentState === 'background') return;
    if (!started) throw new Error('Voice recording could not start. Please try again.');
    setRecordingState('recording');
    recordingStateRef.current = 'recording';
    setBusy(false);
    void hapticStrongSelection();
  }, [discardRecordedUri, recorder]);

  const startListening = useCallback(async () => {
    if (!focusedRef.current || AppState.currentState !== 'active' || startRunRef.current !== null) return;
    void hapticStrongSelection();
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    cancelVoiceRequest();
    startRunRef.current = generation;
    typedMealRef.current = false;
    clearAudio();
    finalRef.current = '';
    interimRef.current = '';
    stoppingRef.current = false;
    liveFinishedRef.current = false;
    liveFailedRef.current = false;
    fallbackStartedRef.current = false;
    pendingActionRef.current = null;
    setTranscript('');
    setEstimate(null);
    setError('');
    setBusy(true);
    setPermissionBlocked(false);
    setRecordingState('starting');
    recordingStateRef.current = 'starting';
    setStage('listening');
    setLevels(Array.from({ length: 28 }, () => 0.08));
    startTimer(generation);
    try {
      await recordedOperationRef.current.catch(() => undefined);
      if (generation !== generationRef.current) return;
      const settings = await getScannerSettings().catch(() => null);
      if (generation !== generationRef.current) return;
      // An OpenAI compatible provider has no transcription model here.
      // Stop before recording instead of sending the voice to the
      // server scanner in silence. Typed meals still use the provider.
      if (settings?.mode === 'openai') throw new Error(OPENAI_VOICE_RECORDING_ERROR);
      const canLive = Platform.OS !== 'web' && settings?.mode === 'proxy';
      let liveStarted = false;
      if (canLive) {
        try { liveStarted = await startLive(generation); } catch (caught) {
          if (caught instanceof Error && caught.message.includes('Microphone access')) throw caught;
          liveStarted = false;
        }
      }
      if (generation !== generationRef.current) return;
      setLiveMode(liveStarted);
      if (!liveStarted) await startRecorded(generation);
    } catch (caught) {
      if (generation !== generationRef.current) return;
      clearTimer();
      stopNative();
      closeSocket();
      setStage('idle');
      setRecordingState('starting');
      recordingStateRef.current = 'starting';
      setPermissionBlocked(caught instanceof Error && caught.message.includes('Microphone access'));
      setError(caught instanceof Error ? caught.message : 'Voice logging could not start. Type your meal below.');
    } finally {
      if (startRunRef.current === generation) startRunRef.current = null;
      if (generation === generationRef.current && (recordingStateRef.current as string) !== 'recording') setBusy(false);
    }
  }, [cancelVoiceRequest, clearAudio, clearTimer, closeSocket, startLive, startRecorded, startTimer, stopNative]);

  const stopListening = useCallback(async () => {
    if (stage !== 'listening' || stoppingRef.current) return;
    stoppingRef.current = true;
    setRecordingState('analyzing');
    setBusy(true);
    const generation = generationRef.current;
    clearTimer();
    void hapticStrongSelection();
    const finishFailedLive = async () => {
      stopNative();
      if (pcmChunksRef.current.length || recordedPayloadRef.current) {
        await transcribeRecorded(generation);
        return;
      }
      const heard = liveTranscriptText(finalRef.current, interimRef.current).trim();
      if (heard) {
        finalRef.current = heard;
        interimRef.current = '';
        setTranscript(heard);
        setStage('check');
        setBusy(false);
        clearAudio();
        void hapticStrongSelection();
        return;
      }
      closeSocket();
      generationRef.current += 1;
      setRecordingState('starting');
      recordingStateRef.current = 'starting';
      setStage('idle');
      setBusy(false);
      setError('No meal was understood. Please record again.');
    };
    if (liveMode && liveFailedRef.current) {
      await finishFailedLive();
      return;
    }
    if (liveMode) {
      flushMic();
      if (liveFailedRef.current) {
        await finishFailedLive();
        return;
      }
      let endSent = false;
      try {
        if (readyRef.current && socketRef.current?.readyState === WebSocket.OPEN) {
          socketRef.current.send(JSON.stringify({ type: 'audio_end' }));
          endSent = true;
        }
      } catch { endSent = false; }
      stopNative();
      if (!endSent) {
        liveFinishedRef.current = true;
        if (finishTimerRef.current) { clearTimeout(finishTimerRef.current); finishTimerRef.current = null; }
        closeSocket();
        const heard = liveTranscriptText(finalRef.current, interimRef.current).trim();
        if (pcmChunksRef.current.length || recordedPayloadRef.current) {
          await transcribeRecorded(generation);
        } else if (heard) {
          finalRef.current = heard;
          interimRef.current = '';
          setTranscript(heard);
          setStage('check');
          setBusy(false);
          clearAudio();
          void hapticStrongSelection();
        } else {
          generationRef.current += 1;
          setRecordingState('starting');
          recordingStateRef.current = 'starting';
          setStage('idle');
          setBusy(false);
          setError('No meal was understood. Please record again.');
        }
        return;
      }
      setStage('fallback');
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      finishTimerRef.current = setTimeout(() => {
        finishTimerRef.current = null;
        if (generation === generationRef.current) finishLive(generation, false);
      }, 2200);
      return;
    }
    try {
      const stop = recordedOperationRef.current.catch(() => undefined).then(async () => {
        const take = activeRecordedTakeRef.current;
        activeRecordedTakeRef.current = null;
        if (!take) throw new Error('No recording is available. Please record your meal again.');
        let uri: string | null = null;
        try {
          await stopCoachDictation(take.recorder, () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }));
          uri = readCoachDictationUri(take.recorder, take.uri);
          if (!uri || uri === take.priorUri) throw new Error('No recording is available. Please record your meal again.');
          if (generation !== generationRef.current) return null;
          const readRequest = new AbortController();
          voiceRequestRef.current = readRequest;
          try {
            return await audioUriToPayload(uri, undefined, readRequest.signal);
          } finally {
            if (voiceRequestRef.current === readRequest) voiceRequestRef.current = null;
          }
        } finally {
          const recordedUri = uri ?? readCoachDictationUri(take.recorder, take.uri);
          if (recordedUri && recordedUri !== take.priorUri) await discardRecordedUri(recordedUri);
        }
      });
      // Keep the conversion and deletion serialized with the next recorder start.
      recordedOperationRef.current = stop;
      const payload = await stop;
      if (!payload || generation !== generationRef.current) return;
      recordedPayloadRef.current = payload;
      await transcribeRecorded(generation);
    } catch (caught) {
      if (generation !== generationRef.current) return;
      setBusy(false);
      if (!pcmChunksRef.current.length && !recordedPayloadRef.current) {
        generationRef.current += 1;
        setRecordingState('starting');
        recordingStateRef.current = 'starting';
        setStage('idle');
        setError(caught instanceof Error ? caught.message : 'The recording could not be read. Please record again.');
      } else {
        setStage('offline');
        setError(caught instanceof Error ? caught.message : 'The recording could not be read. Tap Retry.');
      }
    }
  }, [clearAudio, clearTimer, closeSocket, discardRecordedUri, finishLive, flushMic, liveMode, stage, stopNative, transcribeRecorded]);
  const stopListeningRef = useRef(stopListening);
  stopListeningRef.current = stopListening;

  const parseTranscript = useCallback(async () => {
    const text = transcript.trim();
    if (!text || busy || parseBusyRef.current) return;
    parseBusyRef.current = true;
    Keyboard.dismiss();
    const generation = generationRef.current;
    const request = new AbortController();
    voiceRequestRef.current = request;
    pendingActionRef.current = 'parse';
    setBusy(true);
    setError('');
    void hapticStrongSelection();
    try {
      const result = await estimateVoiceMeal({ text, correction: !typedMealRef.current && editedRef.current, ...(typedMealRef.current ? { typedMeal: true } : {}) }, request.signal);
      if (generation !== generationRef.current || !focusedRef.current) return;
      setEstimate(result);
      setTranscript(result.transcript || text);
      setStage('ingredients');
      pendingActionRef.current = null;
      clearAudio();
    } catch (caught) {
      if (generation !== generationRef.current || !focusedRef.current) return;
      setStage('offline');
      setError(caught instanceof Error ? caught.message : 'Gemma could not check this meal. Tap Retry.');
    } finally {
      if (voiceRequestRef.current === request) voiceRequestRef.current = null;
      if (generation === generationRef.current) {
        parseBusyRef.current = false;
        setBusy(false);
      }
    }
  }, [busy, clearAudio, transcript]);

  const retry = useCallback(() => {
    if (voiceRequestRef.current || parseBusyRef.current || fallbackStartedRef.current) return;
    void hapticStrongSelection();
    if (pendingActionRef.current === 'parse' && transcript.trim()) {
      setStage('check');
      void parseTranscript();
      return;
    }
    fallbackStartedRef.current = false;
    void transcribeRecorded(generationRef.current);
  }, [parseTranscript, transcribeRecorded, transcript]);

  const foodFromEstimate = useCallback((result: ScannerEstimate): Food => {
    const typedMeal = typedMealRef.current;
    const food = foodFromScannerEstimate(result, { kind: typedMeal ? 'text' : 'voice' });
    return {
      ...food,
      id: `voice-${Date.now()}`,
      ...(!typedMeal ? { transcript: result.transcript || transcript } : {}),
      ...(result.brand && food.scanFoodType !== 'mixed' && food.scanFoodType !== 'home_meal'
        ? { category: 'Packaged food' }
        : {}),
      ...(!typedMeal && result.source_name && result.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts') ? { sourceName: result.source_name } : {}),
    };
  }, [transcript]);

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ color: C.text, fontSize: 22, lineHeight: 28, fontWeight: '900', flex: 1 }}>Log food by voice</Text>
      <View style={{ borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, paddingHorizontal: 12, paddingVertical: 7 }}>
        <Text style={{ color: C.blue, fontSize: 13, fontWeight: '900' }}>Hindi · English</Text>
      </View>
    </View>
  );
  const waveform = (
    <View accessibilityLabel="Voice waveform" style={{ height: 82, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      {levels.map((level, index) => (
        <View key={index} style={{
          width: 6, height: Math.max(10, Math.round(level * 72)), borderRadius: 999,
          backgroundColor: index % 3 === 0 ? C.orange : C.purple, opacity: 0.55 + level * 0.45,
        }} />
      ))}
    </View>
  );

  if (stage === 'listening') {
    return <Card style={{ gap: 16 }}>
      {!liveMode && recordingState === 'recording' && <RecordedFallbackRecorderState recorder={recorder} onRecorderState={handleRecordedState} />}
      {header}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View style={{ width: 13, height: 13, borderRadius: 999, backgroundColor: C.red }} />
        <Text accessibilityLiveRegion="polite" style={{ color: C.text, fontSize: 17, fontWeight: '900', flex: 1 }}>{recordingState === 'starting' ? 'Starting recording…' : 'Recording · Listening… words appear live'}</Text>
        <Text style={{ color: C.muted, fontSize: 17, fontWeight: '900' }}>{formatVoiceTimer(seconds)}</Text>
      </View>
      <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, padding: 16, gap: 8, minHeight: 118 }}>
        <Text style={s.sub}>What you said</Text>
        <Text accessibilityLiveRegion="polite" style={{ color: C.text, fontSize: 24, lineHeight: 31, fontWeight: '900' }}>
          {displayText || (recordingState === 'starting' ? 'Getting the microphone ready…' : 'Speak now. Words will appear here.')}{displayText ? ' ▌' : ''}
        </Text>
        <Text style={s.sub}>Mixed Hindi and English works too.</Text>
      </View>
      {waveform}
      <Text style={[s.sub, { textAlign: 'center' }]}>Gemini Transcribe Live writes the words.{'\n'}GPT-6 Luna then finds food and quantity. Branded items are searched on Exa.</Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button title="✕  Cancel" secondary style={{ flex: 1 }} onPress={reset} />
        <Button title="■  Stop" disabled={recordingState !== 'recording'} style={{ flex: 1.25 }} onPress={() => void stopListening()} />
      </View>
      <Text style={[s.sub, { textAlign: 'center' }]}>{recordingState === 'starting' ? 'Recording will start in a moment. Cancel anytime.' : 'Recording confirmed. Tap Stop when you finish speaking.'}</Text>
    </Card>;
  }

  if (stage === 'fallback' || stage === 'offline') {
    return <Card style={{ gap: 16 }}>
      {header}
      <Text accessibilityLiveRegion="polite" style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>{stage === 'fallback' ? (busy ? 'Analyzing recording…' : 'If live words pause') : 'Offline'}</Text>
      <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.orange, backgroundColor: C.cardInner, padding: 16, gap: 7 }}>
        <Text style={{ color: C.orange, fontSize: 17, fontWeight: '900' }}>{busy ? 'Checking your words' : '⚠ Live transcription paused'}</Text>
        <Text style={s.sub}>{busy ? 'Analyzing the recording now. Nothing is logged until you confirm the words and ingredients.' : 'Your recording is safe on this phone. We will transcribe the recorded audio instead. No need to speak again.'}</Text>
        {busy && <ActivityIndicator color={C.orange} />}
      </View>
      {stage === 'offline' && <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, padding: 16, gap: 7 }}>
        <Text style={{ color: C.red, fontSize: 17, fontWeight: '900' }}>Offline</Text>
        <Text style={s.sub}>Voice logging needs internet. Your words stay here. Tap Retry when you are back online. Nothing fake is added.</Text>
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      </View>}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button title="✕  Cancel" secondary style={{ flex: 1 }} onPress={reset} />
        <Button title="↺  Retry" disabled={busy} style={{ flex: 1.25 }} onPress={retry} />
      </View>
    </Card>;
  }

  if (stage === 'check') {
    return <Card style={{ gap: 16 }}>
      {header}
      <Text style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>Check the words</Text>
      <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, padding: 16, gap: 12 }}>
        <Text style={s.sub}>{typedMealRef.current ? 'Your meal' : 'What AI heard'}</Text>
        {editing ? <TextInput
          accessibilityLabel="Edit transcript"
          multiline
          maxLength={2000}
          value={transcript}
          onChangeText={value => { editedRef.current = true; setTranscript(value); }}
          style={[s.input, { minHeight: 82, fontSize: 20, lineHeight: 27, fontWeight: '800' }]}
          placeholderTextColor={C.muted}
          selectionColor={C.orange}
          cursorColor={C.orange}
        /> : <Text style={{ color: C.text, fontSize: 23, lineHeight: 30, fontWeight: '900' }}>{transcript}</Text>}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Edit transcript" onPress={() => { void hapticStrongSelection(); setEditing(value => !value); }}
          style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, borderWidth: 1, borderColor: C.orange, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Pencil color={C.orange} size={15} />
          <Text style={{ color: C.orange, fontSize: 13, fontWeight: '900' }}>Edit transcript</Text>
        </FeedbackPressable>
      </View>
      <Text style={s.sub}>Wrong word? Edit it before checking.{'\n'}Nothing is logged until you confirm.</Text>
      <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, padding: 16, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          {busy ? <ActivityIndicator color={C.green} /> : <Check color={C.green} size={19} />}
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>{busy ? 'Gemma is checking ingredients…' : 'Gemma will check ingredients'}</Text>
        </View>
        <Text style={s.sub}>Every food and quantity gets its own row.</Text>
      </View>
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button title="↺  Re-record" secondary disabled={busy} style={{ flex: 1 }} onPress={() => {
          reset();
          if (rerecordTimerRef.current) clearTimeout(rerecordTimerRef.current);
          rerecordTimerRef.current = setTimeout(() => {
            rerecordTimerRef.current = null;
            if (focusedRef.current && AppState.currentState === 'active') void startListening();
          }, 80);
        }} />
        <Button title="Use this  →" disabled={busy || !transcript.trim()} style={{ flex: 1.25 }} onPress={() => void parseTranscript()} />
      </View>
      <Text style={[s.sub, { textAlign: 'center' }]}>Same parser as text and photo.{'\n'}No ingredient dropped or counted once.</Text>
    </Card>;
  }

  if (stage === 'ingredients' && estimate) {
    const food = foodFromEstimate(estimate);
    return <Card style={{ gap: 14 }}>
      {header}
      <IngredientBreakdown
        food={food}
        multiplier={1}
        draft={{
          calories: estimate.estimated_calories,
          protein: estimate.protein_g,
          carbs: estimate.carbs_g,
          fat: estimate.fat_g,
          fiber: estimate.fiber_g,
          sugar: estimate.sugar_g,
        }}
      />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {MEALS.map(item => {
          const selected = meal === item.id;
          return <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected }}
            onPress={() => { void hapticStrongSelection(); onMealChange(item.id); }}
            style={{ flex: 1, minHeight: 44, borderRadius: 999, borderWidth: 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.orange : C.cardInner, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
            <Text numberOfLines={1} style={{ color: selected ? C.onAccent : C.muted, fontSize: 13, fontWeight: '900' }}>{item.label}</Text>
          </FeedbackPressable>;
        })}
      </View>
      {!!food.needsPackWeight && <Text accessibilityRole="alert" style={s.sub}>Pack weight is not proven yet. Check the back label in the full preview before adding.</Text>}
      <Button title={food.needsPackWeight ? 'Check pack weight first' : `+ Add to ${mealLabel}`} onPress={() => {
        if (addedRef.current) return;
        addedRef.current = true;
        void hapticStrongSelection();
        if (food.needsPackWeight) { onPreview(food); reset(); return; }
        onAdd(food, meal);
        reset();
      }} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Edit words" secondary style={{ flex: 1 }} onPress={() => setStage('check')} />
        <Button title="More options" secondary style={{ flex: 1 }} onPress={() => { onPreview(food); reset(); }} />
      </View>
    </Card>;
  }

  return <Card style={{ gap: 16 }}>
    {header}
    <Text style={s.sub}>Speak Hindi, English or both. Words appear live. You check the words and ingredients before anything is logged.</Text>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Record meal" accessibilityState={{ busy }} disabled={busy} onPressIn={() => void hapticStrongSelection()} onPress={() => void startListening()}
      style={{ minHeight: 58, borderRadius: 999, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 9, opacity: busy ? 0.65 : 1 }}>
      {busy ? <ActivityIndicator color={C.onAccent} /> : <Mic color={C.onAccent} size={21} />}
      <Text style={{ color: C.onAccent, fontSize: 17, fontWeight: '900' }}>Record meal</Text>
    </FeedbackPressable>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ height: 1, backgroundColor: C.line, flex: 1 }} />
      <Text style={s.sub}>or type it</Text>
      <View style={{ height: 1, backgroundColor: C.line, flex: 1 }} />
    </View>
    <TextInput
      accessibilityLabel="Meal description"
      multiline
      maxLength={2000}
      placeholder="100gm paneer and 3 banana"
      placeholderTextColor={C.muted}
      value={typed}
      onChangeText={setTyped}
      style={[s.input, { minHeight: 88 }]}
      selectionColor={C.orange}
      cursorColor={C.orange}
    />
    <Button title="Check typed meal" secondary disabled={busy || !typed.trim()} onPress={() => {
      void hapticStrongSelection();
      Keyboard.dismiss();
      typedMealRef.current = true;
      finalRef.current = typed.trim();
      editedRef.current = false;
      setTranscript(typed.trim());
      setStage('check');
    }} />
    {!!error && <View style={{ borderRadius: 18, borderWidth: 1, borderColor: C.red, backgroundColor: C.cardInner, padding: 14, gap: 10 }}>
      <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="↺  Try again" secondary style={{ flex: 1 }} onPress={() => void startListening()} />
        {permissionBlocked && <Button title="Open Settings" secondary style={{ flex: 1 }} onPress={() => void Linking.openSettings()} />}
      </View>
    </View>}
  </Card>;
}
