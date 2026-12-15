import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, NativeModules, Platform, Pressable, ScrollView, Text, TextInput, TurboModuleRegistry, View } from 'react-native';
import { ChevronDown, ChevronUp, ExternalLink, Music, Pause, Play, SkipForward, Trash2, X } from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import {
  addRoomMusicSong, claimRoomMusicHost, controlRoomMusic, reactRoomMusic,
  removeRoomMusicSong, requestRoomMusic, respondRoomMusicInvite, searchRoomMusic,
  type RoomMusicSearchResult, type RoomMusicState,
} from '../src/lib/roomChat';
import {
  expectedMusicPositionMs, formatMusicTime, musicClockOffsetMs, musicDriftDecision,
  parseYouTubeVideoId, shouldApplyMusicCorrection, shouldApplyMusicSync,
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

function embedHtml(videoId: string, startSeconds: number): string {
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}#player{width:100%;height:100%}</style></head>
<body><div id="player"></div>
<script src="https://www.youtube.com/iframe_api"></script>
<script>
var player = null;
function post(payload){ if(window.ReactNativeWebView){ window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } }
function onYouTubeIframeAPIReady(){
  player = new YT.Player('player', {
    videoId: ${JSON.stringify(videoId)},
    playerVars: { autoplay: 0, controls: 1, enablejsapi: 1, playsinline: 1, rel: 0, start: ${Math.max(0, Math.floor(startSeconds))}, origin: 'https://oakawol.online' },
    events: {
      onReady: function(){ post({ kind: 'ready' }); },
      onStateChange: function(event){ post({ kind: 'state', state: event.data }); },
      onError: function(event){ post({ kind: 'error', code: event.data }); }
    }
  });
  setInterval(function(){
    if(player && player.getCurrentTime){
      post({ kind: 'time', seconds: player.getCurrentTime(), duration: player.getDuration ? player.getDuration() : 0, state: player.getPlayerState ? player.getPlayerState() : -1 });
    }
  }, 1000);
}
window.__musicCmd = function(cmd){
  if(!player) return;
  if(cmd.type === 'play'){ player.playVideo(); }
  if(cmd.type === 'pause'){ player.pauseVideo(); }
  if(cmd.type === 'seek'){ player.seekTo(cmd.seconds, true); }
  if(cmd.type === 'load'){ player.loadVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
  if(cmd.type === 'cue'){ player.cueVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
};
</script></body></html>`;
}

export default function RoomMusicParty({
  roomId, me, music, onMusic, expanded, onExpandedChange,
}: {
  roomId: string;
  me: string;
  music: RoomMusicState | null;
  onMusic: (music: RoomMusicState) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const { colors } = useAppTheme();
  const [input, setInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RoomMusicSearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joinedOpen, setJoinedOpen] = useState(false);
  const [webViewModule, setWebViewModule] = useState<WebViewModule | null>(null);
  const [webViewMissing, setWebViewMissing] = useState(false);
  const [playerError, setPlayerError] = useState('');
  const [tick, setTick] = useState(0);
  const [seekWidth, setSeekWidth] = useState(0);
  const [posterVisible, setPosterVisible] = useState(true);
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
  const playerSourceRef = useRef<{ key: string; source: { html: string; baseUrl: string } } | null>(null);
  const musicRef = useRef<RoomMusicState | null>(music);
  musicRef.current = music;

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
  const joined = Boolean(current && (invite
    ? isInviteHost || myInviteStatus === 'accepted'
    : joinedOpen || music?.hostUserId === me));
  const joinedRef = useRef(joined);
  joinedRef.current = joined;

  useEffect(() => {
    setJoinedOpen(false);
    loadedQueueIdRef.current = null;
    endedSentRef.current = null;
    playerReadyRef.current = false;
    lastSyncAtRef.current = 0;
    lastCorrectionAtRef.current = 0;
    lastCommandRef.current = { key: '', at: 0 };
    initialPlayerRef.current = null;
    setPosterVisible(true);
  }, [roomId]);

  useEffect(() => {
    if (music) clockOffsetRef.current = musicClockOffsetMs(music.serverNow, Date.now());
  }, [music]);

  useEffect(() => {
    if (!current) return undefined;
    const timer = setInterval(() => setTick(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [current]);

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

  const sendCommand = useCallback((command: { type: string; seconds?: number; videoId?: string }) => {
    const now = Date.now();
    const roundedSeconds = Math.round(command.seconds ?? 0);
    const commandKey = `${command.type}|${command.videoId ?? ''}|${command.type === 'seek' || command.type === 'load' || command.type === 'cue' ? roundedSeconds : ''}`;
    const duplicateGap = command.type === 'seek' ? 3000 : 1200;
    if (lastCommandRef.current.key === commandKey && now - lastCommandRef.current.at < duplicateGap) return;
    lastCommandRef.current = { key: commandKey, at: now };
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

  const syncPlayer = useCallback((force = false) => {
    const state = musicRef.current;
    if (!state || !joinedRef.current || !playerReadyRef.current) return;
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
  }, [expectedMs, sendCommand]);

  const handlePlayerMessage = useCallback((raw: string) => {
    let payload: { kind?: string; state?: number; seconds?: number; duration?: number; code?: number };
    try {
      payload = JSON.parse(raw) as typeof payload;
    } catch {
      return;
    }
    if (payload.kind === 'ready') {
      playerReadyRef.current = true;
      const state = musicRef.current;
      const song = state?.queue.find(item => item.id === state.currentQueueId) ?? null;
      if (song && loadedQueueIdRef.current !== song.id) {
        loadedQueueIdRef.current = song.id;
        sendCommand({
          type: state?.status === 'playing' ? 'load' : 'cue',
          videoId: song.videoId,
          seconds: expectedMs() / 1000,
        });
      } else {
        syncPlayer(true);
      }
      setPosterVisible(false);
    }
    if (typeof payload.state === 'number') {
      playerStateRef.current = payload.state;
      if (payload.state === 1 || payload.state === 2 || payload.state === 5) setPosterVisible(false);
    }
    if (payload.kind === 'time' && typeof payload.seconds === 'number') {
      playerPositionRef.current = payload.seconds * 1000;
      if (typeof payload.duration === 'number' && payload.duration > 0) durationRef.current = payload.duration * 1000;
    }
    if (payload.kind === 'error') {
      setPlayerError('Ye video app ke andar play nahi ho raha. YouTube me khol kar dekho.');
    }
    if (payload.state === 0) {
      const state = musicRef.current;
      const queueId = state?.currentQueueId;
      if (queueId && endedSentRef.current !== queueId) {
        endedSentRef.current = queueId;
        controlRoomMusic(roomId, { type: 'ended', queueId })
          .then(onMusic)
          .catch(() => undefined);
      }
    }
  }, [expectedMs, onMusic, roomId, sendCommand, syncPlayer]);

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

  useEffect(() => {
    if (!joined || !current) return;
    if (loadedQueueIdRef.current && loadedQueueIdRef.current !== current.id) {
      loadedQueueIdRef.current = current.id;
      endedSentRef.current = null;
      setPlayerError('');
      setPosterVisible(true);
      if (!playerReadyRef.current) return;
      sendCommand({
        type: musicRef.current?.status === 'playing' ? 'load' : 'cue',
        videoId: current.videoId,
        seconds: expectedMs() / 1000,
      });
    }
  }, [current, expectedMs, joined, sendCommand]);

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
      if (!state) return;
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
  }, [current, joined, sendCommand]);

  const act = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Music me kuch gadbad ho gayi.');
    } finally {
      setBusy(false);
    }
  };

  if (!music) return null;
  if (!current && music.queue.length === 0 && !expanded) return null;

  const positionMs = current ? expectedMusicPositionMs(music, Date.now(), clockOffsetRef.current) : 0;
  void tick;
  const durationMs = durationRef.current;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  const WebView = webViewModule?.WebView;
  const showPlayer = Boolean(current && joined && (Platform.OS === 'web' || WebView));
  const startSeconds = Math.floor(positionMs / 1000);
  if (current && (!initialPlayerRef.current || initialPlayerRef.current.roomId !== roomId)) {
    initialPlayerRef.current = { roomId, videoId: current.videoId, startSeconds };
  }
  const initialPlayer = initialPlayerRef.current;
  const playerSourceKey = initialPlayer ? `${initialPlayer.roomId}|${initialPlayer.videoId}|${initialPlayer.startSeconds}` : '';
  if (initialPlayer && playerSourceRef.current?.key !== playerSourceKey) {
    playerSourceRef.current = {
      key: playerSourceKey,
      source: { html: embedHtml(initialPlayer.videoId, initialPlayer.startSeconds), baseUrl: 'https://oakawol.online' },
    };
  }
  const playerSource = playerSourceRef.current?.source;
  const iframeSrc = initialPlayer
    ? `https://www.youtube.com/embed/${initialPlayer.videoId}?enablejsapi=1&playsinline=1&rel=0&controls=1&start=${initialPlayer.startSeconds}&origin=${encodeURIComponent(window.location.origin)}`
    : '';

  const addSong = (request: boolean, value?: string) => act(async () => {
    const text = (value ?? input).trim();
    if (!parseYouTubeVideoId(text)) {
      setError('Sahi YouTube link ya video id paste karo.');
      return;
    }
    if (request) {
      const result = await requestRoomMusic(roomId, { input: text });
      onMusic(result.music);
    } else {
      onMusic(await addRoomMusicSong(roomId, text));
    }
    setInput('');
    setSearchResults([]);
  });

  return (
    <View style={{ marginHorizontal: 10, marginBottom: 6, borderWidth: 1.5, borderColor: '#C98A4B', borderRadius: 18, backgroundColor: colors.card, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'column', gap: 12, padding: 12 }}>
        {showPlayer && current ? (
          <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 14, overflow: 'hidden' }}>
            {Platform.OS === 'web' ? (
              React.createElement('iframe', {
                key: `room-music-${roomId}`,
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
                key={`room-music-${roomId}`}
                ref={webViewRef as never}
                style={{ flex: 1 }}
                source={playerSource ?? { html: '<html><body style="margin:0;background:#000"></body></html>', baseUrl: 'https://oakawol.online' }}
                javaScriptEnabled
                domStorageEnabled
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                allowsFullscreenVideo
                originWhitelist={['https://*', 'about:blank']}
                onMessage={event => handlePlayerMessage(event.nativeEvent.data)}
                onShouldStartLoadWithRequest={request => request.url.startsWith('https://') || request.url === 'about:blank'}
                onError={() => setPlayerError('Player load nahi hua. Internet check karo.')}
              />
            ) : null}
            {posterVisible && current.thumbnailUrl ? (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }}>
                <Image source={{ uri: current.thumbnailUrl }} style={{ width: '100%', height: '100%', opacity: 0.82 }} resizeMode="cover" />
                <View style={{ position: 'absolute', left: 12, bottom: 12, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.72)', paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: '#FFF8E7', fontSize: 12, fontWeight: '900' }}>Gana load ho raha hai</Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : current?.thumbnailUrl ? (
          <Image
            source={{ uri: current.thumbnailUrl }}
            style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 14 }}
            resizeMode="cover"
          />
        ) : (
          <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <Music size={30} color={colors.coral} />
          </View>
        )}
        <View style={{ minWidth: 0, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={2} style={{ color: colors.text, fontWeight: '900', fontSize: 14 }}>
                {current ? current.title : 'Music party'}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
                {current
                  ? `${current.addedByName} ne add kiya${music.hostName ? ` · Host ${music.hostName}` : ''}`
                  : 'YouTube link paste karke sabko bulao'}
              </Text>
            </View>
            <Pressable
              accessibilityLabel={expanded ? 'Music band karo' : 'Music queue kholo'}
              onPress={() => onExpandedChange(!expanded)}
              style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
              {expanded ? <ChevronDown size={20} color={colors.text} /> : <ChevronUp size={20} color={colors.text} />}
            </Pressable>
          </View>

          {invite && !isInviteHost && myInviteStatus !== 'accepted' ? (
            <View style={{ gap: 7 }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>
                {`${invite.hostName} is requesting that you listen to this song together`}
              </Text>
              {myInviteStatus === 'declined' ? (
                <Text style={{ color: colors.muted, fontSize: 12 }}>
                  Tumne mana kar diya. Host ko bata diya hai.
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  accessibilityLabel="Accept music request"
                  disabled={busy}
                  onPress={() => void act(async () => {
                    onMusic(await respondRoomMusicInvite(roomId, invite.id, 'accepted'));
                  })}
                  style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <Text style={{ color: '#10231A', fontWeight: '900' }}>Accept</Text>
                </Pressable>
                {myInviteStatus !== 'declined' ? (
                  <Pressable
                    accessibilityLabel="Decline music request"
                    disabled={busy}
                    onPress={() => void act(async () => {
                      onMusic(await respondRoomMusicInvite(roomId, invite.id, 'declined'));
                    })}
                    style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>Decline</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : current && !joined ? (
            <Pressable
              accessibilityLabel="Join music party"
              onPress={() => setJoinedOpen(true)}
              style={{ alignSelf: 'flex-start', backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
              <Text style={{ color: '#10231A', fontWeight: '900' }}>Party join karo</Text>
            </Pressable>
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
                Is app version me andar player nahi hai. Naya app build chahiye. Tab tak official YouTube player kholo.
              </Text>
              <Pressable
                accessibilityLabel="Open official YouTube player"
                onPress={() => void Linking.openURL(`https://www.youtube.com/watch?v=${current.videoId}&t=${startSeconds}s`)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: colors.coral, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <ExternalLink size={15} color={colors.onAccent} />
                <Text style={{ color: colors.onAccent, fontWeight: '900' }}>YouTube me kholo</Text>
              </Pressable>
            </View>
          ) : null}

          {current ? (
            <View style={{ gap: 8, paddingTop: 2 }}>
              <Pressable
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
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.green, width: `${Math.round(progress * 100)}%` }} />
                </View>
              </Pressable>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 }}>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, minWidth: 74 }}>
                  {formatMusicTime(positionMs)}{durationMs > 0 ? ` / ${formatMusicTime(durationMs)}` : ''}
                </Text>
                {canControl ? (
                  <>
                    <Pressable
                      accessibilityLabel="Seek back ten seconds"
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'seek', positionMs: Math.max(0, positionMs - 10000) }));
                      })}
                      style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{'-10s'}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={music.status === 'playing' ? 'Pause music for room' : 'Play music for room'}
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: music.status === 'playing' ? 'pause' : 'play' }));
                      })}
                      style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
                      {music.status === 'playing'
                        ? <Pause size={18} color="#10231A" />
                        : <Play size={18} color="#10231A" />}
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Seek forward ten seconds"
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'seek', positionMs: positionMs + 10000 }));
                      })}
                      style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{'+10s'}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Next song"
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'next' }));
                      })}
                      style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
                      <SkipForward size={18} color={colors.text} />
                    </Pressable>
                  </>
                ) : (
                  <Text style={{ color: colors.muted, fontSize: 11 }}>Host control karega</Text>
                )}
                {joined ? (
                  <Pressable accessibilityLabel="Sync music again" onPress={() => syncPlayer(true)} style={{ paddingHorizontal: 8, paddingVertical: 5 }}>
                    <Text style={{ color: colors.coral, fontWeight: '900', fontSize: 12 }}>Sync</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
          {!!playerError && <Text style={{ color: colors.danger, fontSize: 12 }}>{playerError}</Text>}
          {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 12 }}>{error}</Text>}
        </View>
      </View>

      {expanded ? (
        <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 14, gap: 12 }}>
          {invite ? (
            <View style={{ gap: 4 }}>
              <Text style={{ color: colors.text, fontWeight: '900' }}>Request status</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Accepted: ${invite.accepted.map(person => person.displayName).join(', ') || 'koi nahi abhi'}`}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Declined: ${invite.declined.map(person => person.displayName).join(', ') || 'koi nahi'}`}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {`Waiting: ${invite.waiting.map(person => person.displayName).join(', ') || 'koi nahi'}`}
              </Text>
            </View>
          ) : null}

          {current ? (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {MUSIC_REACTIONS.map(emoji => {
                const count = current.reactions.filter(reaction => reaction.emoji === emoji).length;
                const mine = current.reactions.some(reaction => reaction.userId === me && reaction.emoji === emoji);
                return (
                  <Pressable
                    key={emoji}
                    accessibilityLabel={`React ${emoji} to song`}
                    disabled={busy}
                    onPress={() => void act(async () => {
                      onMusic(await reactRoomMusic(roomId, mine ? '' : emoji));
                    })}
                    style={{ borderWidth: 1, borderColor: mine ? colors.green : colors.line, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.cardInner }}>
                    <Text style={{ color: colors.text, fontSize: 14 }}>{emoji}{count ? ` ${count}` : ''}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.text, fontWeight: '900' }}>Song add karo</Text>
            {music.searchConfigured ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    accessibilityLabel="Search YouTube songs"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Song search karo"
                    placeholderTextColor={colors.muted}
                    style={{ flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, backgroundColor: colors.cardInner }}
                  />
                  <Pressable
                    accessibilityLabel="Search songs"
                    disabled={busy || !searchQuery.trim()}
                    onPress={() => void act(async () => {
                      const found = await searchRoomMusic(roomId, searchQuery.trim());
                      setSearchResults(found.results);
                      if (!found.results.length) setError('Koi song nahi mila. Link paste karke try karo.');
                    })}
                    style={{ backgroundColor: colors.coral, borderRadius: 14, paddingHorizontal: 16, justifyContent: 'center' }}>
                    <Text style={{ color: colors.onAccent, fontWeight: '900' }}>Search</Text>
                  </Pressable>
                </View>
                {searchResults.map(result => (
                  <View key={result.videoId} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    {result.thumbnailUrl ? (
                      <Image source={{ uri: result.thumbnailUrl }} style={{ width: 84, height: 47, borderRadius: 8 }} resizeMode="cover" />
                    ) : null}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={2} style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>{result.title}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>{result.authorName}</Text>
                    </View>
                    <Pressable
                      accessibilityLabel={`Request ${result.title}`}
                      disabled={busy}
                      onPress={() => addSong(true, result.videoId)}
                      style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
                      <Text style={{ color: '#10231A', fontWeight: '900', fontSize: 12 }}>Request</Text>
                    </Pressable>
                  </View>
                ))}
              </>
            ) : (
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                Search abhi on nahi hai. YouTube link paste karo.
              </Text>
            )}
            <TextInput
              accessibilityLabel="Paste YouTube link or video id"
              value={input}
              onChangeText={setInput}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="YouTube link ya video id paste karo"
              placeholderTextColor={colors.muted}
              style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, color: colors.text, backgroundColor: colors.cardInner }}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                accessibilityLabel="Request everyone to listen together"
                disabled={busy || !input.trim()}
                onPress={() => addSong(true)}
                style={{ flex: 1, backgroundColor: colors.green, borderRadius: 999, paddingVertical: 11, alignItems: 'center', opacity: input.trim() ? 1 : 0.5 }}>
                <Text style={{ color: '#10231A', fontWeight: '900' }}>Sabko request karo</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Add song to queue"
                disabled={busy || !input.trim()}
                onPress={() => addSong(false)}
                style={{ flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingVertical: 11, alignItems: 'center', opacity: input.trim() ? 1 : 0.5 }}>
                <Text style={{ color: colors.text, fontWeight: '900' }}>Queue me dalo</Text>
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: colors.text, fontWeight: '900', flex: 1 }}>Queue</Text>
              {!canControl && music.hostUserId !== me ? (
                <Pressable
                  accessibilityLabel="Become music host"
                  disabled={busy}
                  onPress={() => void act(async () => {
                    onMusic(await claimRoomMusicHost(roomId));
                  })}
                  style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>Host bano</Text>
                </Pressable>
              ) : null}
            </View>
            {music.queue.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 12 }}>Queue khaali hai. Pehla song add karo.</Text>
            ) : music.queue.map((song, index) => {
              const isCurrent = song.id === music.currentQueueId;
              const canRemove = song.addedBy === me || canControl;
              return (
                <View key={song.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 8, borderRadius: 14, backgroundColor: isCurrent ? colors.cardInner : 'transparent' }}>
                  <Text style={{ color: colors.muted, fontWeight: '900', width: 20 }}>{index + 1}</Text>
                  {song.thumbnailUrl ? (
                    <Image source={{ uri: song.thumbnailUrl }} style={{ width: 72, height: 40, borderRadius: 8 }} resizeMode="cover" />
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={2} style={{ color: colors.text, fontWeight: isCurrent ? '900' : '700', fontSize: 13 }}>
                      {song.title}{isCurrent ? ' · ab baj raha hai' : ''}
                    </Text>
                    <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>
                      {song.addedByName} ne add kiya{song.authorName ? ` · ${song.authorName}` : ''}
                    </Text>
                  </View>
                  {canControl && !isCurrent ? (
                    <Pressable
                      accessibilityLabel={`Play ${song.title} now`}
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await controlRoomMusic(roomId, { type: 'play_item', queueId: song.id }));
                      })}
                      style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
                      <Play size={16} color="#10231A" />
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityLabel={`Request everyone for ${song.title}`}
                    disabled={busy}
                    onPress={() => void act(async () => {
                      const result = await requestRoomMusic(roomId, { queueId: song.id });
                      onMusic(result.music);
                    })}
                    style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 11 }}>Bulao</Text>
                  </Pressable>
                  {canRemove ? (
                    <Pressable
                      accessibilityLabel={`Remove ${song.title} from queue`}
                      disabled={busy}
                      onPress={() => void act(async () => {
                        onMusic(await removeRoomMusicSong(roomId, song.id));
                      })}
                      style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                      <Trash2 size={17} color={colors.danger} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          <Pressable
            accessibilityLabel="Close music party"
            onPress={() => onExpandedChange(false)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999, borderWidth: 1.5, borderColor: '#C98A4B', backgroundColor: colors.cardInner }}>
            <X size={16} color={colors.text} />
            <Text style={{ color: colors.text, fontWeight: '900' }}>Band karo</Text>
          </Pressable>
        </ScrollView>
      ) : null}
    </View>
  );
}
