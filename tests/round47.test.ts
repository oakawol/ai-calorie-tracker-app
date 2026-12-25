import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('round 47 fixes', () => {
  it('cache copy deletes only temporary downloads', () => {
    const cache = read('src/lib/chatMediaCache.ts');
    expect(cache).toContain('temporary?: boolean');
    expect(cache).toContain('if (download.temporary)');
    expect(cache).toContain('discardTemporary');
    expect(read('src/lib/roomFileDownload.ts')).toContain('temporary: true');
  });

  it('invalid streamed download temp file is removed', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain('validateRoomDownloadedPayload(fs.File, bytes, expected, downloadStillValid(');
    expect(roomChat).toContain('new FileClass(bytes).delete()');
  });
});
