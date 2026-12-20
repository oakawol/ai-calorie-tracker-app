import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Orbit bot stage colors', () => {
  it('uses pink at start and listening, red thinking, orange speaking', () => {
    const bot = read('client/OrbitCoachBot.tsx');
    expect(bot).toContain("idle: '#F472B6'");
    expect(bot).toContain("thinking: '#EF4444'");
    expect(bot).toContain("speaking: '#F97316'");
    expect(bot).toContain("if (state === 'thinking') return ORBIT_STAGE_COLORS.thinking;");
    expect(bot).toContain("if (state === 'speaking') return ORBIT_STAGE_COLORS.speaking;");
    expect(bot).toContain('return ORBIT_STAGE_COLORS.idle;');
    expect(bot).toContain('duration: reducedMotion ? 0 : 520');
    expect(bot).toContain('bodyLayers.map');
    expect(bot).toContain('glowLayers.map');
    expect(bot).toContain('opacity: stageOpacity(index)');
    expect(bot).not.toContain('useNativeDriver: false');
  });

  it('uses the red thinking bot in AI Coach text chat', () => {
    const screen = read('client/screens/AiChatScreen.tsx');
    expect(screen).toContain("import OrbitCoachBot from '../OrbitCoachBot';");
    expect(screen).toContain('<OrbitCoachBot state="thinking" volume={thinkingVolume} reducedMotion={reducedMotion} size={62} active={screenFocused} />');
    expect(screen).not.toContain('size={62} />');
  });
});
