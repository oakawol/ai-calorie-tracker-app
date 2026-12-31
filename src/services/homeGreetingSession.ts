import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '../../shared/sha256';
import { drawHomeGreeting, emptyHomeGreetingState, parseHomeGreetingState, type GreetingGender, type GreetingPeriod, type HomeGreetingDraw, type HomeGreetingState } from '../../shared/homeGreeting';

type Storage = Pick<typeof AsyncStorage, 'getItem' | 'setItem' | 'removeItem'>;
type Entry = {
  key: string;
  state: HomeGreetingState;
  loaded: boolean;
  durable: boolean;
  after?: Promise<void>;
  load?: Promise<void>;
  write?: Promise<void>;
  pending?: HomeGreetingState | null;
  retired: boolean;
  launch?: { draw: HomeGreetingDraw; presented: boolean };
};

const READ_DEADLINE_MS = 180;
const MAX_CACHED_ACCOUNTS = 6;

export function homeGreetingStorageKey(owner?: string): string {
  return 'oakawol.homeGreeting.v1.' + sha256(owner ? `account:${owner}` : 'guest').slice(0, 24);
}

/** App-process local cache. One persisted draw per account and cold launch.
 * Warm resumes, screen remounts and time-of-day changes reuse it. */
export function createHomeGreetingSession(storage: Storage, random: () => number = Math.random, deadlineMs = READ_DEADLINE_MS) {
  const entries = new Map<string, Entry>();
  const get = (owner?: string) => {
    const key = homeGreetingStorageKey(owner);
    const found = entries.get(key);
    if (found && !found.retired) { entries.delete(key); entries.set(key, found); return found; }
    const after = found?.write;
    for (const [oldKey, item] of entries) {
      if (entries.size < MAX_CACHED_ACCOUNTS) break;
      if (!item.load && !item.write && !item.retired && !item.launch) entries.delete(oldKey);
    }
    const entry: Entry = { key, state: emptyHomeGreetingState(), loaded: false, durable: false, after, retired: false };
    entries.set(key, entry);
    return entry;
  };

  const hydrate = (entry: Entry): Promise<void> => {
    if (entry.loaded || entry.retired) return Promise.resolve();
    if (entry.load) return entry.load;
    const task = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          (async () => {
            if (entry.after) {
              await entry.after.catch(() => undefined);
              entry.after = undefined;
            }
            if (entry.retired) return { ok: false as const };
            const raw = await storage.getItem(entry.key);
            return { ok: true as const, raw };
          })().catch(() => ({ ok: false as const })),
          new Promise<{ ok: false }>(resolve => { timer = setTimeout(() => resolve({ ok: false }), deadlineMs); }),
        ]);
        if (entry.retired) return;
        if (result.ok) { entry.state = parseHomeGreetingState(result.raw, random); entry.durable = true; }
        // A stuck read must never overwrite an unknown persisted deck.
        // In this rare case the session still rotates in memory.
        entry.loaded = true;
      } finally { if (timer) clearTimeout(timer); }
    })();
    entry.load = task;
    void task.finally(() => { if (entry.load === task) entry.load = undefined; });
    return task;
  };

  const drain = (entry: Entry) => {
    if (entry.write) return;
    const task = (async () => {
      if (entry.after) {
        await entry.after.catch(() => undefined);
        entry.after = undefined;
      }
      while (entry.pending !== undefined) {
        const payload = entry.pending;
        entry.pending = undefined;
        try {
          if (payload === null) await storage.removeItem(entry.key);
          else if (!entry.retired) {
            // drawHomeGreeting returns a new immutable-by-convention deck.
            // Coalesce snapshots before serialization, not just before I/O.
            await storage.setItem(entry.key, JSON.stringify(payload));
          }
        } catch { /* greetings remain available if local storage fails */ }
      }
    })();
    entry.write = task;
    void task.finally(() => {
      entry.write = undefined;
      if (entry.pending !== undefined) drain(entry);
      else if (entry.retired && entries.get(entry.key) === entry) entries.delete(entry.key);
    });
  };

  return {
    async next(owner: string | undefined, gender: GreetingGender, period: GreetingPeriod, current: () => boolean): Promise<HomeGreetingDraw | null> {
      if (!current()) return null;
      const entry = get(owner);
      await hydrate(entry);
      if (!current() || entry.retired) return null;
      if (entry.launch) return entry.launch.draw;
      const draw = drawHomeGreeting(entry.state, gender, period, random);
      entry.launch = { draw, presented: false };
      entry.state = draw.state;
      if (entry.durable) {
        entry.pending = entry.state;
        drain(entry);
      }
      return draw;
    },
    peek(owner: string | undefined): HomeGreetingDraw | null {
      const entry = entries.get(homeGreetingStorageKey(owner));
      return entry && !entry.retired ? entry.launch?.draw ?? null : null;
    },
    claim(owner: string | undefined, draw: HomeGreetingDraw): boolean {
      const entry = entries.get(homeGreetingStorageKey(owner));
      if (!entry || entry.retired || !entry.launch || entry.launch.draw !== draw || entry.launch.presented) return false;
      entry.launch.presented = true;
      return true;
    },
    clear(owner: string) {
      const entry = entries.get(homeGreetingStorageKey(owner)) ?? get(owner);
      entry.launch = undefined;
      entry.retired = true;
      entry.state = emptyHomeGreetingState();
      // A save already in flight may finish before this remove, never
      // after it. Discard an unstarted save and queue the final removal.
      entry.pending = null;
      drain(entry);
    },
  };
}

const session = createHomeGreetingSession(AsyncStorage);
export const nextHomeGreeting = session.next;
export const peekHomeGreeting = session.peek;
export const claimHomeGreetingPresentation = session.claim;
export const clearHomeGreetingAccount = session.clear;
