import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return full.endsWith('.tsx') ? [full] : [];
  });
}

describe('press feedback on every button', () => {
  it('leaves no raw Pressable buttons outside the motion primitives', () => {
    const offenders = ['app', 'client', 'src']
      .flatMap(tsxFiles)
      .filter(file => file.replace(/\\/g, '/') !== 'client/Motion.tsx')
      .filter(file => readFileSync(file, 'utf8').includes('<Pressable'));
    expect(offenders).toEqual([]);
  });

  it('shares one reduced motion subscription', () => {
    const motion = readFileSync('client/motionEnvironment.ts', 'utf8');
    expect(motion).toContain('motionListeners');
    expect(motion).toContain('useSyncExternalStore');
  });
});
