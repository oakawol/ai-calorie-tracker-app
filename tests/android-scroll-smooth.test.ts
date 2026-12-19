import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');

describe('android scroll smoothness', () => {
  it('uses near opaque card surfaces on Android to cut scroll overdraw', () => {
    const ui = read('client/ui.tsx');
    expect(ui).toContain("surface: android ? 'rgba(16, 18, 26, 0.92)'");
    expect(ui).toContain("surface: android ? 'rgba(255, 255, 255, 0.94)'");
    expect(read('client/screens/TodayScreen.tsx')).toContain("Platform.OS === 'android'");
    expect(read('client/screens/LogScreen.tsx')).toContain('rgba(22,24,34,0.94)');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('rgba(22,24,34,0.94)');
  });

  it('renders no per card tint layer on Android', () => {
    expect(read('client/GuardedBlurView.tsx')).toContain(
      "if (tier === 'card' && Platform.OS === 'android') return null;",
    );
  });

  it('keeps one ambient glow gradient on Android', () => {
    const glow = read('client/AmbientGlowBackdrop.tsx');
    expect(glow).toContain('renderToHardwareTextureAndroid');
    expect(glow).toContain("Platform.OS !== 'android'");
  });

  it('throttles haptics only scroll handlers below frame rate', () => {
    for (const file of ['client/screens/RoomChatScreen.tsx', 'client/screens/AiChatScreen.tsx']) {
      expect(read(file)).not.toContain('scrollEventThrottle={16}');
      expect(read(file)).toContain('scrollEventThrottle={64}');
    }
    expect(read('client/ui.tsx')).toContain(
      'scrollEventThrottle={onScrollActivity || onScrollOffset ? 32 : 64}',
    );
  });
});
