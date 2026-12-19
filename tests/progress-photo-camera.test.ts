import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const progress = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
describe('progress photo camera', () => {
  it('uses premium chat camera with gallery', () => {
    expect(progress).toContain('<ChatCamera');
    expect(progress).toContain('onPhotos=');
    expect(progress).not.toContain('Capture and save');
  });
  it('retries smaller and server fits photo limit', () => {
    expect(progress).toContain('preparePhotoBase64(uri, undefined, undefined, 720)');
    expect(server).toContain('[800, 10]');
    expect(server).toContain('jpegQuality');
  });
});
