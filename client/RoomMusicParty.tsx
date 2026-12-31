import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { chatVoiceMode } from '../shared/voicePlaybackRate';
import GuardedBlurView from './GuardedBlurView';
import { glassTokens } from './ui';
import Headphones from 'lucide-react-native/icons/headphones';
import Music2 from 'lucide-react-native/icons/music-2';
import Pause from 'lucide-react-native/icons/pause';
import Play from 'lucide-react-native/icons/play';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import SkipForward from 'lucide-react-native/icons/skip-forward';
import Square from 'lucide-react-native/icons/square';
import Trash2 from 'lucide-react-native/icons/trash-2';
import Users from 'lucide-react-native/icons/users';
import X from 'lucide-react-native/icons/x';
import { useAppTheme } from '../src/theme/ThemeContext';
import FastImage from './FastImage';
import { FeedbackPressable } from './Motion';
import { useMotionAppState } from './motionEnvironment';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import {
  addRoomMusicSong,
  claimRoomMusicHost,
  controlRoomMusic,
  reactRoomMusic,
  removeRoomMusicSong,
  requestRoomMusic,
  resetRoomMusic,
  respondRoomMusicInvite,
  searchRoomMusic,
  type RoomMusicSearchResult,
  type RoomMusicState,
} from '../src/lib/roomChat';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';
import {
  expectedMusicPositionMs,
  formatMusicTime,
  isMusicJoined,
  isMusicSessionPastEnd,
  MUSIC_CORRECTION_MIN_GAP_MS,
  MUSIC_PAUSED_SEEK_DIFF_MS,
  MUSIC_SYNC_MIN_GAP_MS,
  musicClockOffsetMs,
  musicDriftDecision,
  musicDurationCorrectionMs,
  musicJoinedScopeFor,
  musicRequestNotice,
  musicSeekTouchShouldFire,
  parseSaavnSongId,
  shouldApplyMusicCorrection,
  shouldApplyMusicSync,
  shouldClearMusicEndedSent,
  shouldUndismissMusicBanner,
  type MusicBannerState,
  type MusicJoinedScope,
  type AudioPlayerTransportState,
} from '../shared/roomMusic';

const REACTIONS = ['❤️', '🔥', '😂', '👍', '😮', '🎉'];

