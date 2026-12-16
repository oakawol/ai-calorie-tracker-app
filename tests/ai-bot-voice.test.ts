import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('AI bot voice coach', () => {
  it('bundles the supplied AI bot Rive file', () => {
    const data = fs.readFileSync(path.join(root, 'assets/rive/ai-bot.riv'));
    expect(data.subarray(0, 4).toString('ascii')).toBe('RIVE');
    expect(data.length).toBeGreaterThan(1000);
  });

  it('uses one colour per stage with smooth transitions', () => {
    const bot = read('client/AiBotVoiceAvatar.tsx');
    expect(bot).toContain("idle: { face: '#94A3B8'");
    expect(bot).toContain("listening: { face: '#22C55E'");
    expect(bot).toContain("thinking: { face: '#F59E0B'");
    expect(bot).toContain("speaking: { face: '#2563EB'");
    expect(bot).toContain('duration: reducedMotion ? 0 : 450');
    expect(bot).toContain("artboardName=\"Artboard 1\"");
    expect(bot).toContain("stateMachineName=\"State Machine 1\"");
  });

  it('maps voice states to the four bot stages', () => {
    const bot = read('client/AiBotVoiceAvatar.tsx');
    expect(bot).toContain("if (state === 'listening') return 'listening';");
    expect(bot).toContain("if (state === 'thinking') return 'thinking';");
    expect(bot).toContain("if (state === 'speaking') return 'speaking';");
    expect(bot).toContain("return 'idle';");
  });

  it('shows the bot in voice coach with cloud fallback and no captions', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain('<AiBotVoiceAvatar state={state}');
    expect(modal).toContain('hasRiveNativePlayer()');
    expect(modal).toContain('<SoftCloudMorph');
    expect(modal).not.toContain('Listening for your voice');
    expect(modal).not.toContain('Turn captions off');
    expect(modal).toContain('Ask AI Coach');
    expect(modal).toContain('Voice settings');
    expect(modal).toContain('End voice chat');
  });

  it('keeps the weather tile stable with internal animation only', () => {
    const weather = read('client/AnimatedWeatherIcon.tsx');
    expect(weather).not.toContain('motion=');
    expect(weather).not.toContain('Animated.View');
    expect(weather).not.toContain('spinPulse');
    expect(weather).toContain('speed={2.8}');
    expect(weather).toContain('stateMachineName="State Machine 1"');
  });
});
