import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { shouldApplyGameHttpUpdate, shouldRollbackGameAction } from '../shared/chatGames';
import { isPermanentVideoUploadStatus } from '../shared/videoUpload';
import { aroundHistoryGap, contiguousTailAfterGaps } from '../shared/roomCacheLogic';
import { mergeEditedRoomMessage } from '../shared/roomChatLogic';
import {
  claimActiveVoiceNote,
  releaseActiveVoiceNote,
  resetActiveVoiceNote,
} from '../shared/voicePlaybackRate';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const gameCard = readFileSync('client/ChatGameCard.tsx', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

const msg = (id: string, createdAt: number, extra: object = {}) => ({
  id, roomId: 'r1', userId: 'u1', createdAt, seq: createdAt, ...extra,
});

describe('round 28 finding 1 hung chat request timeout', () => {
  it('default JSON timeout stays armed through the body read', () => {
    expect(roomChat).toContain('export const CHAT_REQUEST_TIMEOUT_MS = 30000;');
    expect(roomChat).toContain('timeoutMs > 0 ? timeoutMs : CHAT_REQUEST_TIMEOUT_MS');
    const call = roomChat.slice(
      roomChat.indexOf('async function call('),
      roomChat.indexOf('const post ='),
    );
    // The timer clears only in the finally after response.json().
    expect(call.indexOf('await response.json()')).toBeLessThan(call.indexOf('clearTimeout(timer)'));
    expect(call).toContain('if (controller.signal.aborted)');
    expect(call).not.toContain('timeoutMs > 0 ? new AbortController() : null');
  });

  it('game requests get the same deadline and body abort', () => {
    const game = roomChat.slice(
      roomChat.indexOf('export async function actOnRoomGame'),
      roomChat.indexOf('export async function forwardRoomMessage'),
    );
    expect(game).toContain('setTimeout(() => controller.abort(), CHAT_REQUEST_TIMEOUT_MS)');
    expect(game).toContain('signal: controller.signal');
    expect(game.indexOf('await response.json()')).toBeLessThan(game.indexOf('clearTimeout(timer)'));
    expect(game).toContain('error.gameMessage = body.message as RoomMessage;');
  });

  it('queue timeout failure is retryable and never poison', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    for (const message of [
      'The server did not respond in time and the request timed out. Please try again.',
      'Your move timed out because the server did not respond in time. Please try again.',
    ]) {
      const failure = queue.queueSendFailure({ attempts: 1 }, undefined, message);
      expect(failure).toEqual({ retryable: true, attempts: 1, drop: false });
    }
  });
});

describe('round 28 finding 2 video cancel during session creation', () => {
  it('cancelled session creation deletes the session and never starts', () => {
    const start = videoQueue.slice(
      videoQueue.indexOf('async function runForegroundUpload'),
      videoQueue.indexOf('export interface StartVideoUploadInput'),
    );
    expect(start).toContain('const live = await currentRecord(current.accountId, current.clientMessageId);');
    expect(start).toContain('if (isCancelledRecord(live)) {');
    expect(start).toContain('await deleteUploadSession(current, session.uploadId);');
    expect(start).toContain("throw new Error('cancelled');");
    // No phantom record fallback that resurrects a removed upload.
    expect(start).not.toContain('?? { ...record, uploadId: session.uploadId');
    expect(start).toContain('await uploadVideoPart(');
    expect(videoQueue).toContain('const live = await currentRecord(record.accountId, record.clientMessageId);');
    expect(videoQueue).toContain('uploadId: uploadId ?? live?.uploadId ?? record.uploadId,');
  });

  it('cancelled records do not fail, retry or complete', () => {
    expect(videoQueue).toContain("error.message === 'cancelled'");
    expect(videoQueue).toContain('if (isCancelledRecord(await currentRecord(current.accountId, current.clientMessageId))) {');
    const complete = videoQueue.slice(
      videoQueue.indexOf('async function completeOnServer'),
      videoQueue.indexOf('function scheduleRetry'),
    );
    expect(complete).toContain('await deleteUploadSession(record, record.uploadId);');
  });
});

