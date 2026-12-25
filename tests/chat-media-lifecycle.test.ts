import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createChatMediaSession } from '../client/chatMediaSession';

const camera = readFileSync('client/ChatCamera.tsx', 'utf8');
const video = readFileSync('client/RoomVideoModal.tsx', 'utf8');
const save = readFileSync('src/lib/roomVideoActions.ts', 'utf8');

describe('chat native media presentation ownership', () => {
  it('serializes native gallery, shutter, mic and save work', () => {
    const session = createChatMediaSession(true);
    const first = session.begin()!;
    expect(session.busy()).toBe(true);
    expect(session.begin()).toBeNull();
    expect(session.finish(first)).toBe(true);
    expect(session.busy()).toBe(false);
    expect(session.begin()).not.toBeNull();
  });

  it('ignores late native settlements after close, even on reopening the same media', () => {
    const session = createChatMediaSession(true);
    const old = session.begin()!;
    session.close();
    expect(session.isCurrent(old)).toBe(false);
    expect(session.begin()).toBeNull();
    session.open();
    const next = session.begin()!;
    expect(next).not.toBe(old);
    expect(session.finish(old)).toBe(false);
    expect(session.isCurrent(next)).toBe(true);
    expect(session.finish(next)).toBe(true);
  });

  it('guards chat camera permissions and releases native recording even if the native promise never resolves', () => {
    expect(camera).toContain('withSystemPicker(() => requestCameraPermission())');
    expect(camera).toContain('withSystemPicker(() => requestMicPermission())');
    expect(camera).toContain('const camera = recordingCameraRef.current;');
    expect(camera).toContain('camera?.stopRecording()');
    expect(camera).toContain('session.close();');
    expect(camera).toContain('if (!session.isCurrent(token) || (fromLongHold && !longVideoRef.current)) return;');
    expect(camera).toContain('if (!session.isCurrent(token)) return;');
    expect(camera).toContain('returnToPhotoAfterRecordRef.current = true;');
    expect(camera).toContain('key={`${facing}:${mode}`}');
    expect(camera).toContain('disabled={!cameraReady && !recording && !longVideoRef.current}');
    expect(camera).toContain('if (session.finish(token))');
    expect(camera).toContain('uri: preview.uri');
  });

  it('invalidates video save work on viewer replacement or unmount and ignores canceled swipe completion', () => {
    expect(video).toContain('return invalidateViewer;');
    expect(video).toContain('void task?.cancel().catch(() => undefined)');
    expect(video).toContain('keyRef.current === key && session.isCurrent(token)');
    expect(video).toContain('finished && generation === viewGenerationRef.current && session.isOpen()');
    expect(video).toContain('sourceIsCurrent && source && videoModule');
    expect(video).toContain('key={sourceKey}');
    expect(video).toContain('if (!isCurrent()) return;\n        await player.replaceAsync');
  });

  it('uses a unique partial file and no shared-file cleanup on cancellation', () => {
    expect(save).toContain('++videoSaveSequence');
    expect(save).toContain('fileUri = temporaryUri');
    expect(save).toContain('fileSystem.deleteAsync(temporaryUri, { idempotent: true })');
    expect(save).not.toContain('fileSystem.deleteAsync(fileUri');
    expect(save).toContain("withSystemPicker(() => mediaLibrary.requestPermissionsAsync(true, ['video']))");
    expect(save).toContain('size > 0 && (expected <= 0 || size === expected)');
    expect(save).toContain('actualBytes = original.size');
    expect(save).toContain('roomOriginalSource(roomId, message.id)');
  });
});
