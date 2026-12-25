import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../shared/sha256';
import type { FoodLog } from '../shared/types';
const mock = vi.hoisted(() => ({
  os: 'android',
  storage: new Map<string, string>(),
  block: null as Promise<string | null> | null,
  getItem: vi.fn(async (key: string) => {
    if (key.includes('health-exported') && mock.block) {
      const gate = mock.block; mock.block = null; return gate;
    }
    return mock.storage.get(key) ?? null;
  }),
  insert: vi.fn(async () => ['saved']),
  save: vi.fn(async () => true),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return mock.os; } } }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: mock.getItem,
  setItem: async (key: string, value: string) => { mock.storage.set(key, value); },
} }));
vi.mock('react-native-health-connect', () => ({
  getSdkStatus: async () => 3, SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, initialize: async () => true,
  getGrantedPermissions: async () => [{ accessType: 'write', recordType: 'Weight' }, { accessType: 'write', recordType: 'Nutrition' }],
  requestPermission: async () => [{ accessType: 'write', recordType: 'Weight' }, { accessType: 'write', recordType: 'Nutrition' }],
  insertRecords: mock.insert,
}));
vi.mock('@kingstinct/react-native-healthkit', () => ({
  isHealthDataAvailable: () => true, authorizationStatusFor: () => 2, AuthorizationStatus: { sharingAuthorized: 2 },
  requestAuthorization: async () => true,
  saveQuantitySample: mock.save, deleteObjects: async () => true,
  ComparisonPredicateOperator: { equalTo: 0 },
}));
vi.mock('../src/services/backgroundSteps', () => ({ pauseBackgroundSteps: async () => undefined, resumeBackgroundSteps: async () => undefined }));
const owner = 'a';
const account = sha256(owner).slice(0, 24);
const weight = { id: 'weigh', date: '2026-12-21', weight: 75 };
const meal: FoodLog = { id: 'meal', date: weight.date, meal: 'lunch', createdAt: '2026-12-21T12:00:00Z', name: 'Meal', serving: '100 g', source: 'manual', macros: { calories: 200, protein: 10, carbs: 25, fat: 6 } };
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mock.storage.clear(); mock.block = null; });
afterEach(() => vi.useRealTimers());

describe.each(['android', 'ios'])('%s skipped health native export', platform => {
  it.each(['weight', 'meal'])('does not mark a %s written if disconnected between fingerprint read and native export', async kind => {
    mock.os = platform;
    mock.storage.set(`@reshape/${platform === 'android' ? 'health-connect' : 'apple-health'}/${account}/v1`, 'true');
    let release!: (value: null) => void;
    mock.block = new Promise(resolve => { release = resolve; });
    const health = await import('../src/services/healthKit');
    const write = () => kind === 'weight' ? health.writeWeightToHealth(weight, owner) : health.writeMealToHealth(meal, owner);
    const inFlight = write();
    await vi.waitFor(() => expect(mock.getItem.mock.calls.some(([key]) => key.includes('health-exported'))).toBe(true));
    expect((await health.setHealthEnabled(false, owner)).enabled).toBe(false);
    release(null);
    await inFlight;
    expect(mock.insert).not.toHaveBeenCalled();
    expect(mock.save).not.toHaveBeenCalled();
    expect((await health.setHealthEnabled(true, owner)).enabled).toBe(true);
    await write();
    const actualWrites = platform === 'android' ? mock.insert : mock.save;
    expect(actualWrites).toHaveBeenCalled();
    const count = actualWrites.mock.calls.length;
    await write();
    expect(actualWrites).toHaveBeenCalledTimes(count);
  });
});
