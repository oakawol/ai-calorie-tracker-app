import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const camera = readFileSync('client/FoodCamera.tsx', 'utf8');
const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const layout = readFileSync('app/_layout.tsx', 'utf8');

describe('full screen food camera', () => {
  it('opens edge to edge with iOS style controls', () => {
    expect(camera).toContain('presentationStyle="fullScreen"');
    expect(camera).toContain('Tap to refocus · Pinch to zoom');
    expect(camera).toContain('Zoom ');
    expect(camera).toContain('Flip camera');
    expect(camera).toContain('Choose from gallery');
    expect(camera).toContain('Take photo');
    expect(camera).toContain('viewfinderResponder');
    expect(camera.toLowerCase()).not.toContain('exposure');
  });

  it('shows capture preview with retake use photo and analyze sheet', () => {
    expect(camera).toContain('Retake');
    expect(camera).toContain('Use photo');
    expect(camera).toContain('Tell AI about this food');
    expect(camera).toContain('Optional');
    expect(camera).toContain('/300');
    expect(camera).toContain('Analyze meal');
    expect(camera).toContain('actionLabel');
    expect(camera).toContain('showHint');
    expect(log).toContain('Add back label');
  });

  it('fits the whole original photo with a single lightweight preview and inspect gestures', () => {
    expect(camera).toContain('resizeMode="contain"');
    expect(camera).not.toContain('blurRadius={28}');
    expect(camera.match(/source=\{\{ uri: captured\.uri \}\}/g)).toHaveLength(1);
    expect(camera).toContain('Whole photo · No crop');
    expect(camera).toContain('Pinch to inspect');
    expect(camera).toContain('Double tap to reset');
    expect(camera).toContain('previewResponder');
    expect(camera).toContain('previewAspect');
    expect(camera).toContain("darkPreview ? '#000000' : '#FFFFFF'");
    expect(camera).not.toContain('<Image source={{ uri: captured.uri }} resizeMode="cover" style={{ position:');
  });

  it('shows permission state with settings and gallery', () => {
    expect(camera).toContain('Camera access is off');
    expect(camera).toContain('Open Settings');
    expect(camera).toContain('Linking.openSettings');
  });

  it('removes the small camera box and Gemini information from Nutrition', () => {
    expect(log).toContain('FoodCamera');
    expect(log).not.toContain('Gemini key from Profile');
    expect(log).not.toContain('Capture and analyze meal');
    expect(log).not.toContain('configured server scanner');
  });
});


describe('food camera reopening', () => {
  it('mounts a fresh camera session for every Gallery and Camera tap', () => {
    expect(log).toContain('openFoodCamera(label === \'Gallery\')');
    expect(log).toContain('foodCamera.open && <FoodCamera');
    expect(log).toContain('key={foodCamera.session}');
    expect(log).toContain('session: current.session + 1');
    expect(log).not.toContain('setFoodCamera({ open: true');
  });
});


describe('page touch recovery', () => {
  it('does not freeze screens or leave the splash overlay blocking touches', () => {
    expect(layout).toContain('enableFreeze(false)');
    expect(layout).toContain("pointerEvents={fading ? 'none' : 'auto'}");
    expect(layout).toContain('SPLASH_FADE_MS + 250');
    expect(layout).toContain('stopIntro();');
  });
});
