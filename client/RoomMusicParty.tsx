import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Appearance, Linking, NativeModules, Platform, ScrollView, Text, TextInput, TurboModuleRegistry, View, useWindowDimensions } from 'react-native';
import { ChevronDown, ExternalLink, Music, Pause, Play, RotateCcw, SkipForward, Trash2, X } from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import { EmptyState, Equalizer, MotionPressable, FeedbackPressable } from './Motion';
import FastImage from './FastImage';
import {
  addRoomMusicSong, claimRoomMusicHost, controlRoomMusic, reactRoomMusic,
  removeRoomMusicSong, requestRoomMusic, resetRoomMusic, respondRoomMusicInvite, searchRoomMusic,
  type RoomMusicSearchResult, type RoomMusicState,
} from '../src/lib/roomChat';
import {
  MUSIC_PLAYER_REFERER, expectedMusicPositionMs, formatMusicTime, isMusicJoined, isMusicPlayerConfigError,
  isMusicSessionPastEnd, musicClockOffsetMs, musicDriftDecision, musicPlayerPageUrl,
  musicPlayerWatchdogDecision, musicRequestNotice, parseYouTubeVideoId, queueMusicPlayerCommand,
  shouldAllowMusicWebViewNavigation, shouldApplyMusicCorrection, shouldApplyMusicSync,
  type MusicPlayerCommand,
} from '../shared/roomMusic';

const MUSIC_REACTIONS = ['❤️', '🔥', '😂', '👍', '😮', '🎉'];

type WebViewModule = typeof import('react-native-webview');

function nativeWebViewPresent(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    const modules = NativeModules as Record<string, unknown>;
    if (modules.RNCWebViewModule || modules.RNCWebView) return true;
  } catch {
    // Keep checking through the turbo registry below.
  }
  try {
    const registry = TurboModuleRegistry as unknown as { get?: (name: string) => unknown };
    return Boolean(registry.get?.('RNCWebViewModule') || registry.get?.('RNCWebView'));
  } catch {
    return false;
  }
}

