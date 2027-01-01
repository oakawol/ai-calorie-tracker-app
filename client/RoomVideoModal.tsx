import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Linking,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Check from 'lucide-react-native/icons/check';
import Download from 'lucide-react-native/icons/download';
import Pause from 'lucide-react-native/icons/pause';
import Play from 'lucide-react-native/icons/play';
import X from 'lucide-react-native/icons/x';
import GuardedBlurView from './GuardedBlurView';
import type { RoomVideoSaveProgress } from '../shared/roomVideoSave';
import { roomVideoSizeLabel } from '../shared/roomVideoSave';
import {
  formatRoomVideoTime,
  nextRoomVideoSpeed,
  roomVideoSeekTime,
  type RoomVideoSpeed,
} from '../shared/roomVideoPlayback';
import { roomMediaCachedUriSync, roomVideoSource, type RoomMessage } from '../src/lib/roomChat';
import { startRoomVideoSave, type RoomVideoSaveTask } from '../src/lib/roomVideoActions';
import { hapticButtonPress, hapticStrongSelection } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';
import { createChatMediaSession } from './chatMediaSession';

type SaveState = 'idle' | 'saving' | 'saved' | 'saved-preview' | 'permission' | 'error';
type VideoModule = typeof import('expo-video');
type VideoSource = { uri: string; headers: Record<string, string> };

