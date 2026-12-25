import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../shared/sha256';

const mock = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  failed: false,
  query: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (key: string) => {
    if (mock.failed && key.includes('weight-tombstones')) throw new Error('Storage temporarily unavailable');
    return mock.storage.get(key) ?? null;
  },
  setItem: async (key: string, value: string) => { mock.storage.set(key, value); },
} }));
vi.mock('@kingstinct/react-native-healthkit', () => ({
  isHealthDataAvailable: () => true, authorizationStatusFor: () => 2, AuthorizationStatus: { sharingAuthorized: 2 },
  ComparisonPredicateOperator: { equalTo: 0 }, deleteObjects: async () => true, queryQuantitySamples: mock.query,
}));
const owner = 'a';
const scope = sha256(owner).slice(0, 24);
const tombstoneKey = `@reshape/health-weight-tombstones/${scope}/v1`;
const date = '2026-12-20';
const sample = {
  uuid: 'external', metadata: {}, sourceRevision: { source: { bundleIdentifier: 'third.party' } },
  quantity: 75, startDate: new Date(2026, 11, 20, 12),
};
beforeEach(() => {
  vi.resetModules(); mock.storage.clear(); mock.failed = false; mock.query.mockReset().mockResolvedValue([sample]);
  mock.storage.set(`@reshape/apple-health/${scope}/v1`, 'true');
});
describe('deleted imported health weight markers', () => {
  it('never overwrites an existing marker after a transient read failure', async () => {
    mock.storage.set(tombstoneKey, JSON.stringify([{ date, weight: 75 }]));
    const health = await import('../src/services/healthKit');
    mock.failed = true;
    await expect(health.removeWeightFromHealth('2026-12-21', 76, owner)).rejects.toThrow('Storage temporarily unavailable');
    expect(JSON.parse(mock.storage.get(tombstoneKey)!)).toEqual([{ date, weight: 75 }]);
    mock.failed = false;
    await health.removeWeightFromHealth('2026-12-21', 76, owner);
    expect(JSON.parse(mock.storage.get(tombstoneKey)!)).toEqual([{ date, weight: 75 }, { date: '2026-12-21', weight: 76 }]);
    expect(await health.readHealthWeights(90, owner)).toEqual([]);
  });
  it('a slow native query must not resurrect a weight deleted while it was running', async () => {
    const health = await import('../src/services/healthKit');
    let finish!: (rows: typeof sample[]) => void;
    mock.query.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const inFlight = health.readHealthWeights(90, owner);
    await vi.waitFor(() => expect(mock.query).toHaveBeenCalled());
    await health.removeWeightFromHealth(date, 75, owner);
    finish([sample]);
    expect(await inFlight).toEqual([]);
  });
});
