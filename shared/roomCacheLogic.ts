import { scrubRoomReplyQuotes, type RoomReplyQuote } from './roomReplyPrivacy';
// Pure helpers for instant DM loading.
// Cached rooms and messages open first. Fresh server data merges behind.

export interface CacheRoomLike {
  id: string;
  unread: number;
  mentionUnread?: number;
  lastMessage: CacheMessageLike | null;
  wallpaper: unknown;
  icon: unknown;
  pinnedMessageIds?: string[];
  secret?: boolean;
  lastReadAt?: number;
  lastReadSeq?: number;
  firstUnreadSeq?: number | null;
}

export interface CacheMessageLike {
  id: string;
  roomId: string;
  userId: string;
  createdAt: number;
  seq?: number;
  clientMessageId?: string;
  replyTo?: RoomReplyQuote | null;
  queued?: boolean;
  queueSeq?: number;
  localUri?: string;
  deleted?: boolean;
  kind?: string;
  text?: string;
  mentions?: string[];
  editedAt?: number;
  mediaStatus?: string;
  game?: { version?: number } | null;
}

// A client message id is only unique per sender. The server
// dedupes room sends by room, sender and client id, so two
// senders can carry the same client id in one room. Every
// client side match on a client id must scope it by sender,
// or one sender message replaces, hides or inherits the
// receipts of another sender message with the same id.
export function clientMessageIdentity(message: {
  userId?: string;
  clientMessageId?: string;
}): string | null {
  return message.clientMessageId
    ? `${message.userId || 'unknown'}|${message.clientMessageId}`
    : null;
}

export const ROOM_CACHE_FIRST_PAGE = 30;
export const ROOM_CACHE_MAX_MESSAGES = 60;
export const ROOM_CACHE_PREFETCH_ROOMS = 3;

export function roomCacheKey(userId: string, part: string): string {
  return `oakawol.roomCache.v1.${userId}.${part}`;
}

// Only server messages belong in the cache.
// Queued local messages live in the offline queue with their own files.
export function cacheableMessages<T extends CacheMessageLike>(messages: T[]): T[] {
  const isCacheable = (message: T) => !message.queued && !message.id.startsWith('local-');
  const copyCacheable = (message: T): T => {
    const copy = { ...message };
    delete copy.localUri;
    delete copy.queued;
    // Session only tap order. A cached row must never resort
    // against live queued bubbles on the next open.
    delete copy.queueSeq;
    return copy;
  };
  // The list on screen is already in order almost every save.
  // Then the cache window is just the last cacheable rows and no
  // full filter and sort runs. Any disorder falls back to sorting.
  let previous: T | null = null;
  let ordered = true;
  for (const message of messages) {
    if (!isCacheable(message)) continue;
    if (previous && compareMessageOrder(previous, message) > 0) {
      ordered = false;
      break;
    }
    previous = message;
  }
  if (!ordered) {
    return messages
      .filter(isCacheable)
      .sort(compareMessageOrder)
      .slice(-ROOM_CACHE_MAX_MESSAGES)
      .map(copyCacheable);
  }
  const tail: T[] = [];
  for (let index = messages.length - 1; index >= 0 && tail.length < ROOM_CACHE_MAX_MESSAGES; index -= 1) {
    const message = messages[index]!;
    if (isCacheable(message)) tail.push(message);
  }
  tail.reverse();
  return tail.map(copyCacheable);
}

function messageOrderRank(message: CacheMessageLike): 0 | 1 | 2 {
  if (message.queued) return 2;
  return typeof message.seq === 'number' && Number.isFinite(message.seq) ? 0 : 1;
}