const RoomVideoTimeline = React.memo(function RoomVideoTimeline({
  player,
  durationFallbackSeconds,
  playing,
  scrubbingRef,
  onTogglePlayback,
  onBufferingChange,
}: {
  player: ReturnType<VideoModule['useVideoPlayer']>;
  durationFallbackSeconds: number;
  playing: boolean;
  scrubbingRef: React.MutableRefObject<boolean>;
  onTogglePlayback: () => void;
  onBufferingChange: (stalled: boolean) => void;
}) {
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationFallbackSeconds);
  const [bufferedPosition, setBufferedPosition] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const scrubPositionRef = useRef(0);
  const trackWidthRef = useRef(0);
  const lastSeekAtRef = useRef(0);
  const lastStalledRef = useRef(false);

  const lastDurationRef = useRef(durationFallbackSeconds);
  const syncDuration = useCallback(() => {
    const nativeDuration = player.duration;
    const nextDuration = Number.isFinite(nativeDuration) && nativeDuration > 0
      ? nativeDuration : durationFallbackSeconds;
    if (nextDuration !== lastDurationRef.current) {
      lastDurationRef.current = nextDuration;
      setDuration(nextDuration);
    }
    return nextDuration;
  }, [durationFallbackSeconds, player]);

  useEffect(() => {
    // Metadata may arrive after playback starts (or while paused).
    // Reset only for a different player, not for a fallback duration update.
    const nativeTime = player.currentTime;
    const nativeBuffered = player.bufferedPosition;
    setCurrentTime(Number.isFinite(nativeTime) ? Math.max(0, nativeTime) : 0);
    setBufferedPosition(Number.isFinite(nativeBuffered) ? Math.max(0, nativeBuffered) : 0);
    if (lastStalledRef.current) {
      lastStalledRef.current = false;
      onBufferingChange(false);
    }
  }, [onBufferingChange, player]);
  useEffect(() => { syncDuration(); }, [syncDuration]);

  useEffect(() => {
    const subscriptions = [
      player.addListener('statusChange', ({ status: nextStatus }) => {
        syncDuration();
        if (nextStatus === 'error' || nextStatus === 'idle' || nextStatus === 'loading') {
          if (lastStalledRef.current) {
            lastStalledRef.current = false;
            onBufferingChange(false);
          }
        }
      }),
      player.addListener('timeUpdate', ({ currentTime: nextTime, bufferedPosition: nextBuffered }) => {
        // Keep non-finite native samples out of percentage styles.
        if (!scrubbingRef.current && Number.isFinite(nextTime)) setCurrentTime(Math.max(0, nextTime));
        if (Number.isFinite(nextBuffered)) {
          const buffered = Math.max(0, nextBuffered);
          setBufferedPosition(prev => Math.abs(prev - buffered) < 0.2 ? prev : buffered);
        }
        const nextDur = syncDuration();
        const stalled = Number.isFinite(nextTime) && Number.isFinite(nextBuffered)
          && nextDur > 0 && nextTime < nextDur - 0.5 && nextBuffered >= 0 && nextBuffered < nextTime + 0.2;
        if (stalled !== lastStalledRef.current) {
          lastStalledRef.current = stalled;
          onBufferingChange(stalled);
        }
      }),
      player.addListener('playToEnd', () => {
        setCurrentTime(syncDuration());
        if (lastStalledRef.current) {
          lastStalledRef.current = false;
          onBufferingChange(false);
        }
      }),
    ];
    return () => { subscriptions.forEach(subscription => subscription.remove()); };
  }, [onBufferingChange, player, scrubbingRef, syncDuration]);

  const updateScrub = useCallback((event: GestureResponderEvent, commit: boolean, start = false) => {
    if (!start && !scrubbingRef.current) return false;
    const width = trackWidthRef.current;
    const x = event.nativeEvent.locationX;
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(x)) return false;
    const nativeDuration = player.duration;
    const safeDuration = Number.isFinite(nativeDuration) && nativeDuration > 0 ? nativeDuration : duration;
    if (!Number.isFinite(safeDuration) || safeDuration <= 0) return false;
    if (start) {
      scrubbingRef.current = true;
      setScrubbing(true);
      void hapticStrongSelection();
    }
    const fraction = x / width;
    const nextTime = roomVideoSeekTime(fraction, safeDuration);
    scrubPositionRef.current = nextTime;
    setScrubTime(nextTime);
    setCurrentTime(nextTime);
    const now = Date.now();
    if (commit || now - lastSeekAtRef.current >= 90) {
      lastSeekAtRef.current = now;
      player.currentTime = nextTime;
    }
    return true;
  }, [duration, player, scrubbingRef]);

  const beginScrub = useCallback((event: GestureResponderEvent) => {
    updateScrub(event, true, true);
  }, [updateScrub]);

  const cancelScrub = useCallback(() => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubbing(false);
    player.currentTime = scrubPositionRef.current;
  }, [player, scrubbingRef]);

  const finishScrub = useCallback((event: GestureResponderEvent) => {
    if (!scrubbingRef.current) return;
    if (!updateScrub(event, true)) {
      cancelScrub();
      return;
    }
    scrubbingRef.current = false;
    setScrubbing(false);
    void hapticStrongSelection();
  }, [cancelScrub, scrubbingRef, updateScrub]);

  const shownTime = scrubbing ? scrubTime : currentTime;
  const progressFraction = duration > 0 ? Math.min(1, Math.max(0, shownTime / duration)) : 0;
  const bufferedFraction = duration > 0 ? Math.min(1, Math.max(0, bufferedPosition / duration)) : 0;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <FeedbackPressable
        accessibilityLabel={playing ? 'Pause video' : 'Play video'}
        onPress={onTogglePlayback}
        style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center' }}
      >
        {playing ? <Pause size={20} color="#FFFFFF" fill="#FFFFFF" /> : <Play size={20} color="#FFFFFF" fill="#FFFFFF" />}
      </FeedbackPressable>
      <Text style={{ minWidth: 38, color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
        {formatRoomVideoTime(shownTime)}
      </Text>
      <View
        accessibilityLabel="Video seek bar"
        onLayout={(event: LayoutChangeEvent) => { trackWidthRef.current = event.nativeEvent.layout.width; }}
        onTouchStart={beginScrub}
        onTouchMove={event => updateScrub(event, false)}
        onTouchEnd={finishScrub}
        onTouchCancel={cancelScrub}
        style={{ flex: 1, height: 38, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.38)', overflow: 'hidden' }}>
          <View style={{ width: `${bufferedFraction * 100}%`, height: '100%', backgroundColor: 'rgba(255,255,255,0.62)' }} />
          <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${progressFraction * 100}%`, backgroundColor: '#FFA637' }} />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${progressFraction * 100}%`,
            width: scrubbing ? 18 : 14,
            height: scrubbing ? 18 : 14,
            borderRadius: 9,
            backgroundColor: '#FFFFFF',
            transform: [{ translateX: scrubbing ? -9 : -7 }],
          }}
        />
      </View>
      <Text style={{ minWidth: 38, color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
        {formatRoomVideoTime(duration)}
      </Text>
    </View>
  );
});