describe('round 28 finding 3 game http and rollback version guard', () => {
  it('stale http snapshots never replace a newer version', () => {
    expect(shouldApplyGameHttpUpdate(5, 6)).toBe(true);
    expect(shouldApplyGameHttpUpdate(5, 5)).toBe(true);
    expect(shouldApplyGameHttpUpdate(6, 5)).toBe(false);
    expect(shouldApplyGameHttpUpdate(undefined, 5)).toBe(true);
    expect(shouldApplyGameHttpUpdate(5, undefined)).toBe(false);
  });

  it('rollback only while the exact optimistic game is on screen', () => {
    const optimistic = { version: 5 };
    expect(shouldRollbackGameAction(optimistic, optimistic)).toBe(true);
    expect(shouldRollbackGameAction({ version: 6 }, optimistic)).toBe(false);
    expect(shouldRollbackGameAction({ version: 5 }, optimistic)).toBe(false);
    expect(shouldRollbackGameAction(optimistic, null)).toBe(false);
    expect(screen).toContain('shouldApplyGameHttpUpdate(item.game?.version, updated.game?.version)');
    expect(screen).toContain('shouldApplyGameHttpUpdate(item.game?.version, fresh.game?.version)');
    expect(screen).toContain('shouldRollbackGameAction(item.game, optimistic)');
  });
});

describe('round 28 finding 4 jump old message history gap', () => {
  it('disjoint old window with hasMoreAfter reports the gap boundary', () => {
    const current = [msg('m90', 90), msg('m91', 91)];
    const around = [msg('m10', 10), msg('m11', 11)];
    expect(aroundHistoryGap(current, around, true))
      .toEqual({
        afterId: 'm11', beforeId: 'm90',
        afterAt: 11, afterSeq: 11, beforeAt: 90, beforeSeq: 90,
      });
    expect(aroundHistoryGap(current, around, false)).toBeNull();
    // Overlapping window is contiguous, no gap.
    expect(aroundHistoryGap(current, [msg('m89', 89), msg('m90', 90)], true)).toBeNull();
    expect(aroundHistoryGap([], around, true)).toBeNull();
  });

  it('cache tail is contiguous while the gap is open', () => {
    const messages = [msg('m10', 10), msg('m11', 11), msg('m90', 90), msg('m91', 91)];
    const gaps = [{ afterId: 'm11', beforeId: 'm90' }];
    const tail = contiguousTailAfterGaps(messages, gaps);
    expect(tail.gapActive).toBe(true);
    expect(tail.messages.map(item => item.id)).toEqual(['m90', 'm91']);
    // Rows landing between the boundary only partially fill
    // the gap. Round 32 keeps it active until a merge proves
    // the fill, so the cache never saves the split list.
    const filled = [msg('m10', 10), msg('m11', 11), msg('m50', 50), msg('m90', 90)];
    expect(contiguousTailAfterGaps(filled, gaps).gapActive).toBe(true);
    expect(contiguousTailAfterGaps(filled, gaps).messages.map(item => item.id))
      .toEqual(['m90']);
    expect(contiguousTailAfterGaps(messages, []).gapActive).toBe(false);
  });

  it('around fetch returns hasMoreAfter and every merge records gaps', () => {
    expect(roomChat).toContain('hasMoreAfter: body.hasMoreAfter === true,');
    expect(screen).toContain('recordHistoryGaps(roomId, current, incoming, {');
    expect(screen.match(/applyAroundMessages\(roomId, result, atFetchStart\)/g)).toHaveLength(3);
    expect(screen).toContain('const tail = contiguousTailAfterGaps(merged.messages, openGaps);');
    expect(screen).toContain('tail.gapActive ? true : result.hasMore');
  });
});

describe('round 28 finding 5 edit response merge', () => {
  const base = {
    id: 'm1', text: 'old', deleted: false,
    reactions: [{ userId: 'u2', emoji: '❤️' }],
    delivered: true, read: true, queued: false,
  };

  it('preserves deleted state over the edit snapshot', () => {
    const current = { ...base, deleted: true, text: '' };
    const incoming = { ...base, text: 'edited', reactions: [], delivered: false, read: false };
    expect(mergeEditedRoomMessage(current, incoming)).toBe(current);
  });

  it('preserves reactions and receipts while taking the edited text', () => {
    const incoming = { ...base, text: 'edited', reactions: [], delivered: false, read: false };
    const merged = mergeEditedRoomMessage(base, incoming);
    expect(merged.text).toBe('edited');
    expect(merged.reactions).toEqual(base.reactions);
    expect(merged.delivered).toBe(true);
    expect(merged.read).toBe(true);
    expect(screen).toContain('mergeEditedRoomMessage(item, protectRoomReplyQuote(item, updated, searchDeletedIds(sentRoomId)))');
  });
});

