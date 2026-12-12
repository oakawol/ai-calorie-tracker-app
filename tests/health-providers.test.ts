import { describe, expect, it } from 'vitest';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
describe('health providers', () => {
  it('lists native and OAuth providers honestly', () => {
    expect(HEALTH_PROVIDERS.map(p => p.id)).toEqual(['apple-health','health-connect','samsung-health','fitbit','garmin']);
    expect(HEALTH_PROVIDERS[0]?.status).toBe('available');
    expect(HEALTH_PROVIDERS.find(p => p.id === 'fitbit')?.detail).toContain('No Fitbit client credentials');
    expect(HEALTH_PROVIDERS.every(p => p.data.includes('Steps') && p.data.includes('Sleep') && p.data.includes('Workouts'))).toBe(true);
  });
});
