import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOM_RECORDING_LIMIT_MS, confirmRoomRecordingStart, roomComposerBottomInset, sampleRoomRecording } from '../shared/roomRecording';

const source = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('room voice recorder stays inside the chat', () => {
  it('confirms native recording on either platform, tolerates transient status and rejects bounded failures', async () => {
    let sample = 0;
    const wait = async () => {};
    expect(await confirmRoomRecordingStart(() => {
      if (++sample === 1) throw new Error('not ready');
      return { isRecording: sample >= 3 };
    }, () => true, wait)).toBe(true);
    expect(sample).toBe(3);
    sample = 0;
    expect(await confirmRoomRecordingStart(() => { sample++; return { isRecording: false }; }, () => true, wait)).toBe(false);
    expect(sample).toBe(6);
    expect(await confirmRoomRecordingStart(() => ({ isRecording: true, canRecord: false }), () => true, wait)).toBe(false);
    expect(await confirmRoomRecordingStart(() => { throw new Error('cancelled'); }, () => false, wait)).toBe(false);
  });

  it('catches a throwing native status getter and maintains bounded elapsed time', () => {
    const read = () => { throw new Error('native audio service interrupted'); };
    expect(sampleRoomRecording(read, 1000, 80, false)).toEqual({ durationMillis: 1080, available: false });
    expect(sampleRoomRecording(read, 1000, 80, true)).toEqual({ durationMillis: 1000, available: false });
    expect(sampleRoomRecording(read, ROOM_RECORDING_LIMIT_MS - 30, 80, false).durationMillis).toBe(ROOM_RECORDING_LIMIT_MS);
  });

  it('normalizes invalid samples and never runs the recording clock backwards', () => {
    expect(sampleRoomRecording(() => ({ durationMillis: NaN, metering: Infinity }), 1000, 80, false))
      .toEqual({ durationMillis: 1080, available: false });
    expect(sampleRoomRecording(() => ({ durationMillis: 800, metering: -25 }), 1000, 80, false))
      .toEqual({ durationMillis: 1000, metering: -25, available: true });
    expect(sampleRoomRecording(() => ({ durationMillis: 1100, metering: -Infinity }), 1000, 80, false))
      .toEqual({ durationMillis: 1100, metering: undefined, available: true });
  });

  it('ignores stale iOS keyboard height on taller recording or preview docks', () => {
    expect(roomComposerBottomInset('ios', true, 336, 34, false)).toBe(348);
    expect(roomComposerBottomInset('ios', true, 336, 34, true)).toBe(42);
    expect(roomComposerBottomInset('ios', false, 336, 34, true)).toBe(42);
    expect(roomComposerBottomInset('android', true, 336, 24, true)).toBe(32);
    expect(roomComposerBottomInset('android', true, 336, 24, false)).toBe(12);
    expect(roomComposerBottomInset('ios', true, Number.NaN, 34, false)).toBe(12);
  });

  it('dismisses keyboard before permission, preserves system prompt scope, samples recorder only in a guarded effect', () => {
    const start = source.slice(source.indexOf('const startRecording ='), source.indexOf('const toggleRecordingPause ='));
    expect(start.indexOf('Keyboard.dismiss()')).toBeLessThan(start.indexOf('requestRecordingPermissionsAsync'));
    expect(start).toContain('setKeyboardHeight(0)');
    expect(start).toContain('withSystemPicker(() => AudioModule.requestRecordingPermissionsAsync())');
    expect(start).toContain('isCapturedAccountCurrent(captured)');
    expect(source).toContain("audioSource: 'mic'");
    expect(source).not.toContain("audioSource: 'voice_communication'");
    expect(start).toContain('() => stillCurrent() && !nativeFailed');
    expect(source).toContain('status.hasError || status.mediaServicesDidReset');
    expect(start).toContain('cancelVoiceSession()');
    const composer = source.slice(source.indexOf('function RecordingComposer'), source.indexOf('function useChatCoachSummary'));
    expect(composer).not.toContain('useAudioRecorderState(recorder');
    expect(composer).toContain('sampleRoomRecording(');
    expect(composer).toContain('() => recorder.getStatus()');
    expect(composer).toContain('clearInterval(timer)');
    expect(source).toContain('roomComposerBottomInset(Platform.OS, keyboardOpen, keyboardHeight, insets.bottom, recording || !!voicePreview)');
  });

  it('retains a recorded preview while copying, protects captured reply and room, and clears only after a successful enqueue', () => {
    const preview = source.slice(source.indexOf('const sendVoicePreview ='), source.indexOf('const sendDocument = async'));
    expect(preview).toContain('busyRef.current || voiceStoppingRef.current');
    expect(preview.indexOf('const queued = await enqueueMessage')).toBeLessThan(preview.indexOf('setVoicePreviewBoth(null)'));
    expect(preview).toContain('voicePreviewRef.current !== preview');
    expect(preview).toContain('voiceSessionRef.current !== session');
    expect(preview).toContain('setReplyTo(current => current?.id === replyToId ? null : current)');
    const stop = source.slice(source.indexOf('const stopRecordingToPreview ='), source.indexOf('const cancelRecording ='));
    expect(stop.indexOf('setVoicePreviewBoth(preview)')).toBeLessThan(stop.indexOf('const queued = await enqueueMessage'));
    expect(stop.indexOf('const queued = await enqueueMessage')).toBeLessThan(stop.indexOf('setVoicePreviewBoth(null)'));
  });

  it('does not discard a newer gallery/document/camera draft or consume a busy camera session', () => {
    expect(source).toContain("draftRef.current === draftAtTap");
    expect(source).toContain("draftRef.current === draft.sourceDraft");
    expect(source).toContain("draftRef.current === context.sourceDraft");
    const camera = source.slice(source.indexOf('const takeCameraContext ='), source.indexOf('const sendCameraText ='));
    expect(camera.indexOf('if (busyRef.current) throw')).toBeLessThan(camera.indexOf('cameraContextRef.current = null'));
  });
});
