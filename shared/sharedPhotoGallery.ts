// The shared-media grid is already in newest-first server order. Keep
// that same order (including timestamp ties and albums) in its viewer.
export type SharedGalleryPhoto = { id: string; roomId: string; kind: string; deleted?: boolean; queued?: boolean };

export function appendSharedGalleryPhotos<T extends SharedGalleryPhoto>(
  existing: readonly T[], incoming: readonly T[], roomId: string,
  available: (item: T) => boolean,
): T[] {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const row of [...existing, ...incoming]) {
    if (row.roomId !== roomId || row.kind !== 'image' || row.deleted || row.queued || seen.has(row.id) || !available(row)) continue;
    seen.add(row.id);
    items.push(row);
  }
  return items;
}

export function sharedGalleryCount(index: number, loaded: number, hasMore: boolean, total?: number): string {
  const known = hasMore ? Math.max(loaded, total ?? 0) : loaded;
  return `${Math.max(1, index + 1)} of ${known}${hasMore && (total === undefined || total < loaded) ? '+' : ''}`;
}

// A repeated/missing cursor must not cause an infinite loop or silently
// replace the already browsed photos. Let the viewer offer retry.
export function nextSharedGalleryCursor(previous: string | null, next: string | null, hasMore: boolean): string | null {
  if (!hasMore) return null;
  if (!next || next === previous || !/^\d+:\d+$/.test(next)) throw new Error('Photo page did not advance. Tap next to retry.');
  return next;
}

// A fast scroll can supersede many full-size media requests before the first
// transfer ends. Keep at most one running and one latest pending per kind.
// Shared cache transfers already in flight may finish for reuse; never start
// superseded pending work or publish it into a different viewer.
export function createSharedGalleryWork() {
  type Role = 'thumb' | 'preview' | 'original';
  type Job = () => Promise<unknown>;
  const running = new Set<Role>();
  const pending = new Map<Role, Job>();
  let closed = false;
  const start = (role: Role, job: Job) => {
    running.add(role);
    void Promise.resolve().then(() => !closed ? job() : undefined).catch(() => undefined).finally(() => {
      running.delete(role);
      const next = pending.get(role);
      pending.delete(role);
      if (!closed && next) start(role, next);
    });
  };
  return {
    submit(role: Role, job: Job) {
      if (closed) return;
      if (running.has(role)) pending.set(role, job);
      else start(role, job);
    },
    close() { closed = true; pending.clear(); },
  };
}
