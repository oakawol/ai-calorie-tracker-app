import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('steps attach option', () => {
  it('shows Steps in the plus menu', () => {
    expect(room).toContain("label: 'Steps'");
    expect(room).toContain('Icon: Footprints');
  });
  it('reads health steps and queues a steps card', () => {
    expect(room).toContain('readHealthSummary(date');
    expect(room).toContain("kind: 'steps'");
    expect(room).toContain('stepsSnapshotText(snapshot)');
  });
});
