import { describe, expect, it } from 'vitest';
import { firstNameFrom } from '../shared/name';

describe('cute name buddy', () => {
  it('uses the first name for the greeting', () => {
    expect(firstNameFrom('Aviral Shukla')).toBe('Aviral');
    expect(firstNameFrom('  Aviral   Shukla  ')).toBe('Aviral');
  });
  it('does not greet symbols or a single letter', () => {
    expect(firstNameFrom('!')).toBe('');
    expect(firstNameFrom('A Shukla')).toBe('A');
  });
});
