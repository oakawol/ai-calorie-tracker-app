import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Phase 1 animations', () => {
  it('bundles selected original Lottie files inside the size budget', () => {
    const names = [
      'goal-celebration',
      'meal-check',
      'footprints',
      'water-drop',
      'streak-flame',
      'ai-thinking',
      'scanner',
    ];
    let total = 0;
    for (const name of names) {
      const file = path.join(root, 'assets/animations', name + '.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { layers?: unknown[]; fr?: number };
      expect(Array.isArray(data.layers)).toBe(true);
      expect(data.layers?.length).toBeGreaterThan(0);
      expect(data.fr).toBe(60);
      total += fs.statSync(file).size;
    }
    expect(total).toBeLessThan(300 * 1024);
    expect(read('THIRD_PARTY_NOTICES.md')).toContain('created for Oakawol Calorie Tracker');
  });

  it('pauses safely and keeps an old build fallback', () => {
    const phase = read('client/PhaseOneAnimation.tsx');
    const player = read('client/LottiePlayer.tsx');
    expect(player).toContain("hasViewManagerConfig('LottieAnimationView')");
    expect(player).toContain('isReduceMotionEnabled');
    expect(player).toContain('ExpoBattery');
    expect(player).toContain('AppState');
    expect(phase).toContain('STILL_PROGRESS');
    expect(player).toContain('onLayout');
    expect(player).toContain('cancelledFinishes');
    expect(read('client/AnimationDiagnosticCard.tsx')).toContain('Animation test');
    expect(player).toContain('return <>{fallback}</>');
  });

  it('uses strong clearly visible motion everywhere', () => {
    const phase = read('client/PhaseOneAnimation.tsx');
    const player = read('client/LottiePlayer.tsx');
    const weather = read('client/AnimatedWeatherIcon.tsx');
    // Weather loops are six seconds in the source files, so playback is fast
    // and every kind gets strong wrapper motion.
    expect(weather).toContain('speed={2.8}');
    for (const kind of ['sun', 'moon', 'cloud', 'rain', 'thunderstorm', 'snow', 'fog', 'haze']) {
      expect(weather).toContain(kind + ':');
    }
    expect(player).toContain('spinPulse');
    expect(player).toContain('useNativeDriver: true');
    expect(player).toContain('motionValue.interpolate');
    // The streak flame keeps burning with embers and three flickering tongues.
    expect(phase).toContain("streakFlame: 'burn'");
    expect(phase).toContain('streakFlame: 1.7');
    const flame = JSON.parse(read('assets/animations/streak-flame.json')) as { layers: { nm: string }[] };
    const names = flame.layers.map(layer => layer.nm);
    expect(names).toContain('outer flame');
    expect(names).toContain('mid flame');
    expect(names).toContain('inner flame');
    expect(names.filter(name => name.startsWith('ember')).length).toBeGreaterThanOrEqual(5);
    // Every Phase 1 moment has wrapper motion and a lively speed.
    for (const kind of ['goalCelebration', 'mealCheck', 'footprints', 'waterDrop', 'aiThinking', 'scanner']) {
      expect(phase).toContain(kind + ':');
    }
  });

  it('wires every approved Phase 1 moment', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('kind="goalCelebration"');
    expect(today).toContain('kind="footprints"');
    expect(today).toContain('kind="streakFlame"');
    expect(today).toContain('oakawol.phase1.goalCelebrations.');
    expect(read('client/HydrationCard.tsx')).toContain('kind="waterDrop"');
    expect(read('client/screens/LogScreen.tsx')).toContain('kind="mealCheck"');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('kind="aiThinking"');
    expect(read('client/AiCoachVoiceModal.tsx')).toContain('kind="aiThinking"');
    expect(read('client/AiProcessing.tsx')).toContain('kind="scanner"');
  });
});
