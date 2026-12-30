import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Light reaction prefs: quick row, recents and their storage.
 *
 * Kept apart from emojiReactions.ts on purpose. That module pulls in the
 * full emoji dataset and builds its search index at load, so anything that
 * only needs the quick row (the message overlay) imports from here and the
 * dataset stays unevaluated until the picker itself is opened.
 */
export const DEFAULT_QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
export const RECENT_REACTIONS_KEY = 'emoji-reactions:recent:v1';
export const QUICK_REACTIONS_KEY = 'emoji-reactions:quick:v1';
const MAX_RECENT = 36;

export function addRecentReaction(recent: readonly string[], emoji: string): string[] {
  return [emoji, ...recent.filter(item => item !== emoji)].slice(0, MAX_RECENT);
}

export function replaceQuickReaction(quick: readonly string[], slot: number, emoji: string): string[] {
  const next = [...quick];
  if (slot < 0 || slot >= next.length) return next;
  // Keep six unique slots. If the emoji already sits in another slot, swap
  // the two so no reaction silently disappears.
  const existing = next.indexOf(emoji);
  if (existing >= 0 && existing !== slot) next[existing] = next[slot]!;
  next[slot] = emoji;
  return next;
}

export function parseStoredEmojis(raw: string | null, fallback: string[], exactLength?: number): string[] {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return [...fallback];
    // Cap the length so corrupt storage cannot put a long text string into
    // a reaction slot or recent row and break the picker layout.
    const clean = parsed.filter((item): item is string =>
      typeof item === 'string' && item.trim().length > 0 && item.length <= 16);
    const unique = [...new Set(clean)];
    if (exactLength != null) {
      if (unique.length !== exactLength) return [...fallback];
      return unique;
    }
    return unique.slice(0, MAX_RECENT);
  } catch {
    return [...fallback];
  }
}

// Hydrate each tiny preference list once per process. Queue reads and
// edits against the same list, rather than racing independent read/modify/
// write jobs from different overlays. Failed native writes must not roll the
// in-memory list back, and one failed operation must not block later edits.
function createPreferenceList(key: string, fallback: string[], exactLength?: number) {
  let current: string[] | null = null;
  let dirty = false;
  let tail: Promise<void> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = tail.then(work);
    tail = next.then(() => undefined, () => undefined);
    return next;
  }
  async function read(): Promise<string[]> {
    if (current) return current;
    try {
      current = parseStoredEmojis(await AsyncStorage.getItem(key), fallback, exactLength);
      return current;
    } catch {
      // Do not cache a failed read or overwrite an unknown saved preference.
      return [...fallback];
    }
  }
  return {
    load: () => enqueue(async () => [...await read()]),
    update: (transform: (previous: readonly string[]) => string[]) => enqueue(async () => {
      const previous = await read();
      const next = transform(previous);
      if (current && (next.length !== current.length || next.some((value, i) => value !== current![i]))) {
        current = next;
        dirty = true;
      }
      if (current && dirty) {
        try {
          await AsyncStorage.setItem(key, JSON.stringify(current));
          dirty = false;
        } catch {
          // Retry persistence on the next edit, even if the latest choice
          // equals the in-memory one. Keep the live choice meanwhile.
        }
      }
      return [...next];
    }),
  };
}

const quickPrefs = createPreferenceList(QUICK_REACTIONS_KEY, DEFAULT_QUICK_REACTIONS, 6);
const recentPrefs = createPreferenceList(RECENT_REACTIONS_KEY, []);

export async function loadReactionPrefs(): Promise<{ quick: string[]; recent: string[] }> {
  const [quick, recent] = await Promise.all([quickPrefs.load(), recentPrefs.load()]);
  return { quick, recent };
}

/** Apply the user's intent to the latest saved lists, not a stale UI copy. */
export function recordRecentReaction(emoji: string): Promise<string[]> {
  return recentPrefs.update(previous => addRecentReaction(previous, emoji));
}

export function customizeQuickReaction(slot: number, emoji: string): Promise<string[]> {
  return quickPrefs.update(previous => replaceQuickReaction(previous, slot, emoji));
}

// Kept for existing module consumers. Snapshot updates serialize as well.
export function saveQuickReactions(quick: readonly string[]): void {
  const snapshot = [...quick];
  void quickPrefs.update(() => snapshot).catch(() => undefined);
}

export function saveRecentReactions(recent: readonly string[]): void {
  const snapshot = [...recent];
  void recentPrefs.update(() => snapshot).catch(() => undefined);
}
