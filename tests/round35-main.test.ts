import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { foodSnapshot } from '../src/lib/accountData';
import type { Food } from '../shared/types';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('round35 main', () => {
  it('foodSnapshot keeps trans fat and added sugar', () => {
    const food: Food = {
      id: 'food',
      name: 'Packaged snack',
      serving: '1 pack',
      source: 'manual',
      macros: { calories: 200, protein: 4, carbs: 25, fat: 9 },
      fiber: 2,
      sugar: 8,
      sodiumMg: 300,
      saturatedFat: 3,
      transFat: 0.5,
      addedSugar: 6,
    };
    const snapshot = foodSnapshot(food);
    expect(snapshot.transFat).toBe(0.5);
    expect(snapshot.addedSugar).toBe(6);
    expect(snapshot.saturatedFat).toBe(3);
    const unknown = foodSnapshot({ ...food, transFat: undefined, addedSugar: undefined });
    expect(unknown.transFat).toBeUndefined();
    expect(unknown.addedSugar).toBeUndefined();
  });

  it('background steps config writes serialize and off or delete wins', () => {
    const background = source('src/services/backgroundSteps.ts');
    expect(background).toContain('let configEpoch = 0;');
    expect(background).toContain('function enqueueConfig');
    expect(background).toContain('const run = configQueue.catch(() => undefined).then(work);');
    expect(background).toContain('if (epoch !== configEpoch) return config;');
    // Disable and delete each start a new epoch before any await.
    expect(background).toMatch(/disableBackgroundSteps\(\): Promise<string> \{\n  \/\/ New epoch first[^\n]*\n  \/\/ when[^\n]*\n  const epoch = \+\+configEpoch;/);
    expect(background).toMatch(/deleteBackgroundStepsData\(accountId\?: string\): Promise<void> \{\n  \/\/ New epoch first[^\n]*\n  \/\/ or sync[^\n]*\n  const epoch = \+\+configEpoch;/);
    // Enable, check and sync carry the epoch they started with.
    expect(background).toContain('await writeConfig({ enabled: true, goal, accountId }, epoch)');
    expect(background).toContain('await writeConfig({ goal, accountId }, epoch);');
    expect(background).toContain('const current = () => configStillCurrent(epoch) && localDate() === day;');
    expect(background).toContain('if (!current()) return null;');
    // Removal rides the same queue as writes.
    expect(background).toContain('await enqueueConfig(async () => {');
    expect(background).toContain('await AsyncStorage.multiRemove(keys)');
    // The settings card shows the real result, never a stale on message.
    const card = source('client/NativeIntegrationsCard.tsx');
    expect(card).toContain('const nextMessage = await enableBackgroundSteps(');
  });

  it('android steps cap keeps newest records like ios and notes it', () => {
    const healthConnect = source('src/services/healthConnect.ts');
    expect(healthConnect).toContain('ascendingOrder: false, pageSize: 1000, pageToken,');
    expect(healthConnect).toContain('records.slice(0, cap).reverse()');
    expect(healthConnect).toContain(
      'Step records were capped for this range, so derived sessions may miss the oldest walks.',
    );
    expect(healthConnect).toContain('the oldest sessions may be missing here');
    const healthKit = source('src/services/healthKit.ts');
    expect(healthKit).toContain('limit: 10000, ascending: false');
    expect(healthKit).toContain('may miss the oldest walks');
  });
});
