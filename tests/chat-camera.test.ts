import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const camera = readFileSync('client/ChatCamera.tsx', 'utf8');
const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat camera', () => {
  it('has no filter strip or intensity control', () => {
    expect(camera).not.toContain('CAMERA_FILTERS');
    expect(camera).not.toContain('IntensitySlider');
    expect(camera).not.toContain('filterId');
    expect(room).not.toContain('Camera filters');
    expect(room).not.toContain('Filters ke saath');
  });

  it('uses native camera controls and gestures', () => {
    expect(camera).toContain('HDR');
    expect(camera).toContain('Timer');
    expect(camera).toContain('Grid');
    expect(camera).toContain('pinchStartDistanceRef');
    expect(camera).toContain('showFocus');
    expect(camera).toContain('exposureResponder');
    expect(camera).toContain('Gallery kholo');
    expect(camera).toContain('Camera flip karo');
  });

  it('previews media with caption retake and send', () => {
    expect(camera).toContain('CapturedVideo');
    expect(camera).toContain('Caption likho');
    expect(camera).toContain('Retake');
    expect(camera).toContain('Send media');
    expect(camera).toContain("takePictureAsync({ quality: 1 })");
    expect(camera).toContain('videoQuality="1080p"');
  });
});
