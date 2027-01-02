import type { FoodLog, IndianFood } from '../../shared/types';
import { microSummary } from '../../shared/microSummary';
import {
  ENRICHMENT_KEYS, enrichmentIsFresh, enrichmentRequest, materializeEnrichment,
  type EnrichmentProfile, type FoodCompositionIdentity, type FoodMicronutrientEnrichment,
} from '../../shared/micronutrientEnrichment';

export type EnrichmentCommit = { snapshot: FoodLog; enrichment: FoodMicronutrientEnrichment };
interface Options {
  current: () => boolean;
  /** Must return only persisted food logs, never optimistic unsaved ones. */
  savedLogs: () => Promise<readonly FoodLog[]>;
  catalogue: () => Promise<readonly IndianFood[]>;
  fetchProfile: (identity: FoodCompositionIdentity, signal: AbortSignal) => Promise<EnrichmentProfile>;
  commit: (entries: readonly EnrichmentCommit[]) => Promise<void>;
  delayMs?: number;
  retryDelayMs?: number;
  maxRequests?: number;
  maxCandidates?: number;
  now?: () => number;
}
const identityKey = (identity: FoodCompositionIdentity) => JSON.stringify(identity);
const needsMissingNutrients = (log: FoodLog, catalogue: readonly IndianFood[]) =>
  microSummary([log], catalogue).rows.some(row => ENRICHMENT_KEYS.includes(row.key as typeof ENRICHMENT_KEYS[number]) && !row.known);

/** Once per account/foreground activation, one request at a time, delayed
 * past the immediate food save. Repeated identities share one profile per
 * 100g/ml; the existing local catalogue wins before any API request.
 * Attempts and RAM cache are bounded. No timer survives disposal. */
export function createMicronutrientBackfill(options: Options) {
  const now = options.now ?? Date.now;
  const maxRequests = options.maxRequests ?? 12;
  const maxCandidates = options.maxCandidates ?? 160;
  const cache = new Map<string, EnrichmentProfile>();
  const exhausted = new Map<string, number>();
  const catalogueSatisfied = new WeakSet<FoodLog>();
  const requestCache = new WeakMap<FoodLog, { identity: FoodCompositionIdentity; key: string } | null>();
  let requested = 0;
  let disposed = false;
  let working = false;
  let wakeAgain = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  const canRun = () => !disposed && options.current();
  function schedule(delay = options.delayMs ?? 1800) {
    if (!canRun() || timer !== undefined) return;
    if (working) { wakeAgain = true; return; }
    timer = setTimeout(() => { timer = undefined; void run(); }, delay);
  }
  async function run() {
    if (!canRun() || working) return;
    working = true;
    let nextDelay: number | undefined;
    try {
      const saved = await options.savedLogs();
      if (!canRun() || !saved.length) return;
      // The log list is append/chronological in the normal path. Scan only a
      // bounded recent tail per activation; do not walk unlimited history.
      // Sort this bounded slice by real timestamps so a delayed sync entry
      // cannot steal priority from most recent food saves.
      const snapshots = saved.slice(-maxCandidates).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const catalogue = await options.catalogue();
      if (!canRun()) return;
      const candidates: { log: FoodLog; identity: FoodCompositionIdentity; key: string }[] = [];
      for (const log of snapshots) {
        if (!canRun() || enrichmentIsFresh(log, now()) || catalogueSatisfied.has(log)) continue;
        let candidate = requestCache.get(log);
        if (candidate === undefined) {
          const request = enrichmentRequest(log);
          candidate = request && needsMissingNutrients(log, catalogue)
            ? { identity: request.identity, key: identityKey(request.identity) } : null;
          requestCache.set(log, candidate);
        }
        if (candidate) candidates.push({ log, ...candidate });
      }
      const selected = candidates.find(candidate => cache.has(candidate.key) ||
        (requested < maxRequests && (exhausted.get(candidate.key) ?? 0) < 2));
      if (!selected) return;
      let profile = cache.get(selected.key);
      if (!profile) {
        requested++;
        controller = new AbortController();
        try {
          profile = await options.fetchProfile(selected.identity, controller.signal);
          if (!canRun()) return;
          cache.set(selected.key, profile);
          if (cache.size > 64) cache.delete(cache.keys().next().value!);
        } catch (error) {
          if (!canRun()) return;
          const status = (error as { status?: number })?.status;
          const attempts = (exhausted.get(selected.key) ?? 0) + 1;
          exhausted.set(selected.key, status === 400 || status === 401 ? 2 : attempts);
          // A provider quota/connection failure must not trigger an
          // uninterrupted burst of requests across all pending logs.
          if (status === 429 || status === 401) requested = maxRequests;
          nextDelay = options.retryDelayMs ?? 30000;
          return;
        } finally { controller = undefined; }
      }
      if (!canRun()) return;
      const commits: EnrichmentCommit[] = [];
      for (const candidate of candidates) {
        if (candidate.key !== selected.key) continue;
        const enrichment = materializeEnrichment(candidate.log, profile, now());
        if (enrichment) commits.push({ snapshot: candidate.log, enrichment });
      }
      if (commits.length && canRun()) await options.commit(commits);
      // A fresh metadata value is now in saved logs. A newer user edit may
      // have invalidated this commit; retrying with the cached profile is
      // free and still guarded against stale snapshots.
      for (const { snapshot } of commits) catalogueSatisfied.add(snapshot);
      if (candidates.some(c => c.key !== selected.key)) nextDelay = options.delayMs ?? 1800;
    } catch { /* Optional enrichment may fail; never block the diary. */ }
    finally {
      working = false;
      const requestedAgain = wakeAgain;
      wakeAgain = false;
      if (canRun() && (nextDelay !== undefined || requestedAgain)) schedule(nextDelay);
    }
  }
  return {
    schedule,
    dispose() {
      disposed = true; wakeAgain = false;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      controller?.abort();
      controller = undefined;
      cache.clear();
      exhausted.clear();
    },
  };
}
