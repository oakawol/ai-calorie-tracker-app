import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../shared/sha256';
import { foodHistoryKey } from '../shared/foodHistory';

describe('portable UTF-8 SHA-256 food identities', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ])('matches the permanent known vector for %j', (input, expected) => { expect(sha256(input)).toBe(expected); });
  it('matches independent native crypto for Unicode, invalid surrogates and padding boundaries', () => {
    for (const value of ['दाल 🍛'.repeat(1000), '\ud800', '\udc00', ...[55, 56, 63, 64, 65, 120].map(n => 'a'.repeat(n))]) {
      expect(sha256(value)).toBe(createHash('sha256').update(value).digest('hex'));
    }
  });
  it('keeps long Unicode history keys fixed length and normalized without losing portion identity', () => {
    const food = { id: 'qa', name: 'दाल🍛'.repeat(50), brand: 'ＢＲＡＮＤ', serving: 'कटोरी'.repeat(60), source: 'manual' as const, macros: { calories: 100, protein: 4, carbs: 12, fat: 3 } };
    const key = foodHistoryKey(food);
    expect(key).toMatch(/^history:[a-f0-9]{64}$/);
    expect(foodHistoryKey({ ...food, brand: ' brand ' })).toBe(key);
    expect(foodHistoryKey({ ...food, macros: { ...food.macros, calories: 101 } })).not.toBe(key);
    expect(foodHistoryKey({ ...food, serving: food.serving + '2' })).not.toBe(key);
  });
});
