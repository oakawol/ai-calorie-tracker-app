import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  expectedMusicPositionMs, formatMusicTime, isMusicJoined,
  isMusicSessionPastEnd, musicClockOffsetMs, musicDriftDecision,
  musicRequestNotice, parseSaavnSongId, sanitizeRoomMusicState,
  shouldApplyMusicCorrection, shouldApplyMusicSync,
} from '../shared/roomMusic';

describe('room music client sync (JioSaavn + expo-audio)', () => {
  it('parses JioSaavn song links and bare ids while rejecting other hosts', () => {
    expect(parseSaavnSongId('5WXAlhc2')).toBe('5WXAlhc2');
    expect(parseSaavnSongId('https://www.jiosaavn.com/song/kesariya/5WXAlhc2')).toBe('5WXAlhc2');
    expect(parseSaavnSongId('https://saavn.com/song/test-track/AbCdEf12')).toBe('AbCdEf12');
    expect(parseSaavnSongId('https://example.com/song/test/5WXAlhc2')).toBeNull();
    expect(parseSaavnSongId('')).toBeNull();
  });

  it('late join position uses the server clock offset', () => {
    const state = { status: 'playing' as const, positionMs: 10000, updatedAt: 100000, serverNow: 130000 };
    const offset = musicClockOffsetMs(130000, 125000);
    expect(offset).toBe(5000);
    expect(expectedMusicPositionMs(state, 125000, offset)).toBe(40000);
    const paused = { ...state, status: 'paused' as const };
    expect(expectedMusicPositionMs(paused, 999000, offset)).toBe(10000);
  });

  it('drift correction ignores small drift and fixes big drift for expo-audio', () => {
    const state = { status: 'playing' as const, positionMs: 0, updatedAt: 100000, serverNow: 160000 };
    const base = { state, deviceNow: 160000, clockOffsetMs: 0, joined: true };
    expect(musicDriftDecision({ ...base, playerPositionMs: 56500, playerState: 'playing' })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 'buffering' })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 40000, playerState: 'playing' })).toEqual({ kind: 'seek', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 'paused' })).toEqual({ kind: 'play', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, joined: false, playerPositionMs: 0, playerState: 'paused' })).toEqual({ kind: 'none' });
    const paused = { ...state, status: 'paused' as const, positionMs: 60000 };
    expect(musicDriftDecision({ ...base, state: paused, playerPositionMs: 60000, playerState: 'playing' })).toEqual({ kind: 'pause' });
  });

  it('throttles sync and correction commands', () => {
    expect(shouldApplyMusicSync(1000, 2000)).toBe(false);
    expect(shouldApplyMusicSync(1000, 4500)).toBe(true);
    expect(shouldApplyMusicSync(1000, 2000, true)).toBe(true);
    expect(shouldApplyMusicCorrection(1000, 5000)).toBe(false);
    expect(shouldApplyMusicCorrection(1000, 9000)).toBe(true);
  });

  it('formats song time', () => {
    expect(formatMusicTime(0)).toBe('0:00');
    expect(formatMusicTime(65000)).toBe('1:05');
    expect(formatMusicTime(3661000)).toBe('1:01:01');
  });
});

describe('room music recovery and Saavn payload sanitization', () => {
  it('solo request gets a cute notice instead of a stuck invite', () => {
    expect(musicRequestNotice(0)).toContain('only one in the room');
    expect(musicRequestNotice(2)).toBeNull();
  });

  it('sanitizes Saavn song metadata and degrades corrupt payloads', () => {
    const music = sanitizeRoomMusicState({
      roomId: 'room-1',
      queue: [
        {
          id: 'song-1',
          songId: '5WXAlhc2',
          title: 'Kesariya',
          authorName: 'Arijit Singh',
          streamUrl: 'https://aac.saavncdn.com/123/abc_320.mp4',
          thumbnailUrl: 'https://c.saavncdn.com/123/art-500x500.jpg',
          durationMs: 268000,
          reactions: 'bad',
        },
        { id: 'bad', songId: 'not valid!', title: 'Bad' },
      ],
      currentQueueId: 'missing',
      status: 'playing',
      positionMs: Number.NaN,
      updatedAt: 'bad',
      serverNow: 100000,
      recipientCount: 0,
      invite: { id: 'invite-1', queueId: 'song-1', hostUserId: 'user-1', accepted: 'bad' },
    }, 'room-1');
    expect(music?.queue).toHaveLength(1);
    expect(music?.queue[0]?.songId).toBe('5WXAlhc2');
    expect(music?.queue[0]?.streamUrl).toBe('https://aac.saavncdn.com/123/abc_320.mp4');
    expect(music?.queue[0]?.durationMs).toBe(268000);
    expect(music?.queue[0]?.reactions).toEqual([]);
    expect(music?.currentQueueId).toBeNull();
    expect(music?.status).toBe('idle');
    expect(music?.invite).toBeNull();
    expect(sanitizeRoomMusicState(null, 'room-1')).toBeNull();
    expect(sanitizeRoomMusicState({ roomId: 'other' }, 'room-1')).toBeNull();
  });

  it('detects joined state and past-end sessions', () => {
    expect(isMusicJoined({
      me: 'u1', roomId: 'r1', hostUserId: 'u2', inviteId: 'i1',
      inviteHostUserId: 'u2', inviteAccepted: true, joinedScope: null,
    })).toBe(true);
    expect(isMusicSessionPastEnd(
      { status: 'playing', positionMs: 178000, updatedAt: 1000, serverNow: 6000 },
      180000,
      6000,
      0,
    )).toBe(true);
  });

  it('music party guards stale rooms, search races and unmount', () => {
    const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
    // Payload for another room never drives this room.
    expect(party).toContain('musicProp.roomId === roomId');
    // Search and control are separate busy lanes.
    expect(party).toContain("type MusicActionLane = 'search' | 'control'");
    expect(party).toContain("key === 'search' ? 'search' : 'control'");
    // Stale actions cannot write local state after a room/account round trip.
    expect(party).toContain('isCurrent');
    expect(party).toContain('searchQueryRef.current.trim() !== q');
    // Unmount pauses the player and blocks play-after-seek on it.
    expect(party).toContain('playerRef.current?.pause()');
    expect(party).toContain('mountedRef.current && syncCommandRef.current === syncCommand');
    expect(party).toContain('syncIntentRef.current.generation === syncGeneration && playerRef.current === player');
    // Throttled resume schedules a retry instead of waiting for a poll.
    expect(party).toContain('setSyncRetry');
  });

  it('music party join, decline, queue and queue-advance gates match the server', () => {
    const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
    expect(party).toContain('Listen together');
    expect(party).toContain('Decline music invite');
    expect(party).toContain("'declined'");
    // Queue rows are only tappable for controllers (play_item is host-only).
    expect(party).toContain('{canControl ? (');
    // Guest can report duration / send ended when the host is offline,
    // and ended near the known session end, mirroring the server.
    expect(party).toContain('!canControl && music.hostOnline');
    expect(party).toContain('music.durationMs > 0 && expectedMs >= music.durationMs - 2000');
    // Reaction counts count each user once.
    expect(party).toContain('new Set(currentSong.reactions');
  });

  it('uses expo-audio and has zero YouTube or WebView player code', () => {
    const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
    expect(party).toContain('useAudioPlayer');
    expect(party).not.toContain('react-native-webview');
    expect(party.toLowerCase()).not.toContain('youtube');
  });
});