function finiteTimestamp(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Strict 3-tier total order: server-sequenced (0), unsequenced server (1),
// then queued (2). Compare rank, then finite seq, then finite createdAt
// without subtraction so NaN/Infinity cannot break transitivity.
export function compareMessageOrder(a: CacheMessageLike, b: CacheMessageLike): number {
  const rankA = messageOrderRank(a);
  const rankB = messageOrderRank(b);
  if (rankA !== rankB) return rankA - rankB;
  if (rankA === 0) {
    const seqA = a.seq as number;
    const seqB = b.seq as number;
    if (seqA !== seqB) return seqA < seqB ? -1 : 1;
  }
  const timeA = finiteTimestamp(a.createdAt);
  const timeB = finiteTimestamp(b.createdAt);
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  return 0;
}

export function insertMessageInOrder<T extends CacheMessageLike>(current: T[], message: T): T[] {
  for (const item of current) {
    if (item.id === message.id) return current;
  }
  let index = current.length;
  while (index > 0 && compareMessageOrder(current[index - 1]!, message) > 0) index -= 1;
  if (index === current.length) return [...current, message];
  const next = [...current];
  next.splice(index, 0, message);
  return next;
}

// A historical page, cache or socket may already hold the server row while
// the outbox still holds its optimistic twin. Remove the twin from display
// only, never the persisted send. Scope confirmations by room and sender.
function withoutConfirmedQueueEntries<T extends CacheMessageLike>(rows: T[]): T[] {
  const pending = new Map<string, T[]>();
  for (const row of rows) {
    if (!row.queued || !row.clientMessageId) continue;
    const group = pending.get(row.clientMessageId);
    if (group) group.push(row);
    else pending.set(row.clientMessageId, [row]);
  }
  if (!pending.size) return rows;
  const confirmed = new Set<T>();
  for (const row of rows) {
    if (!row.clientMessageId || row.queued || row.id.startsWith('local-')) continue;
    const group = pending.get(row.clientMessageId);
    if (!group) continue;
    for (const item of group) {
      if (item.roomId === row.roomId && item.userId === row.userId) confirmed.add(item);
    }
  }
  return confirmed.size ? rows.filter(row => !confirmed.has(row)) : rows;
}

// Load older and around windows merge through here. The
// snapshot is the list as it stood when the fetch started,
// exactly like mergeFetchedMessages: a row whose object changed
// since then took a socket reaction, link preview, edit or
// delete while the page was in flight, and that newer local
// copy wins over the stale fetched copy. Without it the page
// silently rolled the reaction or preview back. A row in the
// snapshot but gone from the current list was hidden for me
// during the fetch and must not come back either.
export function mergeMissingMessages<T extends CacheMessageLike>(
  current: T[],
  incoming: T[],
  atFetchStart: T[] = [],
): T[] {
  const snapshotById = new Map(atFetchStart.map(message => [message.id, message]));
  const indexById = new Map<string, number>();
  let hasQueued = false;
  for (let i = 0; i < current.length; i += 1) {
    const row = current[i]!;
    if (row.queued) hasQueued = true;
    if (!indexById.has(row.id)) indexById.set(row.id, i);
  }
  let merged: T[] | null = null;
  for (const message of incoming) {
    const existingIndex = indexById.get(message.id);
    if (existingIndex === undefined && snapshotById.has(message.id)) continue;
    if (existingIndex !== undefined) {
      const local = (merged ?? current)[existingIndex];
      const snapshot = snapshotById.get(message.id);
      if (local && snapshot && snapshot !== local && !local.queued && !message.deleted) continue;
      // A fetched copy of a row already on screen can be newer
      // than the cached copy, above all a deleted placeholder
      // for a photo the cache still shows alive. Keeping the
      // old copy brought deleted content back on load older.
      if (local && local !== message && fresherMessage(local, message) === message) {
        merged ??= [...current];
        merged[existingIndex] = message;
      }
      continue;
    }
    merged ??= [...current];
    indexById.set(message.id, merged.length);
    merged.push(message);
  }
  if (hasQueued) {
    const unique = withoutConfirmedQueueEntries(merged ?? current);
    if (unique !== current) merged = unique;
  }
  if (!merged) {
    for (let index = 1; index < current.length; index += 1) {
      if (compareMessageOrder(current[index - 1]!, current[index]!) > 0) {
        return [...current].sort(compareMessageOrder);
      }
    }
    return current;
  }
  return merged.sort(compareMessageOrder);
}

// A jump to an old message loads a window around it. When that
// window does not overlap the loaded list and the server says
// more rows exist past the window, merging leaves a history gap:
// rows between the window and the loaded list are missing, yet
// the list looks contiguous. The gap boundary is the newest row
// of the older segment and the oldest row of the newer segment.
// Boundary order keys ride along so deleting or hiding a
// boundary row cannot make the gap look filled.
export interface HistoryGap {
  afterId: string;
  beforeId: string;
  afterAt?: number;
  afterSeq?: number;
  beforeAt?: number;
  beforeSeq?: number;
}

function historyGapOf<T extends CacheMessageLike>(after: T, before: T): HistoryGap {
  return {
    afterId: after.id,
    beforeId: before.id,
    afterAt: after.createdAt,
    afterSeq: after.seq,
    beforeAt: before.createdAt,
    beforeSeq: before.seq,
  };
}

function gapAfterBoundary(gap: HistoryGap): CacheMessageLike {
  return {
    id: gap.afterId, roomId: '', userId: '',
    createdAt: gap.afterAt ?? 0, seq: gap.afterSeq,
  };
}

function gapBeforeBoundary(gap: HistoryGap): CacheMessageLike {
  return {
    id: gap.beforeId, roomId: '', userId: '',
    createdAt: gap.beforeAt ?? 0, seq: gap.beforeSeq,
  };
}

function serverMessages<T extends CacheMessageLike>(messages: T[]): T[] {
  return messages.filter(message => !message.queued && !message.id.startsWith('local-'));
}

function oldestMessage<T extends CacheMessageLike>(messages: T[]): T | null {
  let oldest: T | null = null;
  for (const message of messages) {
    if (!oldest || compareMessageOrder(message, oldest) < 0) oldest = message;
  }
  return oldest;
}

function newestMessage<T extends CacheMessageLike>(messages: T[]): T | null {
  let newest: T | null = null;
  for (const message of messages) {
    if (!newest || compareMessageOrder(message, newest) > 0) newest = message;
  }
  return newest;
}

export function aroundHistoryGap<T extends CacheMessageLike>(
  current: T[],
  around: T[],
  hasMoreAfter: boolean,
): HistoryGap | null {
  if (!hasMoreAfter || !current.length || !around.length) return null;
  const currentIds = new Set(current.map(message => message.id));
  // An overlapping window unions into one contiguous segment.
  if (around.some(message => currentIds.has(message.id))) return null;
  const oldestCurrent = oldestMessage(serverMessages(current));
  const newestAround = newestMessage(serverMessages(around));
  if (!oldestCurrent || !newestAround) return null;
  if (compareMessageOrder(newestAround, oldestCurrent) >= 0) return null;
  return historyGapOf(newestAround, oldestCurrent);
}

export interface HistoryGapMergeOptions {
  // The incoming page is one contiguous server segment.
  // hasMoreBefore: older visible rows exist before the page.
  // hasMoreAfter: newer visible rows exist after the page.
  // connectsAfterId: the page ends right before this loaded row
  // (a load older page fetched before that cursor), so the page
  // joins that row segment even with no overlapping id.
  // connectsBeforeId: the page starts right after this row.
  hasMoreBefore?: boolean;
  hasMoreAfter?: boolean;
  connectsAfterId?: string;
  connectsBeforeId?: string;
}

// Update recorded gaps for one incoming contiguous page and
// record new gaps where the page lands disjoint from the loaded
// list. A partial fill only moves or splits the gap: rows
// landing between the boundaries used to read as filled, so the
// cache saved a split list that looked contiguous and the
// missing middle could never load again. A gap clears only on
// proof: the page overlaps or spans both sides, or reaches the
// start or end of history across the gap.
export function updateHistoryGaps<T extends CacheMessageLike>(
  gaps: HistoryGap[],
  current: T[],
  incoming: T[],
  options: HistoryGapMergeOptions = {},
): HistoryGap[] {
  const page = serverMessages(incoming);
  if (!page.length) return gaps;
  const loaded = serverMessages(current);
  const pageOldest = oldestMessage(page)!;
  const pageNewest = newestMessage(page)!;
  const loadedIds = new Set(loaded.map(message => message.id));
  const overlapsLoaded = page.some(message => loadedIds.has(message.id));
  const spans = (boundary: CacheMessageLike) => (
    compareMessageOrder(pageOldest, boundary) <= 0
    && compareMessageOrder(pageNewest, boundary) >= 0
  );

  const next: HistoryGap[] = [];
  const pushGap = (gap: HistoryGap) => {
    if (gap.afterId === gap.beforeId) return;
    if (!next.some(item => item.afterId === gap.afterId && item.beforeId === gap.beforeId)) {
      next.push(gap);
    }
  };

  for (const gap of gaps) {
    const after = gapAfterBoundary(gap);
    const before = gapBeforeBoundary(gap);
    const lowerIds = new Set(
      loaded.filter(message => compareMessageOrder(message, after) <= 0)
        .map(message => message.id),
    );
    const upperIds = new Set(
      loaded.filter(message => compareMessageOrder(message, before) >= 0)
        .map(message => message.id),
    );
    const overlapsLower = spans(after)
      || page.some(message => lowerIds.has(message.id))
      || (options.connectsBeforeId !== undefined && lowerIds.has(options.connectsBeforeId));
    const overlapsUpper = spans(before)
      || page.some(message => upperIds.has(message.id))
      || (options.connectsAfterId !== undefined && upperIds.has(options.connectsAfterId));
    if (overlapsLower && overlapsUpper) continue;
    if (overlapsUpper && compareMessageOrder(pageOldest, before) < 0) {
      // The newer segment grew down into the gap. What is left
      // is the gap above the page, unless the page reaches the
      // start of history and nothing older can be missing.
      if (options.hasMoreBefore !== false
        && compareMessageOrder(after, pageOldest) < 0) {
        pushGap({ ...gap, ...historyGapOf(
          loaded.find(message => message.id === gap.afterId) ?? after as T,
          pageOldest,
        ) });
      }
      continue;
    }
    if (overlapsLower && compareMessageOrder(pageNewest, after) > 0) {
      if (options.hasMoreAfter !== false
        && compareMessageOrder(pageNewest, before) < 0) {
        pushGap(historyGapOf(
          pageNewest,
          loaded.find(message => message.id === gap.beforeId) ?? before as T,
        ));
      }
      continue;
    }
    const insideGap = compareMessageOrder(pageOldest, after) > 0
      && compareMessageOrder(pageNewest, before) < 0;
    if (insideGap && !overlapsLower && !overlapsUpper) {
      // A disjoint page inside the gap splits it in two. Each
      // side stays a gap while the server says more rows exist
      // on that side of the page.
      if (options.hasMoreBefore !== false) {
        pushGap(historyGapOf(
          loaded.find(message => message.id === gap.afterId) ?? after as T,
          pageOldest,
        ));
      }
      if (options.hasMoreAfter !== false) {
        pushGap(historyGapOf(
          pageNewest,
          loaded.find(message => message.id === gap.beforeId) ?? before as T,
        ));
      }
      continue;
    }
    pushGap(gap);
  }

  // A disjoint page also opens a gap against each loaded
  // neighbour segment it does not join, when the server says
  // rows exist between the page and that neighbour. Sequence
  // neighbours prove adjacency even with no overlapping id.
  if (!overlapsLoaded && loaded.length) {
    const predecessor = newestMessage(
      loaded.filter(message => compareMessageOrder(message, pageOldest) < 0),
    );
    const successor = oldestMessage(
      loaded.filter(message => compareMessageOrder(message, pageNewest) > 0),
    );
    const covers = (gap: HistoryGap, from: T, to: T) =>
      compareMessageOrder(gapAfterBoundary(gap), from) <= 0
      && compareMessageOrder(gapBeforeBoundary(gap), to) >= 0;
    const covered = (from: T, to: T) =>
      next.some(gap => covers(gap, from, to)) || gaps.some(gap => covers(gap, from, to));
    if (predecessor
      && options.hasMoreBefore !== false
      && options.connectsBeforeId !== predecessor.id
      && !(typeof predecessor.seq === 'number' && typeof pageOldest.seq === 'number'
        && pageOldest.seq === predecessor.seq + 1)
      && !covered(predecessor, pageOldest)) {
      pushGap(historyGapOf(predecessor, pageOldest));
    }
    if (successor
      && options.hasMoreAfter !== false
      && options.connectsAfterId !== successor.id
      && !(typeof successor.seq === 'number' && typeof pageNewest.seq === 'number'
        && successor.seq === pageNewest.seq + 1)
      && !covered(pageNewest, successor)) {
      pushGap(historyGapOf(pageNewest, successor));
    }
  }
  return next;
}

// The cache must only ever hold a contiguous segment. While a
// gap is recorded, the cacheable part is the tail starting at
// the newest gap newer segment. Partial fills, and deleting or
// hiding a boundary row, keep the gap active: only a merge that
// proves the fill clears the record in updateHistoryGaps.
export function contiguousTailAfterGaps<T extends CacheMessageLike>(
  messages: T[],
  gaps: HistoryGap[],
): { messages: T[]; gapActive: boolean } {
  let tailStart = 0;
  for (const gap of gaps) {
    let beforeIndex = messages.findIndex(message => message.id === gap.beforeId);
    if (beforeIndex < 0) {
      if (gap.beforeAt === undefined && gap.beforeSeq === undefined) {
        // The newer boundary is gone and carries no order key,
        // so no tail can be proven contiguous. Save nothing.
        const afterIndex = messages.findIndex(message => message.id === gap.afterId);
        if (afterIndex >= 0 && afterIndex < messages.length - 1) {
          return { messages: [], gapActive: true };
        }
        continue;
      }
      const before = gapBeforeBoundary(gap);
      beforeIndex = messages.findIndex(
        message => compareMessageOrder(message, before) > 0,
      );
      if (beforeIndex < 0) continue;
    }
    if (beforeIndex > 0) tailStart = Math.max(tailStart, beforeIndex);
  }
  if (!tailStart) return { messages, gapActive: false };
  return { messages: messages.slice(tailStart), gapActive: true };
}

// A fresh first page holds the newest visible rows.
// Any older cached row at or after its oldest row is inside the
// window. A row inside the window but missing from the page was
// hidden or deleted for me. It must not return from cache.
// Rows older than the window stay because the page never reached them.
function oldestFreshMessage(fresh: CacheMessageLike[]): CacheMessageLike | null {
  let oldest: CacheMessageLike | null = null;
  for (const item of fresh) {
    if (!oldest || compareMessageOrder(item, oldest) < 0) oldest = item;
  }
  return oldest;
}

function insideFreshWindowFrom(message: CacheMessageLike, oldest: CacheMessageLike | null, freshComplete = false): boolean {
  if (freshComplete || !oldest) return true;
  return compareMessageOrder(message, oldest) >= 0;
}

export function insideFreshWindow(message: CacheMessageLike, fresh: CacheMessageLike[], freshComplete = false): boolean {
  return insideFreshWindowFrom(message, oldestFreshMessage(fresh), freshComplete);
}

export interface MergeResult<T> {
  messages: T[];
  freshIds: string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function plainValuesEqualAt(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) return true;
  if (depth > 12) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (!plainValuesEqualAt(a[index], b[index], depth + 1)) return false;
    }
    return true;
  }
  if (!isPlainRecord(a) || !isPlainRecord(b)) return false;
  let defined = 0;
  for (const key of Object.keys(a)) {
    const value = a[key];
    if (value === undefined) continue;
    defined += 1;
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!plainValuesEqualAt(value, b[key], depth + 1)) return false;
  }
  for (const key of Object.keys(b)) {
    if (b[key] !== undefined) defined -= 1;
  }
  return defined === 0;
}

