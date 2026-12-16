import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Rive support', () => {
  it('bundles a tiny original Rive test animation', () => {
    const file = path.join(root, 'assets/rive/rive-test.riv');
    const data = fs.readFileSync(file);
    expect(data.subarray(0, 4).toString('ascii')).toBe('RIVE');
    expect(data.length).toBeLessThan(10 * 1024);
  });

  it('registers the riv asset extension with Metro', () => {
    const metro = read('metro.config.js');
    expect(metro).toContain("assetExts.push('riv')");
  });

  it('loads the native player safely with a fallback for older builds', () => {
    const player = read('client/RivePlayer.tsx');
    const version = read('src/services/appVersion.ts');
    expect(version).toContain('export function hasRiveNativeBuild()');
    expect(version).toContain('nativeBuild >= 4');
    expect(player).toContain("import { hasRiveNativeBuild } from '../src/services/appVersion';");
    expect(player.indexOf('if (!hasRiveNativeBuild())')).toBeGreaterThan(-1);
    expect(player.indexOf('if (!hasRiveNativeBuild())')).toBeLessThan(
      player.indexOf("require('@rive-app/react-native')"),
    );
    expect(player).toContain("require('@rive-app/react-native')");
    expect(player).toContain('cachedRive = null');
    expect(player).toContain('if (!rive) return <>{fallback}</>;');
    expect(player).toContain('paused={paused}');
    expect(player).toContain('isReduceMotionEnabled');
  });

  it('shows the Rive test inside the Settings animation test', () => {
    const card = read('client/AnimationDiagnosticCard.tsx');
    expect(card).toContain("require('../assets/rive/rive-test.riv')");
    expect(card).toContain('Rive player');
    expect(card).toContain('No Rive player');
  });

  it('keeps the iOS glog modulemap fix for the Nitro runtime', () => {
    const plugin = read('plugins/withRiveIosFix.js');
    expect(plugin).toContain('glog.modulemap');
    const app = JSON.parse(read('app.json')) as { expo: { plugins: unknown[] } };
    expect(app.expo.plugins).toContain('./plugins/withRiveIosFix.js');
  });

  it('records the Rive licence', () => {
    const notices = read('THIRD_PARTY_NOTICES.md');
    expect(notices).toContain('@rive-app/react-native');
    expect(notices).toContain('Licence: MIT.');
  });
});
