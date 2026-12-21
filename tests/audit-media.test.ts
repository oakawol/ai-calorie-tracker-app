import { describe, expect, it } from 'vitest';
import { selectChatMediaCacheWindow } from '../shared/chatMediaCacheLogic';

describe('chat media cache priming across overlapping pages and socket updates', () => {
  const photo = { id: 'photo', kind: 'image', createdAt: 20 };
  const video = { id: 'video', kind: 'video', createdAt: 30, mediaStatus: 'ready' };

  it('respects a deletion in either order and fills the slot with the next photo', () => {
    const deleted = { ...photo, kind: 'text', deleted: true };
    const older = { ...photo, id: 'older', createdAt: 10 };
    for (const copies of [[photo, deleted], [deleted, photo]]) {
      expect(selectChatMediaCacheWindow([...copies, older], 1)).toEqual([older]);
    }
  });

  it('selects downloadable copies once regardless of arrival order', () => {
    const pending = [
      { ...photo, queued: true },
      { ...video, mediaStatus: 'processing' },
    ];
    const ready = [photo, video, photo];
    expect(selectChatMediaCacheWindow([...pending, ...ready])).toEqual([video, photo]);
    expect(selectChatMediaCacheWindow([...ready, ...pending])).toEqual([video, photo]);
    expect(selectChatMediaCacheWindow(pending)).toEqual([]);
  });
});
