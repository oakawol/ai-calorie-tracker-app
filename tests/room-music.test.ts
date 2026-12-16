import { describe, expect, it } from 'vitest';
import {
  expectedMusicPositionMs, formatMusicTime, isMusicSessionPastEnd, musicClockOffsetMs,
  musicDriftDecision, musicRequestNotice, parseYouTubeVideoId, sanitizeRoomMusicState,
  isMusicJoined, isMusicPlayerConfigError, musicPlayerPageUrl,
  musicPlayerWatchdogDecision, queueMusicPlayerCommand, shouldAllowMusicWebViewNavigation,
  shouldApplyMusicCorrection, shouldApplyMusicSync,
} from '../shared/roomMusic';

describe('room music client sync', () => {
  it('parses official youtube links and rejects other hosts', () => {
    expect(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('late join position uses the server clock offset', () => {
    const state = { status: 'playing' as const, positionMs: 10000, updatedAt: 100000, serverNow: 130000 };
    const offset = musicClockOffsetMs(130000, 125000);
    expect(offset).toBe(5000);
    expect(expectedMusicPositionMs(state, 125000, offset)).toBe(40000);
    const paused = { ...state, status: 'paused' as const };
    expect(expectedMusicPositionMs(paused, 999000, offset)).toBe(10000);
  });

  it('drift correction ignores small drift and fixes big drift', () => {
    const state = { status: 'playing' as const, positionMs: 0, updatedAt: 100000, serverNow: 160000 };
    const base = { state, deviceNow: 160000, clockOffsetMs: 0, joined: true };
    expect(musicDriftDecision({ ...base, playerPositionMs: 56500, playerState: 1 })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 3 })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 40000, playerState: 1 })).toEqual({ kind: 'seek', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, playerPositionMs: 0, playerState: 2 })).toEqual({ kind: 'play', positionMs: 60000 });
    expect(musicDriftDecision({ ...base, joined: false, playerPositionMs: 0, playerState: 2 })).toEqual({ kind: 'none' });
    const paused = { ...state, status: 'paused' as const, positionMs: 60000 };
    expect(musicDriftDecision({ ...base, state: paused, playerPositionMs: 60000, playerState: 1 })).toEqual({ kind: 'pause' });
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


describe('room music recovery', () => {
  it('solo request gets a cute notice instead of a stuck invite', () => {
    expect(musicRequestNotice(0)).toContain('only one in the room');
    expect(musicRequestNotice(2)).toBeNull();
  });

  it('corrupt music payload degrades without blocking the room', () => {
    const music = sanitizeRoomMusicState({
      roomId: 'room-1',
      queue: [
        { id: 'song-1', videoId: 'dQw4w9WgXcQ', title: 'Song', reactions: 'bad' },
        { id: 'bad', videoId: 'not valid', title: 'Bad' },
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
    expect(music?.queue[0]?.reactions).toEqual([]);
    expect(music?.currentQueueId).toBeNull();
    expect(music?.status).toBe('idle');
    expect(music?.invite).toBeNull();
    expect(sanitizeRoomMusicState(null, 'room-1')).toBeNull();
    expect(sanitizeRoomMusicState({ roomId: 'other' }, 'room-1')).toBeNull();
  });
});


describe('music player stuck recovery', () => {
  const base = {
    active: true, ready: false, expectedPlaying: true, playerState: null,
    startedAt: 1000, lastHeartbeatAt: 0, stateChangedAt: 1000, now: 1000, autoRetries: 0,
  };
  it('retries once then fails closed when ready never arrives', () => {
    expect(musicPlayerWatchdogDecision({ ...base, now: 8999 })).toBe('none');
    expect(musicPlayerWatchdogDecision({ ...base, now: 9000 })).toBe('retry');
    expect(musicPlayerWatchdogDecision({ ...base, now: 9000, autoRetries: 1 })).toBe('fail');
  });
  it('recovers a dead heartbeat and long buffering', () => {
    expect(musicPlayerWatchdogDecision({ ...base, ready: true, playerState: 1, lastHeartbeatAt: 2000, now: 11000 })).toBe('retry');
    expect(musicPlayerWatchdogDecision({ ...base, ready: true, playerState: 3, lastHeartbeatAt: 15000, stateChangedAt: 1000, now: 16000 })).toBe('retry');
  });
  it('shows tap to play when autoplay is refused', () => {
    expect(musicPlayerWatchdogDecision({ ...base, ready: true, playerState: 5, lastHeartbeatAt: 4000, stateChangedAt: 1000, now: 3500 })).toBe('tap_to_play');
    expect(musicPlayerWatchdogDecision({ ...base, ready: true, expectedPlaying: false, playerState: 2, lastHeartbeatAt: 4000, stateChangedAt: 1000, now: 9000 })).toBe('none');
  });
  it('keeps only the newest boot command intent', () => {
    let pending = queueMusicPlayerCommand([], { type: 'load', queueId: 'one', videoId: 'dQw4w9WgXcQ', seconds: 3 });
    pending = queueMusicPlayerCommand(pending, { type: 'pause' });
    pending = queueMusicPlayerCommand(pending, { type: 'load', queueId: 'two', videoId: 'dQw4w9WgXcQ', seconds: 0 });
    expect(pending).toEqual([{ type: 'load', queueId: 'two', videoId: 'dQw4w9WgXcQ', seconds: 0 }]);
    pending = queueMusicPlayerCommand(pending, { type: 'play' });
    pending = queueMusicPlayerCommand(pending, { type: 'pause' });
    expect(pending.map(item => item.type)).toEqual(['load', 'pause']);
  });
  it('blocks top frame escape from the embed', () => {
    expect(shouldAllowMusicWebViewNavigation('about:blank', true)).toBe(true);
    expect(shouldAllowMusicWebViewNavigation('https://www.youtube.com/watch?v=dQw4w9WgXcQ', true)).toBe(false);
    expect(shouldAllowMusicWebViewNavigation('https://www.youtube.com/embed/dQw4w9WgXcQ', false)).toBe(true);
    expect(shouldAllowMusicWebViewNavigation('https://www.youtube.com/embed/dQw4w9WgXcQ', true)).toBe(true);
    expect(shouldAllowMusicWebViewNavigation('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', true)).toBe(true);
    expect(shouldAllowMusicWebViewNavigation('https://accounts.google.com/signin', true)).toBe(false);
    expect(shouldAllowMusicWebViewNavigation('javascript:alert(1)', false)).toBe(false);
  });
  it('detects a playing session already past the song end', () => {
    const state = { status: 'playing' as const, positionMs: 0, updatedAt: 100000, serverNow: 100000 };
    expect(isMusicSessionPastEnd(state, 180000, 279000, 0)).toBe(false);
    expect(isMusicSessionPastEnd(state, 180000, 282000, 0)).toBe(true);
    expect(isMusicSessionPastEnd({ ...state, status: 'paused' as const }, 180000, 999000, 0)).toBe(false);
    expect(isMusicSessionPastEnd(state, 0, 999000, 0)).toBe(false);
  });
});


describe('music player referer and joined state', () => {
  it('uses the hosted player page so YouTube receives a real referer', () => {
    expect(musicPlayerPageUrl('dQw4w9WgXcQ', 42.9, true)).toBe(
      'https://oakawol.online/calorie-api/music-player?videoId=dQw4w9WgXcQ&start=42&autoplay=1',
    );
    expect(musicPlayerPageUrl('bad', 0, true)).toBeNull();
    expect(shouldAllowMusicWebViewNavigation('https://oakawol.online/calorie-api/music-player?videoId=dQw4w9WgXcQ', true)).toBe(true);
    expect(shouldAllowMusicWebViewNavigation('https://oakawol.online/other', true)).toBe(false);
    expect(isMusicPlayerConfigError(152)).toBe(true);
    expect(isMusicPlayerConfigError(153)).toBe(true);
    expect(isMusicPlayerConfigError(150)).toBe(false);
  });
  it('owner and host can play without an invite and guests join explicitly', () => {
    const base = { me: 'me', hostUserId: 'host', ownerId: 'owner', inviteHostUserId: null, inviteAccepted: false, joinedOpen: false };
    expect(isMusicJoined(base)).toBe(false);
    expect(isMusicJoined({ ...base, ownerId: 'me' })).toBe(true);
    expect(isMusicJoined({ ...base, hostUserId: 'me' })).toBe(true);
    expect(isMusicJoined({ ...base, joinedOpen: true })).toBe(true);
    expect(isMusicJoined({ ...base, inviteHostUserId: 'host', inviteAccepted: true })).toBe(true);
    expect(isMusicJoined({ ...base, inviteHostUserId: 'host', ownerId: 'me' })).toBe(false);
  });
  it('tap prompt stays away for a direct player tap', () => {
    const base = {
      active: true, ready: true, expectedPlaying: true, playerState: 5,
      startedAt: 1000, lastHeartbeatAt: 20000, stateChangedAt: 1000, now: 20000, autoRetries: 0,
    };
    expect(musicPlayerWatchdogDecision(base)).toBe('tap_to_play');
    expect(musicPlayerWatchdogDecision({ ...base, tapPromptDismissedAt: 10000 })).toBe('none');
    expect(musicPlayerWatchdogDecision({ ...base, tapPromptDismissedAt: 1000 })).toBe('tap_to_play');
  });
});