export function plainValuesEqual(a: unknown, b: unknown): boolean {
  return plainValuesEqualAt(a, b, 0);
}

// Which copy of one message is newer. A fetch snapshot can predate a
// socket edit, delete, game move or media finish that already landed
// locally, so the fetched copy must not blindly win. Deletes are
// final, a later edit wins, a finished media state beats processing,
// and a higher game version wins. Ties keep the fetched copy, which
// is the server truth for fields with no freshness stamp.
export function fresherMessage<T extends CacheMessageLike>(local: T, fetched: T): T {
  if (local.deleted && !fetched.deleted) return local;
  if (fetched.deleted && !local.deleted) return fetched;
  const localEdited = local.editedAt ?? 0;
  const fetchedEdited = fetched.editedAt ?? 0;
  if (localEdited !== fetchedEdited) return localEdited > fetchedEdited ? local : fetched;
  const localGame = local.game?.version ?? 0;
  const fetchedGame = fetched.game?.version ?? 0;
  if (localGame !== fetchedGame) return localGame > fetchedGame ? local : fetched;
  if (local.mediaStatus && fetched.mediaStatus === 'processing' && local.mediaStatus !== 'processing') return local;
  return plainValuesEqual(local, fetched) ? local : fetched;
}

// Unlike a creation event, a socket mutation may update mutable fields.
// But a newer history/HTTP snapshot can already be on screen when an
// older frame arrives. Only reject proven older snapshots; an equal
// version may carry fresh reactions or link metadata, a delete always
// wins, and failed media can legitimately restart processing.
export function isStaleRoomMessageUpdate(
  local: CacheMessageLike | null | undefined,
  incoming: CacheMessageLike,
): boolean {
  if (!local || local.id !== incoming.id || local.roomId !== incoming.roomId || incoming.deleted) return false;
  if (local.deleted) return true;
  const localEdited = local.editedAt ?? 0;
  const incomingEdited = incoming.editedAt ?? 0;
  if (localEdited !== incomingEdited) return localEdited > incomingEdited;
  const localGame = local.game?.version ?? 0;
  const incomingGame = incoming.game?.version ?? 0;
  if (localGame !== incomingGame) return localGame > incomingGame;
  return local.mediaStatus === 'ready' && incoming.mediaStatus === 'processing';
}

