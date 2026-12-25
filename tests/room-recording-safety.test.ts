import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOM_RECORDING_LIMIT_MS, confirmRoomRecordingStart, readRoomRecordingStartStatus, roomComposerBottomInset, sampleRoomRecording, stopRoomRecording, waitForRoomRecordingForeground } from '../shared/roomRecording';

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

  it('does not trust a falsely successful iOS wrapper start or stale audio-service status', async () => {
    const status = { isRecording: true, canRecord: true, mediaServicesDidReset: false };
    let nativeIsRecording = false;
    const recorder = { getStatus: () => status, get isRecording() { return nativeIsRecording; } };
    const read = () => readRoomRecordingStartStatus(recorder);
    expect(await confirmRoomRecordingStart(read, () => true, async () => {})).toBe(false);
    nativeIsRecording = true;
    expect(await confirmRoomRecordingStart(read, () => true, async () => {})).toBe(true);
    status.mediaServicesDidReset = true;
    expect(await confirmRoomRecordingStart(read, () => true, async () => {})).toBe(false);
  });

  it('waits briefly for iOS permission UI to return to foreground and rejects stale room completions', async () => {
    let attempts = 0;
    let active = false;
    let current = true;
    const grantWhileInactive = waitForRoomRecordingForeground(() => active, () => current, async () => {
      if (++attempts === 3) active = true;
    });
    expect(await grantWhileInactive).toBe(true);
    expect(attempts).toBe(3);

    active = false;
    const roomChanged = waitForRoomRecordingForeground(() => active, () => current, async () => {
      active = true;
      current = false;
    });
    expect(await roomChanged).toBe(false);

    attempts = 0;
    expect(await waitForRoomRecordingForeground(() => false, () => true, async () => { attempts++; })).toBe(false);
    expect(attempts).toBe(10);
  });

  it('restores the audio session after native stop throws and returns the old cache URI for cleanup', async () => {
    let reads = 0;
    const events: string[] = [];
    const recorder = {
      async stop() { events.push('stop'); throw new Error('native object released'); },
      get uri() {
        if (reads++) throw new Error('native object released');
        return 'file:///old-voice-note.m4a';
      },
    };
    const result = await stopRoomRecording(recorder, async () => { events.push('restore'); });
    expect(events).toEqual(['stop', 'restore']);
    expect(result).toEqual({ uri: 'file:///old-voice-note.m4a', failed: true });
  });

  it('rejects Android native stop failure even if the error event is still queued and the old file URI survives', async () => {
    // SDK55 Android stop returns a status Bundle rather than throwing on
    // MediaRecorder.stop() RuntimeException. Failure omits the output URL.
    const uri = 'file:///potentially-corrupt.m4a';
    const failedStop = {
      uri,
      async stop() { return { canRecord: false, isRecording: false, durationMillis: 1200 }; },
    };
    expect(await stopRoomRecording(failedStop, async () => {}))
      .toEqual({ uri, failed: true });
    const successfulStop = {
      uri,
      async stop() { return { canRecord: false, isRecording: false, durationMillis: 1200, url: uri }; },
    };
    expect(await stopRoomRecording(successfulStop, async () => {}))
      .toEqual({ uri, failed: false });
  });

  it('waits for the old native stop and prefers the final URI from a successful recorder', async () => {
    let releaseStop!: () => void;
    const nativeStop = new Promise<void>(resolve => { releaseStop = resolve; });
    let uri: string | null = null;
    let restored = false;
    const pending = stopRoomRecording({
      stop: () => nativeStop,
      get uri() { return uri; },
    }, async () => { restored = true; });
    await Promise.resolve();
    expect(restored).toBe(false);
    uri = 'file:///voice-final.m4a';
    releaseStop();
    expect(await pending).toEqual({ uri: 'file:///voice-final.m4a', failed: false });
    expect(restored).toBe(true);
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
    expect(start).toContain('() => readRoomRecordingStartStatus(recorder)');
    expect(start).toContain("waitForRoomRecordingForeground(() => AppState.currentState === 'active', stillCurrent)");
    expect(start.indexOf('await voiceCleanupRef.current')).toBeLessThan(start.indexOf('recorder.record()'));
    expect(start).toContain("prepareToRecordAsync(Platform.OS === 'ios' ? ROOM_VOICE_RECORDING_OPTIONS : undefined)");
    const cancel = source.slice(source.indexOf('const cancelVoiceSession ='), source.indexOf('const videoUploadsRef'));
    expect(cancel).toContain('stopRoomRecording(recorderRef.current, restoreVoicePlayback)');
    expect(cancel).toContain('return deleteVoiceFile(uri)');
    expect(cancel).toContain('cancelVoiceSession(false)');
    expect(source).toContain('!screenFocused && (recordingRef.current || voiceStartingRef.current !== null)');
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
    expect(preview).toContain('await commitVoiceDraft(preview, captured, replyToId)');
    const commit = source.slice(source.indexOf('const commitVoiceDraft ='), source.indexOf('const enqueueAlbum ='));
    expect(commit).toContain('voicePreviewRef.current === preview');
    expect(commit).toContain('setReplyTo(current => current?.id === draft.entry.replyTo ? null : current)');
    expect(commit).toContain("if (result === 'committed'");
    expect(commit.indexOf('await commitRoomQueueEntries')).toBeLessThan(commit.lastIndexOf('finish()'));
    const stop = source.slice(source.indexOf('const stopRecordingToPreview ='), source.indexOf('const cancelRecording ='));
    expect(stop.indexOf('setVoicePreviewBoth(preview)')).toBeLessThan(stop.indexOf('await commitVoiceDraft'));
  });

  it('does not discard a newer gallery/document/camera draft or consume a busy camera session', () => {
    expect(source).toContain("draftRef.current === draftAtTap");
    expect(source).toContain("draftRef.current === draft.sourceDraft");
    expect(source).toContain("draftRef.current === context.sourceDraft");
    const camera = source.slice(source.indexOf('const takeCameraContext ='), source.indexOf('const sendCameraText ='));
    expect(camera.indexOf('if (busyRef.current) throw')).toBeLessThan(camera.indexOf('cameraContextRef.current = null'));
  });
});