function localEmbedHtml(videoId: string, startSeconds: number, autoplay: boolean): string {
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}#player{width:100%;height:100%}</style></head>
<body><div id="player"></div>
<script>
var player = null; var pending = []; var ready = false;
function post(payload){ if(window.ReactNativeWebView){ window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } }
window.__musicCmd = function(cmd){
  if(!player || !ready){ pending.push(cmd); return; }
  if(cmd.type === 'play'){ player.playVideo(); }
  if(cmd.type === 'pause'){ player.pauseVideo(); }
  if(cmd.type === 'seek'){ player.seekTo(cmd.seconds, true); }
  if(cmd.type === 'load'){ player.loadVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
  if(cmd.type === 'cue'){ player.cueVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
};
post({ kind: 'booting' });
var bootTimer = setInterval(function(){ if(!ready){ post({ kind: 'booting' }); } else { clearInterval(bootTimer); } }, 2000);
</script>
<script src="https://www.youtube.com/iframe_api" onerror="post({kind:'script_error'})"></script>
<script>
function onYouTubeIframeAPIReady(){
  player = new YT.Player('player', {
    videoId: ${JSON.stringify(videoId)},
    playerVars: { autoplay: ${autoplay ? 1 : 0}, controls: 1, enablejsapi: 1, playsinline: 1, rel: 0, start: ${Math.max(0, Math.floor(startSeconds))}, origin: 'https://oakawol.online' },
    events: {
      onReady: function(){ ready = true; post({ kind: 'ready' }); var queued = pending; pending = []; queued.forEach(function(cmd){ window.__musicCmd(cmd); }); },
      onStateChange: function(event){ var data = player.getVideoData ? player.getVideoData() : null; post({ kind: 'state', state: event.data, videoId: data ? data.video_id : null }); },
      onError: function(event){ post({ kind: 'error', code: event.data }); }
    }
  });
  setInterval(function(){
    if(player && player.getCurrentTime){
      var data = player.getVideoData ? player.getVideoData() : null;
      post({ kind: 'time', seconds: player.getCurrentTime(), duration: player.getDuration ? player.getDuration() : 0, state: player.getPlayerState ? player.getPlayerState() : -1, videoId: data ? data.video_id : null });
    }
  }, 1000);
}
</script></body></html>`;
}

/**
 * The one second playback clock lives in these two small components only.
 * The expanded player tree, queue and search results no longer rerender
 * every second just to move the progress bar and time label.
 */
function useMusicClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function MusicProgressFill({ music, durationMs, clockOffsetMs, active, color }: {
  music: RoomMusicState;
  durationMs: number;
  clockOffsetMs: number;
  active: boolean;
  color: string;
}) {
  const now = useMusicClock(active);
  const raw = expectedMusicPositionMs(music, now, clockOffsetMs);
  const positionMs = durationMs > 0 ? Math.min(raw, durationMs) : raw;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  return <View style={{ height: 5, borderRadius: 3, backgroundColor: color, width: `${Math.round(progress * 100)}%` }} />;
}

function MusicTimeLabel({ music, durationMs, clockOffsetMs, active, color }: {
  music: RoomMusicState;
  durationMs: number;
  clockOffsetMs: number;
  active: boolean;
  color: string;
}) {
  const now = useMusicClock(active);
  const raw = expectedMusicPositionMs(music, now, clockOffsetMs);
  const positionMs = durationMs > 0 ? Math.min(raw, durationMs) : raw;
  return (
    <Text numberOfLines={1} style={{ color, fontSize: 11, minWidth: 74 }}>
      {formatMusicTime(positionMs)}{durationMs > 0 ? ` / ${formatMusicTime(durationMs)}` : ''}
    </Text>
  );
}

function RoomMusicPartyInner({
  roomId, me, memberCount, music, onMusic, expanded, onExpandedChange,
}: {
  roomId: string;
  me: string;
  memberCount: number;
  music: RoomMusicState | null;
  onMusic: (music: RoomMusicState) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const [input, setInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RoomMusicSearchResult[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const busy = busyAction !== null;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [playerActive, setPlayerActive] = useState(false);
  const [activationNonce, setActivationNonce] = useState(0);
  const [joinedOpen, setJoinedOpen] = useState(false);
  const [webViewModule, setWebViewModule] = useState<WebViewModule | null>(null);
  const [webViewMissing, setWebViewMissing] = useState(false);
  const [playerError, setPlayerError] = useState('');
  const [seekWidth, setSeekWidth] = useState(0);
  const [posterVisible, setPosterVisible] = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [playerPhase, setPlayerPhase] = useState<'idle' | 'loading' | 'ready' | 'tap' | 'error'>('idle');
  const webViewRef = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerStateRef = useRef<number | null>(null);
  const playerPositionRef = useRef<number | null>(null);
  const durationRef = useRef(0);
  const clockOffsetRef = useRef(0);
  const loadedQueueIdRef = useRef<string | null>(null);
  const endedSentRef = useRef<string | null>(null);
  const playbackSignatureRef = useRef('');
  const playerReadyRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const lastCorrectionAtRef = useRef(0);
  const lastCommandRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const initialPlayerRef = useRef<{ roomId: string; videoId: string; startSeconds: number } | null>(null);
  const playerSourceRef = useRef<{ key: string; source: { uri: string; headers: { Referer: string } } | { html: string; baseUrl: string } } | null>(null);
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const sourceAttemptRef = useRef(0);
  sourceAttemptRef.current = sourceAttempt;
  const tapPromptDismissedAtRef = useRef(0);
  const pendingCommandsRef = useRef<MusicPlayerCommand[]>([]);
  const playerStartedAtRef = useRef(0);
  const lastHeartbeatAtRef = useRef(0);
  const playerStateChangedAtRef = useRef(0);
  const autoRetriesRef = useRef(0);
  const musicRef = useRef<RoomMusicState | null>(music);
  musicRef.current = music;
  const playerVideoIdRef = useRef<string | null>(null);
  const durationSentRef = useRef('');
  const endedRetriesRef = useRef(0);
  const meRef = useRef(me);
  meRef.current = me;
  const memberCountRef = useRef(memberCount);
  memberCountRef.current = memberCount;

  const current = useMemo(
    () => music?.queue.find(song => song.id === music.currentQueueId) ?? null,
    [music],
  );
  const invite = music?.invite ?? null;
  const myInviteStatus = invite
    ? invite.accepted.some(person => person.userId === me)
      ? 'accepted'
      : invite.declined.some(person => person.userId === me)
        ? 'declined'
        : 'waiting'
    : null;
  const isInviteHost = Boolean(invite && invite.hostUserId === me);
  const canControl = Boolean(music && (music.hostUserId === me || music.ownerId === me));
  const joined = Boolean(current && music && isMusicJoined({
    me,
    hostUserId: music.hostUserId,
    ownerId: music.ownerId,
    inviteHostUserId: invite?.hostUserId ?? null,
    inviteAccepted: myInviteStatus === 'accepted',
    joinedOpen,
  }));
  const joinedRef = useRef(joined);
  joinedRef.current = joined;

  useEffect(() => {
    setJoinedOpen(false);
    setPlayerActive(false);
    setNotice('');
    setError('');
    loadedQueueIdRef.current = null;
    endedSentRef.current = null;
    playerReadyRef.current = false;
    lastSyncAtRef.current = 0;
    lastCorrectionAtRef.current = 0;
    lastCommandRef.current = { key: '', at: 0 };
    initialPlayerRef.current = null;
    playerSourceRef.current = null;
    pendingCommandsRef.current = [];
    playerStartedAtRef.current = 0;
    lastHeartbeatAtRef.current = 0;
    playerStateChangedAtRef.current = 0;
    autoRetriesRef.current = 0;
    playerVideoIdRef.current = null;
    durationSentRef.current = '';
    endedRetriesRef.current = 0;
    tapPromptDismissedAtRef.current = 0;
    durationRef.current = 0;
    playerPositionRef.current = null;
    setPlayerPhase('idle');
    setDismissed(false);
    setPosterVisible(true);
    setSourceAttempt(0);
  }, [roomId]);

  useEffect(() => {
    if (expanded) setDismissed(false);
  }, [expanded]);

  useEffect(() => {
    setDismissed(false);
  }, [music?.currentQueueId, music?.invite?.id]);

  useEffect(() => {
    if (music) clockOffsetRef.current = musicClockOffsetMs(music.serverNow, Date.now());
  }, [music]);

  useEffect(() => {
    if (Platform.OS === 'web' || webViewModule || webViewMissing) return;
    if (!nativeWebViewPresent()) {
      setWebViewMissing(true);
      return;
    }
    let alive = true;
    import('react-native-webview')
      .then(module => { if (alive) setWebViewModule(module); })
      .catch(() => { if (alive) setWebViewMissing(true); });
    return () => { alive = false; };
  }, [webViewModule, webViewMissing]);

  const expectedMs = useCallback(() => {
    const state = musicRef.current;
    if (!state) return 0;
    return expectedMusicPositionMs(state, Date.now(), clockOffsetRef.current);
  }, []);

  const dispatchCommand = useCallback((command: MusicPlayerCommand) => {
    const now = Date.now();
    const roundedSeconds = Math.round(command.seconds ?? 0);
    const commandKey = `${command.type}|${command.queueId ?? ''}|${command.videoId ?? ''}|${command.type === 'seek' || command.type === 'load' || command.type === 'cue' ? roundedSeconds : ''}`;
    const duplicateGap = command.type === 'seek' ? 2500 : 900;
    if (lastCommandRef.current.key === commandKey && now - lastCommandRef.current.at < duplicateGap) return;
    lastCommandRef.current = { key: commandKey, at: now };
    if (command.type === 'load' || command.type === 'cue') {
      loadedQueueIdRef.current = command.queueId ?? loadedQueueIdRef.current;
      playerStateRef.current = command.type === 'load' ? 3 : 5;
      playerStateChangedAtRef.current = now;
    }
    if (Platform.OS === 'web') {
      const frame = iframeRef.current;
      if (!frame?.contentWindow) return;
      const func = command.type === 'play' ? 'playVideo'
        : command.type === 'pause' ? 'pauseVideo'
          : command.type === 'seek' ? 'seekTo'
            : command.type === 'load' ? 'loadVideoById' : 'cueVideoById';
      const args = command.type === 'seek'
        ? [command.seconds ?? 0, true]
        : command.type === 'load' || command.type === 'cue'
          ? [{ videoId: command.videoId, startSeconds: command.seconds ?? 0 }]
          : [];
      frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube.com');
      return;
    }
    webViewRef.current?.injectJavaScript(
      `window.__musicCmd && window.__musicCmd(${JSON.stringify(command)}); true;`,
    );
  }, []);

  const sendCommand = useCallback((command: MusicPlayerCommand) => {
    if (!playerReadyRef.current) {
      pendingCommandsRef.current = queueMusicPlayerCommand(pendingCommandsRef.current, command);
      return;
    }
    dispatchCommand(command);
  }, [dispatchCommand]);

  const adPlaying = useCallback(() => {
    const state = musicRef.current;
    const song = state?.queue.find(item => item.id === state.currentQueueId) ?? null;
    return Boolean(song && playerVideoIdRef.current && playerVideoIdRef.current !== song.videoId);
  }, []);

  const syncPlayer = useCallback((force = false) => {
    const state = musicRef.current;
    if (!state || !joinedRef.current || !playerReadyRef.current) return;
    if (adPlaying()) return;
    const now = Date.now();
    if (!shouldApplyMusicSync(lastSyncAtRef.current, now, force)) return;
    lastSyncAtRef.current = now;
    const expected = expectedMs();
    const playerPosition = playerPositionRef.current;
    const needsSeek = playerPosition === null || Math.abs(playerPosition - expected) > 2500;
    if (needsSeek) sendCommand({ type: 'seek', seconds: expected / 1000 });
    if (state.status === 'playing' && playerStateRef.current !== 1) {
      sendCommand({ type: 'play' });
    }
    if (state.status !== 'playing' && playerStateRef.current === 1) {
      sendCommand({ type: 'pause' });
    }
  }, [adPlaying, expectedMs, sendCommand]);

  const failPlayer = useCallback((message: string) => {
    playerReadyRef.current = false;
    pendingCommandsRef.current = [];
    setPlayerActive(false);
    setPlayerPhase('error');
    setPosterVisible(false);
    setPlayerError(message);
    setNotice(message);
  }, []);

  const sendEnded = useCallback((queueId: string) => {
    if (endedSentRef.current === queueId) return;
    endedSentRef.current = queueId;
    endedRetriesRef.current = 0;
    const attempt = () => controlRoomMusic(roomId, { type: 'ended', queueId })
      .then(onMusic)
      .catch(() => {
        endedRetriesRef.current += 1;
        if (endedRetriesRef.current > 5) {
          endedSentRef.current = null;
          setError('The song ended but the room could not move on. Tap Next or Reset music.');
          return;
        }
        setTimeout(() => {
          if (musicRef.current?.currentQueueId === queueId && endedSentRef.current === queueId) void attempt();
        }, 3000);
      });
    void attempt();
  }, [onMusic, roomId]);

  const handlePlayerMessage = useCallback((raw: string) => {
    let payload: { kind?: string; state?: number; seconds?: number; duration?: number; code?: number; videoId?: string | null };
    try {
      payload = JSON.parse(raw) as typeof payload;
    } catch {
      return;
    }
    const now = Date.now();
    if (typeof payload.videoId === 'string' && payload.videoId) playerVideoIdRef.current = payload.videoId;
    if (payload.kind === 'booting' || payload.kind === 'ready' || payload.kind === 'time' || payload.kind === 'state') {
      lastHeartbeatAtRef.current = now;
    }
    if (payload.kind === 'script_error') {
      failPlayer('The player could not load. Check your internet connection and try again. Your chat is safe.');
      return;
    }
    if (payload.kind === 'ready') {
      playerReadyRef.current = true;
      playerStateChangedAtRef.current = now;
      setPlayerPhase('ready');
      setPlayerError('');
      setPosterVisible(false);
      const pending = pendingCommandsRef.current;
      pendingCommandsRef.current = [];
      if (pending.length) {
        pending.forEach(command => dispatchCommand(command));
      } else {
        const state = musicRef.current;
        const song = state?.queue.find(item => item.id === state.currentQueueId) ?? null;
        if (song && loadedQueueIdRef.current !== song.id) {
          dispatchCommand({
            type: state?.status === 'playing' ? 'load' : 'cue',
            queueId: song.id,
            videoId: song.videoId,
            seconds: expectedMs() / 1000,
          });
        } else {
          syncPlayer(true);
        }
      }
    }
    if (typeof payload.state === 'number' && payload.state !== playerStateRef.current) {
      playerStateRef.current = payload.state;
      playerStateChangedAtRef.current = now;
      if (payload.state === 1) setPlayerPhase('ready');
      if (payload.state === 1 || payload.state === 2 || payload.state === 5) setPosterVisible(false);
    }
    if (payload.kind === 'time' && typeof payload.seconds === 'number' && !adPlaying()) {
      playerPositionRef.current = payload.seconds * 1000;
      if (typeof payload.duration === 'number' && payload.duration > 0) {
        durationRef.current = payload.duration * 1000;
        const state = musicRef.current;
        const queueId = state?.currentQueueId;
        const sentKey = queueId ? `${queueId}|${Math.round(durationRef.current)}` : '';
        if (queueId && state?.durationReportConfigured && durationSentRef.current !== sentKey && state?.durationMs !== Math.round(durationRef.current)) {
          durationSentRef.current = sentKey;
          void controlRoomMusic(roomId, { type: 'duration', queueId, durationMs: Math.round(durationRef.current) })
            .then(onMusic)
            .catch(() => { durationSentRef.current = ''; });
        }
      }
    }
    if (payload.kind === 'error') {
      const state = musicRef.current;
      const unavailable = payload.code === 100 || payload.code === 101 || payload.code === 150;
      if (isMusicPlayerConfigError(payload.code)) {
        if (sourceAttemptRef.current === 0) {
          playerReadyRef.current = false;
          loadedQueueIdRef.current = null;
          pendingCommandsRef.current = [];
          playerStartedAtRef.current = Date.now();
          lastHeartbeatAtRef.current = 0;
          playerStateChangedAtRef.current = Date.now();
          setPlayerPhase('loading');
          setPosterVisible(true);
          setSourceAttempt(1);
          return;
        }
        failPlayer('YouTube refused the embedded player. Tap Try again. If it still fails, open the song in YouTube.');
        return;
      }
      const canSkip = Boolean(state && (state.hostUserId === meRef.current || state.ownerId === meRef.current
        || !state.hostOnline || memberCountRef.current <= 1));
      if (unavailable && canSkip && state?.currentQueueId) {
        setNotice('That video cannot play inside the app. Moving to the next song.');
        sendEnded(state.currentQueueId);
        return;
      }
      failPlayer(unavailable
        ? 'This video cannot play inside the app. The host can tap Next, or anyone can reset the music.'
        : 'This video could not play. Try again or choose another song.');
      return;
    }
    if (payload.state === 0 && !adPlaying()) {
      const queueId = musicRef.current?.currentQueueId;
      if (queueId) sendEnded(queueId);
    }
  }, [adPlaying, dispatchCommand, expectedMs, failPlayer, onMusic, roomId, sendEnded, syncPlayer]);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const listener = (event: MessageEvent) => {
      if (event.origin !== 'https://www.youtube.com') return;
      try {
        const payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (payload?.event === 'onReady') handlePlayerMessage(JSON.stringify({ kind: 'ready' }));
        if (payload?.event === 'onStateChange') handlePlayerMessage(JSON.stringify({ kind: 'state', state: payload.info }));
        if (payload?.event === 'infoDelivery' && payload.info) {
          handlePlayerMessage(JSON.stringify({
            kind: 'time',
            seconds: payload.info.currentTime,
            duration: payload.info.duration,
            state: payload.info.playerState,
          }));
        }
      } catch {
        // Other frames on the page are not our player.
      }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [handlePlayerMessage]);

  const previousQueueIdRef = useRef<string | null>(null);
  const startPlayerRef = useRef<((manual?: boolean, expand?: boolean) => void) | null>(null);
  useEffect(() => {
    const queueId = current?.id ?? null;
    if (previousQueueIdRef.current !== queueId) {
      previousQueueIdRef.current = queueId;
      durationRef.current = musicRef.current?.durationMs || 0;
      playerPositionRef.current = null;
      playerVideoIdRef.current = null;
      durationSentRef.current = '';
      endedSentRef.current = null;
      autoRetriesRef.current = 0;
    }
    if (!current) {
      playerReadyRef.current = false;
      loadedQueueIdRef.current = null;
      pendingCommandsRef.current = [];
      initialPlayerRef.current = null;
      playerSourceRef.current = null;
      setPlayerActive(false);
      setPlayerPhase('idle');
      setPosterVisible(false);
      return;
    }
    if (!joined) {
      initialPlayerRef.current = null;
      playerSourceRef.current = null;
      loadedQueueIdRef.current = null;
      return;
    }
    if (!playerActive) {
      initialPlayerRef.current = null;
      playerSourceRef.current = null;
      loadedQueueIdRef.current = null;
      // A new song after a player error starts clean instead of staying
      // stuck on the old error screen.
      if (playerPhase === 'error') startPlayerRef.current?.(false, false);
      return;
    }
    if (loadedQueueIdRef.current !== current.id) {
      endedSentRef.current = null;
      setPlayerError('');
      setPlayerPhase(playerReadyRef.current ? 'ready' : 'loading');
      setPosterVisible(!playerReadyRef.current);
      sendCommand({
        type: musicRef.current?.status === 'playing' ? 'load' : 'cue',
        queueId: current.id,
        videoId: current.videoId,
        seconds: expectedMs() / 1000,
      });
    }
  }, [current, expectedMs, joined, playerActive, playerPhase, sendCommand]);

  useEffect(() => {
    if (!music || !joined) return;
    const signature = `${music.currentQueueId}|${music.status}|${music.positionMs}|${music.updatedAt}`;
    if (playbackSignatureRef.current && playbackSignatureRef.current !== signature) syncPlayer();
    playbackSignatureRef.current = signature;
  }, [joined, music, syncPlayer]);

  useEffect(() => {
    if (!joined || !current) return undefined;
    const timer = setInterval(() => {
      const state = musicRef.current;
      if (!state || adPlaying()) return;
      const decision = musicDriftDecision({
        state,
        deviceNow: Date.now(),
        clockOffsetMs: clockOffsetRef.current,
        playerPositionMs: playerPositionRef.current,
        playerState: playerStateRef.current,
        joined: joinedRef.current,
      });
      if (decision.kind === 'none') return;
      const now = Date.now();
      if (!shouldApplyMusicCorrection(lastCorrectionAtRef.current, now)) return;
      lastCorrectionAtRef.current = now;
      if (decision.kind === 'seek') sendCommand({ type: 'seek', seconds: decision.positionMs / 1000 });
      if (decision.kind === 'play') {
        const playerPosition = playerPositionRef.current;
        if (playerPosition === null || Math.abs(playerPosition - decision.positionMs) > 2500) {
          sendCommand({ type: 'seek', seconds: decision.positionMs / 1000 });
        }
        sendCommand({ type: 'play' });
      }
      if (decision.kind === 'pause') sendCommand({ type: 'pause' });
    }, 6000);
    return () => clearInterval(timer);
  }, [adPlaying, current, joined, sendCommand]);

  const startPlayer = useCallback((manual = true, expand = true) => {
    const now = Date.now();
    if (manual) autoRetriesRef.current = 0;
    setDismissed(false);
    setPlayerError('');
    setPosterVisible(true);
    setPlayerPhase('loading');
    playerReadyRef.current = false;
    playerStateRef.current = null;
    playerPositionRef.current = null;
    loadedQueueIdRef.current = null;
    pendingCommandsRef.current = [];
    initialPlayerRef.current = null;
    playerSourceRef.current = null;
    playerStartedAtRef.current = now;
    lastHeartbeatAtRef.current = 0;
    playerStateChangedAtRef.current = now;
    lastCommandRef.current = { key: '', at: 0 };
    playerVideoIdRef.current = null;
    tapPromptDismissedAtRef.current = 0;
    durationRef.current = musicRef.current?.durationMs || 0;
    setSourceAttempt(0);
    setActivationNonce(value => value + 1);
    setPlayerActive(true);
    if (expand) onExpandedChange(true);
  }, [onExpandedChange]);
  startPlayerRef.current = startPlayer;

  const closePlayer = useCallback((dismiss = false) => {
    playerReadyRef.current = false;
    pendingCommandsRef.current = [];
    playerStartedAtRef.current = 0;
    playerStateRef.current = null;
    playerVideoIdRef.current = null;
    setPlayerActive(false);
    setPlayerPhase('idle');
    setPosterVisible(false);
    if (dismiss) setDismissed(true);
    onExpandedChange(false);
  }, [onExpandedChange]);

  useEffect(() => {
    if (!playerActive || !current || !joined || webViewMissing) return undefined;
    if (Platform.OS !== 'web' && !webViewModule) return undefined;
    const timer = setInterval(() => {
      const state = musicRef.current;
      const knownDuration = durationRef.current || state?.durationMs || 0;
      if (state?.currentQueueId && isMusicSessionPastEnd(state, knownDuration, Date.now(), clockOffsetRef.current)) {
        sendEnded(state.currentQueueId);
        return;
      }
      const decision = musicPlayerWatchdogDecision({
        active: true,
        ready: playerReadyRef.current,
        expectedPlaying: state?.status === 'playing' && !adPlaying(),
        playerState: playerStateRef.current,
        startedAt: playerStartedAtRef.current,
        lastHeartbeatAt: lastHeartbeatAtRef.current,
        stateChangedAt: playerStateChangedAtRef.current,
        now: Date.now(),
        autoRetries: autoRetriesRef.current,
        tapPromptDismissedAt: tapPromptDismissedAtRef.current,
      });
      if (decision === 'retry') {
        autoRetriesRef.current += 1;
        startPlayer(false, false);
      } else if (decision === 'fail') {
        failPlayer('The player got stuck while loading. Try again or reset the music. Your chat is safe.');
      } else if (decision === 'tap_to_play') {
        setPlayerPhase(currentPhase => currentPhase === 'tap' ? currentPhase : 'tap');
        setPosterVisible(false);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [adPlaying, current, failPlayer, joined, playerActive, sendEnded, startPlayer, webViewMissing, webViewModule]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') return;
      const now = Date.now();
      if (playerActive) {
        playerStartedAtRef.current = now;
        lastHeartbeatAtRef.current = now;
        playerStateChangedAtRef.current = now;
        setTimeout(() => syncPlayer(true), 800);
      }
    });
    return () => subscription.remove();
  }, [playerActive, syncPlayer]);

  const act = async (fn: () => Promise<void>, action = 'music') => {
    if (busyAction && action !== 'reset' && action !== 'control') return;
    setBusyAction(action);
    setError('');
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        fn(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('The music server did not respond. Your room is safe. Please try again.')), 22000);
        }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong with the music.');
    } finally {
      if (timer) clearTimeout(timer);
      setBusyAction(current => current === action ? null : current);
    }
  };

  if (!music) return null;
  if (!expanded && dismissed) return null;
  if (!current && music.queue.length === 0 && !expanded) return null;

  const durationMs = durationRef.current || music.durationMs || 0;
  const rawPositionMs = current ? expectedMusicPositionMs(music, Date.now(), clockOffsetRef.current) : 0;
  const positionMs = durationMs > 0 ? Math.min(rawPositionMs, durationMs) : rawPositionMs;
  const WebView = webViewModule?.WebView;
  const playerMounted = Boolean(playerActive && current && joined && (Platform.OS === 'web' || WebView));
  const startSeconds = Math.floor(positionMs / 1000);
  if (current && playerActive && (!initialPlayerRef.current || initialPlayerRef.current.roomId !== `${roomId}:${activationNonce}`)) {
    initialPlayerRef.current = { roomId: `${roomId}:${activationNonce}`, videoId: current.videoId, startSeconds };
  }
  const initialPlayer = initialPlayerRef.current;
  const playerSourceKey = initialPlayer ? `${initialPlayer.roomId}|${initialPlayer.videoId}|${initialPlayer.startSeconds}|${sourceAttempt}` : '';
  if (initialPlayer && playerSourceRef.current?.key !== playerSourceKey) {
    playerSourceRef.current = {
      key: playerSourceKey,
      source: sourceAttempt === 0
        ? {
            uri: musicPlayerPageUrl(initialPlayer.videoId, initialPlayer.startSeconds, music.status === 'playing') || 'https://oakawol.online/calorie-api/music-player',
            headers: { Referer: MUSIC_PLAYER_REFERER },
          }
        : {
            html: localEmbedHtml(initialPlayer.videoId, initialPlayer.startSeconds, music.status === 'playing'),
            baseUrl: 'https://oakawol.online',
          },
    };
  }
  const playerSource = playerSourceRef.current?.source;
  const iframeSrc = initialPlayer
    ? `https://www.youtube.com/embed/${initialPlayer.videoId}?enablejsapi=1&playsinline=1&rel=0&controls=1&autoplay=${music.status === 'playing' ? 1 : 0}&start=${initialPlayer.startSeconds}&origin=${encodeURIComponent(window.location.origin)}`
    : '';

  const openPlayer = () => {
    if (!invite || isInviteHost || myInviteStatus === 'accepted') setJoinedOpen(true);
    startPlayer(true);
  };

  const resetMusic = () => {
    closePlayer(false);
    setPlayerError('');
    void act(async () => {
      const next = await resetRoomMusic(roomId);
      setNotice(next.notice || 'Music has been reset. Your chat and queue are safe.');
      onMusic(next);
    }, 'reset');
  };

  const requestSong = async (payload: { input?: string; queueId?: string }) => {
    const result = await requestRoomMusic(roomId, payload);
    onMusic(result.music);
    setNotice(result.notice || musicRequestNotice(result.recipientCount) || '');
    openPlayer();
  };

  const addSong = (request: boolean, value?: string) => act(async () => {
    const text = (value ?? input).trim();
    if (!parseYouTubeVideoId(text)) {
      setError('Paste a valid YouTube link or video ID.');
      return;
    }
    setNotice('');
    if (request) {
      await requestSong({ input: text });
    } else {
      const beforeQueueId = musicRef.current?.currentQueueId ?? null;
      const next = await addRoomMusicSong(roomId, text);
      onMusic(next);
      if (next.currentQueueId && next.currentQueueId !== beforeQueueId && next.status === 'playing') {
        setJoinedOpen(true);
        startPlayer(true);
      }
    }
    setInput('');
    setSearchResults([]);
  });

  const canReset = true;
  const busyControl = busyAction === 'control' || busyAction === 'reset';
  const visibleNotice = notice || music.notice || '';
  const retryLocalPlayer = () => {
    if (sourceAttempt > 0) return false;
    playerReadyRef.current = false;
    loadedQueueIdRef.current = null;
    pendingCommandsRef.current = [];
    playerStartedAtRef.current = Date.now();
    lastHeartbeatAtRef.current = 0;
    playerStateChangedAtRef.current = Date.now();
    setPlayerPhase('loading');
    setPosterVisible(true);
    setSourceAttempt(1);
    return true;
  };

  const playerElement = playerMounted && current ? (
          <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 14, overflow: 'hidden' }}>
            {Platform.OS === 'web' ? (
              React.createElement('iframe', {
                key: `room-music-${roomId}-${activationNonce}`,
                ref: iframeRef,
                title: current.title,
                src: iframeSrc,
                allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen',
                allowFullScreen: true,
                style: { width: '100%', height: '100%', border: 0 },
                onLoad: () => {
                  iframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: 'listening', id: 'room-music' }),
                    'https://www.youtube.com',
                  );
                  setTimeout(() => syncPlayer(true), 600);
                },
              })
            ) : WebView ? (
              <WebView
                key={`room-music-${roomId}-${activationNonce}-${sourceAttempt}`}
                ref={webViewRef as never}
                style={{ flex: 1 }}
                source={playerSource ?? { uri: 'https://oakawol.online/calorie-api/music-player', headers: { Referer: MUSIC_PLAYER_REFERER } }}
                javaScriptEnabled
                domStorageEnabled
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                allowsFullscreenVideo
                allowsBackForwardNavigationGestures={false}
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                scrollEnabled={false}
                nestedScrollEnabled={false}
                bounces={false}
                overScrollMode="never"
                originWhitelist={['https://*', 'about:blank', 'data:*']}
                onMessage={event => handlePlayerMessage(event.nativeEvent.data)}
                onShouldStartLoadWithRequest={request => shouldAllowMusicWebViewNavigation(request.url, request.isTopFrame)}
                onError={() => { if (!retryLocalPlayer()) failPlayer('The player could not load. Check your internet connection and try again. Your chat is safe.'); }}
                onHttpError={() => { if (!retryLocalPlayer()) failPlayer('The player could not load. Check your internet connection and try again. Your chat is safe.'); }}
                onContentProcessDidTerminate={() => failPlayer('The player stopped. Try again. Your chat is safe.')}
                onRenderProcessGone={() => failPlayer('The player stopped. Try again. Your chat is safe.')}
              />
            ) : null}
            {expanded && playerPhase === 'loading' && posterVisible && current.thumbnailUrl ? (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }}>
                <FastImage uri={current.thumbnailUrl} style={{ width: '100%', height: '100%', opacity: 0.82 }} resizeMode="cover" />
                <View style={{ position: 'absolute', left: 12, bottom: 12, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.72)', paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: '#FFF8E7', fontSize: 12, fontWeight: '900' }}>Loading song</Text>
                </View>
              </View>
            ) : null}
            {expanded && playerPhase === 'tap' ? (
              <FeedbackPressable
                accessibilityLabel="Tap to play music"
                onPress={() => {
                  tapPromptDismissedAtRef.current = Date.now();
                  setPlayerPhase('ready');
                  sendCommand({ type: 'seek', seconds: expectedMs() / 1000 });
                  sendCommand({ type: 'play' });
                }}
                style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: colors.green, paddingHorizontal: 18, paddingVertical: 11 }}>
                  <Play size={18} color="#10231A" />
                  <Text style={{ color: '#10231A', fontWeight: '900' }}>Tap to play</Text>
                </View>
              </FeedbackPressable>
            ) : null}
          </View>
  ) : null;

  const playerPlaceholder = current?.thumbnailUrl ? (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' }}>
      <FastImage uri={current.thumbnailUrl} style={{ width: '100%', height: '100%', opacity: 0.86 }} resizeMode="cover" />
      {joined ? (
        <FeedbackPressable
          accessibilityLabel="Open music player"
          onPress={openPlayer}
          style={{ position: 'absolute', alignSelf: 'center', top: '38%', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 }}>
          <Play size={18} color="#10231A" />
          <Text style={{ color: '#10231A', fontWeight: '900' }}>Open player</Text>
        </FeedbackPressable>
      ) : null}
    </View>
  ) : (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
      <Music size={30} color={colors.coral} />
    </View>
  );
  // The player slot stays in the same tree position when minimised. Moving
  // the WebView between parents remounted it and autoplay policy then
  // stopped the song. Minimised keeps the same mounted player offscreen.
  const playerSlotContent = playerElement ?? (expanded ? playerPlaceholder : null);

  const miniContent = (
    <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {current?.thumbnailUrl ? (
            <FastImage uri={current.thumbnailUrl} style={{ width: 64, height: 38, borderRadius: 9 }} resizeMode="cover" />
          ) : (
            <View style={{ width: 64, height: 38, borderRadius: 9, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
              <Music size={20} color={colors.coral} />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '900', fontSize: 13 }}>
              {current ? current.title : 'Music party'}
            </Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>
              {current ? (music.status === 'playing' ? 'A song is on. Tap to open the player.' : 'Song is ready.') : `${music.queue.length} ${music.queue.length === 1 ? 'song' : 'songs'} in the queue`}
            </Text>
          </View>
          {!!current && <Equalizer playing={music.status === 'playing'} color={colors.green} />}
          <MotionPressable
            accessibilityLabel={current ? 'Open music player' : 'Open music queue'}
            onPress={current
              ? invite && !isInviteHost && myInviteStatus !== 'accepted'
                ? () => {
                    setJoinedOpen(true);
                    openPlayer();
                    void act(async () => {
                      onMusic(await respondRoomMusicInvite(roomId, invite.id, 'accepted'));
                    }, 'accept');
                  }
                : playerActive ? () => onExpandedChange(true) : openPlayer
              : () => onExpandedChange(true)}
            style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
            <Play size={18} color="#10231A" />
          </MotionPressable>
          {current && canReset ? (
            <FeedbackPressable
              accessibilityLabel="Reset stuck music"
              onPress={resetMusic}
              style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
              <RotateCcw size={17} color={colors.text} />
            </FeedbackPressable>
          ) : null}
          <FeedbackPressable
            accessibilityLabel="Close music party"
            onPress={() => closePlayer(true)}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
            <X size={18} color={colors.text} />
          </FeedbackPressable>
        </View>
        {invite && !isInviteHost && myInviteStatus !== 'accepted' ? (
          <View style={{ gap: 7 }}>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              {`${invite.hostName} is requesting that you listen to this song together`}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <FeedbackPressable
                accessibilityLabel="Accept music request"
                disabled={busy}
                onPress={() => {
                  setJoinedOpen(true);
                  openPlayer();
                  void act(async () => {
                    onMusic(await respondRoomMusicInvite(roomId, invite.id, 'accepted'));
                  }, 'accept');
                }}
                style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                <Text style={{ color: '#10231A', fontWeight: '900' }}>Accept</Text>
              </FeedbackPressable>
              {myInviteStatus !== 'declined' ? (
                <FeedbackPressable
                  accessibilityLabel="Decline music request"
                  disabled={busy}
                  onPress={() => void act(async () => {
                    onMusic(await respondRoomMusicInvite(roomId, invite.id, 'declined'));
                  })}
                  style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>Decline</Text>
                </FeedbackPressable>
              ) : null}
            </View>
          </View>
        ) : null}
        {!!visibleNotice && <Text style={{ color: colors.muted, fontSize: 12 }}>{visibleNotice}</Text>}
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 12 }}>{error}</Text>}
    </>
  );

  const expandedContent = (
    <>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 2, backgroundColor: colors.card }}>
        <Music size={18} color={colors.coral} />
        <Text style={{ flex: 1, color: colors.text, fontWeight: '900', fontSize: 14 }}>Music party</Text><Equalizer playing={music.status === 'playing'} color={colors.green} />
        <FeedbackPressable accessibilityLabel="Minimise music player" onPress={() => onExpandedChange(false)} style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
          <ChevronDown size={20} color={colors.text} />
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="Close music party" onPress={() => closePlayer(true)} style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
          <X size={19} color={colors.text} />
        </FeedbackPressable>
      </View>
      <ScrollView style={{ flexShrink: 1, minHeight: 0 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexDirection: 'column', gap: 12, padding: 12 }}>
        <View style={{ minWidth: 0, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={2} style={{ color: colors.text, fontWeight: '900', fontSize: 14 }}>
                {current ? current.title : 'Music party'}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
                {current
                  ? `Added by ${current.addedByName}${music.hostName ? ` · Host ${music.hostName}` : ''}`
                  : 'Paste a YouTube link and invite everyone'}
              </Text>
            </View>
            <FeedbackPressable
              accessibilityLabel="Close music party"
              onPress={() => closePlayer(true)}
              style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
              <X size={19} color={colors.text} />
            </FeedbackPressable>
          </View>

          {invite && !isInviteHost && myInviteStatus !== 'accepted' ? (
            <View style={{ gap: 7 }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>
                {`${invite.hostName} is requesting that you listen to this song together`}
              </Text>
              {myInviteStatus === 'declined' ? (
                <Text style={{ color: colors.muted, fontSize: 12 }}>
                  You declined. The host has been notified.
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <FeedbackPressable
                  accessibilityLabel="Accept music request"
                  disabled={busy}
                  onPress={() => {
                    setJoinedOpen(true);
                    openPlayer();
                    void act(async () => {
                      onMusic(await respondRoomMusicInvite(roomId, invite.id, 'accepted'));
                    }, 'accept');
                  }}
                  style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <Text style={{ color: '#10231A', fontWeight: '900' }}>Accept</Text>
                </FeedbackPressable>
                {myInviteStatus !== 'declined' ? (
                  <FeedbackPressable
                    accessibilityLabel="Decline music request"
                    disabled={busy}
                    onPress={() => void act(async () => {
                      onMusic(await respondRoomMusicInvite(roomId, invite.id, 'declined'));
                    })}
                    style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>Decline</Text>
                  </FeedbackPressable>
                ) : null}
              </View>
            </View>
          ) : current && !joined ? (
            <FeedbackPressable
              accessibilityLabel="Join music party"
              onPress={() => { setJoinedOpen(true); openPlayer(); }}
              style={{ alignSelf: 'flex-start', backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
              <Text style={{ color: '#10231A', fontWeight: '900' }}>Join the party</Text>
            </FeedbackPressable>
          ) : null}

          {invite && isInviteHost ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[
                `Accepted ${invite.accepted.length}`,
                `Declined ${invite.declined.length}`,
                `Waiting ${invite.waiting.length}`,
              ].map(label => (
                <View key={label} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, backgroundColor: colors.cardInner, paddingHorizontal: 10, paddingVertical: 5 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, fontWeight: '800' }}>{label}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {current && joined && webViewMissing && Platform.OS !== 'web' ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                This app version does not have a built-in player. You need a newer app build. Until then, open the official YouTube player.
              </Text>
              <FeedbackPressable
                accessibilityLabel="Open official YouTube player"
                onPress={() => void Linking.openURL(`https://www.youtube.com/watch?v=${current.videoId}&t=${startSeconds}s`)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: colors.coral, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <ExternalLink size={15} color={colors.onAccent} />
                <Text style={{ color: colors.onAccent, fontWeight: '900' }}>Open in YouTube</Text>
              </FeedbackPressable>
            </View>
          ) : null}

          {current ? (
            <View style={{ gap: 8, paddingTop: 2 }}>
              <FeedbackPressable
                accessibilityLabel="Seek music"
                disabled={!canControl || durationMs <= 0}
                onPress={event => {
                  if (!canControl || durationMs <= 0 || seekWidth <= 0) return;
                  const ratio = Math.min(1, Math.max(0, event.nativeEvent.locationX / seekWidth));
                  void act(async () => {
                    onMusic(await controlRoomMusic(roomId, { type: 'seek', positionMs: Math.round(ratio * durationMs) }));
                  });
                }}
                onLayout={event => setSeekWidth(event.nativeEvent.layout.width)}
                style={{ height: 24, justifyContent: 'center' }}>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.cardInner }}>
                  <MusicProgressFill music={music} durationMs={durationMs} clockOffsetMs={clockOffsetRef.current} active={expanded} color={colors.green} />
                </View>
              </FeedbackPressable>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 }}>
<MusicTimeLabel music={music} durationMs={durationMs} clockOffsetMs={clockOffsetRef.current} active={expanded} color={colors.muted} />
                {canControl ? (
                  <>
                    <FeedbackPressable
                      accessibilityLabel="Seek back ten seconds"
                      disabled={busyControl}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'seek', positionMs: Math.max(0, expectedMusicPositionMs(music, Date.now(), clockOffsetRef.current) - 10000) }));
                      })}
                      style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{'-10s'}</Text>
                    </FeedbackPressable>
                    <FeedbackPressable
                      accessibilityLabel={music.status === 'playing' ? 'Pause music for room' : 'Play music for room'}
                      disabled={busyControl}
                      onPress={() => {
                        setJoinedOpen(true);
                        if (music.status !== 'playing' && !playerActive) openPlayer();
                        else sendCommand({ type: music.status === 'playing' ? 'pause' : 'play' });
                        void act(async () => {
                          onMusic(await controlRoomMusic(roomId, { type: music.status === 'playing' ? 'pause' : 'play' }));
                        }, 'control');
                      }}
                      style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
                      {music.status === 'playing'
                        ? <Pause size={18} color="#10231A" />
                        : <Play size={18} color="#10231A" />}
                    </FeedbackPressable>
                    <FeedbackPressable
                      accessibilityLabel="Seek forward ten seconds"
                      disabled={busyControl}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'seek', positionMs: expectedMusicPositionMs(music, Date.now(), clockOffsetRef.current) + 10000 }));
                      })}
                      style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{'+10s'}</Text>
                    </FeedbackPressable>
                    <FeedbackPressable
                      accessibilityLabel="Next song"
                      disabled={busyControl}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'next' }));
                      })}
                      style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
                      <SkipForward size={18} color={colors.text} />
                    </FeedbackPressable>
                  </>
                ) : (
                  <Text style={{ color: colors.muted, fontSize: 11 }}>The host controls playback</Text>
                )}
                {joined ? (
                  <FeedbackPressable accessibilityLabel="Sync music again" onPress={() => syncPlayer(true)} style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                    <Text style={{ color: colors.coral, fontWeight: '900', fontSize: 12 }}>Sync</Text>
                  </FeedbackPressable>
                ) : null}
              </View>
            </View>
          ) : null}
          {!!visibleNotice && <Text style={{ color: colors.muted, fontSize: 12 }}>{visibleNotice}</Text>}
          {!!playerError && (
            <View style={{ gap: 7 }}>
              <Text style={{ color: colors.danger, fontSize: 12 }}>{playerError}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <FeedbackPressable accessibilityLabel="Retry music player" onPress={openPlayer} style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                  <Text style={{ color: '#10231A', fontWeight: '900', fontSize: 12 }}>Try again</Text>
                </FeedbackPressable>
                {current ? (
                  <FeedbackPressable
                    accessibilityLabel="Open song in YouTube"
                    onPress={() => void Linking.openURL(`https://www.youtube.com/watch?v=${current.videoId}&t=${startSeconds}s`)}
                    style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '900', fontSize: 12 }}>Open in YouTube</Text>
                  </FeedbackPressable>
                ) : null}
                {canReset ? (
                  <FeedbackPressable accessibilityLabel="Reset stuck music" onPress={resetMusic} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '900', fontSize: 12 }}>Reset music</Text>
                  </FeedbackPressable>
                ) : null}
              </View>
            </View>
          )}
          {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 12 }}>{error}</Text>}
        </View>

      {expanded ? (
        <View style={{ gap: 12 }}>
          {invite ? (
            <View style={{ gap: 4 }}>
              <Text style={{ color: colors.text, fontWeight: '900' }}>Request status</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Accepted: ${invite.accepted.map(person => person.displayName).join(', ') || 'no one yet'}`}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Declined: ${invite.declined.map(person => person.displayName).join(', ') || 'no one'}`}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Waiting: ${invite.waiting.map(person => person.displayName).join(', ') || 'no one'}`}
              </Text>
            </View>
          ) : null}

          {current ? (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {MUSIC_REACTIONS.map(emoji => {
                const count = current.reactions.filter(reaction => reaction.emoji === emoji).length;
                const mine = current.reactions.some(reaction => reaction.userId === me && reaction.emoji === emoji);
                return (
                  <FeedbackPressable
                    key={emoji}
                    accessibilityLabel={`React ${emoji} to song`}
                    disabled={busy}
                    onPress={() => void act(async () => {
                      onMusic(await reactRoomMusic(roomId, mine ? '' : emoji));
                    })}
                    style={{ borderWidth: 1, borderColor: mine ? colors.green : colors.line, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.cardInner }}>
                    <Text style={{ color: colors.text, fontSize: 14 }}>{emoji}{count ? ` ${count}` : ''}</Text>
                  </FeedbackPressable>
                );
              })}
            </View>
          ) : null}

          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.text, fontWeight: '900' }}>Add a song</Text>
            {music.searchConfigured ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    accessibilityLabel="Search YouTube songs"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search songs"
                    placeholderTextColor={colors.muted}
                    style={{ flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, backgroundColor: colors.cardInner }}
                  />
                  <FeedbackPressable
                    accessibilityLabel="Search songs"
                    disabled={busy || !searchQuery.trim()}
                    onPress={() => void act(async () => {
                      const found = await searchRoomMusic(roomId, searchQuery.trim());
                      setSearchResults(found.results);
                      if (!found.results.length) setError('No songs found. Try pasting a link.');
                    })}
                    style={{ backgroundColor: colors.coral, borderRadius: 14, paddingHorizontal: 16, justifyContent: 'center' }}>
                    <Text style={{ color: colors.onAccent, fontWeight: '900' }}>Search</Text>
                  </FeedbackPressable>
                </View>
                {searchResults.map(result => (
                  <View key={result.videoId} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    {result.thumbnailUrl ? (
                      <FastImage uri={result.thumbnailUrl} style={{ width: 84, height: 47, borderRadius: 8 }} resizeMode="cover" />
                    ) : null}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={2} style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>{result.title}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>{result.authorName}</Text>
                    </View>
                    <FeedbackPressable
                      accessibilityLabel={`Request ${result.title}`}
                      disabled={busy}
                      onPress={() => addSong(true, result.videoId)}
                      style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
                      <Text style={{ color: '#10231A', fontWeight: '900', fontSize: 12 }}>Request</Text>
                    </FeedbackPressable>
                  </View>
                ))}
              </>
            ) : (
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                Search is not available right now. Paste a YouTube link.
              </Text>
            )}
            <TextInput
              accessibilityLabel="Paste YouTube link or video id"
              value={input}
              onChangeText={setInput}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Paste a YouTube link or video ID"
              placeholderTextColor={colors.muted}
              style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, color: colors.text, backgroundColor: colors.cardInner }}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <FeedbackPressable
                accessibilityLabel="Request everyone to listen together"
                disabled={busy || !input.trim()}
                onPress={() => addSong(true)}
                style={{ flex: 1, backgroundColor: colors.green, borderRadius: 999, paddingVertical: 11, alignItems: 'center', opacity: input.trim() ? 1 : 0.5 }}>
                <Text style={{ color: '#10231A', fontWeight: '900' }}>Request everyone</Text>
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="Add song to queue"
                disabled={busy || !input.trim()}
                onPress={() => addSong(false)}
                style={{ flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingVertical: 11, alignItems: 'center', opacity: input.trim() ? 1 : 0.5 }}>
                <Text style={{ color: colors.text, fontWeight: '900' }}>Add to queue</Text>
              </FeedbackPressable>
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: colors.text, fontWeight: '900', flex: 1 }}>Queue</Text>
              {!canControl && music.hostUserId !== me && !music.hostOnline ? (
                <FeedbackPressable
                  accessibilityLabel="Become music host"
                  disabled={busy}
                  onPress={() => void act(async () => {
                    onMusic(await claimRoomMusicHost(roomId));
                  })}
                  style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>Become host</Text>
                </FeedbackPressable>
              ) : null}
            </View>
            {music.queue.length === 0 ? (
              <EmptyState title="The queue is empty" message="Add the first song." />
            ) : music.queue.map((song, index) => {
              const isCurrent = song.id === music.currentQueueId;
              const canRemove = song.addedBy === me || canControl;
              return (
                <View key={song.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 8, borderRadius: 14, backgroundColor: isCurrent ? colors.cardInner : 'transparent' }}>
                  <Text style={{ color: colors.muted, fontWeight: '900', width: 20 }}>{index + 1}</Text>
                  {song.thumbnailUrl ? (
                    <FastImage uri={song.thumbnailUrl} style={{ width: 72, height: 40, borderRadius: 8 }} resizeMode="cover" />
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={2} style={{ color: colors.text, fontWeight: isCurrent ? '900' : '700', fontSize: 13 }}>
                      {song.title}{isCurrent ? ' · now playing' : ''}
                    </Text>
                    <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>
                      Added by {song.addedByName}{song.authorName ? ` · ${song.authorName}` : ''}
                    </Text>
                  </View>
                  {canControl && !isCurrent ? (
                    <FeedbackPressable
                      accessibilityLabel={`Play ${song.title} now`}
                      disabled={busy}
                      onPress={() => {
                        setJoinedOpen(true);
                        if (!playerActive) openPlayer();
                        void act(async () => {
                          onMusic(await controlRoomMusic(roomId, { type: 'play_item', queueId: song.id }));
                        }, 'control');
                      }}
                      style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
                      <Play size={16} color="#10231A" />
                    </FeedbackPressable>
                  ) : null}
                  <FeedbackPressable
                    accessibilityLabel={`Request everyone for ${song.title}`}
                    disabled={busy}
                    onPress={() => void act(async () => {
                      await requestSong({ queueId: song.id });
                    })}
                    style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 11 }}>Invite</Text>
                  </FeedbackPressable>
                  {canRemove ? (
                    <FeedbackPressable
                      accessibilityLabel={`Remove ${song.title} from queue`}
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await removeRoomMusicSong(roomId, song.id));
                      })}
                      style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                      <Trash2 size={17} color={colors.danger} />
                    </FeedbackPressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          {canReset && (current || invite) ? (
            <FeedbackPressable
              accessibilityLabel="Reset stuck music"
              onPress={resetMusic}
              style={{ alignSelf: 'center', paddingVertical: 9, paddingHorizontal: 18, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.cardInner }}>
              <Text style={{ color: colors.text, fontWeight: '900', fontSize: 12 }}>Reset music</Text>
            </FeedbackPressable>
          ) : null}
          <FeedbackPressable
            accessibilityLabel="Close music party"
            onPress={() => closePlayer(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999, borderWidth: 1.5, borderColor: '#C98A4B', backgroundColor: colors.cardInner }}>
            <X size={16} color={colors.text} />
            <Text style={{ color: colors.text, fontWeight: '900' }}>Close</Text>
          </FeedbackPressable>
        </View>
      ) : null}
      </ScrollView>
    </>
  );

  return (
    <View style={expanded
      ? { marginHorizontal: 10, marginBottom: 6, maxHeight: Math.max(320, Math.min(620, windowHeight * 0.68)), flexShrink: 1, borderWidth: 1.5, borderColor: '#C98A4B', borderRadius: 18, backgroundColor: colors.card, overflow: 'hidden' }
      : { marginHorizontal: 10, marginBottom: 6, borderWidth: 1.5, borderColor: '#C98A4B', borderRadius: 18, backgroundColor: colors.card, overflow: 'hidden', padding: 10, gap: 8 }}>
      <View
        pointerEvents={expanded ? 'auto' : 'none'}
        style={expanded
          ? { paddingHorizontal: 12, paddingTop: 50 }
          : { position: 'absolute', width: 320, height: 180, left: -400, top: 0, opacity: 0 }}>
        {playerSlotContent}
      </View>
      {expanded ? expandedContent : miniContent}
    </View>
  );
}


type RoomMusicPartyProps = {
  roomId: string;
  me: string;
  memberCount: number;
  music: RoomMusicState | null;
  onMusic: (music: RoomMusicState) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

class RoomMusicErrorBoundary extends React.Component<
  RoomMusicPartyProps & { children: React.ReactNode },
  { failed: boolean; busy: boolean; message: string; resetNonce: number }
> {
  state = { failed: false, busy: false, message: '', resetNonce: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // The room stays usable. The fallback below offers a safe music reset.
  }

  reset = async () => {
    if (this.state.busy) return;
    this.props.onExpandedChange(false);
    this.setState({ busy: true, message: '' });
    try {
      const music = await resetRoomMusic(this.props.roomId);
      this.props.onMusic(music);
      this.setState(state => ({ failed: false, busy: false, message: '', resetNonce: state.resetNonce + 1 }));
      this.props.onExpandedChange(false);
    } catch (error) {
      this.setState({
        busy: false,
        message: error instanceof Error ? error.message : 'Music could not be reset. Your room is still safe.',
      });
    }
  };

  render() {
    if (!this.state.failed) {
      return <React.Fragment key={this.state.resetNonce}>{this.props.children}</React.Fragment>;
    }
    return (
      <View style={{ marginHorizontal: 10, marginBottom: 6, borderWidth: 1.5, borderColor: '#C98A4B', borderRadius: 18, backgroundColor: Appearance.getColorScheme() === 'dark' ? '#111111' : '#FFFFFF', padding: 14, gap: 9 }}>
        <Text style={{ color: Appearance.getColorScheme() === 'dark' ? '#FFFFFF' : '#111111', fontWeight: '900', fontSize: 15 }}>Music player got stuck</Text>
        <Text style={{ color: Appearance.getColorScheme() === 'dark' ? '#BBBBBB' : '#555555', fontSize: 13 }}>Your room and messages are safe. Reset the music and try again.</Text>
        {!!this.state.message && <Text style={{ color: '#B3261E', fontSize: 12 }}>{this.state.message}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <FeedbackPressable
            accessibilityLabel="Reset stuck music"
            disabled={this.state.busy}
            onPress={() => void this.reset()}
            style={{ backgroundColor: '#7BC47F', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
            <Text style={{ color: '#10231A', fontWeight: '900' }}>Reset music</Text>
          </FeedbackPressable>
          <FeedbackPressable
            accessibilityLabel="Close music party"
            onPress={() => {
              this.setState(state => ({ failed: false, resetNonce: state.resetNonce + 1 }));
              this.props.onExpandedChange(false);
            }}
            style={{ borderWidth: 1, borderColor: '#C98A4B', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
            <Text style={{ color: Appearance.getColorScheme() === 'dark' ? '#FFFFFF' : '#111111', fontWeight: '900' }}>Close</Text>
          </FeedbackPressable>
        </View>
      </View>
    );
  }
}

export default React.memo(function RoomMusicParty(props: RoomMusicPartyProps) {
  return (
    <RoomMusicErrorBoundary key={props.roomId} {...props}>
      <RoomMusicPartyInner {...props} />
    </RoomMusicErrorBoundary>
  );
});