// A historical page may contain messages not loaded when a socket
// edit/hide arrived. Only reconcile IDs actually returned by the
// page: never append an unrelated edit from the opening fence.
// A successful HTTP status alone is not proof a delete landed.
// Keep pending unsends until the server acknowledges this exact id.
export function requireDeletedRoomMessage(value: unknown, messageId: string): void {
  const message = value as { id?: unknown; deleted?: unknown } | null | undefined;
  if (message?.id !== messageId || message.deleted !== true) {
    throw new Error('Invalid delete response; will retry automatically.');
  }
}

export function reconcileRoomHistoryRows<T extends CacheMessageLike>(
  incoming: readonly T[],
  roomId: string,
  removedIds?: ReadonlySet<string>,
  edits?: ReadonlyMap<string, T>,
): T[] {
  const rows: T[] = [];
  const indexById = new Map<string, number>();
  for (const message of incoming) {
    if (message.roomId !== roomId || removedIds?.has(message.id)) continue;
    const edited = edits?.get(message.id);
    const row = edited?.roomId === roomId ? fresherMessage(edited, message) : message;
    const index = indexById.get(row.id);
    if (index === undefined) {
      indexById.set(row.id, rows.length);
      rows.push(row);
    } else {
      // A repeated page row must not create duplicate list keys or
      // optimistic twins. Keep its first slot, with the freshest copy.
      rows[index] = fresherMessage(rows[index]!, row);
    }
  }
  return scrubRoomReplyQuotes(rows, removedIds);
}

