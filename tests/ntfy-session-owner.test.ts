import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ owner: 'A', token: 'A-token', fetch: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('../src/lib/oracleAuth', () => ({
  CALORIE_API_URL: 'https://example.test',
  onOracleSessionExpired: () => undefined,
  oracleSessionToken: async () => mock.token,
  oracleSessionTokenForOwner: async (owner: string) => {
    if (owner !== mock.owner) throw new Error('Your account changed. Please try again.');
    return mock.token;
  },
}));
vi.mock('../src/services/chatDeliveredTask', () => ({
  ackDeliveredPayload: async () => false, clearPendingDeliveredAcks: async () => undefined,
  ensureChatDeliveredTask: async () => undefined, flushPendingDeliveredAcks: async () => undefined, CHAT_DELIVERED_TASK: 'test',
}));

const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks();
  mock.owner = 'A'; mock.token = 'A-token';
  vi.stubGlobal('fetch', mock.fetch);
});
describe('companion alert account fencing', () => {
  it('ignores a delayed connected status after switching accounts', async () => {
    const api = await import('../src/services/chatNotifications');
    api.setNtfyCompanionOwner('A');
    let resolve!: (r: ReturnType<typeof response>) => void;
    mock.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const old = api.refreshNtfyCompanionStatus('A');
    await vi.waitFor(() => expect(mock.fetch).toHaveBeenCalledTimes(1));
    mock.owner = 'B'; mock.token = 'B-token';
    api.setNtfyCompanionOwner('B');
    mock.fetch.mockResolvedValueOnce(response({ connected: false }));
    expect(await api.refreshNtfyCompanionStatus('B')).toBe(false);
    resolve(response({ connected: true }));
    expect(await old).toBe(false);
    expect(api.isNtfyCompanionConnected()).toBe(false);
  });
  it('never starts a stale account private alert setup with the new bearer', async () => {
    const api = await import('../src/services/chatNotifications');
    mock.owner = 'B'; mock.token = 'B-token';
    api.setNtfyCompanionOwner('B');
    await expect(api.setupNtfyCompanion('A')).rejects.toThrow('account changed');
    expect(mock.fetch).not.toHaveBeenCalled();
  });
  it('never returns old companion credentials after account switch', async () => {
    const api = await import('../src/services/chatNotifications');
    api.setNtfyCompanionOwner('A');
    let resolve!: (r: ReturnType<typeof response>) => void;
    mock.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const old = api.setupNtfyCompanion('A');
    const rejected = expect(old).rejects.toThrow('account changed');
    await vi.waitFor(() => expect(mock.fetch).toHaveBeenCalledTimes(1));
    mock.owner = 'B'; mock.token = 'B-token';
    api.setNtfyCompanionOwner('B');
    resolve(response({ connected: true, topic: 'A-private', username: 'A', password: 'private' }));
    await rejected;
    expect(api.isNtfyCompanionConnected()).toBe(false);
  });
});

it('rechecks the clipboard handoff after the native module import resolves', async () => {
  // Evaluate the real function with an explicitly delayed module load.
  const { readFileSync } = await import('node:fs');
  const { transpileModule, ScriptTarget } = await import('typescript');
  const source = readFileSync('src/lib/roomImageActions.ts', 'utf8');
  const code = source.slice(source.indexOf('export async function copyRoomText'))
    .replace('export async function', 'async function')
    .replace("import('expo-clipboard')", "loadClipboard()");
  const js = transpileModule(code, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  let resolve!: (module: {setStringAsync: () => Promise<void>}) => void;
  const setStringAsync = vi.fn(async () => {});
  const copy = new Function('hasNativeModule', 'loadClipboard', `${js};return copyRoomText;`)(
    () => true, () => new Promise(done => { resolve = done; }),
  ) as (text: string, current: () => boolean) => Promise<boolean>;
  let current = true;
  const pending = copy('old-account credential', () => current);
  current = false;
  resolve({setStringAsync});
  expect(await pending).toBe(false);
  expect(setStringAsync).not.toHaveBeenCalled();
});
