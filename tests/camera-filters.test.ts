import { describe, expect, it } from 'vitest';
import { CAMERA_FILTERS, filterById } from '../shared/cameraFilters';

const EXPECTED_LABELS = [
  'Original',
  'Golden Hour',
  'Farm Morning',
  'Matcha',
  'Rose',
  'Peach',
  'Vintage',
  'Film',
  'Mono',
  'Noir',
  'Sepia',
  'Cool Blue',
  'Ocean',
  'Sunset',
  'Lavender',
  'Mint',
  'Honey',
  'Cocoa',
  'Berry',
  'Neon Night',
  'Dreamy',
  'Soft Glow',
  'Vivid',
  'Faded',
  'Autumn',
  'Winter',
  'Candy',
  'Retro Game',
];

describe('camera filters', () => {
  it('has exactly the 28 named filters in order', () => {
    expect(CAMERA_FILTERS).toHaveLength(28);
    expect(CAMERA_FILTERS.map((filter) => filter.label)).toEqual(EXPECTED_LABELS);
  });

  it('gives every filter a unique kebab-case id', () => {
    const ids = CAMERA_FILTERS.map((filter) => filter.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
    expect(ids).toContain('golden-hour');
    expect(ids).toContain('retro-game');
  });

  it('keeps every tint and hint inside a sane range', () => {
    for (const filter of CAMERA_FILTERS) {
      expect(filter.tint).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(filter.tintOpacity).toBeGreaterThanOrEqual(0);
      expect(filter.tintOpacity).toBeLessThanOrEqual(0.5);
      expect(filter.saturation).toBeGreaterThanOrEqual(0);
      expect(filter.saturation).toBeLessThanOrEqual(1.8);
      expect(filter.brightness).toBeGreaterThanOrEqual(0.8);
      expect(filter.brightness).toBeLessThanOrEqual(1.2);
      expect(filter.contrast).toBeGreaterThanOrEqual(0.8);
      expect(filter.contrast).toBeLessThanOrEqual(1.4);
    }
  });

  it('keeps Original fully neutral', () => {
    const original = filterById('original');
    expect(original.tintOpacity).toBe(0);
    expect(original.saturation).toBe(1);
    expect(original.brightness).toBe(1);
    expect(original.contrast).toBe(1);
  });

  it('makes Mono and Noir fully grey and Vivid extra saturated', () => {
    expect(filterById('mono').saturation).toBe(0);
    expect(filterById('noir').saturation).toBe(0);
    expect(filterById('noir').contrast).toBeGreaterThan(filterById('mono').contrast);
    expect(filterById('vivid').saturation).toBeGreaterThan(1.3);
  });

  it('looks filters up by id and falls back to Original', () => {
    expect(filterById('matcha').label).toBe('Matcha');
    expect(filterById('soft-glow').label).toBe('Soft Glow');
    expect(filterById('does-not-exist').id).toBe('original');
    expect(filterById('').id).toBe('original');
    expect(filterById(null).id).toBe('original');
    expect(filterById(undefined).id).toBe('original');
    expect(filterById().id).toBe('original');
  });
});
