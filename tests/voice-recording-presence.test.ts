import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyVoiceRecordingEvent,
  pruneVoiceRecorders,
  voiceRecordingLabel,
} from '../shared/voiceRecordingPresence';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomSocket = readFileSync('src/lib/roomChat.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('voice recording presence', () => {
  it('tracks multiple recorders and removes each on stop', () => {
    let state = applyVoiceRecordingEvent({}, { roomId: 'room', userId: 'one', displayName: 'Aviral', recording: true }, 1000);
    state = applyVoiceRecordingEvent(state, { roomId: 'room', userId: 'two', displayName: 'Dost', recording: true }, 1000);
    expect(voiceRecordingLabel(Object.values(state.room ?? {}))).toBe('Aviral and Dost recording audio…');
    state = applyVoiceRecordingEvent(state, { roomId: 'room', userId: 'one', displayName: 'Aviral', recording: false }, 2000);
    expect(voiceRecordingLabel(Object.values(state.room ?? {}))).toBe('Dost recording audio…');
  });

  it('expires stale recorders without a stop event', () => {
    const state = applyVoiceRecordingEvent({}, { roomId: 'room', userId: 'one', displayName: 'Aviral', recording: true }, 1000);
    expect(pruneVoiceRecorders(state, 12999)).toBe(state);
    expect(pruneVoiceRecorders(state, 13001)).toEqual({});
  });

  it('labels three or more recorders compactly', () => {
    expect(voiceRecordingLabel([
      { userId: '1', displayName: 'Aviral', expiresAt: 1 },
      { userId: '2', displayName: 'Dost', expiresAt: 1 },
      { userId: '3', displayName: 'Teesra', expiresAt: 1 },
      { userId: '4', displayName: 'Chautha', expiresAt: 1 },
    ])).toBe('Aviral, Dost and 2 others recording audio…');
  });

  it('wires heartbeat and indicator into header and room list', () => {
    expect(roomSocket).toContain('sendRecording(roomId: string, recording: boolean)');
    expect(roomChat).toContain('VOICE_RECORDING_HEARTBEAT_MS');
    expect(roomChat).toContain('RecordingMicPulse');
    expect(roomChat).toContain("recordingLabel: activeRecorders.length ? 'recording audio...' : undefined");
    expect(roomChat).toContain('<RecordingMicPulse size={14} />');
    expect(roomChat).toContain('voiceRecordingLabel(roomRecorders)');
    expect(roomChat).toContain('<RecordingBubble recorders={shownRecorders} members={members} colors={colors} />');
    expect(roomChat).toContain('<LiveRecordingWaveform samples={recordSamples} paused={paused} color={dm.text} />');
    expect(roomChat).toContain('function RecordingComposer');
    expect(roomChat).toContain('sampleRoomRecording(');
    expect(roomChat).toContain('setInterval(tick, ROOM_RECORDING_INTERVAL_MS)');
    expect(roomChat).not.toContain('useAudioRecorderState(recorder');
    expect(roomChat).toContain('meteringToLevel(recorderState.metering)');
    expect(roomChat).not.toContain('[0.25, 0.35, 0.3, 0.45');
    expect(server).toContain("event?.type === 'recording'");
    expect(server).toContain('clearVoiceRecordingForSocket(socket)');
  });
});

describe('approved voice waveform preview layout', () => {
  it('keeps compact neutral recording controls in preview order', () => {
    const pill = roomChat.indexOf("minHeight: 44, backgroundColor: dm.surfaceStrong", roomChat.indexOf("function RecordingComposer"));
    const timer = roomChat.indexOf('durationLabel(recordElapsedMs)', pill);
    const waveform = roomChat.indexOf('<LiveRecordingWaveform samples={recordSamples} paused={paused} color={dm.text} />', pill);
    const stop = roomChat.indexOf('Stop and preview voice note', pill);
    const trash = roomChat.indexOf('Cancel voice note', pill);
    const pause = roomChat.indexOf("paused ? 'Resume recording' : 'Pause recording'", pill);
    const send = roomChat.indexOf('Send voice note', pill);
    expect(pill).toBeGreaterThan(-1);
    expect(timer).toBeGreaterThan(pill);
    expect(waveform).toBeGreaterThan(timer);
    expect(stop).toBeGreaterThan(waveform);
    expect(trash).toBeGreaterThan(stop);
    expect(pause).toBeGreaterThan(trash);
    expect(send).toBeGreaterThan(pause);
    const voiceControls = roomChat.slice(pill, send + 500);
    expect(voiceControls).not.toContain('>Cancel</Text>');
    expect(voiceControls).not.toContain('>Pause</Text>');
    expect(voiceControls).not.toContain('>Resume</Text>');
  });
});
