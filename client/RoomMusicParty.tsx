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
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import {
  Headphones,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  SkipForward,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react-native';
import { useAppTheme } from '../src/theme/ThemeContext';
import FastImage from './FastImage';
import { FeedbackPressable } from './Motion';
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
  musicClockOffsetMs,
  musicDriftDecision,
  musicRequestNotice,
  parseSaavnSongId,
  shouldApplyMusicCorrection,
  shouldApplyMusicSync,
  type AudioPlayerTransportState,
} from '../shared/roomMusic';

const REACTIONS = ['❤️', '🔥', '😂', '👍', '😮', '🎉'];

function useMusicClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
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

function RoomMusicPartyInner({
  roomId, me, memberCount, music, onMusic: onMusicProp, expanded, onExpandedChange,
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
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RoomMusicSearchResult[]>([]);
  const busyRef = useRef(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const busy = busyAction !== null;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [joinedOpenRoomId, setJoinedOpenRoomId] = useState('');
  const [seekWidth, setSeekWidth] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const lastSyncRef = useRef(0);
  const lastCorrectionRef = useRef(0);
  const reportedDurationRef = useRef('');
  const endedSentRef = useRef('');
  const endedArmedRef = useRef(false);
  const lastInviteIdRef = useRef('');
  const activeSongKeyRef = useRef('');
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  const busyOwnerRef = useRef(0);
  const actionSeqRef = useRef(0);
  // Async actions started in a previous room must never overwrite this
  // room's music state when they finally resolve.
  const onMusic = useCallback((next: RoomMusicState) => {
    if (next.roomId === roomIdRef.current) onMusicProp(next);
  }, [onMusicProp]);

  useEffect(() => {
    setSearchQuery('');
    setSearchResults([]);
    setError('');
    setNotice('');
    setJoinedOpenRoomId('');
    setDismissed(false);
    lastSyncRef.current = 0;
    lastCorrectionRef.current = 0;
    reportedDurationRef.current = '';
    endedSentRef.current = '';
    endedArmedRef.current = false;
    lastInviteIdRef.current = '';
    activeSongKeyRef.current = '';
    busyOwnerRef.current = 0;
    busyRef.current = false;
    setBusyAction(null);
  }, [roomId]);

  const queue = music?.queue ?? [];
  const currentSong = useMemo(
    () => queue.find(song => song.id === music?.currentQueueId) ?? null,
    [queue, music?.currentQueueId],
  );
  const invite = music?.invite ?? null;
  const inviteAccepted = !!invite?.accepted.some(person => person.userId === me);
  const inviteDeclined = !!invite?.declined.some(person => person.userId === me);
  const joined = music ? isMusicJoined({
    me,
    hostUserId: music.hostUserId,
    ownerId: music.ownerId,
    inviteHostUserId: invite?.hostUserId ?? null,
    inviteAccepted,
    joinedOpen: joinedOpenRoomId === roomId,
  }) : false;
  const canControl = !!music && (music.ownerId === me || music.hostUserId === me || !music.hostUserId);

  const player = useAudioPlayer(joined && currentSong?.streamUrl ? currentSong.streamUrl : null);
  const playerStatus = useAudioPlayerStatus(player);

  const clockOffsetMs = useMemo(
    () => (music ? musicClockOffsetMs(music.serverNow, Date.now()) : 0),
    [music],
  );

  useEffect(() => {
    if (!invite || invite.id === lastInviteIdRef.current) return;
    lastInviteIdRef.current = invite.id;
    setDismissed(false);
  }, [invite]);

  useEffect(() => {
    if (music?.status === 'playing') setDismissed(false);
  }, [music?.status, music?.currentQueueId]);

  useEffect(() => {
    if (!joined || !currentSong?.streamUrl || music?.status !== 'playing') return;
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true }).catch(() => undefined);
  }, [currentSong?.streamUrl, joined, music?.status]);

  useEffect(() => () => {
    void setAudioModeAsync({ shouldPlayInBackground: false }).catch(() => undefined);
  }, []);

  // Synchronize expo-audio player state with room clock & server state.
  useEffect(() => {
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
    if (!shouldApplyMusicSync(lastSyncRef.current, now, songChanged)) return;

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
    if (!songChanged && action.kind === 'seek' && !shouldApplyMusicCorrection(lastCorrectionRef.current, now)) return;

    lastSyncRef.current = now;
    if (action.kind === 'seek') lastCorrectionRef.current = now;

    try {
      if (action.kind === 'pause') {
        player.pause();
      } else if (action.kind === 'seek') {
        void Promise.resolve(player.seekTo(action.positionMs / 1000)).catch(() => undefined);
      } else if (action.kind === 'play') {
        const seekMs = action.positionMs;
        const syncAt = lastSyncRef.current;
        void (async () => {
          if (seekMs > 1500) {
            await Promise.resolve(player.seekTo(seekMs / 1000)).catch(() => undefined);
          }
          // A pause or song change during the seek must win over this play.
          if (lastSyncRef.current === syncAt && activeSongKeyRef.current === songKey) {
            try { player.play(); } catch { /* player loading */ }
          }
        })();
      }
    } catch { /* player loading */ }
  }, [
    clockOffsetMs,
    currentSong?.id,
    currentSong?.streamUrl,
    joined,
    music,
    player,
    playerStatus.currentTime,
    playerStatus.didJustFinish,
    playerStatus.isBuffering,
    playerStatus.isLoaded,
    playerStatus.playing,
  ]);

  // Report track duration once loaded if server has 0.
  useEffect(() => {
    if (!music || !currentSong || !canControl) return;
    const loadedMs = playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0;
    if (loadedMs <= 0 || music.durationMs > 0) return;
    const key = `${currentSong.id}:${loadedMs}`;
    if (reportedDurationRef.current === key) return;
    reportedDurationRef.current = key;
    void controlRoomMusic(roomId, { type: 'duration', queueId: currentSong.id, durationMs: loadedMs })
      .then(onMusic)
      .catch(() => {
        if (reportedDurationRef.current === key) reportedDurationRef.current = '';
      });
  }, [canControl, currentSong, music, onMusic, playerStatus.duration, roomId]);

  // Advance queue when song finishes.
  useEffect(() => {
    if (!music || !currentSong || !canControl || !playerStatus.isLoaded || !playerStatus.didJustFinish || !endedArmedRef.current) return;
    if (endedSentRef.current === currentSong.id) return;
    const finishingId = currentSong.id;
    endedSentRef.current = finishingId;
    void controlRoomMusic(roomId, { type: 'ended', queueId: finishingId })
      .then(onMusic)
      .catch(() => {
        if (endedSentRef.current === finishingId) endedSentRef.current = '';
      });
  }, [canControl, currentSong, music, onMusic, playerStatus.didJustFinish, playerStatus.isLoaded, roomId]);

  const runAction = useCallback(async (key: string, fn: () => Promise<void>) => {
    if (busyRef.current) return;
    const targetRoomId = roomId;
    const seq = actionSeqRef.current + 1;
    actionSeqRef.current = seq;
    busyOwnerRef.current = seq;
    busyRef.current = true;
    setBusyAction(key);
    setError('');
    try {
      await fn();
      // No stale wipe here. Room change already resets search, notice
      // and error, and wiping again would erase what the user already
      // did in the new room. Inner setters guard by room instead.
    } catch (e) {
      if (roomIdRef.current === targetRoomId) {
        setError(e instanceof Error ? e.message : 'Music action could not be completed.');
      }
    } finally {
      // Only the owning action may free the busy slot. A stale action must
      // not unlock a newer room's in flight action.
      if (busyOwnerRef.current === seq) {
        busyOwnerRef.current = 0;
        busyRef.current = false;
        setBusyAction(null);
      }
    }
  }, [roomId]);

  const handleSearch = useCallback(() => {
    const q = searchQuery.trim();
    if (!q) return;
    const songId = parseSaavnSongId(q);
    if (songId && q.includes('saavn.com')) {
      void runAction('add', async () => {
        const updated = await addRoomMusicSong(roomId, q);
        onMusic(updated);
        if (roomIdRef.current === roomId) setSearchQuery('');
      });
      return;
    }
    void runAction('search', async () => {
      const result = await searchRoomMusic(roomId, q);
      if (roomIdRef.current !== roomId) return;
      setSearchResults(result.results.filter((song, index, all) => all.findIndex(other => other.songId === song.songId) === index));
      if (!result.results.length) setNotice('No songs found on JioSaavn. Try another search.');
      else setNotice('');
    });
  }, [onMusic, roomId, runAction, searchQuery]);

  const handleAddResult = useCallback((song: RoomMusicSearchResult, playNow: boolean) => {
    void hapticButtonPress();
    void runAction(playNow ? 'play_now' : 'queue', async () => {
      if (playNow) {
        const res = await requestRoomMusic(roomId, { input: song.songId, song });
        onMusic(res.music);
        setJoinedOpenRoomId(roomId);
        if (roomIdRef.current === roomId) setNotice(res.notice || musicRequestNotice(res.recipientCount) || '');
      } else {
        const updated = await addRoomMusicSong(roomId, song.songId, song);
        onMusic(updated);
        if (roomIdRef.current === roomId) setNotice(`Added "${song.title}" to queue.`);
      }
    });
  }, [onMusic, roomId, runAction]);

  const effectiveDurationMs = currentSong?.durationMs || music?.durationMs || (playerStatus.duration > 0 ? Math.round(playerStatus.duration * 1000) : 0);
  const clockActive = Boolean(music && currentSong && music.status === 'playing' && (expanded || !dismissed));
  const showBanner = Boolean(
    !expanded && !dismissed && (
      currentSong
      || (invite && invite.hostUserId !== me && !inviteAccepted && !inviteDeclined)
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
                {invite && invite.hostUserId !== me && !inviteAccepted && !inviteDeclined
                  ? `${invite.hostName} invited you to listen`
                  : currentSong?.authorName || 'JioSaavn'}
              </Text>
              {music && currentSong && (
                <View style={{ height: 3, borderRadius: 2, backgroundColor: colors.cardInner, marginTop: 4, overflow: 'hidden' }}>
                  <MusicProgressBar
                    music={music}
                    durationMs={effectiveDurationMs}
                    clockOffsetMs={clockOffsetMs}
                    active={clockActive}
                    color={colors.coral}
                  />
                </View>
              )}
            </View>
          </FeedbackPressable>

          {invite && invite.hostUserId !== me && !inviteAccepted && !inviteDeclined ? (
            <FeedbackPressable
              accessibilityLabel="Join music party"
              onPress={() => void runAction('accept', async () => {
                void hapticStrongSelection();
                const updated = await respondRoomMusicInvite(roomId, invite.id, 'accepted');
                setJoinedOpenRoomId(roomId);
                onMusic(updated);
              })}
              style={[styles.pillBtn, { backgroundColor: colors.coral }]}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>Join</Text>
            </FeedbackPressable>
          ) : canControl && currentSong ? (
            <FeedbackPressable
              accessibilityLabel={music?.status === 'playing' ? 'Pause music' : 'Play music'}
              onPress={() => void runAction('toggle', async () => {
                void hapticButtonPress();
                const updated = await controlRoomMusic(roomId, {
                  type: music?.status === 'playing' ? 'pause' : 'play',
                });
                setJoinedOpenRoomId(roomId);
                onMusic(updated);
              })}
              style={[styles.circleBtn, { backgroundColor: colors.coral }]}
            >
              {music?.status === 'playing'
                ? <Pause size={16} color="#FFFFFF" fill="#FFFFFF" />
                : <Play size={16} color="#FFFFFF" fill="#FFFFFF" />}
            </FeedbackPressable>
          ) : null}

          <FeedbackPressable
            accessibilityLabel="Minimize music banner"
            onPress={() => setDismissed(true)}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} color={colors.muted} />
          </FeedbackPressable>
        </View>
      )}

      <Modal visible={expanded} transparent statusBarTranslucent animationType="slide" onRequestClose={() => onExpandedChange(false)}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={chatKeyboardBehavior(Platform.OS)}>
          <FeedbackPressable feedback={false} accessibilityLabel="Close music player" onPress={() => onExpandedChange(false)} style={{ flex: 1 }} />
          <View style={[styles.sheet, { backgroundColor: colors.card, maxHeight: Math.round(windowHeight * 0.88) }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Headphones size={20} color={colors.coral} />
                <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }}>JioSaavn Party</Text>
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
                onChangeText={setSearchQuery}
                onSubmitEditing={handleSearch}
                returnKeyType="search"
                placeholder="Search JioSaavn songs or paste link"
                placeholderTextColor={colors.muted}
                style={{ flex: 1, color: colors.text, fontSize: 14, paddingVertical: Platform.OS === 'ios' ? 10 : 8 }}
              />
              {busyAction === 'search' ? (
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
                        onTouchEnd={e => {
                          if (!canControl || effectiveDurationMs <= 0 || seekWidth <= 0) return;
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
                            active={clockActive}
                            color={colors.coral}
                          />
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <MusicTimeLabel
                          music={music}
                          durationMs={effectiveDurationMs}
                          clockOffsetMs={clockOffsetMs}
                          active={clockActive}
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
                            onPress={() => void runAction('playpause', async () => {
                              void hapticButtonPress();
                              const updated = await controlRoomMusic(roomId, { type: music?.status === 'playing' ? 'pause' : 'play' });
                              setJoinedOpenRoomId(roomId);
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
                          onPress={() => void runAction('host', async () => {
                            void hapticStrongSelection();
                            setJoinedOpenRoomId(roomId);
                            onMusic(await claimRoomMusicHost(roomId));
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
                        onPress={() => void runAction('invite', async () => {
                          void hapticStrongSelection();
                          const res = await requestRoomMusic(roomId, { queueId: currentSong.id });
                          onMusic(res.music);
                          if (roomIdRef.current === roomId) setNotice(res.notice || 'Sent listen-along invite to room!');
                        })}
                        style={[styles.pillBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', gap: 5 }]}
                      >
                        <Users size={14} color={colors.text} />
                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>Invite</Text>
                      </FeedbackPressable>
                    )}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 }}>
                    {REACTIONS.map(emoji => {
                      const count = currentSong.reactions.filter(r => r.emoji === emoji).length;
                      const mine = currentSong.reactions.some(r => r.userId === me && r.emoji === emoji);
                      return (
                        <FeedbackPressable
                          key={emoji}
                          accessibilityLabel={`React ${emoji}`}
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
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800' }}>UP NEXT ({queue.length})</Text>
                    {canControl && (
                      <FeedbackPressable
                        accessibilityLabel="Reset music queue"
                        onPress={() => void runAction('reset', async () => { onMusic(await resetRoomMusic(roomId)); })}
                      >
                        <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '800' }}>Clear</Text>
                      </FeedbackPressable>
                    )}
                  </View>
                  {queue.map(song => {
                    const active = song.id === currentSong?.id;
                    return (
                      <View key={song.id} style={[styles.row, { backgroundColor: colors.cardInner, borderColor: active ? colors.coral : colors.line }]}>
                        <FeedbackPressable
                          accessibilityLabel={`Play ${song.title}`}
                          onPress={() => void runAction(`play-${song.id}`, async () => {
                            void hapticButtonPress();
                            setJoinedOpenRoomId(roomId);
                            onMusic(await controlRoomMusic(roomId, { type: 'play_item', queueId: song.id }));
                          })}
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}
                        >
                          <View style={[styles.thumbSmall, { backgroundColor: colors.card }]}>
                            {song.thumbnailUrl ? (
                              <FastImage uri={song.thumbnailUrl} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            ) : (
                              <Music2 size={16} color={colors.coral} />
                            )}
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ color: active ? colors.coral : colors.text, fontSize: 14, fontWeight: '800' }}>{song.title}</Text>
                            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{song.authorName || song.addedByName}</Text>
                          </View>
                        </FeedbackPressable>
                        {(canControl || song.addedBy === me) && (
                          <FeedbackPressable
                            accessibilityLabel={`Remove ${song.title}`}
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
      </Modal>
    </>
  );
}

export default memo(RoomMusicPartyInner);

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
