import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');

describe('android scroll smoothness', () => {
  it('uses opaque card and inner surfaces on Android to cut scroll overdraw', () => {
    const ui = read('client/ui.tsx');
    expect(ui.match(/surface: '#111111'/g)).toHaveLength(2);
    expect(ui.match(/surface: '#FFFFFF'/g)).toHaveLength(2);
    expect(ui.match(/inner: '#1B1B1B'/g)).toHaveLength(2);
    expect(ui.match(/inner: '#F4F4F6'/g)).toHaveLength(2);
    // Both platforms now use neutral opaque body cards without shadows.
    expect(ui).not.toContain("surface: 'rgba(");
    expect(ui).toContain("shadowOpacity: 0");
    expect(ui).toContain("elevation: 0");
    expect(read('client/screens/TodayScreen.tsx')).toContain('const cardSurface = C.card;');
    expect(read('client/screens/LogScreen.tsx')).toContain('const nutritionSurface = C.card;');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('const glassCardBg = dm.surfaceStrong;');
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
    expect(read('client/FloatingAdd.tsx')).not.toContain('GuardedBlurView');
    for (const file of [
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
    expect(game).toContain("const glass = dark ? '#1C1C1E' : '#F2F2F7'");
    expect(game).toContain("shadowOpacity: 0");
    expect(game).toContain("elevation: 0");
    expect(game).not.toContain("<LinearGradient");
    const steps = read('client/StepsChatCard.tsx');
    expect(steps).toContain("elevation: Platform.OS === 'android' ? 0 : 5");
    expect(read('client/screens/LogScreen.tsx')).not.toContain('<LinearGradient');
  });

  it('keeps one ambient glow gradient on Android', () => {
    const glow = read('client/AmbientGlowBackdrop.tsx');
    expect(glow).toContain('renderToHardwareTextureAndroid');
    expect(glow).toContain("Platform.OS !== 'android'");
  });

  it('throttles haptics only scroll handlers below frame rate', () => {
    for (const file of ['client/screens/RoomChatScreen.tsx', 'client/screens/AiChatScreen.tsx']) {
      expect(read(file)).not.toContain('scrollEventThrottle={16}');
      expect(read(file)).toContain(file.endsWith('RoomChatScreen.tsx')
        ? "scrollEventThrottle={keyboardOpen || (openingHidden && Platform.OS === 'android') ? 16 : 64}"
        : 'scrollEventThrottle={64}');
    }
    expect(read('client/ui.tsx')).toContain(
      'scrollEventThrottle={onScrollActivity || onScrollOffset ? 32 : 64}',
    );
  });
});
