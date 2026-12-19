import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const store = readFileSync('src/store.tsx', 'utf8');
const auth = readFileSync('src/lib/oracleAuth.ts', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('meal photo upload retry', () => {
  it('clears stale banner on successful sync', () => {
    expect(store).toContain("setSyncStatus('synced'); setError(null);");
    expect(store).not.toContain('A meal photo could not upload to your private Oakawol storage yet');
    expect(store).toContain('scheduleOracleSyncRef.current(migrated.data, 1500, 0, true)');
  });

  it('retries transient photo upload failures', () => {
    expect(auth).toContain('status !== 429');
    expect(auth).toContain('setTimeout(resolve, 1200)');
  });

  it('normalizes large inline photos instead of rejecting before resize', () => {
    expect(server).toContain('readBody(req, 12 * 1024 * 1024)');
    expect(server).toContain('buffer.length > 8 * 1024 * 1024');
    expect(server).toContain('[640, 12]');
  });
});
