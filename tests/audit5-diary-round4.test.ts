import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ records: vi.fn(), groups: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(async () => 'true'), setItem: vi.fn(async () => undefined) } }));
vi.mock('react-native-health-connect', () => ({ getSdkStatus: async () => 3, SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, initialize: async () => true, getGrantedPermissions: async () => [{ accessType: 'read', recordType: 'Steps' }], aggregateGroupByDuration: mock.groups, aggregateGroupByPeriod: mock.groups, readRecords: mock.records, ExerciseType: { WALKING: 1, RUNNING: 2, RUNNING_TREADMILL: 3, HIKING: 4 } }));
import { readHealthConnectStepsDetail } from '../src/services/healthConnect';
const group = (value: number, origins: string[] = []) => { const start = new Date(); start.setHours(0,0,0,0); return [{startTime: start.toISOString(), endTime: new Date(start.getTime()+3600000).toISOString(), result:{COUNT_TOTAL:value,dataOrigins:origins}}]; };
beforeEach(() => { mock.records.mockReset().mockResolvedValue({records:[]}); mock.groups.mockReset().mockResolvedValue(group(42)); });
describe('audit round 4: Android native steps aggregate/record boundaries', () => {
 it('preserves positive authoritative aggregate when raw records are absent', async () => { const d = await readHealthConnectStepsDetail('day','owner'); expect(d?.totalSteps).toBe(42); expect(d?.sessions).toEqual([]); });
 it('keeps known zero but treats originless zero as unknown', async () => { mock.groups.mockResolvedValue(group(0,['com.google.android.apps.fitness'])); expect((await readHealthConnectStepsDetail('day','owner'))?.totalSteps).toBe(0); mock.groups.mockResolvedValue(group(0)); expect((await readHealthConnectStepsDetail('day','owner'))?.totalSteps).toBe(null); });
 it('stops a repeated native continuation token, reports truncation, preserves aggregate', async () => { mock.records.mockImplementation(async () => { if (mock.records.mock.calls.length > 3) throw Error('page loop'); return {records:[],pageToken:'stuck'}; }); const d=await readHealthConnectStepsDetail('day','owner'); expect(mock.records).toHaveBeenCalledTimes(2); expect(d?.totalSteps).toBe(42); expect(d?.notes.some(n=>n.includes('records were capped'))).toBe(true); });
});
