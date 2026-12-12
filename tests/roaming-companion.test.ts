import { describe, expect, it } from 'vitest';
import { companionLine } from '../shared/companion';

describe('roaming companion comments', () => {
  it('greets a valid first name near the name field', () => {
    expect(companionLine(2, 'name', 'Aviral Shukla', 0.5, 'lose')).toBe('Cool name, Aviral! 🌻');
  });
  it('warns beside a fast pace and reassures at weight', () => {
    expect(companionLine(1, 'pace', '', 1, 'lose')).toContain('very hard');
    expect(companionLine(2, 'weight', '', 0.5, 'lose')).toContain('No judgement');
  });
});
