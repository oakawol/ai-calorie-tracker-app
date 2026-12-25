import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../shared/sha256';

const native = vi.hoisted(() => ({
  os: { OS: 'android' },
  disk: new Map<string, string>(),
  samples: new Map<string, number>(),
  calls: [] as string[],
  failDelete: false,
}));
vi.mock('react-native', () => ({ Platform: native.os }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (key: string) => native.disk.get(key) ?? null,
  setItem: async (key: string, value: string) => { native.disk.set(key, value); },
} }));
vi.mock('react-native-health-connect', () => ({
  getSdkStatus: async () => 3, SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, initialize: async () => true,
  getGrantedPermissions: async () => [{ accessType: 'write', recordType: 'Weight' }],
  insertRecords: async (rows: { metadata: { clientRecordId: string }; weight: { value: number } }[]) => {
    native.calls.push('save'); for (const row of rows) native.samples.set(row.metadata.clientRecordId, row.weight.value); return ['saved'];
  },
  deleteRecordsByUuids: async (_kind: string, _ids: string[], ids: string[]) => {
    if (native.failDelete) throw new Error('delete failed');
    native.calls.push('delete'); for (const id of ids) native.samples.delete(id);
  },
}));
vi.mock('@kingstinct/react-native-healthkit', () => ({
  isHealthDataAvailable: () => true, authorizationStatusFor: () => 2, AuthorizationStatus: { sharingAuthorized: 2 },
  ComparisonPredicateOperator: { equalTo: 0 },
  saveQuantitySample: async (_type: string, _unit: string, weight: number, _start: Date, _end: Date, metadata: { HKSyncIdentifier: string }) => {
    native.calls.push('save'); native.samples.set(metadata.HKSyncIdentifier, weight); return true;
  },
  deleteObjects: async (_type: string, filter: { metadata: { value: string } }) => {
    if (native.failDelete) throw new Error('delete failed');
    native.calls.push('delete'); native.samples.delete(filter.metadata.value); return true;
  },
}));

const owner = 'a';
const date = '2026-12-21';
const weight = { id: 'replacement', date, weight: 75 };
function pendingKey(platform: string) {
  return `@reshape/${platform === 'android' ? 'health-connect' : 'apple-health'}/${sha256(owner).slice(0, 24)}/pending-meal-deletes/v1`;
}
beforeEach(() => { vi.resetModules(); native.disk.clear(); native.samples.clear(); native.calls.length = 0; native.failDelete = false; });
afterEach(() => vi.useRealTimers());

describe.each(['android', 'ios'])('%s replacement weigh-in after pending delete', platform => {
  function setup() {
    native.os.OS = platform;
    native.disk.set(pendingKey(platform).replace('/pending-meal-deletes/v1', '/v1'), 'true');
    native.disk.set(pendingKey(platform), JSON.stringify([`weight:${date}`]));
  }
  it('removes the old pending delete before export and leaves the replacement on future sync', async () => {
    setup(); vi.useFakeTimers();
    const health = await import('../src/services/healthKit');
    await health.writeWeightToHealth(weight, owner);
    expect(native.calls).toEqual(['delete', 'save']);
    expect(JSON.parse(native.disk.get(pendingKey(platform))!)).toEqual([]);
    await health.flushHealthDeletes(owner);
    await health.writeWeightToHealth(weight, owner);
    expect(native.calls).toEqual(['delete', 'save']);
    expect([...native.samples.values()]).toEqual([75]);
    await vi.advanceTimersByTimeAsync(700);
  });
  it('keeps the durable pending delete and retries if native deletion fails', async () => {
    setup(); vi.useFakeTimers();
    const health = await import('../src/services/healthKit');
    native.failDelete = true;
    await expect(health.writeWeightToHealth(weight, owner)).rejects.toThrow('delete failed');
    expect(JSON.parse(native.disk.get(pendingKey(platform))!)).toEqual([`weight:${date}`]);
    expect(native.calls).toEqual([]);
    native.failDelete = false;
    await health.writeWeightToHealth(weight, owner);
    expect(native.calls).toEqual(['delete', 'save']);
    expect([...native.samples.values()]).toEqual([75]);
    await vi.advanceTimersByTimeAsync(700);
  });
});
