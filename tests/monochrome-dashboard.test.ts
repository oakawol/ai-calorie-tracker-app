import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const home = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
const progress = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');

describe('monochrome dashboard surfaces', () => {
  it('Home and Progress show solid theme backgrounds without decorative glow or extra blur', () => {
    for (const screen of [home, progress]) {
      expect(screen).toContain('backdrop={false}');
      expect(screen).not.toContain('AmbientGlowBackdrop');
      expect(screen).not.toContain('GuardedBlurView');
    }
    expect(home).toContain('const cardSurface = C.card;');
    expect(home).toContain('const metricSurface = C.cardInner;');
    expect(home).toContain('backgroundColor: C.card, borderColor: C.line');
  });

  it('retains data colors, complete overview metrics and action access', () => {
    expect(home).toContain('backgroundColor: C.orange');
    expect(home).toContain('accessibilityLabel="Open Nutrition for today"');
    expect(home).toContain('accessibilityLabel="Open steps detail"');
    expect(progress).toContain('>Overview</Text>');
    for (const metric of ['Current weight', 'Your goal', 'Days nourished']) {
      expect(progress).toContain(metric);
    }
    expect(progress).toContain('stroke={C.orange}');
    expect(progress).toContain('stroke={C.green}');
    expect(progress).toContain('title="＋ Log weight"');
    expect(progress).toContain('title="Add weight"');
  });
});
