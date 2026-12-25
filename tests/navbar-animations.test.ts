import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAT_CHROME_ANIMATION, chatChromeDurationMs, chatContainerMotion } from '../shared/navbarAnimations';

describe('smooth chat chrome slide', () => {
  it('uses one fixed smooth slide animation', () => {
    expect(CHAT_CHROME_ANIMATION).toEqual({
      durationMs: 450,
      reducedDurationMs: 0,
      exitDurationMs: 0,
      headerTranslateY: -72,
      navbarTranslateY: 120,
    });
  });

  it('keeps the whole chat completely still', () => {
    expect(chatContainerMotion()).toEqual({
      transform: 'none', translateX: 0, translateY: 0, scale: 1, rotate: 0, opacity: 1,
    });
    const source = readFileSync('client/ChatTransition.tsx', 'utf8');
    expect(source).not.toContain('Animated.View');
    expect(source).not.toContain('transform');
    expect(source).not.toContain('setTimeout');
  });

  it('leaves chat instantly with no reverse animation', () => {
    expect(chatChromeDurationMs(true, false)).toBe(450);
    expect(chatChromeDurationMs(true, true)).toBe(0);
    expect(chatChromeDurationMs(false, false)).toBe(0);
    expect(chatChromeDurationMs(false, true)).toBe(0);
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain('immersiveAnim.setValue(0)');
    expect(layout).not.toContain('[0, 200, 575, 1075]');
    const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
    expect(room).toContain("BackHandler.addEventListener('hardwareBackPress'");
    expect(room).toContain('onPress={leaveChat}');
    expect(room).toContain('onBack={leaveChat}');
  });

  it('has no random or saved animation choice', () => {
    const immersive = readFileSync('shared/chatImmersive.ts', 'utf8');
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    const motion = readFileSync('shared/navbarAnimations.ts', 'utf8');
    for (const source of [immersive, layout, motion]) {
      expect(source).not.toContain('NAVBAR_ANIMATIONS');
      expect(source).not.toContain('nextNavbarAnimation');
      expect(source).not.toContain('lastAnimation');
      expect(source).not.toContain('Math.random');
    }
    expect(immersive).not.toContain('AsyncStorage');
  });

  it('slides only the header upward and hard hides the footer during chat', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain('height: desktop ? 72 : 58');
    expect(layout).toContain('CHAT_CHROME_ANIMATION.headerTranslateY');
    const footer = layout.slice(layout.indexOf('const MobileTabBar ='), layout.indexOf('const TabNavigator ='));
    expect(footer).toContain('opacity: immersive ? 0 : 1');
    expect(footer).not.toContain('immersiveAnim');
    expect(layout).toContain('immersive={immersive || fullBleed} pillX={pillX}');
    expect(layout).not.toContain('NAVBAR_CRACKS');
    expect(layout).not.toContain('NAVBAR_SHARDS');
    expect(layout).not.toContain('navbarShardMotion');
    expect(layout).not.toContain('navbarScale');
    expect(layout).toContain('outputRange: [0, CHAT_CHROME_ANIMATION.headerTranslateY]');
    expect(footer).not.toContain('outputRange: [0, CHAT_CHROME_ANIMATION.navbarTranslateY]');
    expect(layout).toContain('subscribeChatFullBleed');
    expect(layout).toContain('marginTop: !desktop && fullBleed');
    expect(layout).not.toContain('navbarShardMotion(navbarAnimation');
    expect(layout).not.toContain('chromeMotion');
  });
});

describe('minimal top header chrome', () => {
  it('keeps the mobile header flat and editorial with a separate floating bottom navbar', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain('height: 52, marginTop: 3, paddingHorizontal: width < 350 ? 14 : 18');
    expect(layout).toContain("borderWidth: 0, borderBottomWidth: 0, backgroundColor: 'transparent'");
    expect(layout).toContain("backgroundColor: 'transparent', justifyContent: 'space-between'");
    expect(layout).not.toContain('<AnimatedBell');
    expect(layout).toContain('accessibilityLabel="Oakawol Calorie Tracker"');
    expect(layout).toContain('>CALORIE TRACKER</Text>');
    expect(layout).toContain('kind="streakFlame" size={23} active={!immersive}');
    expect(layout).toContain('accessibilityLabel="Open your profile"');
  });
});

describe('immersive chat header visibility', () => {
  it('does not leave a solid app header band over the chat header', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain("backgroundColor: 'transparent'");
    expect(layout).not.toContain('outputRange: [1, 0.72, 0, 0]');
    expect(layout).toContain("pointerEvents={immersive ? 'none' : 'auto'}");
    expect(layout).not.toContain("zIndex: 20, elevation: 20, backgroundColor: colors.bg");
  });
});
