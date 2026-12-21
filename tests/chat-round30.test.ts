import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyRoomMediaFile, ROOM_MEDIA_FORMATS } from '../shared/roomMediaFormats';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const serverFormats = readFileSync('server/calorie-api/room-media-formats.mjs', 'utf8');
const roomMusic = readFileSync('server/calorie-api/room-music.mjs', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('round 30 finding 1 paused video finish send', () => {
  it('complete checks pause before processing and again before the request', () => {
    const complete = videoQueue.slice(
      videoQueue.indexOf('async function completeOnServer'),
      videoQueue.indexOf('function scheduleRetry'),
    );
    const firstPause = complete.indexOf('if (beforeComplete!.pausedByUser) throw new Error(\'paused\');');
    const processing = complete.indexOf("state: 'processing'");
    const secondPause = complete.indexOf('if (readyToComplete!.pausedByUser) throw new Error(\'paused\');');
    const request = complete.indexOf('/complete`');
    expect(firstPause).toBeGreaterThan(-1);
    expect(firstPause).toBeLessThan(processing);
    expect(processing).toBeLessThan(secondPause);
    expect(secondPause).toBeLessThan(request);
  });

  it('paused done task, failed complete and failure path never send or resurrect', () => {
    const reconcile = videoQueue.slice(videoQueue.indexOf('export async function reconcileVideoUploads'));
    expect(reconcile).toContain('if (record.pausedByUser) continue;');
    expect(reconcile.indexOf('if (record.pausedByUser) continue;'))
      .toBeLessThan(reconcile.indexOf('void startForegroundUpload(current)'));
    const complete = videoQueue.slice(
      videoQueue.indexOf('async function completeOnServer'),
      videoQueue.indexOf('function scheduleRetry'),
    );
    // Pause during a failed complete persists received parts as
    // paused instead of restarting the upload.
    expect(complete).toContain("state: 'paused',\n          receivedParts,");
    expect(complete.indexOf("throw new Error('paused');", complete.indexOf('receivedParts,')))
      .toBeLessThan(complete.indexOf('throw error;', complete.indexOf('receivedParts,')));
    const fail = videoQueue.slice(
      videoQueue.indexOf('async function failRecord'),
      videoQueue.indexOf('function bindTask'),
    );
    expect(fail).toContain("error.message === 'paused'");
    expect(fail).toContain('if (isCancelledRecord(live) || live!.pausedByUser) return;');
  });

  it('resume runs the held finish and pause or resume after done is a no op', () => {
    const resume = videoQueue.slice(
      videoQueue.indexOf('export async function resumeVideoUpload'),
      videoQueue.indexOf('export async function cancelVideoUpload'),
    );
    const foreground = videoQueue.slice(videoQueue.indexOf('function startForegroundUpload'), videoQueue.indexOf('export interface StartVideoUploadInput'));
    expect(foreground).toContain('live.receivedParts.length >= live.partCount');
    expect(foreground).toContain('withUploadSlot');
    expect(foreground).toContain('await completeOnServer(live)');
    expect(resume).toContain('await activeUploads.get(record.clientMessageId)');
    expect(resume.indexOf('await activeUploads.get(record.clientMessageId)'))
      .toBeLessThan(resume.indexOf('await startForegroundUpload(ready)'));
    expect(resume).toContain("live.state === 'done' || live.state === 'cancelled'");
    const pause = videoQueue.slice(
      videoQueue.indexOf('export async function pauseVideoUpload'),
      videoQueue.indexOf('export async function resumeVideoUpload'),
    );
    expect(pause).toContain("live.state === 'done' || live.state === 'cancelled'");
    // Pause stamps through the cached record in the tap tick.
    expect(pause).toContain('cachedRecord(record.accountId, record.clientMessageId)');
    const finish = videoQueue.slice(
      videoQueue.indexOf('async function finishRecord'),
      videoQueue.indexOf('async function completeOnServer'),
    );
    expect(finish).toContain("state: 'done',\n    pausedByUser: false,");
  });
});

describe('round 30 finding 2 webm mp4 audio client server parity', () => {
  it('client classifies both containers by mime type', () => {
    expect(classifyRoomMediaFile('audio/webm', 'voice.webm')).toMatchObject({
      kind: 'audio', mimeType: 'audio/webm', extension: 'webm',
    });
    expect(classifyRoomMediaFile('video/webm', 'clip.webm')).toMatchObject({
      kind: 'video', mimeType: 'video/webm', extension: 'webm',
    });
    expect(classifyRoomMediaFile('audio/mp4', 'song.mp4')).toMatchObject({
      kind: 'audio', mimeType: 'audio/mp4', extension: 'm4a',
    });
    expect(classifyRoomMediaFile('video/mp4', 'clip.mp4')).toMatchObject({
      kind: 'video', mimeType: 'video/mp4', extension: 'mp4',
    });
    expect(classifyRoomMediaFile('audio/webm', 'voice.weba')?.kind).toBe('audio');
    expect(classifyRoomMediaFile('audio/x-m4a', 'song.m4a')?.kind).toBe('audio');
  });

  it('server table and classify match the client exactly', () => {
    expect(ROOM_MEDIA_FORMATS.find(format => format.mimeType === 'audio/webm')?.extension)
      .toBe('webm');
    expect(serverFormats).toContain("['audio', 'audio/webm', 'webm', 'WebM audio', ['weba']]");
    expect(serverFormats).toContain(
      "if (byMime && ((extension === 'webm' && byMime.mimeType === 'audio/webm')",
    );
    expect(serverFormats).toContain(
      "|| (extension === 'mp4' && byMime.mimeType === 'audio/mp4'))) return byMime;",
    );
  });
});

describe('round 30 findings 3 and 4 music queue add and remove stopped', () => {
  it('queue add only starts playback from an empty queue', () => {
    const add = server.slice(
      server.indexOf('async function addMusicSong'),
      server.indexOf('async function sendPush'),
    );
    expect(add).toContain('const queueBeforeAdd = musicQueueRows(room.id);');
    expect(add).toContain(
      'const startsPlayback = !state.currentQueueId && queueBeforeAdd.length === 0;',
    );
    expect(add).toContain(
      'if (!state.hostUserId && (startsPlayback || state.currentQueueId)) state.hostUserId = member.user_id;',
    );
    expect(add).toContain('if (startsPlayback) {');
    expect(add).not.toContain('if (!state.currentQueueId) {');
    // The queue read and the state save have no await between
    // them, so a reset or finish cannot slip into the gap.
    const tail = add.slice(add.indexOf('const queueBeforeAdd'));
    expect(tail).not.toContain('await ');
  });

  it('removing stopped or paused current keeps that status on next', () => {
    const repair = roomMusic.slice(roomMusic.indexOf('export function repairMusicStateAfterRemoval'));
    expect(repair).toContain("status: nextId ? current.status : 'idle',");
    expect(repair).not.toContain("current.status === 'paused' ? 'paused' : 'playing'");
  });
});

describe('round 30 finding 5 voice cancel pause during stop race', () => {
  const toggle = screen.slice(
    screen.indexOf('const toggleRecordingPause'),
    screen.indexOf('const stopRecordingToPreview'),
  );
  const stop = screen.slice(
    screen.indexOf('const stopRecordingToPreview'),
    screen.indexOf('const cancelRecording'),
  );
  const cancel = screen.slice(
    screen.indexOf('const cancelRecording'),
    screen.indexOf('const deleteVoicePreview'),
  );

  it('pause and resume never touch the recorder while stopping', () => {
    expect(toggle).toContain(
      'if (voiceStoppingRef.current || !recordingRef.current) return;',
    );
    expect(toggle.indexOf('voiceStoppingRef.current'))
      .toBeLessThan(toggle.indexOf('recorder.record()'));
    expect(toggle).toContain('if (recordPausedRef.current) {');
    expect(stop).toContain('voiceStoppingRef.current = true;');
    expect(stop).toContain('voiceStoppingRef.current = false;');
    expect(cancel).toContain('voiceStoppingRef.current = true;');
    expect(cancel).toContain('voiceStoppingRef.current = false;');
  });

  it('cancel during stop stamps the session before the busy guard', () => {
    const bypass = cancel.indexOf('if (voiceStoppingRef.current && recordingRef.current) {');
    const stamp = cancel.indexOf('voiceSessionRef.current += 1;');
    const busyGuarded = cancel.indexOf('return act(async () => {');
    expect(bypass).toBeGreaterThan(-1);
    expect(bypass).toBeLessThan(stamp);
    expect(stamp).toBeLessThan(busyGuarded);
    // The stop in flight sees the new session and discards the
    // file instead of previewing or sending it.
    expect(stop).toContain('if (voiceSessionRef.current !== session || activeRoomRef.current !== roomId) {');
    expect(stop).toContain('if (uri) deleteVoiceFile(uri);');
    // No second recorder stop beside the first one.
    expect(cancel.slice(bypass, busyGuarded)).not.toContain('recorder.stop()');
    expect(screen).toContain('if (recordingRef.current && !voiceStoppingRef.current) {');
  });

  it('same logic on Android and iOS with no visual change', () => {
    expect(toggle).not.toContain('Platform.OS');
    expect(stop).not.toContain('Platform.OS');
    expect(cancel).not.toContain('Platform.OS');
    const composer = screen.slice(
      screen.indexOf('function RecordingComposer'),
      screen.indexOf('export default function RoomChatScreen'),
    );
    expect(composer).toContain('accessibilityLabel="Cancel voice note" onPress={onCancel}');
    expect(composer).toContain(
      "accessibilityLabel={paused ? 'Resume recording' : 'Pause recording'} onPress={onTogglePause}",
    );
  });
});

describe('round 30 unchanged swipe directions and secret chat', () => {
  it('finger right is reply and finger left is reactions, both platforms', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });

  it('secret banner payload and command intercept stay exact', () => {
    expect(screen).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
    const notify = notifications.slice(
      notifications.indexOf('export async function notifyChatMessage'),
      notifications.indexOf('export async function notifyMusicInvite'),
    );
    expect(notify).toContain('title: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notify).toContain('body: secret ? SECRET_NOTIFICATION_TEXT');
    expect(notify).toContain('? secretNotificationData()');
    expect(notify).toContain("categoryIdentifier: secret ? 'oakawol-health' : 'oakawol-chat'");
  });
});
