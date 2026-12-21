import { sha256 } from './sha256';

export interface CompanionCounts {
  logs: number;
  water: number;
  weights: number;
}

export type CompanionSyncStatus = 'local' | 'syncing' | 'synced' | 'error';
export type CompanionEventCategory = 'foodLogged' | 'water' | 'weight';

export type CompanionEventDecision =
  | { kind: 'seed' }
  | { kind: 'none' }
  | { kind: 'speak'; category: CompanionEventCategory; eventKey: string };

/** Seen lines belong to one owner. A new owner starts with a clean bag. */
export function companionSeenKey(owner: string): string {
  return `reshape.companion.seen.v2.${sha256(owner).slice(0, 24)}`;
}

/**
 * Counts are seeded for a new owner and while cloud data is landing.
 * Cloud seeded meals never earn praise. A local add moves sync from a
 * resting state to syncing in the same update, so that real add still
 * speaks. A count rise while sync was already running is treated as
 * cloud data arriving and only reseeds the counts.
 */
export function companionEventDecision(input: {
  owner: string;
  ownerChanged: boolean;
  previous: CompanionCounts | null;
  next: CompanionCounts;
  syncStatus: CompanionSyncStatus;
  previousSyncStatus: CompanionSyncStatus | null;
}): CompanionEventDecision {
  const { owner, ownerChanged, previous, next, syncStatus, previousSyncStatus } = input;
  if (ownerChanged || !previous) return { kind: 'seed' };

  const category: CompanionEventCategory | null = next.logs > previous.logs
    ? 'foodLogged'
    : next.water > previous.water
      ? 'water'
      : next.weights > previous.weights
        ? 'weight'
        : null;
  if (!category) return { kind: 'none' };
  if (syncStatus === 'syncing' && previousSyncStatus === 'syncing') {
    return { kind: 'seed' };
  }
  const count = category === 'foodLogged'
    ? next.logs
    : category === 'water'
      ? next.water
      : next.weights;
  return { kind: 'speak', category, eventKey: `${owner}:${category}:${count}` };
}
