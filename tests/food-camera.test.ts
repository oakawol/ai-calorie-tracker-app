import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const camera = readFileSync('client/FoodCamera.tsx', 'utf8');
const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');

describe('full screen food camera', () => {
  it('opens edge to edge with iOS style controls', () => {
    expect(camera).toContain('presentationStyle="fullScreen"');
    expect(camera).toContain('Tap to focus · Pinch to zoom');
    expect(camera).toContain('Zoom ');
    expect(camera).toContain('Flip camera');
    expect(camera).toContain('Choose from gallery');
    expect(camera).toContain('Take photo');
    expect(camera).toContain('viewfinderResponder');
    expect(camera).toContain('exposureResponder');
  });

  it('shows capture preview with retake use photo and analyze sheet', () => {
    expect(camera).toContain('Retake');
    expect(camera).toContain('Use photo');
    expect(camera).toContain('Tell AI about this food');
    expect(camera).toContain('Optional');
    expect(camera).toContain('/300');
    expect(camera).toContain('Analyze meal');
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
