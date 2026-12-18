import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const fastImage = readFileSync('client/FastImage.tsx', 'utf8');
const orbit = readFileSync('client/OrbitCoachBot.tsx', 'utf8');
const lottie = readFileSync('client/LottiePlayer.tsx', 'utf8');
const music = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const appJson = readFileSync('app.json', 'utf8');
const packageJson = readFileSync('package.json', 'utf8');

describe('smooth 120 fps work', () => {
  it('probes the expo image native view before requiring the package', () => {
    expect(fastImage).toContain("requireOptionalNativeModule('ExpoImage')");
    expect(fastImage).toContain("hasViewManagerConfig('ExpoImage')");
    expect(fastImage.indexOf('hasExpoImageNativeView()')).toBeLessThan(fastImage.indexOf("require('expo-image')"));
    expect(fastImage).toContain("cachePolicy = 'memory-disk'");
    expect(fastImage).toContain('cachePolicy={cachePolicy}');
    expect(fastImage).toContain('recyclingKey');
  });

  it('keeps a plain image fallback for older native builds', () => {
    expect(fastImage).toContain("from 'react-native'");
    expect(fastImage).toContain('fadeDuration={0}');
  });

  it('declares expo image as a direct dependency', () => {
    expect(packageJson).toContain('"expo-image": "~55.0.11"');
  });

  it('keeps ProMotion opt in for 120Hz iPhones', () => {
    expect(appJson).toContain('"CADisableMinimumFrameDurationOnPhone": true');
  });

  it('runs the Orbit stage colour change on the native driver', () => {
    expect(orbit).not.toContain('useNativeDriver: false');
    expect(orbit).toContain('stageOpacity');
    expect(orbit).toContain("idle: '#F472B6'");
    expect(orbit).toContain("thinking: '#EF4444'");
    expect(orbit).toContain("speaking: '#F97316'");
  });

  it('lets Lottie pick hardware rendering when it can', () => {
    expect(lottie).toContain('renderMode="AUTOMATIC"');
    expect(lottie).not.toContain('renderMode="SOFTWARE"');
  });

  it('isolates the music one second clock from the player tree', () => {
    expect(music).toContain('function MusicProgressBar');
    expect(music).toContain('function MusicTimeLabel');
    expect(music).not.toContain('void tick');
    expect(music).not.toContain('setTick');
  });
});
