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

export async function loadReactionPrefs(): Promise<{ quick: string[]; recent: string[] }> {
  const [quickRaw, recentRaw] = await Promise.all([
    AsyncStorage.getItem(QUICK_REACTIONS_KEY).catch(() => null),
    AsyncStorage.getItem(RECENT_REACTIONS_KEY).catch(() => null),
  ]);
  return {
    quick: parseStoredEmojis(quickRaw, DEFAULT_QUICK_REACTIONS, 6),
    recent: parseStoredEmojis(recentRaw, []),
  };
}

export function saveQuickReactions(quick: readonly string[]): void {
  void AsyncStorage.setItem(QUICK_REACTIONS_KEY, JSON.stringify(quick)).catch(() => undefined);
}

export function saveRecentReactions(recent: readonly string[]): void {
  void AsyncStorage.setItem(RECENT_REACTIONS_KEY, JSON.stringify(recent)).catch(() => undefined);
}
