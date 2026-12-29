import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '../../shared/sha256';
import { drawHomeGreeting, emptyHomeGreetingState, parseHomeGreetingState, type GreetingGender, type GreetingPeriod, type HomeGreetingDraw, type HomeGreetingState } from '../../shared/homeGreeting';

type Storage = Pick<typeof AsyncStorage, 'getItem' | 'setItem' | 'removeItem'>;
type Entry = {
  key: string;
  state: HomeGreetingState;
  loaded: boolean;
  durable: boolean;
  load?: Promise<void>;
  write?: Promise<void>;
  pending?: HomeGreetingState | null;
  retired: boolean;
};

const READ_DEADLINE_MS = 180;
const MAX_CACHED_ACCOUNTS = 6;

export function homeGreetingStorageKey(owner?: string): string {
  return 'oakawol.homeGreeting.v1.' + sha256(owner ? `account:${owner}` : 'guest').slice(0, 24);
}

/** Small local cache. Only genuine Home entrances draw and persist; no
 * warm-up, polling, network, or per-frame disk I/O. */
export function createHomeGreetingSession(storage: Storage, random: () => number = Math.random, deadlineMs = READ_DEADLINE_MS) {
  const entries = new Map<string, Entry>();
  const get = (owner?: string) => {
    const key = homeGreetingStorageKey(owner);
    const found = entries.get(key);
    if (found) { entries.delete(key); entries.set(key, found); return found; }
    for (const [oldKey, item] of entries) {
      if (entries.size < MAX_CACHED_ACCOUNTS) break;
      if (!item.load && !item.write && !item.retired) entries.delete(oldKey);
    }
    const entry: Entry = { key, state: emptyHomeGreetingState(), loaded: false, durable: false, retired: false };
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
          Promise.resolve().then(() => storage.getItem(entry.key)).then(raw => ({ ok: true as const, raw }), () => ({ ok: false as const })),
          new Promise<{ ok: false }>(resolve => { timer = setTimeout(() => resolve({ ok: false }), deadlineMs); }),
        ]);
        if (entry.retired) return;
        if (result.ok) { entry.state = parseHomeGreetingState(result.raw); entry.durable = true; }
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
      const draw = drawHomeGreeting(entry.state, gender, period, random);
      entry.state = draw.state;
      if (entry.durable) {
        entry.pending = entry.state;
        drain(entry);
      }
      return draw;
    },
    clear(owner: string) {
      const entry = get(owner);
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
export const clearHomeGreetingAccount = session.clear;