function useMusicClock(active: boolean): number {
  const appActive = useMotionAppState() === 'active';
  const running = active && appActive;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

function MusicProgressBar({ music, durationMs, clockOffsetMs, active, color }: {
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
    <Text numberOfLines={1} style={{ color, fontSize: 11, minWidth: 74, fontVariant: ['tabular-nums'] }}>
      {formatMusicTime(positionMs)}{durationMs > 0 ? ` / ${formatMusicTime(durationMs)}` : ''}
    </Text>
  );
}

type MusicActionLane = 'search' | 'control';

type RoomMusicPartyProps = {
  roomId: string;
  me: string;
  memberCount: number;
  music: RoomMusicState | null;
  onMusic: (music: RoomMusicState) => void;
  expanded: boolean;
  visible?: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

function RoomMusicPartyInner({
  roomId, me, memberCount, music: musicProp, onMusic: onMusicProp, expanded, onExpandedChange, visible = true,
}: RoomMusicPartyProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [searchQuery, setSearchQuery] = useState('');
  const searchQueryRef = useRef('');
  const [searchResults, setSearchResults] = useState<RoomMusicSearchResult[]>([]);
  // Search and playback control are separate lanes. One global busy flag
  // silently swallowed Pause while a search was in flight (and Search
  // while a control request was in flight) for up to the request timeout.
  const busyLanesRef = useRef<Record<MusicActionLane, boolean>>({ search: false, control: false });
  const [busyActions, setBusyActions] = useState<Record<MusicActionLane, string | null>>({ search: null, control: null });
  const busy = busyActions.search !== null || busyActions.control !== null;
  const controlBusy = busyActions.control !== null;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [joinedScope, setJoinedScope] = useState<MusicJoinedScope | null>(null);
  const [seekWidth, setSeekWidth] = useState(0);
  const seekTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [sheetMounted, setSheetMounted] = useState(expanded);
  useEffect(() => { if (expanded) setSheetMounted(true); }, [expanded]);
  const bannerStateRef = useRef<MusicBannerState | null>(null);
  const lastSyncRef = useRef(0);
  const syncIntentRef = useRef<{ fields: readonly unknown[]; generation: number }>({ fields: [], generation: 0 });
  const syncCommandRef = useRef(0);
  const lastCorrectionRef = useRef(0);
  const reportedDurationRef = useRef('');
  const endedSentRef = useRef('');
  const endedArmedRef = useRef(false);
  const lastInviteIdRef = useRef('');
  const activeSongKeyRef = useRef('');
  const [syncRetry, setSyncRetry] = useState(0);
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  const meRef = useRef(me);
  meRef.current = me;
  const busyOwnerRef = useRef<Record<MusicActionLane, number>>({ search: 0, control: 0 });
  const actionSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const playerRef = useRef<{ pause: () => void } | null>(null);
  const configuredAudioModeRef = useRef(false);
  // Declared before useAudioPlayer so this cleanup pauses the player
  // before the hook releases the shared native object on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try { playerRef.current?.pause(); } catch { /* already released */ }
      if (configuredAudioModeRef.current) {
        configuredAudioModeRef.current = false;
        const epoch = chatVoiceMode.epoch();
        void chatVoiceMode.configurePlayback(epoch, () => setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false })).catch(() => undefined);
      }
    };
  }, []);
  // A music payload for another room must never drive this room's queue,
  // invite, controls or player, even if the parent hands one over during
  // a room or account switch.
  const music = musicProp && musicProp.roomId === roomId ? musicProp : null;
  // Async actions started in a previous room (or after unmount) must
  // never overwrite this room's music state when they finally resolve.
  const onMusic = useCallback((next: RoomMusicState) => {
    if (mountedRef.current && next.roomId === roomIdRef.current) onMusicProp(next);
  }, [onMusicProp]);

  // Room or account change: joined state, search text/results and any
  // in-flight action ownership belong to the previous room/account.
  useEffect(() => {
    setSearchQuery('');
    searchQueryRef.current = '';
    setSearchResults([]);
    setError('');
    setNotice('');
    setJoinedScope(null);
    setDismissed(false);
    bannerStateRef.current = null;
    lastSyncRef.current = 0;
    lastCorrectionRef.current = 0;
    reportedDurationRef.current = '';
    endedSentRef.current = '';
    endedArmedRef.current = false;
    lastInviteIdRef.current = '';
    activeSongKeyRef.current = '';
    seekTouchStartRef.current = null;
    busyOwnerRef.current = { search: 0, control: 0 };
    busyLanesRef.current = { search: false, control: false };
    setBusyActions({ search: null, control: null });
  }, [me, roomId]);

  // Error and notice are momentary. Without expiry an old failure from
  // an earlier song greeted the user every time the sheet reopened.
  useEffect(() => {
    if (!error && !notice) return undefined;
    const timer = setTimeout(() => { setError(''); setNotice(''); }, 8000);
    return () => clearTimeout(timer);
  }, [error, notice]);

  const queue = useMemo(() => music?.queue ?? [], [music]);
  const currentSong = useMemo(
    () => queue.find(song => song.id === music?.currentQueueId) ?? null,
    [queue, music?.currentQueueId],
  );
  // Audio status ticks can rerender the party several times a second.
  // Count each emoji/user pair once, only while the sheet is visible.
  const reactionSummary = useMemo(() => {
    const usersByEmoji = new Map<string, Set<string>>();
    if (expanded) {
      for (const { emoji, userId } of currentSong?.reactions ?? []) {
        let users = usersByEmoji.get(emoji);
        if (!users) {
          users = new Set<string>();
          usersByEmoji.set(emoji, users);
        }
        users.add(userId);
      }
    }
    return usersByEmoji;
  }, [currentSong?.reactions, expanded]);
  const invite = music?.invite ?? null;
  const inviteAccepted = !!invite?.accepted.some(person => person.userId === me);
  const inviteDeclined = !!invite?.declined.some(person => person.userId === me);
  const joined = music ? isMusicJoined({
    me,
    roomId,
    hostUserId: music.hostUserId,
    inviteId: invite?.id ?? null,
    inviteHostUserId: invite?.hostUserId ?? null,
    inviteAccepted,
    inviteDeclined,
    joinedScope,
  }) : false;
  const canControl = !!music && !!me && (music.ownerId === me || music.hostUserId === me || !music.hostUserId);
  const invitePending = !!invite && !!me && invite.hostUserId !== me && !inviteAccepted && !inviteDeclined;

  const player = useAudioPlayer(joined && currentSong?.streamUrl ? currentSong.streamUrl : null);
  playerRef.current = player;
  const playerStatus = useAudioPlayerStatus(player);
  // Compare the authoritative transport intent, not native status ticks.
  // A pause/seek/leave can produce a no-op drift decision while an older
  // native seek is pending; it must still invalidate that pending play.
  const syncFields = [roomId, me, joined, currentSong?.id, currentSong?.streamUrl,
    music?.status, music?.positionMs, music?.updatedAt, player];
  if (syncFields.some((value, index) => !Object.is(value, syncIntentRef.current.fields[index]))) {
    syncIntentRef.current = { fields: syncFields, generation: syncIntentRef.current.generation + 1 };
  }
  const syncGeneration = syncIntentRef.current.generation;


  const clockOffsetMs = useMemo(
    () => (music ? musicClockOffsetMs(music.serverNow, Date.now()) : 0),
    [music],
  );

  useEffect(() => {
    if (!invite || invite.id === lastInviteIdRef.current) return;
    lastInviteIdRef.current = invite.id;
    setDismissed(false);
  }, [invite]);

  // A pause and play of the same song keeps a dismissed banner
  // dismissed. A new song or a fresh session shows it again.
  useEffect(() => {
    const next: MusicBannerState | null = music
      ? { status: music.status, currentQueueId: music.currentQueueId }
      : null;
    if (shouldUndismissMusicBanner(bannerStateRef.current, next)) {
      setDismissed(false);
    }
    bannerStateRef.current = next;
  }, [music?.status, music?.currentQueueId]);

  // A session that stops or finishes ends the join. The next
  // session, even with the same host, needs a fresh join or
  // invite accept instead of auto playing from the old scope.
  // Only the transition into idle clears: joining a stopped
  // song on purpose still plays when the host resumes it.
  const previousMusicSessionRef = useRef<{
    roomId: string; status: string; currentQueueId: string | null;
  } | null>(null);
  useEffect(() => {
    const previous = previousMusicSessionRef.current;
    if (music && previous && previous.roomId === roomId
      && previous.status !== 'idle' && previous.currentQueueId
      && (music.status === 'idle' || !music.currentQueueId)) {
      setJoinedScope(null);
    }
    previousMusicSessionRef.current = music
      ? { roomId, status: music.status, currentQueueId: music.currentQueueId }
      : null;
  }, [music, roomId]);

  useEffect(() => {
    if (!joined || !currentSong?.streamUrl || music?.status !== 'playing') {
      if (!configuredAudioModeRef.current) return;
      configuredAudioModeRef.current = false;
      const epoch = chatVoiceMode.epoch();
      void chatVoiceMode.configurePlayback(epoch, () => {
        if (!mountedRef.current) return Promise.resolve();
        return setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false });
      }).catch(() => undefined);
      return;
    }
    configuredAudioModeRef.current = true;
    const epoch = chatVoiceMode.epoch();
    void chatVoiceMode.configurePlayback(epoch, () => {
      if (!mountedRef.current) return Promise.resolve();
      return setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true });
    }).catch(() => undefined);
  }, [currentSong?.streamUrl, joined, music?.status]);

  // Synchronize expo-audio player state with room clock & server state.
  useEffect(() => {
    // A pause, stop, seek back or resume is a new run of the
    // song. Clear the ended sent mark so its next finish can
    // advance the queue again.
    if (music && shouldClearMusicEndedSent({
      status: music.status,
      didJustFinish: playerStatus.didJustFinish,
      playing: playerStatus.playing,
      positionMs: Number.isFinite(playerStatus.currentTime)
        ? Math.round(playerStatus.currentTime * 1000)
        : null,
      durationMs: currentSong?.durationMs || music.durationMs
        || (playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0),
    })) {
      endedSentRef.current = '';
    }
    if (!music || !currentSong?.streamUrl || !joined) {
      activeSongKeyRef.current = '';
      lastSyncRef.current = 0;
      lastCorrectionRef.current = 0;
      endedArmedRef.current = false;
      if (playerStatus.playing) {
        try { player.pause(); } catch { /* ignore */ }
      }
      return;
    }

    const songKey = `${currentSong.id}:${currentSong.streamUrl}`;
    const songChanged = activeSongKeyRef.current !== songKey;
    if (songChanged) {
      activeSongKeyRef.current = songKey;
      lastSyncRef.current = 0;
      lastCorrectionRef.current = 0;
      endedSentRef.current = '';
      endedArmedRef.current = false;
    }
    if (playerStatus.isLoaded && !playerStatus.didJustFinish) {
      endedArmedRef.current = true;
    }

    const now = Date.now();
    const transport: AudioPlayerTransportState = !playerStatus.isLoaded
      ? (music.status === 'playing' ? 'paused' : 'idle')
      : playerStatus.isBuffering
        ? 'buffering'
        : playerStatus.playing
          ? 'playing'
          : 'paused';

    const positionMs = Number.isFinite(playerStatus.currentTime) ? Math.round(playerStatus.currentTime * 1000) : null;
    const action = musicDriftDecision({
      state: music,
      deviceNow: now,
      clockOffsetMs,
      playerPositionMs: positionMs,
      playerState: transport,
      joined,
    });

    if (action.kind === 'none') return;
    // The player already finished this track and the room clock is past
    // its end. Playing again would seek past the end and finish in a
    // loop; the ended effect / server repair advances the queue.
    const knownDurationMs = currentSong.durationMs || music.durationMs
      || (playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0);
    if (action.kind === 'play' && playerStatus.didJustFinish
      && knownDurationMs > 0 && action.positionMs >= knownDurationMs - 500) return;
    // Pause is forced, never throttled. A pause arriving inside
    // the sync gap after a play or seek kept the song audible for
    // seconds after the room had already paused.
    if (!shouldApplyMusicSync(lastSyncRef.current, now, songChanged || action.kind === 'pause')) {
      // A throttled resume while the player is paused produces no further
      // status updates to retrigger this effect, so playback stayed
      // paused until the next poll. Schedule one retry at the deadline.
      const delay = Math.max(50, lastSyncRef.current + MUSIC_SYNC_MIN_GAP_MS + 50 - now);
      const timer = setTimeout(() => {
        if (mountedRef.current) setSyncRetry(value => value + 1);
      }, delay);
      return () => clearTimeout(timer);
    }
    if (!songChanged && action.kind === 'seek' && !shouldApplyMusicCorrection(lastCorrectionRef.current, now)) {
      const delay = Math.max(50, lastCorrectionRef.current + MUSIC_CORRECTION_MIN_GAP_MS + 50 - now);
      const timer = setTimeout(() => {
        if (mountedRef.current) setSyncRetry(value => value + 1);
      }, delay);
      return () => clearTimeout(timer);
    }

    lastSyncRef.current = now;
    const syncCommand = ++syncCommandRef.current;
    if (action.kind === 'seek') lastCorrectionRef.current = now;

    try {
      if (action.kind === 'pause') {
        player.pause();
      } else if (action.kind === 'seek') {
        void Promise.resolve(player.seekTo(action.positionMs / 1000)).catch(() => undefined);
      } else if (action.kind === 'play') {
        const seekMs = action.positionMs;
        void (async () => {
          // Seek by difference, not by target alone. A room
          // restarted near the start while this player sat
          // paused deep in the song used to skip the seek
          // because the target was small, then play from the
          // old paused place.
          if (positionMs === null
            ? seekMs > 1500
            : Math.abs(positionMs - seekMs) > MUSIC_PAUSED_SEEK_DIFF_MS) {
            await Promise.resolve(player.seekTo(seekMs / 1000)).catch(() => undefined);
          }
          // A pause, song change or unmount during the seek must win
          // over this play. Never call play on a released player.
          if (mountedRef.current && syncCommandRef.current === syncCommand
            && syncIntentRef.current.generation === syncGeneration && playerRef.current === player
            && activeSongKeyRef.current === songKey) {
            try { player.play(); } catch { /* player loading */ }
          }
        })();
      }
    } catch { /* player loading */ }
  }, [
    clockOffsetMs,
    currentSong?.durationMs,
    currentSong?.id,
    currentSong?.streamUrl,
    joined,
    music,
    player,
    playerStatus.currentTime,
    playerStatus.didJustFinish,
    playerStatus.isBuffering,
    playerStatus.duration,
    playerStatus.isLoaded,
    playerStatus.playing,
    syncRetry,
    syncGeneration,
  ]);

  // Report the loaded track length once it is known.
  useEffect(() => {
    // An unknown room length takes a controller report or a
    // report while the host is offline. A wrong known length
    // takes a correction report from any joined member and the
    // server waits for agreement before a guest fix lands.
    if (!music || !currentSong || music.status === 'idle' || !joined) return;
    if (music.durationMs <= 0 && !canControl && music.hostOnline) return;
    const loadedMs = playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0;
    const reportMs = musicDurationCorrectionMs(music.durationMs, loadedMs);
    if (!reportMs) return;
    const key = `${currentSong.id}:${music.durationMs}:${reportMs}`;
    if (reportedDurationRef.current === key) return;
    reportedDurationRef.current = key;
    void controlRoomMusic(roomId, { type: 'duration', queueId: currentSong.id, durationMs: reportMs })
      .then(onMusic)
      .catch(() => {
        if (reportedDurationRef.current === key) reportedDurationRef.current = '';
      });
  }, [canControl, currentSong, joined, music, onMusic, playerStatus.duration, roomId]);

  // Advance queue when song finishes.
  useEffect(() => {
    if (!music || !currentSong || music.status !== 'playing' || !playerStatus.isLoaded || !playerStatus.didJustFinish || !endedArmedRef.current) return;
    // Server accepts 'ended' from the controller, anyone when the host
    // is offline, or anyone near the known track end. A joined guest
    // whose player finished must be able to advance a hostless party
    // instead of waiting for stale-session repair.
    // Mirror the server check exactly: it uses the session durationMs,
    // not queue metadata or this player's loaded duration.
    const expectedMs = expectedMusicPositionMs(music, Date.now(), clockOffsetMs);
    const nearEnd = music.durationMs > 0 && expectedMs >= music.durationMs - 2000;
    if (!canControl && music.hostOnline && !nearEnd) return;
    if (endedSentRef.current === currentSong.id) return;
    const finishingId = currentSong.id;
    endedSentRef.current = finishingId;
    void controlRoomMusic(roomId, { type: 'ended', queueId: finishingId })
      .then(onMusic)
      .catch(() => {
        if (endedSentRef.current === finishingId) endedSentRef.current = '';
      });
  }, [canControl, clockOffsetMs, currentSong, music, onMusic, playerStatus.didJustFinish, playerStatus.duration, playerStatus.isLoaded, roomId]);

  // fn receives isCurrent: true only while this exact action still owns
  // its lane in the same room and account and the component is mounted.
  // Local setters (joined, notice, search text/results) must check it, so
  // a room A -> B -> A round trip cannot let the first A action overwrite
  // state the user created after returning to A.
  const runAction = useCallback(async (
    key: string,
    fn: (isCurrent: () => boolean) => Promise<void>,
  ) => {
    if (!meRef.current) return;
    const lane: MusicActionLane = key === 'search' ? 'search' : 'control';
    if (busyLanesRef.current[lane]) { setError('Wait for the current music action to finish.'); return; }
    const targetRoomId = roomId;
    const targetMe = meRef.current;
    const seq = actionSeqRef.current + 1;
    actionSeqRef.current = seq;
    busyOwnerRef.current[lane] = seq;
    busyLanesRef.current[lane] = true;
    setBusyActions(current => ({ ...current, [lane]: key }));
    setError('');
    const isCurrent = () => mountedRef.current
      && roomIdRef.current === targetRoomId
      && meRef.current === targetMe
      && busyOwnerRef.current[lane] === seq;
    try {
      await fn(isCurrent);
      // No stale wipe here. Room change already resets search, notice
      // and error, and wiping again would erase what the user already
      // did in the new room. Inner setters guard with isCurrent instead.
    } catch (e) {
      if (isCurrent()) {
        setError(e instanceof Error ? e.message : 'Music action could not be completed.');
      }
    } finally {
      // Only the owning action may free its lane. A stale action must
      // not unlock a newer room's in flight action.
      if (busyOwnerRef.current[lane] === seq) {
        busyOwnerRef.current[lane] = 0;
        busyLanesRef.current[lane] = false;
        if (mountedRef.current) {
          setBusyActions(current => ({ ...current, [lane]: null }));
        }
      }
    }
  }, [roomId]);

  // Listen together with no pending invite. After a decline the
  // server response flips back to accepted first, so the host
  // list never shows declined while this phone is listening.
  const joinListenTogether = useCallback(() => {
    void hapticStrongSelection();
    if (invite && inviteDeclined) {
      void runAction('accept', async isCurrent => {
        const updated = await respondRoomMusicInvite(roomId, invite.id, 'accepted');
        if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
        onMusic(updated);
      });
      return;
    }
    if (music) setJoinedScope(musicJoinedScopeFor(music));
  }, [invite, inviteDeclined, music, onMusic, roomId, runAction]);

  const handleSearch = useCallback(() => {
    const q = searchQuery.trim();
    if (!q) return;
    const songId = parseSaavnSongId(q);
    // A pasted link can shout: HTTPS://WWW.JIOSAAVN.COM/... parses
    // fine, but the plain includes test missed it and the link
    // went to song search as text instead of adding the song.
    if (!songId && q.toLowerCase().includes('saavn.com')) {
      setNotice('Paste a JioSaavn song link.');
      return;
    }
    if (songId && q.toLowerCase().includes('saavn.com')) {
      void runAction('add', async isCurrent => {
        const updated = await addRoomMusicSong(roomId, q);
        onMusic(updated);
        // Do not wipe text the user typed while the add was in flight.
        if (isCurrent() && searchQueryRef.current.trim() === q) {
          setSearchQuery('');
          searchQueryRef.current = '';
        }
      });
      return;
    }
    void runAction('search', async isCurrent => {
      try {
        const result = await searchRoomMusic(roomId, q);
        // Drop results AND failures for a query the user has edited away from.
        if (!isCurrent() || searchQueryRef.current.trim() !== q) return;
        const seen = new Set<string>();
        const results = result.results.filter(song => {
          const id = song.songId;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        setSearchResults(results);
        if (!results.length) setNotice('No songs found on JioSaavn. Try another search.');
        else setNotice('');
      } catch (error) {
        if (isCurrent() && searchQueryRef.current.trim() === q) throw error;
      }
    });
  }, [onMusic, roomId, runAction, searchQuery]);

  const handleAddResult = useCallback((song: RoomMusicSearchResult, playNow: boolean) => {
    void hapticButtonPress();
    void runAction(playNow ? 'play_now' : 'queue', async isCurrent => {
      if (playNow) {
        const res = await requestRoomMusic(roomId, { input: song.songId, song });
        onMusic(res.music);
        if (isCurrent()) {
          setJoinedScope(musicJoinedScopeFor(res.music));
          setNotice(res.notice || musicRequestNotice(res.recipientCount) || '');
        }
      } else {
        const updated = await addRoomMusicSong(roomId, song.songId, song);
        onMusic(updated);
        if (isCurrent()) setNotice(`Added "${song.title}" to queue.`);
      }
    });
  }, [onMusic, roomId, runAction]);

  const effectiveDurationMs = currentSong?.durationMs || music?.durationMs || (playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0);
  const clockActive = Boolean(music && currentSong && music.status === 'playing' && (expanded || !dismissed));
  const showBanner = Boolean(
    !expanded && !dismissed && (
      currentSong
      || invitePending
    ),
  );
  const pastEnd = Boolean(
    music && currentSong && isMusicSessionPastEnd(music, effectiveDurationMs, Date.now(), clockOffsetMs),
  );

  return (
    <>
      {showBanner && (
        <View style={[styles.banner, { backgroundColor: colors.card, borderColor: colors.line }]}>
          <FeedbackPressable
            accessibilityLabel="Open room music player"
            onPress={() => { void hapticStrongSelection(); onExpandedChange(true); }}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}
          >
            <View style={[styles.thumbSmall, { backgroundColor: colors.cardInner }]}>
              {currentSong?.thumbnailUrl ? (
                <FastImage uri={currentSong.thumbnailUrl} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              ) : (
                <Music2 size={18} color={colors.coral} />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13, fontWeight: '800' }}>
                {currentSong?.title || invite?.title || 'JioSaavn Music'}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: '600' }}>
                {invitePending && invite
                  ? `${invite.hostName} invited you to listen`
                  : currentSong?.authorName || 'JioSaavn'}
              </Text>
              {music && currentSong && (
                <View style={{ height: 3, borderRadius: 2, backgroundColor: colors.cardInner, marginTop: 4, overflow: 'hidden' }}>
                  <MusicProgressBar
                    music={music}
                    durationMs={effectiveDurationMs}
                    clockOffsetMs={clockOffsetMs}
                    active={clockActive && visible}
                    color={colors.coral}
                  />
                </View>
              )}
            </View>
          </FeedbackPressable>

          {invitePending && invite ? (
            <FeedbackPressable
              accessibilityLabel="Join music party"
              disabled={controlBusy}
              onPress={() => void runAction('accept', async isCurrent => {
                void hapticStrongSelection();
                const updated = await respondRoomMusicInvite(roomId, invite.id, 'accepted');
                if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                onMusic(updated);
              })}
              style={[styles.pillBtn, { backgroundColor: colors.coral }]}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>Join</Text>
            </FeedbackPressable>
          ) : currentSong && !joined && me ? (
            // No pending invite (missed it, it was superseded by the next
            // track, or playback started without one). Listening is a
            // local choice; the stream is already in the room state.
            // Without this the only path was stealing host.
            <FeedbackPressable
              accessibilityLabel="Listen together"
              disabled={controlBusy}
              onPress={joinListenTogether}
              style={[styles.pillBtn, { backgroundColor: colors.coral }]}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>Join</Text>
            </FeedbackPressable>
          ) : canControl && currentSong ? (
            <FeedbackPressable
              accessibilityLabel={music?.status === 'playing' ? 'Pause music' : 'Play music'}
              disabled={controlBusy}
              onPress={() => void runAction('toggle', async isCurrent => {
                void hapticButtonPress();
                const updated = await controlRoomMusic(roomId, {
                  type: music?.status === 'playing' ? 'pause' : 'play',
                });
                if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                onMusic(updated);
              })}
              style={[styles.circleBtn, { backgroundColor: colors.coral }]}
            >
              {music?.status === 'playing'
                ? <Pause size={16} color="#FFFFFF" fill="#FFFFFF" />
                : <Play size={16} color="#FFFFFF" fill="#FFFFFF" />}
            </FeedbackPressable>
          ) : null}

          {busy && <ActivityIndicator size="small" color={colors.coral} />}
          <FeedbackPressable
            accessibilityLabel="Minimize music banner"
            onPress={() => setDismissed(true)}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} color={colors.muted} />
          </FeedbackPressable>
        </View>
      )}

      {sheetMounted && <Modal visible={expanded} transparent statusBarTranslucent animationType="slide" onRequestClose={() => onExpandedChange(false)}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={chatKeyboardBehavior(Platform.OS)}>
          <FeedbackPressable feedback={false} accessibilityLabel="Close music player" onPress={() => onExpandedChange(false)} style={{ flex: 1 }} />
          <View style={[styles.sheet, { overflow: 'hidden', backgroundColor: glassTokens(colors).surfaceStrong, borderTopWidth: StyleSheet.hairlineWidth, borderColor: glassTokens(colors).border, maxHeight: Math.round(windowHeight * 0.88), paddingBottom: Math.max(16, insets.bottom + 8) }]}>
            <GuardedBlurView intensity={65} tint={glassTokens(colors).dark ? 'dark' : 'light'} fallbackColor={glassTokens(colors).surfaceStrong} />
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 999, backgroundColor: glassTokens(colors).border, marginTop: -4, marginBottom: 4 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Headphones size={20} color={colors.coral} />
                <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }}>JioSaavn Party</Text>
                {busy && <ActivityIndicator size="small" color={colors.coral} />}
              </View>
              <FeedbackPressable accessibilityLabel="Close music player" onPress={() => onExpandedChange(false)} style={[styles.circleBtn, { backgroundColor: colors.cardInner }]}>
                <X size={18} color={colors.text} />
              </FeedbackPressable>
            </View>

            <View style={[styles.searchBox, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
              <Search size={17} color={colors.muted} />
              <TextInput
                accessibilityLabel="Search JioSaavn songs"
                value={searchQuery}
                maxLength={300}
                onChangeText={value => {
                  const changedQuery = value.trim() !== searchQueryRef.current.trim();
                  setSearchQuery(value);
                  searchQueryRef.current = value;
                  // Don't leave tappable results (or a search notice) for
                  // the previous query underneath the new search text.
                  if (changedQuery) {
                    setSearchResults(current => current.length ? [] : current);
                    setNotice('');
                  }
                }}
                onSubmitEditing={handleSearch}
                returnKeyType="search"
                placeholder="Search JioSaavn songs or paste link"
                placeholderTextColor={colors.muted}
                style={{ flex: 1, color: colors.text, fontSize: 14, paddingVertical: Platform.OS === 'ios' ? 10 : 8 }}
              />
              {busyActions.search === 'search' ? (
                <ActivityIndicator size="small" color={colors.coral} />
              ) : (
                <FeedbackPressable accessibilityLabel="Search" onPress={handleSearch} style={[styles.pillBtn, { backgroundColor: colors.coral }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>Go</Text>
                </FeedbackPressable>
              )}
            </View>

            {!!error && <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>{error}</Text>}
            {!!notice && <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>{notice}</Text>}

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{ gap: 14, paddingBottom: 24 }}
            >
              {currentSong ? (
                <View style={[styles.nowCard, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={[styles.thumbLarge, { backgroundColor: colors.card }]}>
                      {currentSong.thumbnailUrl ? (
                        <FastImage uri={currentSong.thumbnailUrl} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      ) : (
                        <Music2 size={28} color={colors.coral} />
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text numberOfLines={2} style={{ color: colors.text, fontSize: 16, fontWeight: '900' }}>{currentSong.title}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, fontWeight: '600' }}>{currentSong.authorName || 'JioSaavn'}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>
                        Added by {currentSong.addedByName}{music?.hostName ? ` • Host: ${music.hostName}` : ''}
                      </Text>
                    </View>
                  </View>

                  {music && (
                    <View style={{ gap: 6 }}>
                      <View
                        onLayout={e => setSeekWidth(e.nativeEvent.layout.width)}
                        onTouchStart={e => {
                          seekTouchStartRef.current = {
                            x: e.nativeEvent.pageX,
                            y: e.nativeEvent.pageY,
                          };
                        }}
                        onTouchCancel={() => { seekTouchStartRef.current = null; }}
                        onTouchEnd={e => {
                          const start = seekTouchStartRef.current;
                          seekTouchStartRef.current = null;
                          // A scroll that began on the seek bar
                          // must never seek when the finger lifts.
                          if (!musicSeekTouchShouldFire(start, {
                            x: e.nativeEvent.pageX,
                            y: e.nativeEvent.pageY,
                          })) return;
                          if (!canControl || controlBusy || music.status === 'idle' || effectiveDurationMs <= 0 || seekWidth <= 0) return;
                          const frac = Math.min(1, Math.max(0, e.nativeEvent.locationX / seekWidth));
                          const targetMs = Math.round(frac * effectiveDurationMs);
                          void runAction('seek', async () => {
                            const updated = await controlRoomMusic(roomId, { type: 'seek', positionMs: targetMs });
                            onMusic(updated);
                          });
                        }}
                        style={{ height: 18, justifyContent: 'center' }}
                      >
                        <View pointerEvents="none" style={{ height: 5, borderRadius: 3, backgroundColor: colors.card, overflow: 'hidden' }}>
                          <MusicProgressBar
                            music={music}
                            durationMs={effectiveDurationMs}
                            clockOffsetMs={clockOffsetMs}
                            active={expanded && clockActive && visible}
                            color={colors.coral}
                          />
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <MusicTimeLabel
                          music={music}
                          durationMs={effectiveDurationMs}
                          clockOffsetMs={clockOffsetMs}
                          active={expanded && clockActive && visible}
                          color={colors.muted}
                        />
                        {pastEnd && (
                          <Text style={{ color: colors.muted, fontSize: 11 }}>Track ended</Text>
                        )}
                      </View>
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {canControl ? (
                        <>
                          <FeedbackPressable
                            accessibilityLabel={music?.status === 'playing' ? 'Pause' : 'Play'}
              disabled={controlBusy}
                            onPress={() => void runAction('playpause', async isCurrent => {
                              void hapticButtonPress();
                              const updated = await controlRoomMusic(roomId, { type: music?.status === 'playing' ? 'pause' : 'play' });
                              if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                              onMusic(updated);
                            })}
                            style={[styles.circleBtn, { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.coral }]}
                          >
                            {music?.status === 'playing'
                              ? <Pause size={18} color="#FFFFFF" fill="#FFFFFF" />
                              : <Play size={18} color="#FFFFFF" fill="#FFFFFF" />}
                          </FeedbackPressable>
                          <FeedbackPressable
                            accessibilityLabel="Next track"
              disabled={controlBusy}
                            onPress={() => void runAction('next', async () => {
                              void hapticButtonPress();
                              onMusic(await controlRoomMusic(roomId, { type: 'next' }));
                            })}
                            style={[styles.circleBtn, { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.card }]}
                          >
                            <SkipForward size={17} color={colors.text} />
                          </FeedbackPressable>
                          <FeedbackPressable
                            accessibilityLabel="Stop music"
              disabled={controlBusy}
                            onPress={() => void runAction('stop', async () => {
                              void hapticButtonPress();
                              onMusic(await controlRoomMusic(roomId, { type: 'stop' }));
                            })}
                            style={[styles.circleBtn, { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.card }]}
                          >
                            <Square size={15} color={colors.text} />
                          </FeedbackPressable>
                        </>
                      ) : (
                        <FeedbackPressable
                          accessibilityLabel="Become music host"
              disabled={controlBusy}
                          onPress={() => void runAction('host', async isCurrent => {
                            void hapticStrongSelection();
                            const updated = await claimRoomMusicHost(roomId);
                            if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                            onMusic(updated);
                          })}
                          style={[styles.pillBtn, { backgroundColor: colors.coral }]}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Take Host</Text>
                        </FeedbackPressable>
                      )}
                    </View>

                    {memberCount > 1 && canControl && (
                      <FeedbackPressable
                        accessibilityLabel="Invite room to listen"
              disabled={controlBusy}
                        onPress={() => void runAction('invite', async isCurrent => {
                          void hapticStrongSelection();
                          const res = await requestRoomMusic(roomId, { queueId: currentSong.id });
                          onMusic(res.music);
                          if (isCurrent()) setNotice(res.notice || 'Sent listen-along invite to room!');
                        })}
                        style={[styles.pillBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', gap: 5 }]}
                      >
                        <Users size={14} color={colors.text} />
                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>Invite</Text>
                      </FeedbackPressable>
                    )}
                  </View>

                  {invitePending && invite ? (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <FeedbackPressable
                        accessibilityLabel="Decline music invite"
              disabled={controlBusy}
                        onPress={() => void runAction('decline', async isCurrent => {
                          void hapticButtonPress();
                          const updated = await respondRoomMusicInvite(roomId, invite.id, 'declined');
                          if (isCurrent()) { setDismissed(true); setJoinedScope(null); }
                          onMusic(updated);
                        })}
                        style={[styles.pillBtn, { flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }]}
                      >
                        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>Decline</Text>
                      </FeedbackPressable>
                      <FeedbackPressable
                        accessibilityLabel="Join music party"
              disabled={controlBusy}
                        onPress={() => void runAction('accept', async isCurrent => {
                          void hapticStrongSelection();
                          const updated = await respondRoomMusicInvite(roomId, invite.id, 'accepted');
                          if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                          onMusic(updated);
                        })}
                        style={[styles.pillBtn, { flex: 1, backgroundColor: colors.coral }]}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '900' }}>Join party</Text>
                      </FeedbackPressable>
                    </View>
                  ) : !joined && me ? (
                    <FeedbackPressable
                      accessibilityLabel="Listen together"
              disabled={controlBusy}
                      onPress={joinListenTogether}
                      style={[styles.pillBtn, { backgroundColor: colors.coral }]}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '900' }}>Listen together</Text>
                    </FeedbackPressable>
                  ) : null}

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 }}>
                    {REACTIONS.map(emoji => {
                      const users = reactionSummary.get(emoji);
                      const count = users?.size ?? 0;
                      const mine = users?.has(me) ?? false;
                      return (
                        <FeedbackPressable
                          key={emoji}
                          hitSlop={0}
                          accessibilityLabel={`React ${emoji}`}
              disabled={controlBusy}
                          onPress={() => void runAction(`react-${emoji}`, async () => {
                            void hapticTabSelect();
                            onMusic(await reactRoomMusic(roomId, mine ? '' : emoji));
                          })}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 3,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 999,
                            backgroundColor: mine ? colors.coral : colors.card,
                          }}
                        >
                          <Text style={{ fontSize: 15 }}>{emoji}</Text>
                          {count > 0 && <Text style={{ color: mine ? '#FFFFFF' : colors.muted, fontSize: 11, fontWeight: '800' }}>{count}</Text>}
                        </FeedbackPressable>
                      );
                    })}
                  </View>
                </View>
              ) : (
                <View style={[styles.nowCard, { backgroundColor: colors.cardInner, borderColor: colors.line, alignItems: 'center', paddingVertical: 20 }]}>
                  <Music2 size={28} color={colors.muted} />
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>No song playing</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>Search JioSaavn above to play music together in sync.</Text>
                </View>
              )}

              {searchResults.length > 0 && (
                <View style={{ gap: 8 }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800' }}>SEARCH RESULTS</Text>
                  {searchResults.map(song => (
                    <View key={song.songId} style={[styles.row, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
                      <View style={[styles.thumbSmall, { backgroundColor: colors.card }]}>
                        {song.thumbnailUrl ? (
                          <FastImage uri={song.thumbnailUrl} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                        ) : (
                          <Music2 size={16} color={colors.coral} />
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>{song.title}</Text>
                        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
                          {song.authorName}{song.durationMs > 0 ? ` • ${formatMusicTime(song.durationMs)}` : ''}
                        </Text>
                      </View>
                      <FeedbackPressable accessibilityLabel={`Queue ${song.title}`} onPress={() => handleAddResult(song, false)} style={[styles.circleBtn, { backgroundColor: colors.card }]}>
                        <Plus size={16} color={colors.text} />
                      </FeedbackPressable>
                      <FeedbackPressable accessibilityLabel={`Play ${song.title}`} onPress={() => handleAddResult(song, true)} style={[styles.circleBtn, { backgroundColor: colors.coral }]}>
                        <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
                      </FeedbackPressable>
                    </View>
                  ))}
                </View>
              )}

              {queue.length > 0 && (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800' }}>UP NEXT ({Math.max(0, queue.length - (currentSong ? 1 : 0))})</Text>
                    {canControl && (
                      <FeedbackPressable
                        accessibilityLabel="Reset music queue"
                        disabled={busyActions.control !== null}
                        accessibilityState={{ disabled: busyActions.control !== null, busy: busyActions.control === 'reset' }}
                        onPress={() => void runAction('reset', async isCurrent => {
                          const updated = await resetRoomMusic(roomId);
                          if (isCurrent()) {
                            setJoinedScope(null);
                            setDismissed(false);
                            setNotice('');
                            activeSongKeyRef.current = '';
                            endedSentRef.current = '';
                            endedArmedRef.current = false;
                            try { playerRef.current?.pause(); } catch { }
                          }
                          onMusic(updated);
                        })}
                      >
                        <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '800' }}>Reset queue</Text>
                      </FeedbackPressable>
                    )}
                  </View>
                  {queue.map(song => {
                    const active = song.id === currentSong?.id;
                    const rowContent = (
                      <>
                        <View style={[styles.thumbSmall, { backgroundColor: colors.card }]}>
                          {song.thumbnailUrl ? (
                            <FastImage uri={song.thumbnailUrl} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                          ) : (
                            <Music2 size={16} color={colors.coral} />
                          )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: active ? colors.coral : colors.text, fontSize: 14, fontWeight: '800' }}>{song.title}</Text>
                          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{active ? 'Now playing' : song.authorName || song.addedByName}</Text>
                        </View>
                      </>
                    );
                    return (
                      <View key={song.id} style={[styles.row, { backgroundColor: colors.cardInner, borderColor: active ? colors.coral : colors.line }]}>
                        {canControl ? (
                          <FeedbackPressable
                            accessibilityLabel={`Play ${song.title}`}
              disabled={controlBusy}
                            onPress={() => void runAction(`play-${song.id}`, async isCurrent => {
                              void hapticButtonPress();
                              const updated = await controlRoomMusic(roomId, { type: 'play_item', queueId: song.id });
                              if (isCurrent()) setJoinedScope(musicJoinedScopeFor(updated));
                              onMusic(updated);
                            })}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}
                          >
                            {rowContent}
                          </FeedbackPressable>
                        ) : (
                          // play_item is host-only on the server. A tappable
                          // row for everyone else only produced an error.
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            {rowContent}
                          </View>
                        )}
                        {(canControl || song.addedBy === me) && (
                          <FeedbackPressable
                            accessibilityLabel={`Remove ${song.title}`}
              disabled={controlBusy}
                            onPress={() => void runAction(`rm-${song.id}`, async () => {
                              onMusic(await removeRoomMusicSong(roomId, song.id));
                            })}
                            style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Trash2 size={15} color={colors.muted} />
                          </FeedbackPressable>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>}
    </>
  );
}

// useAudioPlayer(null) still constructs a native player and subscribes to
// status. Plain chats need neither until a party appears or the sheet opens.
function RoomMusicParty(props: RoomMusicPartyProps) {
  const music = props.music?.roomId === props.roomId ? props.music : null;
  const needed = props.expanded || Boolean(music?.currentQueueId || music?.invite);
  const [activated, setActivated] = useState(false);
  useEffect(() => { if (needed) setActivated(true); }, [needed]);
  // Keep an opened sheet's draft/join and in-flight actions on close.
  // Parent keys this gate to the conversation and account.
  return needed || activated ? <RoomMusicPartyInner {...props} /> : null;
}

export default memo(RoomMusicParty);

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 12,
  },
  nowCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  thumbSmall: {
    width: 40,
    height: 40,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thumbLarge: {
    width: 64,
    height: 64,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
  },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