const VideoPlayer = React.memo(function VideoPlayer({ source, module, durationFallbackSeconds, bottomInset, scrubbingRef, onRetrySource }: {
  source: VideoSource;
  module: VideoModule;
  durationFallbackSeconds: number;
  bottomInset: number;
  scrubbingRef: React.MutableRefObject<boolean>;
  onRetrySource: () => Promise<VideoSource>;
}) {
  const { VideoView, useVideoPlayer } = module;
  const player = useVideoPlayer(source, instance => {
    instance.loop = false;
    instance.preservesPitch = true;
    instance.timeUpdateEventInterval = 0.25;
    instance.bufferOptions = {
      preferredForwardBufferDuration: 30,
      waitsToMinimizeStalling: true,
      minBufferForPlayback: 2.5,
      prioritizeTimeOverSizeThreshold: true,
    };
    instance.play();
  });
  // Expo's playingChange reports actual AVPlayer playback; buffering
  // is false even when play is still requested. Keep the tap intent
  // separately so pause always works while the network catches up.
  const [playing, setPlaying] = useState(true);
  const [status, setStatus] = useState(player.status);
  const [bufferStalled, setBufferStalled] = useState(false);
  const [speed, setSpeed] = useState<RoomVideoSpeed>(1);
  const [speedFlash, setSpeedFlash] = useState<RoomVideoSpeed | null>(null);
  const [centerIcon, setCenterIcon] = useState<'play' | 'pause' | null>(null);
  const playingRef = useRef(true);
  const speedRef = useRef<RoomVideoSpeed>(1);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playerLifecycleRef = useRef(0);
  const retryingRef = useRef(false);
  useLayoutEffect(() => {
    playerLifecycleRef.current += 1;
    retryingRef.current = false;
    setBufferStalled(false);
    return () => {
      playerLifecycleRef.current += 1;
      retryingRef.current = false;
      scrubbingRef.current = false;
    };
  }, [player, scrubbingRef]);

  const showFlash = useCallback((nextSpeed: RoomVideoSpeed | null, icon: 'play' | 'pause' | null) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setSpeedFlash(nextSpeed);
    setCenterIcon(icon);
    const timer = setTimeout(() => {
      if (flashTimerRef.current !== timer) return;
      flashTimerRef.current = null;
      setSpeedFlash(null);
      setCenterIcon(null);
    }, 650);
    flashTimerRef.current = timer;
  }, []);

  useEffect(() => () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = null;
  }, []);

  useEffect(() => {
    const subscriptions = [
      player.addListener('statusChange', ({ status: nextStatus }) => {
        setStatus(nextStatus);
        if (nextStatus === 'error') {
          playingRef.current = false;
          setPlaying(false);
          setBufferStalled(false);
        }
      }),
      player.addListener('playToEnd', () => {
        playingRef.current = false;
        setPlaying(false);
      }),
    ];
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      // The native SDK suspends this player in background and does
      // not replay it on foreground. Match that explicit lifecycle
      // stop; unlike a buffer wait, it really needs another play tap.
      playingRef.current = false;
      setPlaying(false);
      try { player.pause(); } catch { /* Native cleanup may already have paused it. */ }
    });
    return () => { subscriptions.forEach(subscription => subscription.remove()); appState.remove(); };
  }, [player]);

  const togglePlayback = useCallback(() => {
    void hapticStrongSelection();
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      player.pause();
      showFlash(null, 'pause');
      return;
    }
    const safeDuration = player.duration > 0 ? player.duration : durationFallbackSeconds;
    if (safeDuration > 0 && player.currentTime >= safeDuration - 0.08) {
      player.currentTime = 0;
    }
    playingRef.current = true;
    setPlaying(true);
    player.playbackRate = speedRef.current;
    player.play();
    showFlash(null, 'play');
  }, [durationFallbackSeconds, player, showFlash]);

  const cycleSpeed = useCallback(() => {
    void hapticStrongSelection();
    const nextSpeed = nextRoomVideoSpeed(speedRef.current);
    speedRef.current = nextSpeed;
    setSpeed(nextSpeed);
    if (playingRef.current) player.playbackRate = nextSpeed;
    showFlash(nextSpeed, null);
  }, [player, showFlash]);

  const handleBufferingChange = useCallback((stalled: boolean) => {
    setBufferStalled(stalled);
  }, []);

  const retryPlayback = useCallback(() => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    const lifecycle = playerLifecycleRef.current;
    const isCurrent = () => playerLifecycleRef.current === lifecycle;
    void hapticStrongSelection();
    setStatus('loading');
    setBufferStalled(false);
    playingRef.current = true;
    setPlaying(true);
    void (async () => {
      try {
        const nextSource = await onRetrySource().catch(() => source);
        if (!isCurrent()) return;
        await player.replaceAsync(nextSource);
        if (!isCurrent()) return;
        player.playbackRate = speedRef.current;
        if (playingRef.current) player.play();
        else player.pause();
      } catch {
        if (isCurrent()) {
          setStatus('error');
          playingRef.current = false;
          setPlaying(false);
        }
      } finally {
        if (isCurrent()) retryingRef.current = false;
      }
    })();
  }, [onRetrySource, player, source]);

  const buffering = playing && (status === 'loading' || bufferStalled);

  return (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <VideoView
        player={player}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        contentFit="contain"
        nativeControls={false}
        requiresLinearPlayback={false}
      />
      <FeedbackPressable
        accessibilityLabel={playing ? 'Pause video' : 'Play video'}
        onPress={togglePlayback}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      />

      {(speedFlash || centerIcon) && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ minWidth: 76, height: 76, borderRadius: 38, paddingHorizontal: 18, backgroundColor: 'rgba(0,0,0,0.62)', alignItems: 'center', justifyContent: 'center' }}>
            {speedFlash ? (
              <Text style={{ color: '#FFFFFF', fontSize: 28, lineHeight: 34, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{speedFlash}x</Text>
            ) : centerIcon === 'pause' ? (
              <Pause size={34} color="#FFFFFF" fill="#FFFFFF" />
            ) : (
              <Play size={34} color="#FFFFFF" fill="#FFFFFF" />
            )}
          </View>
        </View>
      )}

      {buffering && status !== 'error' && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.58)', alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color="#FFFFFF" size="large" />
          </View>
        </View>
      )}

      {status === 'error' && (
        <View style={{ position: 'absolute', left: 24, right: 24, top: '42%', overflow: 'hidden', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(18,18,26,0.72)', padding: 20, alignItems: 'center', gap: 14 }}>
          <GuardedBlurView intensity={60} tint="dark" fallbackColor="rgba(18,18,26,0.86)" />
          <Text style={{ color: '#FFFFFF', fontSize: 18, lineHeight: 24, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>Video could not be opened</Text>
          <FeedbackPressable
            accessibilityLabel="Try playing video again"
            onPress={retryPlayback}
            style={{ minHeight: 48, borderRadius: 16, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}
          >
            <Text style={{ color: '#2D1E05', fontSize: 17, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}>Try again</Text>
          </FeedbackPressable>
        </View>
      )}

      <View style={{ position: 'absolute', left: 14, right: 14, bottom: bottomInset + 12, overflow: 'hidden', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(18,18,26,0.52)', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, gap: 2 }}>
        <GuardedBlurView intensity={55} tint="dark" fallbackColor="rgba(18,18,26,0.72)" />
        <View style={{ alignItems: 'flex-end' }}>
          <FeedbackPressable
            accessibilityLabel={`Video speed ${speed}x`}
            accessibilityHint="Tap to change video speed"
            onPress={cycleSpeed}
            style={({ pressed }) => ({
              minWidth: 56,
              height: 36,
              borderRadius: 18,
              backgroundColor: '#FFA637',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 14,
              opacity: pressed ? 0.82 : 1,
            })}
          >
            <Text style={{ color: '#2D1E05', fontSize: 17, lineHeight: 22, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{speed}x</Text>
          </FeedbackPressable>
        </View>
        <RoomVideoTimeline
          player={player}
          durationFallbackSeconds={durationFallbackSeconds}
          playing={playing}
          scrubbingRef={scrubbingRef}
          onTogglePlayback={togglePlayback}
          onBufferingChange={handleBufferingChange}
        />
      </View>
    </View>
  );
});

export default function RoomVideoModal({ roomId, message, autoSave = false, onClose, onSaved }: {
  roomId: string;
  message: RoomMessage | null;
  autoSave?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const scheme = useColorScheme();
  const dark = scheme !== 'light';
  const insets = useSafeAreaInsets();
  const messageKey = message ? JSON.stringify([roomId, message.id]) : '';
  const sourceKey = message ? JSON.stringify([roomId, message.id, message.localUri ?? '']) : '';
  const [loadedSourceKey, setLoadedSourceKey] = useState('');
  const [source, setSource] = useState<VideoSource | null>(null);
  const [videoModule, setVideoModule] = useState<VideoModule | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState('');
  const [progress, setProgress] = useState<RoomVideoSaveProgress>({ writtenBytes: 0, totalBytes: 0, fraction: 0 });
  const saveTaskRef = useRef<RoomVideoSaveTask | null>(null);
  const autoSavedForRef = useRef('');
  const modalShownRef = useRef(false);
  const messageRef = useRef<RoomMessage | null>(message);
  messageRef.current = message;
  const keyRef = useRef(messageKey);
  keyRef.current = messageKey;
  const [session] = useState(createChatMediaSession);
  const scrubbingRef = useRef(false);
  const viewGenerationRef = useRef(0);
  const dragY = useStableAnimatedValue(0);
  const dragOpacity = useMemo(() => dragY.interpolate({ inputRange: [0, 260], outputRange: [1, 0.35], extrapolate: 'clamp' }), [dragY]);

  const invalidateViewer = useCallback(() => {
    // Invalidate before stopAnimation: RN also invokes interrupted animation callbacks.
    session.close();
    scrubbingRef.current = false;
    modalShownRef.current = false;
    viewGenerationRef.current += 1;
    dragY.stopAnimation();
    const task = saveTaskRef.current;
    saveTaskRef.current = null;
    void task?.cancel().catch(() => undefined);
  }, [dragY, session]);

  useLayoutEffect(() => {
    if (!messageKey) return;
    session.open();
    viewGenerationRef.current += 1;
    dragY.setValue(0);
    autoSavedForRef.current = '';
    return invalidateViewer;
  }, [dragY, invalidateViewer, messageKey, session]);

  const startSave = useCallback(async () => {
    const current = messageRef.current;
    if (!current || saveTaskRef.current) return;
    const token = session.begin();
    if (token === null) return;
    const key = keyRef.current;
    const isCurrent = () => keyRef.current === key && session.isCurrent(token);
    void hapticStrongSelection();
    setSaveState('saving');
    setSaveError('');
    setProgress({ writtenBytes: 0, totalBytes: current.bytes, fraction: 0 });
    const task = startRoomVideoSave(roomId, current, next => {
      if (!isCurrent()) return;
      setProgress(currentProgress => {
        if (!isCurrent()) return currentProgress;
        const percentChanged = Math.round(currentProgress.fraction * 100) !== Math.round(next.fraction * 100);
        const sizeChanged = Math.abs(currentProgress.writtenBytes - next.writtenBytes) >= 262144;
        return percentChanged || sizeChanged || next.fraction >= 1 ? next : currentProgress;
      });
    });
    saveTaskRef.current = task;
    try {
      const result = await task.promise;
      if (!isCurrent()) return;
      if (result === 'saved' || result === 'saved-preview') {
        setSaveState(result);
        void hapticStrongSelection();
        if (result === 'saved') onSaved?.();
      } else if (result === 'permission') {
        setSaveState('permission');
      } else {
        setSaveState('idle');
      }
    } catch (error) {
      if (!isCurrent()) return;
      setSaveError(error instanceof Error ? error.message : 'Video could not be saved. Please try again.');
      setSaveState('error');
    } finally {
      if (saveTaskRef.current === task) saveTaskRef.current = null;
      session.finish(token);
    }
  }, [onSaved, roomId, session]);

  useEffect(() => {
    // Only start a source load when its identity changes, not on every incoming receipt.
    const message = messageRef.current;
    if (!message) {
      setLoadedSourceKey('');
      setSource(null);
      setLoadError('');
      setSaveState('idle');
      setSaveError('');
      autoSavedForRef.current = '';
      return;
    }
    let alive = true;
    const savedUri = (message.queued ? message.localUri : undefined) ?? roomMediaCachedUriSync(roomId, message);
    setLoadedSourceKey(sourceKey);
    setSource(savedUri ? { uri: savedUri, headers: {} } : null);
    setLoadError('');
    if (!session.busy()) {
      setSaveState('idle');
      setSaveError('');
      setProgress({ writtenBytes: 0, totalBytes: message.bytes, fraction: 0 });
    }
    if (savedUri) {
      void import('expo-video')
        .then(mod => {
          if (alive) setVideoModule(mod);
        })
        .catch(() => { if (alive) setLoadError('Video could not be opened.'); });
    } else {
      void Promise.all([import('expo-video'), roomVideoSource(roomId, message.id, message, { isCurrent: () => alive && session.isOpen() && keyRef.current === messageKey })])
        .then(([mod, nextSource]) => {
          if (!alive) return;
          setVideoModule(mod);
          setSource(nextSource);
        })
        .catch(() => { if (alive) setLoadError('Video could not be opened.'); });
    }
    return () => { alive = false; };
  }, [loadAttempt, messageKey, roomId, sourceKey, session]);

  const maybeAutoSave = useCallback(() => {
    if (!modalShownRef.current || !session.isOpen() || !messageKey || !autoSave
      || keyRef.current !== messageKey || autoSavedForRef.current === messageKey) return;
    autoSavedForRef.current = messageKey;
    void startSave();
  }, [autoSave, messageKey, session, startSave]);
  useEffect(() => { maybeAutoSave(); }, [maybeAutoSave]);
  const onModalShow = useCallback(() => {
    if (!messageKey || keyRef.current !== messageKey || !session.isOpen()) return;
    modalShownRef.current = true;
    maybeAutoSave();
  }, [maybeAutoSave, messageKey, session]);

  useEffect(() => {
    if (saveState !== 'saved' && saveState !== 'saved-preview') return;
    const generation = session.generation();
    const key = messageKey;
    const timer = setTimeout(() => {
      setSaveState(current => session.isOpen() && session.generation() === generation
        && keyRef.current === key && current === saveState ? 'idle' : current);
    }, 2600);
    return () => clearTimeout(timer);
  }, [messageKey, saveState, session]);

  const close = useCallback(() => {
    if (!session.isOpen()) return;
    invalidateViewer();
    void hapticButtonPress();
    onClose();
  }, [invalidateViewer, onClose, session]);

  const closeRef = useRef(close);
  closeRef.current = close;
  const dragGenerationRef = useRef(-1);
  const [dismissPan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      session.isOpen() && !scrubbingRef.current && gesture.dy > 14 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.4,
    onPanResponderGrant: () => { dragGenerationRef.current = viewGenerationRef.current; },
    onPanResponderMove: (_event, gesture) => {
      if (dragGenerationRef.current !== viewGenerationRef.current || !session.isOpen() || scrubbingRef.current) return;
      if (Number.isFinite(gesture.dy)) dragY.setValue(Math.max(0, gesture.dy));
    },
    onPanResponderRelease: (_event, gesture) => {
      if (dragGenerationRef.current !== viewGenerationRef.current || !session.isOpen()) return;
      if (scrubbingRef.current) {
        Animated.spring(dragY, { toValue: 0, damping: 18, stiffness: 260, useNativeDriver: true }).start();
        return;
      }
      if (gesture.dy > 110 || gesture.vy > 0.9) {
        const generation = viewGenerationRef.current;
        Animated.timing(dragY, { toValue: 420, duration: 180, useNativeDriver: true }).start(({ finished }) => {
          if (finished && generation === viewGenerationRef.current && session.isOpen()) closeRef.current();
        });
        return;
      }
      Animated.spring(dragY, { toValue: 0, damping: 18, stiffness: 260, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      if (dragGenerationRef.current !== viewGenerationRef.current || !session.isOpen()) return;
      Animated.spring(dragY, { toValue: 0, damping: 18, stiffness: 260, useNativeDriver: true }).start();
    },
  }));

  const cancelSave = useCallback(() => {
    void hapticStrongSelection();
    void saveTaskRef.current?.cancel();
  }, []);

  // Keep the memoized native player isolated from Gallery progress renders.
  // Read the latest metadata at retry time, rather than trapping an old URI.
  const retrySource = useCallback(async (): Promise<VideoSource> => {
    const current = messageRef.current;
    const generation = viewGenerationRef.current;
    const isCurrent = () => session.isOpen() && keyRef.current === messageKey && viewGenerationRef.current === generation;
    if (!current || !isCurrent()) throw new Error('Video is no longer open.');
    if (current.queued && current.localUri) return { uri: current.localUri, headers: {} };
    // A decoder failure must bypass the failed cache entry.
    return roomVideoSource(roomId, current.id, current, { primeCache: false, skipCache: true, isCurrent });
  }, [roomId, messageKey, session]);

  const sourceIsCurrent = loadedSourceKey === sourceKey;
  const shownSaveState = sourceIsCurrent && message ? saveState : 'idle';
  const percent = Math.round(progress.fraction * 100);
  const overlayBottom = insets.bottom + 116;

  return (
    <Modal visible={!!message} animationType="fade" transparent statusBarTranslucent onRequestClose={close} onShow={onModalShow} presentationStyle="overFullScreen">
      <Animated.View
        {...dismissPan.panHandlers}
        style={{
          flex: 1,
          backgroundColor: dark ? '#000000' : '#FFFFFF',
          transform: [{ translateY: dragY }],
          opacity: dragOpacity,
        }}
      >
        {message && sourceIsCurrent && source && videoModule ? (
          <VideoPlayer
            key={sourceKey}
            source={source}
            module={videoModule}
            durationFallbackSeconds={Number.isFinite(message.durationMs) ? Math.max(0, (message.durationMs || 0) / 1000) : 0}
            bottomInset={insets.bottom}
            scrubbingRef={scrubbingRef}
            onRetrySource={retrySource}
          />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28 }}>
            {(!sourceIsCurrent || !loadError) && <ActivityIndicator color={dark ? '#FFFFFF' : '#111111'} />}
            <Text style={{ color: dark ? '#FFFFFF' : '#111111', fontSize: 15, lineHeight: 21, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>
              {(sourceIsCurrent && loadError) || 'Loading video'}
            </Text>
            {!!message && sourceIsCurrent && !!loadError && (
              <FeedbackPressable accessibilityLabel="Retry loading video" onPress={() => {
                if (!session.isOpen() || keyRef.current !== messageKey) return;
                setLoadError('');
                setLoadAttempt(value => value + 1);
              }} style={{ minHeight: 46, borderRadius: 16, backgroundColor: '#FFA637', paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#2D1E05', fontSize: 16, fontWeight: '800' }}>Try again</Text>
              </FeedbackPressable>
            )}
          </View>
        )}

        <FeedbackPressable
          accessibilityLabel="Close full screen video"
          onPress={close}
          style={{ position: 'absolute', left: 16, top: insets.top + 12, width: 46, height: 46, borderRadius: 23, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center' }}
        >
          <GuardedBlurView intensity={55} tint="dark" fallbackColor="rgba(18,18,26,0.76)" />
          <X size={24} color="#FFFFFF" strokeWidth={2.5} />
        </FeedbackPressable>
        <FeedbackPressable
          accessibilityLabel="Save video to Gallery"
          disabled={!message || shownSaveState === 'saving'}
          onPress={() => void startSave()}
          style={{ position: 'absolute', right: 16, top: insets.top + 12, width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', opacity: shownSaveState === 'saving' ? 0.65 : 1 }}
        >
          <Download size={23} color="#2D1E05" strokeWidth={2.6} />
        </FeedbackPressable>

        {!!message && shownSaveState === 'saving' && (
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: overlayBottom, overflow: 'hidden', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(18,18,26,0.72)', padding: 16, gap: 10 }}>
            <GuardedBlurView intensity={60} tint="dark" fallbackColor="rgba(18,18,26,0.86)" />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 18, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>Saving video</Text>
              <Text style={{ color: '#FFA637', fontSize: 18, lineHeight: 23, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{percent}%</Text>
            </View>
            <View style={{ height: 8, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.28)' }}>
              <View style={{ width: `${percent}%`, height: '100%', borderRadius: 999, backgroundColor: '#FFA637' }} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <Text style={{ flex: 1, color: '#E8EAF2', fontSize: 13, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
                {roomVideoSizeLabel(progress.writtenBytes)} of {roomVideoSizeLabel(progress.totalBytes || message.bytes)}
              </Text>
              <FeedbackPressable
                accessibilityLabel="Cancel saving video"
                onPress={cancelSave}
                style={{ minHeight: 40, borderRadius: 999, backgroundColor: '#FF505A', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>Cancel</Text>
              </FeedbackPressable>
            </View>
          </View>
        )}

        {(shownSaveState === 'saved' || shownSaveState === 'saved-preview') && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 24, right: 24, bottom: overlayBottom, borderRadius: 999, backgroundColor: '#23B469', paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Check size={21} color="#FFFFFF" strokeWidth={3} />
            <Text style={{ color: '#FFFFFF', fontSize: 17, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}>{shownSaveState === 'saved-preview' ? 'Playback copy saved to Gallery' : 'Saved to Gallery'}</Text>
          </View>
        )}

        {shownSaveState === 'permission' && (
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: overlayBottom, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.86)', padding: 18, alignItems: 'center', gap: 12 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 19, lineHeight: 24, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>Gallery permission is off</Text>
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 10 }}>
              <FeedbackPressable
                accessibilityLabel="Dismiss gallery permission message"
                onPress={() => { void hapticStrongSelection(); setSaveState('idle'); }}
                style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}>Not now</Text>
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="Open Settings"
                onPress={() => { void hapticStrongSelection(); void Linking.openSettings(); }}
                style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}
              >
                <Text style={{ color: '#2D1E05', fontSize: 16, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Open Settings</Text>
              </FeedbackPressable>
            </View>
          </View>
        )}

        {shownSaveState === 'error' && (
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: overlayBottom, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.86)', padding: 18, gap: 12 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{saveError}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FeedbackPressable
                accessibilityLabel="Dismiss video save error"
                onPress={() => { void hapticStrongSelection(); setSaveState('idle'); }}
                style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}>Not now</Text>
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="Try saving video again"
                onPress={() => void startSave()}
                style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ color: '#2D1E05', fontSize: 16, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Try again</Text>
              </FeedbackPressable>
            </View>
          </View>
        )}
      </Animated.View>
    </Modal>
  );
}
