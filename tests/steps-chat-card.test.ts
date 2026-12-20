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

  it('shows the five tile glass attachment menu with Steps back', () => {
    for (const label of ['Media', 'Documents', 'Camera', 'Steps', 'Games']) {
      expect(roomChat).toContain(`label: '${label}'`);
    }
    for (const label of ['Photos', 'Videos', 'Stickers']) {
      expect(roomChat).not.toContain(`label: '${label}'`);
    }
    expect(roomChat).toContain('onPress: () => void sendSteps()');
    expect(roomChat).not.toContain('accessibilityLabel="Send my current steps"');
    expect(roomChat).toContain("mediaTypes: Array<'images' | 'videos'> = ['images', 'videos']");
    expect(roomChat).toContain('quality: 1');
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
    expect(card).toContain("const AMBER = '#F59E0B';");
    expect(card).toContain("const AMBER_SOFT = 'rgba(245,158,11,0.13)';");
    expect(card).toContain("const CREAM = '#FFF7E8';");
    expect(card).toContain("const CREAM_MUTED = 'rgba(255,247,232,0.62)';");
    expect(card).toContain("backgroundColor: '#211609'");
    expect(card).toContain("colors={['#1A120B', '#2B1A0E']}");
    expect(card).toContain('<Stop offset="0" stopColor="#FBBF24" />');
    expect(card).toContain('<Stop offset="1" stopColor="#D97706" />');
    expect(card).toContain("color: '#22C55E'");
    expect(card).not.toContain('colors.orange');
    expect(card).not.toContain('colors.purple');
    expect(card).not.toContain('colors.blue');
    expect(card).not.toContain('colors.green');
    expect(card).not.toContain('useAppTheme');
  });
});
