import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async () => 'true',
} }));
vi.mock('react-native-health-connect', () => ({
  getSdkStatus: async () => 3, SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, initialize: async () => true,
  getGrantedPermissions: async () => [{ accessType: 'read', recordType: 'Weight' }],
  readRecords: mock.read,
}));
const record = (id: string, day: number, hour: number, weight: number) => ({
  time: new Date(2026, 11, day, hour).toISOString(),
  metadata: { id, dataOrigin: 'external.scale' },
  weight: { inKilograms: weight },
});
beforeEach(() => { vi.resetModules(); mock.read.mockReset(); });
describe('Health Connect multi-page weight history', () => {
  it('loads continuation pages, retaining the newest sample of each day', async () => {
    mock.read.mockResolvedValueOnce({ records: [record('new', 22, 14, 74)], pageToken: 'next' })
      .mockResolvedValueOnce({ records: [record('old-same-day', 22, 9, 76), record('old-day', 20, 9, 75)] });
    const health = await import('../src/services/healthConnect');
    expect(await health.readHealthConnectWeights(90, 'owner')).toMatchObject([
      { date: '2026-12-20', weight: 75 }, { date: '2026-12-22', weight: 74 },
    ]);
    expect(mock.read).toHaveBeenCalledTimes(2);
    expect(mock.read.mock.calls[1]?.[1]).toMatchObject({ pageToken: 'next', ascendingOrder: false });
  });
  it('stops on repeated continuation while retaining valid samples', async () => {
    mock.read.mockResolvedValueOnce({ records: [record('new', 22, 14, 74)], pageToken: 'next' })
      .mockResolvedValue({ records: [record('old', 20, 9, 75)], pageToken: 'next' });
    const health = await import('../src/services/healthConnect');
    expect(await health.readHealthConnectWeights(90, 'owner')).toHaveLength(2);
    expect(mock.read).toHaveBeenCalledTimes(2);
  });
});
