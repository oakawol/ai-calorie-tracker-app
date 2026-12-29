// Metadata-only shared-room library pages, in the server's descending order.
// A repeated or advancing cursor cannot be trusted when it points backwards
// into a page we have already loaded (the API seeks strictly older rows).
export function advanceRoomLibraryCursor(previous: string | null, next: string | null, hasMore: boolean): string | null {
  if (!hasMore) return null;
  const parse = (value: string | null) => {
    const match = /^(\d+):(\d+)$/.exec(value || '');
    if (!match) return null;
    const at = Number(match[1]);
    const seq = Number(match[2]);
    return Number.isSafeInteger(at) && Number.isSafeInteger(seq) ? [at, seq] as const : null;
  };
  const cursor = parse(next);
  const old = parse(previous);
  if (!cursor || (old && (cursor[0] > old[0] || (cursor[0] === old[0] && cursor[1] >= old[1])))) {
    throw new Error('This section could not load the next page. Please try again.');
  }
  return next;
}

export function mergeRoomLibraryPage<T extends { id: string; roomId: string; deleted?: boolean; queued?: boolean }>(
  previous: readonly T[], incoming: readonly T[], roomId: string, available: (id: string) => boolean,
): T[] {
  const items: T[] = [];
  const known = new Set<string>();
  // Do not let overlapping pages or a duplicate response row create two
  // FlatList keys, duplicate gallery entries or duplicate availability scans.
  for (const rows of [previous, incoming]) {
    for (const item of rows) {
      if (!item || item.roomId !== roomId || item.deleted || item.queued || known.has(item.id) || !available(item.id)) continue;
      known.add(item.id);
      items.push(item);
    }
  }
  return items;
}

// Availability can change without the page identity changing. Still check
// every row, but keep the exact original data array when all are visible so
// FlatList and the memoized Links derivation do not rebuild the same rows.
export function visibleRoomLibraryRows<T>(items: T[], available: (item: T) => boolean): T[] {
  let filtered: T[] | null = null;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (!available(item)) filtered ??= items.slice(0, index);
    else if (filtered) filtered.push(item);
  }
  return filtered ?? items;
}
