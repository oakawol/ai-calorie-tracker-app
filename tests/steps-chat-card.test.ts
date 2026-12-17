import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanStepsSnapshot, stepsPercent, stepsProgress, stepsRemaining, stepsSnapshotText } from '../shared/stepsCard';
import { parseQueuedRoomEntries } from '../shared/roomChatLogic';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const card = readFileSync('client/StepsChatCard.tsx', 'utf8');
const snapshot = {
  steps: 8432,
  goal: 8000,
  distanceKm: 6.23,
  burnKcal: 401,
  date: '2026-12-16',
  capturedAt: Date.now(),
  source: 'Apple Health',
};

describe('chat steps card', () => {
  it('validates a real snapshot and calculates progress', () => {
    expect(cleanStepsSnapshot(snapshot)).toEqual(snapshot);
    expect(cleanStepsSnapshot({ ...snapshot, steps: -1 })).toBeNull();
    expect(cleanStepsSnapshot({ ...snapshot, date: 'today' })).toBeNull();
    expect(stepsProgress(snapshot)).toBe(1);
    expect(stepsPercent(snapshot)).toBe(105);
    expect(stepsRemaining(snapshot)).toBe(0);
    expect(stepsSnapshotText(snapshot)).toContain('8,432 of 8,000 steps');
  });

  it('keeps a queued steps snapshot for offline sending', () => {
    const entries = parseQueuedRoomEntries(JSON.stringify([{
      clientId: 'local-steps',
      roomId: 'room-one',
      kind: 'steps',
      text: stepsSnapshotText(snapshot),
      steps: snapshot,
      createdAt: 1,
      attempts: 0,
    }]));
    expect(entries[0]?.kind).toBe('steps');
    expect(entries[0]?.steps).toEqual(snapshot);
  });

  it('shows exactly three attachment options and keeps camera in composer', () => {
    const sheet = roomChat.slice(roomChat.indexOf('<SheetModal visible={showAttach}'), roomChat.indexOf('<SheetModal visible={!!albumDraft}'));
    expect(sheet.match(/<FeedbackPressable accessibilityLabel=/g)).toHaveLength(3);
    expect(sheet).toContain('accessibilityLabel="Document audio or file"');
    expect(sheet).toContain('accessibilityLabel="Photo or video from gallery"');
    expect(sheet).toContain('accessibilityLabel="Send my current steps"');
    expect(sheet).not.toContain('Photo or video from camera');
    expect(sheet).not.toContain('Video from gallery');
    expect(sheet).not.toContain('Record a video');
    expect(roomChat).toContain('accessibilityLabel="Camera" onPress={onCamera}');
    expect(roomChat).toContain('onCamera={() => setShowCamera(true)}');
    expect(roomChat).toContain("mediaTypes: ['images', 'videos']");
    expect(roomChat).toContain('quality: 1');
    expect(sheet).toContain("flex: 1, minWidth: 0");
  });

  it('animates count ring shimmer glow bar and goal confetti', () => {
    expect(card).toContain('useAnimatedReaction');
    expect(card).toContain('setDisplaySteps');
    expect(card).toContain('AnimatedCircle');
    expect(card).not.toContain('FootprintStep');
    expect(card).toContain('shimmerStyle');
    expect(card).toContain('glowProps');
    expect(card).toContain('barStyle');
    expect(card).toContain('ConfettiPiece');
    expect(card).toContain('goalDone && Array.from');
    expect(card).toContain('useReducedMotion');
    expect(card).toContain('colors.orange');
    expect(card).toContain('colors.purple');
    expect(card).toContain('colors.blue');
    expect(card).toContain('colors.green');
  });
});