// Merge a fetched page into the list currently on screen. The
// snapshot is the list as it stood when the fetch started: a message
// whose object changed since then was updated locally (socket edit,
// reaction, delete) while the fetch was in flight, and that newer
// local copy wins over the stale fetched copy. A message present in
// the snapshot but gone from the current list was hidden or deleted
// for me during the fetch and must not come back. Messages only in
// the current list (socket arrivals, queued sends) stay.
export function mergeFetchedMessages<T extends CacheMessageLike>(
  current: T[],
  fetched: T[],
  atFetchStart: T[] = [],
  options?: { freshComplete?: boolean },
): T[] {
  // The two indexes share a traversal and do not allocate temporary
  // entry tuples or one flatMap array per history row.
  const indexMessages = (messages: T[]) => {
    const byId = new Map<string, T>();
    const byClientId = new Map<string, T>();
    for (const message of messages) {
      byId.set(message.id, message);
      const identity = clientMessageIdentity(message);
      if (identity) byClientId.set(identity, message);
    }
    return { byId, byClientId };
  };
  const { byId: snapshotById, byClientId: snapshotByClientId } = indexMessages(atFetchStart);
  const oldestFresh = oldestFreshMessage(fetched);
  const { byId: currentById, byClientId: currentByClientId } = current === atFetchStart
    ? { byId: snapshotById, byClientId: snapshotByClientId }
    : indexMessages(current);
  const merged: T[] = [];
  const usedCurrentIds = new Set<string>();
  for (const message of fetched) {
    const identity = clientMessageIdentity(message);
    const local = currentById.get(message.id)
      ?? (identity ? currentByClientId.get(identity) : undefined);
    if (!local) {
      // Hidden or deleted for me while the fetch was in flight.
      if (snapshotById.has(message.id)) continue;
      merged.push(message);
      continue;
    }
    usedCurrentIds.add(local.id);
    const localIdentity = clientMessageIdentity(local);
    const snapshot = snapshotById.get(local.id)
      ?? (localIdentity ? snapshotByClientId.get(localIdentity) : undefined);
    // Changed locally during the fetch: the local copy is newer.
    // A queued local copy the server just confirmed is the exception:
    // the fetched server copy replaces it.
    // A final server tombstone also wins over a concurrent local reaction,
    // receipt, or preview update. A hide-for-me is handled separately above.
    if (snapshot && snapshot !== local && !local.queued && !message.deleted) merged.push(local);
    else merged.push(fresherMessage(local, message));
  }
  let hasUnmatchedQueue = false;
  for (const message of current) {
    if (usedCurrentIds.has(message.id)) continue;
    // A snapshot row inside the fresh window but missing from the
    // page is gone for me. Socket arrivals were not in the snapshot
    // and queued rows are local. Both stay.
    if (!message.queued && snapshotById.has(message.id) && insideFreshWindowFrom(message, oldestFresh, options?.freshComplete)) continue;
    if (message.queued) hasUnmatchedQueue = true;
    merged.push(message);
  }
  const ordered = (hasUnmatchedQueue ? withoutConfirmedQueueEntries(merged) : merged).sort(compareMessageOrder);
  return ordered.length === current.length && ordered.every((message, index) => message === current[index])
    ? current
    : ordered;
}

