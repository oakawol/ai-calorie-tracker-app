import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const stepsCard = readFileSync('client/StepsChatCard.tsx', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');

describe('android lag guards', () => {
  it('polls unread rooms only while active', () => {
    expect(layout).toContain("AppState.currentState !== 'active'");
    expect(layout).toContain('setInterval(load, 300000)');
  });
  it('keeps steps card light on android', () => {
    expect(stepsCard).toContain('React.memo(StepsChatCard)');
    expect(stepsCard).toContain("Platform.OS === 'android' ? 12 : 30");
    expect(stepsCard).toContain('next !== lastDisplaySteps.value');
  });
  it('skips unchanged diary rewrite on open', () => {
    expect(store).toContain('const metaMatchesRemote = Boolean(remote && remoteResult.updatedAt !== null');
    expect(store).toContain('if (metaMatchesRemote && !dirty && !editedWhileSyncing && cleanSource) {');
  });
});
