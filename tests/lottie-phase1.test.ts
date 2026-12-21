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
    expect(player).toContain('useReducedMotion');
    expect(player).toContain('ExpoBattery');
    expect(player).toContain('useMotionAppState');
    expect(phase).toContain('STILL_PROGRESS');
    expect(player).toContain('onLayout');
    expect(player).toContain('cancelledFinishes');
    expect(read('client/AnimationDiagnosticCard.tsx')).toContain('Animation test');
    expect(player).toContain('return <>{fallback}</>');
  });

  it('keeps weather tile stable with internal animation only and calm Phase 1 moments', () => {
    const phase = read('client/PhaseOneAnimation.tsx');
    const player = read('client/LottiePlayer.tsx');
    const weather = read('client/AnimatedWeatherIcon.tsx');
    // Weather loops are six seconds in the source files so playback is fast.
    // The whole icon never shakes. Only the file animation inside moves.
    expect(weather).toContain('speed={2.8}');
    expect(weather).not.toContain('motion=');
    expect(weather).not.toContain('Animated.View');
    expect(weather).not.toContain('spinPulse');
    expect(player).not.toContain('motionValue');
    expect(player).not.toContain('LottieMotion');
    // Phase 1 moments stay on the calmer original files at normal speed with
    // no wrapper motion. The streak flame still loops so it keeps burning.
    expect(phase).not.toContain('motion=');
    expect(phase).not.toContain('LottieMotion');
    expect(phase).toContain('speed = 1');
    expect(phase).toContain('loop = true');
    const flame = JSON.parse(read('assets/animations/streak-flame.json')) as { layers: { nm: string }[] };
    const names = flame.layers.map(layer => layer.nm);
    expect(names).toEqual(['outer flame', 'inner flame']);
  });

  it('wires every approved Phase 1 moment', () => {
    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('kind="goalCelebration"');
    // Steps card uses the glass Footprints icon tile, not the footprints Lottie.
    expect(today).toContain('<Footprints color={C.coral}');
    expect(today).not.toContain('kind="footprints"');
    expect(today).toContain('kind="streakFlame"');
    expect(today).toContain('oakawol.phase1.goalCelebrations.');
    expect(read('client/HydrationCard.tsx')).toContain('kind="waterDrop"');
    expect(read('client/screens/LogScreen.tsx')).toContain('kind="mealCheck"');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('<OrbitCoachBot state="thinking"');
    expect(read('client/AiCoachVoiceModal.tsx')).not.toContain('kind="aiThinking"');
    expect(read('client/AiProcessing.tsx')).toContain('#F97316');
  });
});
