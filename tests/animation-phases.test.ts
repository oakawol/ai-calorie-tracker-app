import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('animation phases', () => {
  it('uses native driver motion and reduced motion fallbacks', () => {
    const motion = read('client/Motion.tsx');
    expect(motion).toContain('useNativeDriver: true');
    expect(motion).toContain('useReducedMotion');
    expect(motion).toContain('Equalizer');
    expect(motion).toContain('AnimatedBell');
    expect(motion).toContain('AnimatedRing');
    expect(motion).not.toContain('useNativeDriver: false');
  });

  it('covers phase two and phase three surfaces', () => {
    expect(read('app/onboarding.tsx')).toContain('goalCelebration');
    expect(read('client/screens/ProgressScreen.tsx')).toContain('Badges');
    expect(read('client/screens/ProgressScreen.tsx')).toContain('Weight goal reached');
    expect(read('client/MessageActionOverlay.tsx')).toContain('delay={index * 35}');
    expect(read('client/RoomMusicParty.tsx')).toContain('<MusicProgressBar');
    expect(read('app/_layout.tsx')).toContain('reducedMotion');
    expect(read('client/ui.tsx')).toContain('RefreshControl');
    // Top header bell was removed. Floating pill is logo, name, streak, profile only.
    expect(read('app/(tabs)/_layout.tsx')).not.toContain('<AnimatedBell');
    // The sliding selected pill is the single tab-selection animation.
    expect(read('app/(tabs)/_layout.tsx')).not.toContain('<PopValue');
    expect(read('app/(tabs)/_layout.tsx')).toContain('movePillTo');
  });

  it('keeps Rive and captions removed', () => {
    const files = [
      'client/Motion.tsx',
      'app/(tabs)/_layout.tsx',
      'client/screens/RoomChatScreen.tsx',
    ].map(read).join('\n');
    expect(files).not.toMatch(/@rive-app|RivePlayer|Listening for your voice/);
  });
});
