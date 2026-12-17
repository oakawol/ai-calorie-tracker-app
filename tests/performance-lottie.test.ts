import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const player = readFileSync('client/LottiePlayer.tsx', 'utf8');

describe('lottie playback performance', () => {
  it('does not remount when play state changes', () => {
    expect(player).toContain('key={sourceKey}');
    expect(player).not.toContain("playing ? 'playing' : 'still'");
  });

  it('shares one environment subscription across players', () => {
    expect(player).toContain('useSyncExternalStore');
    expect(player).toContain('environmentListeners');
    expect(player).not.toContain('useLowPowerMode');
  });

  it('plays once with one gentle retry and no reset jump', () => {
    expect(player).not.toContain('[0, 80, 300]');
    expect(player).toContain('playNow(false), 180');
  });
});
