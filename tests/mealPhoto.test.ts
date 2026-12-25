import { describe, expect, it } from 'vitest';
import { hasInlineMealPhoto, inlinePhotoBase64, mealPhotoResize, orphanedPhotoIds } from '../shared/mealPhoto';
import type { Food } from '../shared/types';

const food = (extra: Partial<Food>): Food => ({ id: 'x', name: 'Dal', serving: '1 bowl', source: 'ai_scan', macros: { calories: 100, protein: 5, carbs: 10, fat: 2 }, ...extra });

describe('meal photo compression target', () => {
  it('shrinks the longest side to 1280 and keeps the ratio', () => {
    expect(mealPhotoResize(4032, 3024)).toEqual({ width: 1280, height: 960 });
    expect(mealPhotoResize(3024, 4032)).toEqual({ width: 960, height: 1280 });
  });
  it('leaves small photos alone', () => {
    expect(mealPhotoResize(1200, 900)).toBeNull();
    expect(mealPhotoResize(0, 900)).toBeNull();
  });
});

describe('meal photo references', () => {
  it('detects inline jpeg photos only', () => {
    expect(inlinePhotoBase64('data:image/jpeg;base64,abcd')).toBe('abcd');
    expect(inlinePhotoBase64('https://example.com/a.jpg')).toBeNull();
    expect(hasInlineMealPhoto({ logs: [food({ image: 'data:image/jpeg;base64,abcd' })], foodHistory: [], savedFoods: [] })).toBe(true);
  });
  it('finds photos no longer referenced anywhere', () => {
    const before = { logs: [food({ photoId: 'p1' }), food({ photoId: 'p2' })], foodHistory: [food({ photoId: 'p2' })], savedFoods: [] };
    const after = { logs: [food({ photoId: 'p2' })], foodHistory: [], savedFoods: [{ foods: [food({ photoId: 'p2' })] }] };
    expect(orphanedPhotoIds(before, after)).toEqual(['p1']);
  });
});

import { base64ToBytes, bytesToBase64, stripJpegMetadataBase64 } from '../shared/mealPhoto';

describe('jpeg metadata stripping', () => {
  const segment = (marker: number, payload: number[]) => [0xff, marker, 0, payload.length + 2, ...payload];
  const jpeg = new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]),
    ...segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3]),
    ...segment(0xfe, [104, 105]),
    ...segment(0xdb, [0, 1, 2, 3]),
    0xff, 0xda, 0, 4, 1, 1, 0x11, 0x22, 0xff, 0xd9,
  ]);
  it('removes EXIF and comment segments but keeps image data', () => {
    const stripped = base64ToBytes(stripJpegMetadataBase64(bytesToBase64(jpeg)));
    const text = [...stripped].map(b => String.fromCharCode(b)).join('');
    expect(text).toContain('JFIF');
    expect(text).not.toContain('Exif');
    expect(stripped[0]).toBe(0xff);
    expect(stripped[stripped.length - 1]).toBe(0xd9);
  });
  it('rejects non jpeg data', () => {
    expect(() => stripJpegMetadataBase64(bytesToBase64(new Uint8Array([1, 2, 3, 4])))).toThrow();
  });
});

describe('incomplete scanner and upload JPEG output', () => {
  it('rejects missing scan, missing EOI and a truncated scan header instead of returning corrupt bytes', () => {
    const cases = [
      [0xff, 0xd8, 0xff, 0xd9],
      [0xff, 0xd8, 0xff, 0xe1, 0, 2, 0xff, 0xd9],
      [0xff, 0xd8, 0xff, 0xda, 0, 2, 0x11],
      [0xff, 0xd8, 0xff, 0xda, 0, 50, 0x11, 0xff, 0xd9],
    ];
    for (const bytes of cases) {
      expect(() => stripJpegMetadataBase64(bytesToBase64(new Uint8Array(bytes)))).toThrow('not a jpeg');
    }
  });
});
