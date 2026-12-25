import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('chat search Lottie icon', () => {
  it('bundles the uploaded search to close animation', () => {
    const file = path.join(root, 'assets/animations/search-to-x.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      nm?: string;
      fr?: number;
      ip?: number;
      op?: number;
      layers?: unknown[];
      assets?: unknown[];
    };
    expect(data.nm).toBe('search-to-x');
    expect(data.fr).toBe(30);
    expect(data.ip).toBe(0);
    expect(data.op).toBe(30);
    expect(data.layers?.length).toBeGreaterThan(0);
    expect(data.assets).toEqual([]);
    expect(fs.statSync(file).size).toBeLessThan(10 * 1024);
  });

  it('morphs forward and reverse with theme colour and a static fallback', () => {
    const icon = read('client/ChatSearchLottieIcon.tsx');
    const player = read('client/LottiePlayer.tsx');
    expect(icon).toContain('const target = open ? 1 : 0');
    expect(icon).toContain('progressValue={progress}');
    expect(icon).toContain('recoloredSearchAnimation(color)');
    expect(icon).toContain("record.ty === 'st'");
    expect(icon).toContain('useReducedMotion');
    expect(icon).toContain('useMotionAppState');
    expect(icon).toContain('<X size={size} color={color}');
    expect(icon).toContain('<Search size={size} color={color}');
    expect(player).toContain('progressValue?: number');
    expect(player).toContain('progress={progressValue ?? (playing ? 0 : stillProgress)}');
    expect(player).toContain('return <>{fallback}</>');
  });

  it('opens the search field below the floating header', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    expect(roomChat).not.toContain('showRoomSearch ? <X size={21}');
    expect(roomChat).toContain('<Search size={17} color={mutedColor}');
    expect(roomChat).not.toContain('<ChatSearchLottieIcon');
    expect(roomChat).not.toContain("accessibilityLabel={showRoomSearch ? 'Close search' : 'Search in chat'}");
    expect(roomChat).toContain('onSearch={() => handoffRoomProfile(() => setShowRoomSearch(true))}');
    expect(roomChat).toContain('accessibilityLabel="Close search"');
    expect(roomChat).toContain('void hapticStrongSelection()');
    expect(roomChat).toContain('placeholder="Search in chat"');
    expect(roomChat).toContain("'0 of 0'");
    expect(roomChat).toContain('top: actualHeaderClearance - 4');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
  });

  it('keeps rigorous weather motion and calm Phase 1 motion', () => {
    expect(read('client/AnimatedWeatherIcon.tsx')).toContain('speed={2.8}');
    expect(read('client/PhaseOneAnimation.tsx')).not.toContain('motion=');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('setAiCoachChatOpen');
  });
});
