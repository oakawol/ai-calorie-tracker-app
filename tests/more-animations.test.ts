import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('more animations', () => {
  it('animates the compact water level only when the value changes', () => {
    const liquid = read('client/HydrationLiquid.tsx');
    expect(liquid).toContain('withTiming(safe');
    expect(liquid).not.toContain('withRepeat');
    expect(liquid).not.toContain('react-native-svg');
    expect(liquid).toContain('accessibilityRole="progressbar"');
    expect(liquid).toContain('cancelAnimation(level)');
    expect(read('client/HydrationCard.tsx')).toContain('kind="waterDrop" size={28} active={focused} loop={false}');
    expect(read('client/HydrationCard.tsx')).toContain('<HydrationLiquid');
  });

  it('draws the weight graph line once with a soft last dot', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('WeightChartMotion');
    expect(progress).toContain('strokeDashoffset');
    expect(progress).toContain('useReducedMotion');
  });

  it('uses the Orbit bot for AI Coach text thinking with calm dots', () => {
    const chat = read('client/screens/AiChatScreen.tsx');
    expect(chat).toContain('<OrbitCoachBot state="thinking"');
    expect(chat).toContain('<ThinkingDots');
    expect(chat).not.toContain('Listening for your voice');
  });

  it('reveals FLUX food images with fade and scale', () => {
    const photo = read('client/PrivateMealPhoto.tsx');
    expect(photo).toContain('revealScale');
    expect(photo).toContain('Creating food image');
  });

  it('gives press feedback through FeedbackPressable', () => {
    const motion = read('client/Motion.tsx');
    expect(motion).toContain('FeedbackPressable');
    expect(motion).toContain('useNativeDriver: true');
    expect(read('client/HydrationCard.tsx')).toContain('<FeedbackPressable');
    expect(read('app/(tabs)/_layout.tsx')).toContain('<FeedbackPressable key={tab.path}');
  });

  it('slides the tab pill without dead screen fade animations', () => {
    const layout = read('app/(tabs)/_layout.tsx');
    expect(layout).not.toContain('screenFade');
    expect(layout).not.toContain('screenSlide');
    expect(layout).toContain('pillX');
  });

  it('uses the orange yellow morphing blob for scanner analysing', () => {
    const processing = read('client/AiProcessing.tsx');
    expect(processing).toContain('#F97316');
    expect(processing).toContain('#FACC15');
    expect(processing).toContain('Process in Background');
    expect(processing).not.toContain('kind="scanner"');
  });

  it('flows shimmer inside the orange steps bar only', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('shimmerAnim');
    expect(today).toContain("backgroundColor: C.orange");
    expect(today).toContain('overflow: \'hidden\'');
  });

  it('keeps Rive removed in touched files', () => {
    const files = [
      'client/Motion.tsx',
      'client/AiProcessing.tsx',
      'client/screens/AiChatScreen.tsx',
      'client/screens/TodayScreen.tsx',
      'app/(tabs)/_layout.tsx',
    ].map(read).join('\n');
    expect(files).not.toMatch(/@rive-app|RivePlayer|\.riv/);
  });
});
