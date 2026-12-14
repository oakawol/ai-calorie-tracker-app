import { describe, expect, it } from 'vitest';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
describe('health providers', () => {
  it('lists only native health and phone tracking', () => {
    expect(HEALTH_PROVIDERS.map(p => p.id)).toEqual(['apple-health','health-connect','phone']);
    expect(HEALTH_PROVIDERS[1]?.detail).toContain('Google Fit data can arrive through Health Connect');
  });
});