describe('round 28 finding 6 declined group game accept hidden', () => {
  it('a member who declined sees no accept button', () => {
    expect(gameCard).toContain("status === 'invited' && !!me && side !== 'host' && !game.declinedBy.includes(me)");
    expect(gameCard).not.toContain('Accept invite');
    expect(gameCard).toContain("button('Accept', { type: 'accept' }, true)");
    expect(gameCard).toContain('You declined this invite');
  });
});

describe('round 28 finding 7 paused voice presence false', () => {
  it('pause sends recording false and stops the heartbeat', () => {
    const effect = screen.slice(
      screen.indexOf('if (!recording || !activeRoomId) return;'),
      screen.indexOf('const activeRoom = rooms.find'),
    );
    expect(effect).toContain('if (recordPaused) {');
    expect(effect).toContain('socketRef.current?.sendRecording(roomId, false);');
    expect(effect).toContain('[recording, recordPaused, activeRoomId, live]');
  });
});

describe('round 28 finding 8 video 401 retryable session', () => {
  it('401 is not a permanent video upload failure', () => {
    expect(isPermanentVideoUploadStatus(401)).toBe(false);
    expect(isPermanentVideoUploadStatus(403)).toBe(true);
    expect(isPermanentVideoUploadStatus(413)).toBe(true);
    expect(isPermanentVideoUploadStatus(500)).toBe(false);
    expect(isPermanentVideoUploadStatus(undefined)).toBe(false);
    expect(videoQueue).toContain("export { isPermanentVideoUploadStatus } from '../../shared/videoUpload';");
  });
});

describe('round 28 finding 9 rapid reaction serialize per target', () => {
  it('requests chain behind the previous reaction for the same target', () => {
    expect(screen).toContain('const reactionChainRef = useRef(new Map<string, Promise<unknown>>());');
    expect(screen).toContain('const previousReaction = reactionChainRef.current.get(targetId) ?? Promise.resolve();');
    expect(screen).toContain('reactToMessage(roomId, targetId, mine ? \'\' : emoji, burst, () => isCapturedAccountCurrent(captured))');
    expect(screen).toContain('reactionChainRef.current.clear();');
    expect(screen).toContain('reactionSeqRef.current.delete(targetId);');
    expect(screen).toContain('reactionChainRef.current.set(targetId, reactionJob);');
    expect(screen.match(/reactToMessage\(roomId, targetId/g)).toHaveLength(1);
  });
});

describe('round 28 finding 10 voice notes single active and double tap', () => {
  it('claiming a voice note pauses the previous one', () => {
    resetActiveVoiceNote();
    const pauseA = vi.fn();
    const pauseB = vi.fn();
    claimActiveVoiceNote('a', pauseA);
    claimActiveVoiceNote('b', pauseB);
    expect(pauseA).toHaveBeenCalledTimes(1);
    expect(pauseB).not.toHaveBeenCalled();
    // Stale release from the old note must not free the new one.
    releaseActiveVoiceNote('a', pauseA);
    const pauseC = vi.fn();
    claimActiveVoiceNote('c', pauseC);
    expect(pauseB).toHaveBeenCalledTimes(1);
    releaseActiveVoiceNote('c', pauseC);
    resetActiveVoiceNote();
  });

  it('double tap flips a desired ref synchronously in bubble and preview', () => {
    expect(screen.match(/const desired = !desiredPlayingRef\.current;/g)).toHaveLength(2);
    expect(screen).toContain('claimActiveVoiceNote(message.id, pauseForOtherVoiceNote);');
    expect(screen).toContain('claimActiveVoiceNote(voiceNoteId, pauseForOtherVoiceNote);');
    expect(screen).toContain('if (!chatVoiceMode.canPlayback(epoch) || !desiredPlayingRef.current || messageIdRef.current !== message.id)');
    expect(screen).not.toContain('if (playing) { player.pause(); setPlaying(false); }');
  });
});

describe('round 28 unchanged swipe directions and secret chat', () => {
  it('finger right is reply and finger left is reactions, both platforms', () => {
    expect(messageSwipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(messageSwipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
  });

  it('secret command intercept stays exact', () => {
    expect(screen).toContain('const secretCommand = editing ? null : secretChatCommand(draftRef.current);');
  });
});

it('keeps newer socket edit when an older HTTP snapshot returns', () => {
  const current = { text:'newer',editedAt:2000,delivered:true,read:false,mentions:['new'] };
  const incoming = { text:'older',editedAt:1000,delivered:true,read:true,mentions:['old'] };
  expect(mergeEditedRoomMessage(current,incoming)).toEqual({...current,read:true});
});