// Fresh page wins for matching ids, unless the cached copy is
// provably newer (see fresherMessage). Cached older messages stay
// above. Queued local messages stay at the end until the server
// confirms them.
export function mergeCachedWithFresh<T extends CacheMessageLike>(
  cached: T[],
  fresh: T[],
  queued: T[] = [],
  options?: { freshComplete?: boolean },
): MergeResult<T> {
  const cachedIds = new Set(cached.map(message => message.id));
  const freshIds = fresh.filter(message => !cachedIds.has(message.id)).map(message => message.id);
  const cachedById = new Map(cached.map(message => [message.id, message]));
  const freshById = new Map(fresh.map(message => [message.id, message]));
  const oldestFresh = oldestFreshMessage(fresh);
  const keptCached = cached.filter(message => !freshById.has(message.id) && !insideFreshWindowFrom(message, oldestFresh, options?.freshComplete));
  const mergedFresh = fresh.map(message => {
    const local = cachedById.get(message.id);
    return local ? fresherMessage(local, message) : message;
  });
  const all = [...keptCached, ...mergedFresh, ...queued];
  const messages = (queued.length ? withoutConfirmedQueueEntries(all) : all).sort(compareMessageOrder);
  if (messages.length === cached.length && messages.every((message, index) => message === cached[index])) {
    return { messages: cached, freshIds };
  }
  return { messages, freshIds };
}

// Merge a slow prefetch page into a cache that was saved after
// the prefetch started. The page is an older snapshot: replacing
// the cache with it dropped messages, edits and reactions that
// landed while it was in flight. Union by id instead, the
// provably fresher copy wins per row, and ties keep the cached
// copy because it was saved after the fetch began.
export function mergePrefetchedRoomCache<T extends CacheMessageLike>(
  cached: T[],
  prefetched: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const message of prefetched) byId.set(message.id, message);
  for (const message of cached) {
    const incoming = byId.get(message.id);
    if (!incoming) {
      byId.set(message.id, message);
      continue;
    }
    const fresher = fresherMessage(message, incoming);
    byId.set(message.id, fresher === incoming && !plainValuesEqual(message, incoming)
      && (message.deleted || incoming.deleted
        || (message.editedAt ?? 0) !== (incoming.editedAt ?? 0)
        || (message.game?.version ?? 0) !== (incoming.game?.version ?? 0)
        || (incoming.mediaStatus !== undefined && message.mediaStatus === 'processing'))
      ? incoming
      : message);
  }
  return [...byId.values()].sort(compareMessageOrder);
}

// Compare creation frames with the current preview, not the history list's
// display tiers. If either side is a legacy row without a sequence, compare
// timestamps; do not drop distinct legacy rows tied within one millisecond.
export function staleRoomCreation(
  last: Pick<CacheMessageLike, 'id' | 'seq' | 'createdAt'> | null | undefined,
  incoming: Pick<CacheMessageLike, 'id' | 'seq' | 'createdAt'>,
): boolean {
  if (!last || last.id === incoming.id) return false;
  return typeof last.seq === 'number' && typeof incoming.seq === 'number'
    ? incoming.seq <= last.seq
    : incoming.createdAt < last.createdAt;
}

// A socket message updates the room list locally.
// No full room list fetch is needed for one new message.
// A duplicate or out of order message at or below the newest known
// sequence changes nothing. It must not raise unread or move the
// room down the list with an older preview.
export function applyMessageToRooms<R extends CacheRoomLike, M extends CacheMessageLike>(
  rooms: R[],
  message: M,
  me: string,
  activeRoomId: string | null,
): R[] {
  const room = rooms.find(item => item.id === message.roomId);
  if (!room) return rooms;
  const last = room.lastMessage;
  if (last?.id === message.id || staleRoomCreation(last, message)) return rooms;
  const next = rooms.map(item => {
    if (item.id !== message.roomId) return item;
    const isActive = activeRoomId === item.id;
    const fromOther = message.userId !== me;
    const mentionsMe = fromOther && !message.deleted && (message.mentions?.includes(me) ?? false);
    const counted = fromOther && !isActive;
    // Only a seen message from someone else clears the badge.
    // An own message, like starting a game, must never wipe
    // unread messages that are still unseen above it.
    const seenClear = isActive && fromOther;
    return {
      ...item,
      lastMessage: message as unknown as R['lastMessage'],
      unread: seenClear ? 0 : item.unread + (counted ? 1 : 0),
      mentionUnread: seenClear ? 0 : (item.mentionUnread ?? 0) + (counted && mentionsMe ? 1 : 0),
    };
  });
  return next.sort((a, b) => {
    if (!a.lastMessage && !b.lastMessage) return 0;
    if (!a.lastMessage) return 1;
    if (!b.lastMessage) return -1;
    return compareMessageOrder(b.lastMessage, a.lastMessage);
  });
}

