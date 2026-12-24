import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const store = readFileSync('src/store.tsx', 'utf8');

describe('instant diary open', () => {
  it('shows cached diary before remote sync finishes', () => {
    const cachedAt = store.indexOf('if (cached) {');
    const readyAt = store.indexOf('setReady(true);', cachedAt);
    const remoteAt = store.indexOf('oracleLoadDiary', cachedAt);
    expect(cachedAt).toBeGreaterThan(-1);
    expect(readyAt).toBeGreaterThan(cachedAt);
    expect(readyAt).toBeLessThan(remoteAt);
  });
  it('boots from saved user before network session check', () => {
    const helper = readFileSync('src/lib/diaryStartup.ts', 'utf8');
    expect(helper.indexOf('await input.readSaved()')).toBeLessThan(helper.indexOf('await input.verify(token)'));
    expect(store).toContain('readSaved: () => AsyncStorage.getItem(LAST_ORACLE_USER_KEY)');
  });
});
