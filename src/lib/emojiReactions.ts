import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMOJI_CATEGORIES, EMOJI_DATA, type EmojiEntry } from '../../shared/emojiData';

export const DEFAULT_QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
export const RECENT_REACTIONS_KEY = 'emoji-reactions:recent:v1';
export const QUICK_REACTIONS_KEY = 'emoji-reactions:quick:v1';
const MAX_RECENT = 36;

const ALIASES: Record<string, string[]> = {
  laugh: ['joy', 'laughing', 'grinning'],
  laughing: ['joy', 'grinning'],
  cry: ['crying', 'tear'],
  crying: ['tear'],
  sad: ['crying', 'disappointed', 'pensive'],
  angry: ['anger', 'pouting', 'rage'],
  love: ['heart'],
  fire: ['fire', 'flame'],
  thumbs: ['thumb'],
  ok: ['ok hand', 'thumbs up'],
  pray: ['folded hands', 'palms'],
  clap: ['clapping'],
  party: ['party popper', 'partying'],
  sleep: ['sleepy', 'sleeping'],
  think: ['thinking'],
  wow: ['astonished', 'surprised', 'open mouth'],
  cute: ['pleading', 'smiling face with hearts'],
  shy: ['hand over mouth', 'peeking'],
  india: ['flag in'],
  food: ['pizza', 'burger', 'apple', 'salad'],
  cat: ['cat'],
  dog: ['dog'],
};

export function searchEmojis(query: string): EmojiEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const expanded = tokens.map(token => [token, ...(ALIASES[token] ?? [])]);
  return EMOJI_DATA.filter(entry => {
    const haystack = `${entry[1]} ${(EMOJI_CATEGORIES[entry[2]] ?? '').toLowerCase()}`;
    return expanded.every(options => options.some(option => haystack.includes(option)));
  });
}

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
    const clean = parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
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