// A hide-for-me arrives on both HTTP and the socket. Keep an idempotent
// unread contribution while hidden, but allow a real Undo to restore it.
// A permanent delete/retention tombstone must never be undone by a late
// hide-for-me response. Pending visibility tickets remember any opposite
// socket transition while their HTTP request is in flight.
export function createRoomRemovalTracker() {
  type Visibility = 'hidden' | 'visible' | 'deleted';
  type Ticket = { last?: Visibility; generation: number };
  const keyOf = (roomId: string, id: string) => JSON.stringify([roomId, id]);
  const deleted = new Set<string>(); // Same account-session lifetime as the original deletion registry.
  const hidden = new Map<string, number>();
  const pending = new Map<string, Set<Ticket>>();
  let revision = 0;
  let generation = 0;
  const observe = (key: string, visibility: Visibility) => {
    for (const ticket of pending.get(key) ?? []) ticket.last = visibility;
  };
  const trimHidden = (protect?: string) => {
    if (hidden.size <= 1000) return;
    // Keep pending HTTP identities pinned even in an unusual large burst.
    for (const key of hidden.keys()) {
      if (key === protect || pending.has(key)) continue;
      hidden.delete(key);
      if (hidden.size <= 1000) break;
    }
  };
  return {
    hasDeleted(roomId: string, id: string) { return deleted.has(keyOf(roomId, id)); },
    revision() { return revision; },
    hasHidden() { return hidden.size > 0; },
    // Retention cleanup already fences the cache and search. It only needs
    // an additional final stamp when a reversible hide/Undo could race it;
    // don't retain every automatically expired message ID for the session.
    needsRetentionStamp(roomId: string, id: string) {
      const key = keyOf(roomId, id);
      return hidden.has(key) || pending.has(key);
    },
    remove(roomId: string, id: string, kind: 'hidden' | 'deleted'): boolean {
      const key = keyOf(roomId, id);
      if (deleted.has(key)) return false;
      const alreadyHidden = hidden.has(key);
      if (kind === 'deleted') {
        deleted.add(key);
        hidden.delete(key);
      } else if (!alreadyHidden) {
        hidden.set(key, ++revision);
      }
      observe(key, kind);
      trimHidden();
      return !alreadyHidden;
    },
    restore(roomId: string, id: string): boolean {
      const key = keyOf(roomId, id);
      if (deleted.has(key)) return false;
      hidden.delete(key);
      observe(key, 'visible');
      return true;
    },
    // An authoritative server read begun after this hide can show the row
    // restored even if this phone missed the Undo while disconnected.
    // Older in-flight snapshots must not clear the duplicate guard.
    confirmVisible(roomId: string, id: string, readRevision: number): void {
      if (!hidden.size) return;
      const key = keyOf(roomId, id);
      const stamp = hidden.get(key);
      if (stamp !== undefined && stamp <= readRevision && !pending.has(key)) hidden.delete(key);
    },
    beginVisibility(roomId: string, id: string, desired: 'hidden' | 'visible') {
      const key = keyOf(roomId, id);
      const ticket: Ticket = { generation };
      let tickets = pending.get(key);
      if (!tickets) { tickets = new Set(); pending.set(key, tickets); }
      tickets.add(ticket);
      let settled = false;
      const finish = () => {
        if (settled) return false;
        settled = true;
        tickets.delete(ticket);
        if (!tickets.size && pending.get(key) === tickets) pending.delete(key);
        trimHidden(key);
        return ticket.generation === generation && !deleted.has(key)
          && (!ticket.last || ticket.last === desired);
      };
      return { finish };
    },
    clear() {
      generation += 1;
      deleted.clear(); hidden.clear(); pending.clear(); revision = 0;
    },
  };
}

export interface RemovedUnreadInfo {
  me?: string;
  message?: CacheMessageLike | null;
  wasUnread?: boolean;
  mentioned?: boolean;
}

function removedCounts(room: CacheRoomLike, messageId: string, info?: RemovedUnreadInfo): { unread: number; mentionUnread: number } {
  const candidate = info?.message
    ?? (room.lastMessage?.id === messageId ? room.lastMessage : null);
  let wasUnread = info?.wasUnread;
  if (wasUnread === undefined && candidate && info?.me) {
    const afterRead = typeof candidate.seq === 'number' && typeof room.lastReadSeq === 'number'
      ? candidate.seq > room.lastReadSeq
      : typeof room.lastReadAt === 'number'
        ? candidate.createdAt > room.lastReadAt
        : room.unread > 0;
    wasUnread = candidate.userId !== info.me && !candidate.deleted && afterRead;
  }
  const mentioned = info?.mentioned
    ?? Boolean(wasUnread && candidate && info?.me && candidate.mentions?.includes(info.me));
  return {
    unread: Math.max(0, room.unread - (wasUnread ? 1 : 0)),
    mentionUnread: Math.max(0, (room.mentionUnread ?? 0) - (mentioned ? 1 : 0)),
  };
}

