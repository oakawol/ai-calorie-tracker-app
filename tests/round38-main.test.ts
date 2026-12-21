import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reminderPlan } from '../shared/appSettingsLogic';
import { sleepMinutesForWakeDate } from '../shared/sleepIntervals';

const state = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  deletedFiles: [] as string[],
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7,
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => state.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { state.storage.set(key, value); },
    removeItem: async (key: string) => { state.storage.delete(key); },
    multiRemove: async (keys: string[]) => { keys.forEach(key => state.storage.delete(key)); },
    getAllKeys: async () => [...state.storage.keys()],
  },
}));
vi.mock('expo-file-system', () => ({
  Paths: { document: 'file:///docs' },
  Directory: class { exists = true; create() { return undefined; } },
  File: class {
    uri: string;
    exists = true;
    size = 10;
    constructor(...parts: unknown[]) { this.uri = parts.map(String).join('/'); }
    delete() { state.deletedFiles.push(this.uri); }
  },
}));
vi.mock('expo-constants', () => ({ default: {} }));

const read = (path: string) => readFileSync(path, 'utf8');
const geminiKey = 'AIza' + 'A'.repeat(35);

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  state.storage.clear();
  state.deletedFiles.length = 0;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('round38 main', () => {
  it('reminder plan rolls a night shift wake time past the untouched default', () => {
    const late = reminderPlan('10:30 PM', 3, '11:00 PM');
    expect(late).toHaveLength(3);
    expect(late[0]).toMatchObject({ hour: 23, minute: 0 });
    expect(reminderPlan('10:45 PM', 3, '11:00 PM')).toHaveLength(3);
    // A night shift evening wake spreads through the night.
    // It does not squeeze into the gap before the default.
    const night = reminderPlan('6:00 PM', 6, '11:00 PM');
    expect(night).toHaveLength(6);
    expect(night[0]).toMatchObject({ hour: 18, minute: 30 });
    expect(night[night.length - 1]!.hour).toBeLessThan(12);
    // A stored sleeping time that is not the default stays exact.
    const explicit = reminderPlan('9:00 PM', 6, '10:00 PM');
    expect(explicit).toHaveLength(6);
    expect(explicit.every(item => item.hour === 21)).toBe(true);
    // A daytime dead zone still has no fitting minute.
    expect(reminderPlan('8:00 AM', 3, '8:20 AM')).toEqual([]);
    // The normal daytime plan is unchanged.
    expect(reminderPlan('8:00 AM', 3, '11:00 PM').map(item => [item.hour, item.minute])).toEqual([
      [8, 30], [14, 45], [21, 0],
    ]);
    // No visible sleeping field came back.
    expect(read('client/screens/SettingsScreen.tsx')).not.toContain('Sleeping time');
  });

  it('sleep counts in full on the wake day for day and night shift sleep', () => {
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime();
    const dayStart = at(15, 0);
    const dayEnd = at(16, 0);
    const span = (from: [number, number, number], to: [number, number, number]) => ({
      start: at(...from),
      end: at(...to),
    });
    // Day sleep after a night shift counts whole past noon.
    expect(sleepMinutesForWakeDate([], [span([15, 9, 0], [15, 17, 0])], dayStart, dayEnd)).toBe(480);
    // Early evening sleep counts whole from before the old window.
    expect(sleepMinutesForWakeDate([], [span([14, 17, 30], [15, 1, 30])], dayStart, dayEnd)).toBe(480);
    // Staged night sleep with a short awake gap stays one session.
    expect(sleepMinutesForWakeDate(
      [span([14, 23, 0], [15, 3, 0]), span([15, 3, 30], [15, 7, 0])],
      [],
      dayStart,
      dayEnd,
    )).toBe(450);
    // A generic summary only adds the parts outside staged sleep.
    expect(sleepMinutesForWakeDate(
      [span([14, 23, 0], [15, 7, 0])],
      [span([14, 22, 45], [15, 7, 15])],
      dayStart,
      dayEnd,
    )).toBe(510);
    // An afternoon nap counts on its own day beside the main sleep.
    expect(sleepMinutesForWakeDate(
      [],
      [span([14, 23, 0], [15, 7, 0]), span([15, 14, 0], [15, 15, 0])],
      dayStart,
      dayEnd,
    )).toBe(540);
    // A nap that ended yesterday belongs to yesterday alone.
    expect(sleepMinutesForWakeDate(
      [],
      [span([14, 14, 0], [14, 15, 0]), span([14, 23, 0], [15, 7, 0])],
      dayStart,
      dayEnd,
    )).toBe(480);
    // Tonight sleep belongs to tomorrow and is not cut today.
    expect(sleepMinutesForWakeDate([], [span([15, 23, 0], [16, 7, 0])], dayStart, dayEnd)).toBeNull();
    expect(sleepMinutesForWakeDate([], [span([15, 23, 0], [16, 7, 0])], dayEnd, at(17, 0))).toBe(480);
    // Both platforms use the same shared rule with no clipping.
    for (const path of ['src/services/healthKit.ts', 'src/services/healthConnect.ts']) {
      const source = read(path);
      expect(source).toContain('sleepMinutesForWakeDate');
      expect(source).not.toContain('setHours(-6');
      expect(source).not.toContain('setHours(12');
    }
  });

  it('api timer stays armed through the response body read', async () => {
    const auth = await import('../src/lib/oracleAuth');
    vi.useFakeTimers();
    const stalledJson = vi.fn((_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: () => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    } as unknown as Response));
    vi.stubGlobal('fetch', stalledJson);
    const pending = expect(auth.requestEmailOtp('a@example.com'))
      .rejects.toThrow('Sign in is taking too long. Check your internet and try again.');
    await vi.advanceTimersByTimeAsync(30000);
    await pending;
    vi.useRealTimers();

    // Meal photo and sprite and profile downloads share the
    // same deadline through the body read.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      token: 'token-one',
      user: { id: 'user-one', email: 'a@example.com' },
    }))));
    await auth.verifyEmailOtp('a@example.com', '123456');
    vi.useFakeTimers();
    const stalledBytes = vi.fn((_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => 'image/jpeg' },
      arrayBuffer: () => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    } as unknown as Response));
    vi.stubGlobal('fetch', stalledBytes);
    for (const job of [
      () => auth.oracleDownloadPhotoBytes('photo-one'),
      () => auth.oracleDownloadFoodSpriteDataUri('a'.repeat(64)),
      () => auth.oracleDownloadProfilePhotoBytes('user-one', 1),
    ]) {
      const download = expect(job()).rejects.toThrow('Could not reach the Oakawol server.');
      await vi.advanceTimersByTimeAsync(20000);
      await download;
    }
    expect(stalledBytes).toHaveBeenCalledTimes(3);
  });

  it('scanner key test timer stays armed through the body read', async () => {
    const settings = await import('../src/lib/scannerSettings');
    vi.useFakeTimers();
    const stalledGemini = vi.fn((_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      json: () => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    } as unknown as Response));
    vi.stubGlobal('fetch', stalledGemini);
    const gemini = expect(settings.testGeminiApiKey(geminiKey))
      .rejects.toThrow('Google test timed out. Check your internet and try again.');
    await vi.advanceTimersByTimeAsync(15000);
    await gemini;

    const stalledProvider = vi.fn((_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      text: () => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    } as unknown as Response));
    vi.stubGlobal('fetch', stalledProvider);
    const provider = expect(settings.testOpenAiConnection({
      key: 'provider-key-one',
      baseUrl: 'https://provider.example.com/v1',
      model: 'vision-model',
    })).rejects.toThrow('Provider test timed out. Check the base URL and internet.');
    await vi.advanceTimersByTimeAsync(15000);
    await provider;
  });

  it('account deletion clears queued secret messages and pending unsends', async () => {
    state.storage.set('reshape.roomQueue.user-one', JSON.stringify([{
      clientId: 'queued-one',
      roomId: 'secret-room',
      kind: 'image',
      text: 'secret words',
      fileUri: 'file:///docs/room-queue/queued-one-photo.jpg',
      createdAt: 1,
      attempts: 0,
    }]));
    state.storage.set('reshape.pendingUnsends.user-one', JSON.stringify([
      { roomId: 'secret-room', messageId: 'message-one' },
    ]));
    state.storage.set('reshape.roomQueue.user-two', JSON.stringify([{
      clientId: 'queued-two',
      roomId: 'room-two',
      kind: 'text',
      text: 'keep me',
      createdAt: 2,
      attempts: 0,
    }]));
    const queue = await import('../src/lib/roomOfflineQueue');
    await queue.clearRoomQueueForAccount('user-one');
    expect(state.storage.has('reshape.roomQueue.user-one')).toBe(false);
    expect(state.storage.has('reshape.pendingUnsends.user-one')).toBe(false);
    expect(state.storage.has('reshape.roomQueue.user-two')).toBe(true);
    expect(state.deletedFiles.some(uri => uri.includes('queued-one-photo.jpg'))).toBe(true);
    // A stale save of the cleared entry cannot bring it back.
    await queue.saveRoomQueue('user-one', [{
      clientId: 'queued-one',
      roomId: 'secret-room',
      kind: 'text',
      text: 'secret words',
      createdAt: 1,
      attempts: 0,
    }]);
    expect(JSON.parse(state.storage.get('reshape.roomQueue.user-one') ?? '[]')).toEqual([]);
  });

  it('account deletion clears video uploads and corrected barcode entries', async () => {
    state.storage.set('reshape.videoUploads.user-one.v1', JSON.stringify([{
      accountId: 'user-one',
      clientMessageId: 'video-one',
      roomId: 'secret-room',
      sourceUri: 'file:///docs/room-queue/video-one.mp4',
      sourceBytes: 100,
      mimeType: 'video/mp4',
      fileName: 'video-one.mp4',
      caption: 'secret caption',
      state: 'uploading',
    }]));
    const videos = await import('../src/lib/videoUploadQueue');
    await videos.clearVideoUploadsForAccount('user-one');
    expect(state.storage.has('reshape.videoUploads.user-one.v1')).toBe(false);
    expect(await videos.loadVideoUploads('user-one')).toEqual([]);
    expect(state.deletedFiles.some(uri => uri.includes('video-one.mp4'))).toBe(true);

    const food = (barcode: string, name: string) => ({
      id: barcode,
      barcode,
      name,
      serving: '100 g',
      macros: { calories: 100, protein: 1, carbs: 2, fat: 3 },
    });
    state.storage.set('oakawol.barcodeFoods.v1', JSON.stringify({
      '111': { food: food('111', 'Public food'), savedAt: Date.now(), corrected: false },
      'corrected:user-one:222': {
        food: food('222', 'My corrected food'),
        savedAt: Date.now(),
        corrected: true,
        accountId: 'user-one',
      },
      'corrected:user-two:333': {
        food: food('333', 'Other corrected food'),
        savedAt: Date.now(),
        corrected: true,
        accountId: 'user-two',
      },
    }));
    const facts = await import('../src/services/openFoodFacts');
    await facts.clearCorrectedBarcodeFoods('user-one');
    const cache = JSON.parse(state.storage.get('oakawol.barcodeFoods.v1') ?? '{}');
    expect(Object.keys(cache).sort()).toEqual(['111', 'corrected:user-two:333']);
  });

  it('delete account wiring covers every account scoped store', () => {
    const store = read('src/store.tsx');
    for (const needle of [
      'clearRoomQueueForAccount(owner)',
      'clearVideoUploadsForAccount(owner)',
      'clearCorrectedBarcodeFoods(owner)',
      '`@reshape/health-exported/${scope}/v1`',
      '`oakawol.weeklyReport.feedback.v2.${scope}`',
      'companionSeenKey(owner)',
      '`oakawol.phase1.goalCelebrations.${owner}.`',
      '`@oakawol/step-milestones/${owner}/`',
      '`oakawol.aiChatTheme.${owner}`',
    ]) {
      expect(store).toContain(needle);
    }
  });

  it('ntfy card resets on account id change and not only the signed in flag', () => {
    const card = read('client/NtfyAlertsCard.tsx');
    expect(card).toContain('accountId }: { accountId: string | null }');
    expect(card).toContain('}, [accountId, refresh, signedIn]);');
    expect(card).toContain('setStatus(null);');
    expect(card).toContain('setDetails(null);');
    const parent = read('client/NativeIntegrationsCard.tsx');
    expect(parent).toContain("<NtfyAlertsCard key={n.user?.id ?? 'guest'} accountId={n.user?.id ?? null} />");
  });
});
