import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');

describe('android scroll smoothness', () => {
  it('uses opaque card and inner surfaces on Android to cut scroll overdraw', () => {
    const ui = read('client/ui.tsx');
    expect(ui).toContain("surface: android ? '#10121A'");
    expect(ui).toContain("surface: android ? '#FFFFFF'");
    expect(ui).toContain("inner: android ? '#1F2129'");
    expect(ui).toContain("inner: android ? '#F2F3F5'");
    // iOS frosted surfaces stay translucent.
    expect(ui).toContain("'rgba(16, 18, 26, 0.46)'");
    expect(ui).toContain("shadowOpacity: Platform.OS === 'android' ? 0");
    expect(read('client/screens/TodayScreen.tsx')).toContain("Platform.OS === 'android'");
    expect(read('client/screens/LogScreen.tsx')).toContain("Platform.OS === 'android' ? (isOled ? '#161822' : '#FFFFFF')");
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('rgba(22,24,34,0.94)');
  });

  it('renders no per card tint layer on Android', () => {
    expect(read('client/GuardedBlurView.tsx')).toContain(
      "if (tier === 'card' && Platform.OS === 'android') return null;",
    );
  });

  it('raises Android chrome surfaces to near opaque, keeps low alpha glass', () => {
    const guard = read('client/GuardedBlurView.tsx');
    expect(guard).toContain('androidChromeColor');
    expect(guard).toContain('alpha < 0.5');
    expect(guard).toContain('0.96');
    expect(guard).toContain(
      "if (androidParentSurface && Platform.OS === 'android') return null;",
    );
    for (const file of [
      'client/FloatingAdd.tsx',
      'client/IndoreWeather.tsx',
      'client/ReminderPrompt.tsx',
      'client/WeeklyWrappedModal.tsx',
      'client/MessageActionOverlay.tsx',
      'client/screens/AiChatScreen.tsx',
    ]) {
      expect(read(file)).toContain('androidParentSurface');
    }
  });

  it('keeps in list chat cards solid with no Android elevation or gradient overlay', () => {
    const game = read('client/ChatGameCard.tsx');
    expect(game).toContain("Platform.OS === 'android' ? (dark ? '#16161C' : '#FFFFFF')");
    expect(game).toContain("elevation: Platform.OS === 'android' ? 0 : 5");
    expect(game).toContain("{Platform.OS !== 'android' && <LinearGradient");
    const steps = read('client/StepsChatCard.tsx');
    expect(steps).toContain("elevation: Platform.OS === 'android' ? 0 : 5");
    expect(read('client/screens/LogScreen.tsx')).toContain("'#1B2A3D', '#1D1F29', '#342428'");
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