export function applyHiddenToRooms<R extends CacheRoomLike>(
  rooms: R[],
  roomId: string,
  messageId: string,
  info?: RemovedUnreadInfo,
): R[] {
  let changed = false;
  const next = rooms.map(room => {
    if (room.id !== roomId) return room;
    const counts = removedCounts(room, messageId, info);
    const pinnedMessageIds = (room.pinnedMessageIds ?? []).filter(id => id !== messageId);
    if (counts.unread === room.unread
      && counts.mentionUnread === (room.mentionUnread ?? 0)
      && room.lastMessage?.id !== messageId
      && pinnedMessageIds.length === (room.pinnedMessageIds ?? []).length) return room;
    changed = true;
    return {
      ...room,
      ...counts,
      lastMessage: room.lastMessage?.id === messageId ? null : room.lastMessage,
      pinnedMessageIds,
    };
  });
  return changed ? next : rooms;
}

export function applyRoomFieldToRooms<R extends CacheRoomLike>(
  rooms: R[],
  roomId: string,
  field: 'wallpaper' | 'icon' | 'secret',
  value: unknown,
): R[] {
  let changed = false;
  const next = rooms.map(room => {
    if (room.id !== roomId || room[field] === value) return room;
    changed = true;
    return { ...room, [field]: value };
  });
  return changed ? next : rooms;
}

export function clearUnreadInRooms<R extends CacheRoomLike>(rooms: R[], roomId: string): R[] {
  let changed = false;
  const next = rooms.map(room => {
    if (room.id !== roomId || (room.unread === 0 && (room.mentionUnread ?? 0) === 0)) return room;
    changed = true;
    return { ...room, unread: 0, mentionUnread: 0 };
  });
  return changed ? next : rooms;
}

// A message update refreshes the room list preview when it is the
// last message. A delete of an unread message also drops the unread
// and mention counts at once. An edit of an unread message moves
// the mention badge with it: adding my mention raises it, removing
// my mention drops it, and the unread count itself never moves
// because the message was already counted. The caller refreshes
// the room list when the preview row was removed so the older
// preview returns, and when an edit lands for a message this
// phone never loaded so the exact badge comes from the server.
export function applyMessageUpdateToRooms<R extends CacheRoomLike, M extends CacheMessageLike>(
  rooms: R[],
  message: M,
  info?: RemovedUnreadInfo,
): R[] {
  let changed = false;
  const next = rooms.map(room => {
    if (room.id !== message.roomId) return room;
    const isLast = room.lastMessage?.id === message.id;
    const previous = info?.message ?? (isLast ? room.lastMessage : null);
    if (isStaleRoomMessageUpdate(previous, message)
      || (isLast && isStaleRoomMessageUpdate(room.lastMessage, message))) return room;
    let counts: { unread: number; mentionUnread: number };
    if (message.deleted) {
      counts = removedCounts(room, message.id, { ...info, message: previous ?? message });
    } else {
      counts = { unread: room.unread, mentionUnread: room.mentionUnread ?? 0 };
      const me = info?.me;
      if (me && previous && message.userId !== me && info?.wasUnread) {
        const wasMentioned = info.mentioned
          ?? Boolean(previous.mentions?.includes(me));
        const isMentioned = Boolean(message.mentions?.includes(me));
        if (wasMentioned !== isMentioned) {
          counts = {
            unread: room.unread,
            mentionUnread: Math.min(
              room.unread,
              Math.max(0, (room.mentionUnread ?? 0) + (isMentioned ? 1 : -1)),
            ),
          };
        }
      }
    }
    if (!isLast && counts.unread === room.unread
      && counts.mentionUnread === (room.mentionUnread ?? 0)) return room;
    if ((!isLast || plainValuesEqual(room.lastMessage, message))
      && counts.unread === room.unread
      && counts.mentionUnread === (room.mentionUnread ?? 0)) return room;
    changed = true;
    return {
      ...room,
      ...counts,
      lastMessage: isLast ? message as unknown as R['lastMessage'] : room.lastMessage,
    };
  });
  return changed ? next : rooms;
}

// Tombstones for messages hidden, deleted or cleaned up while
// this phone knew about it. The room cache opens instantly,
// before any fresh page can validate it, and a stale prefetch
// or debounced save can write an old list back over a hide.
// A persisted tombstone per account and room filters the gone
// id out of every cache read and write, so it cannot return
// from cache. Fresh server rows are never filtered: a deleted
// placeholder or an undo restore from the server wins, and
// the caller clears the tombstone for a restored row.
export const ROOM_TOMBSTONE_MAX = 500;

export function parseRoomTombstones(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    ids.push(item);
  }
  return ids.slice(-ROOM_TOMBSTONE_MAX);
}

export function mergeRoomTombstones(
  current: readonly string[],
  add: readonly string[],
  remove: readonly string[] = [],
): string[] {
  const removed = new Set(remove);
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const id of [...current, ...add]) {
    if (!id || removed.has(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids.slice(-ROOM_TOMBSTONE_MAX);
}

export function filterTombstonedMessages<T extends CacheMessageLike>(
  messages: readonly T[],
  tombstones: readonly string[],
): T[] {
  if (!tombstones.length) return [...messages];
  const gone = new Set(tombstones);
  return scrubRoomReplyQuotes(messages.filter(message => !gone.has(message.id)), gone);
}
