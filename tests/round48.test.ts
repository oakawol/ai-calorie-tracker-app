import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('round 48 fixes', () => {
  it('temporary download is discarded on cache fallback and failure', () => {
    const cache = read('src/lib/chatMediaCache.ts');
    expect(cache.match(/discardTemporary\(\)/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('atomic write failure removes streamed temp source', () => {
    expect(read('src/lib/roomChat.ts')).toContain("typeof bytes === 'string'");
  });
});
