import { EMOJI_CATEGORIES, EMOJI_DATA, type EmojiEntry } from '../../shared/emojiData';

// Heavy half of the reactions feature: the dataset plus its search index,
// evaluated only when the picker opens. Light prefs live in
// emojiReactionPrefs.ts and are re-exported here for existing callers.
export {
  addRecentReaction,
  DEFAULT_QUICK_REACTIONS,
  loadReactionPrefs,
  parseStoredEmojis,
  QUICK_REACTIONS_KEY,
  RECENT_REACTIONS_KEY,
  replaceQuickReaction,
  saveQuickReactions,
  saveRecentReactions,
} from './emojiReactionPrefs';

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
  yes: ['thumbs up'],
  no: ['thumbs down'],
  good: ['thumbs up'],
  bad: ['thumbs down'],
  pray: ['folded hands', 'palms'],
  thanks: ['folded hands'],
  please: ['folded hands'],
  clap: ['clapping'],
  party: ['party popper', 'partying'],
  birthday: ['birthday cake', 'party popper'],
  cake: ['birthday cake', 'shortcake'],
  gift: ['wrapped gift'],
  coffee: ['hot beverage'],
  cool: ['sunglasses'],
  poop: ['pile of poo'],
  '100': ['hundred points'],
  hug: ['hugging'],
  kiss: ['kiss', 'kissing'],
  hi: ['waving hand'],
  hello: ['waving hand'],
  bye: ['waving hand'],
  king: ['crown'],
  queen: ['crown'],
  diamond: ['gem stone'],
  gem: ['gem stone'],
  money: ['money', 'banknote'],
  rich: ['money'],
  eyes: ['eyes'],
  look: ['eyes'],
  strong: ['flexed biceps'],
  gym: ['flexed biceps'],
  dance: ['dancing'],
  music: ['musical'],
  song: ['musical'],
  sleep: ['sleepy', 'sleeping'],
  think: ['thinking'],
  wow: ['astonished', 'surprised', 'open mouth'],
  cute: ['pleading', 'smiling face with hearts'],
  shy: ['hand over mouth', 'peeking'],
  india: ['flag in'],
  food: ['pizza', 'burger', 'apple', 'salad'],
  cat: ['cat'],
  dog: ['dog'],
  x: ['cross mark'],
  check: ['check mark'],
  recycle: ['recycling symbol'],
};

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Precomputed once: searching runs on every keystroke over the full dataset.
const CATEGORY_WORDS = EMOJI_CATEGORIES.map(category => normalizeSearchText(category).split(' '));
const SEARCH_INDEX = EMOJI_DATA.map((entry, index) => {
  const name = normalizeSearchText(entry[1]);
  return { entry, index, name, words: name.split(' '), categoryWords: CATEGORY_WORDS[entry[2]] ?? [] };
});

function optionScore(option: string, name: string, words: string[]): number {
  if (!option) return 0;
  if (name === option) return 120;
  if (option.includes(' ')) {
    // Whole phrase inside the name, e.g. "folded hands" or "flag in".
    return ` ${name} `.includes(` ${option} `) ? 90 : 0;
  }
  if (words.includes(option)) return 80;
  // Word prefix only, so "cat" does not match "identification" and "key"
  // does not match "monkey". Two letters minimum keeps "fi" finding fire
  // while a single letter does not flood the results.
  if (option.length >= 2 && words.some(word => word.startsWith(option))) return 50;
  return 0;
}

export function searchEmojis(query: string): EmojiEntry[] {
  const raw = query.trim();
  if (!raw) return [];
  const normalized = normalizeSearchText(raw);
  if (!normalized) {
    // The query is an emoji itself, pasted or typed from the emoji keyboard.
    const bare = raw.replace(/\uFE0F/g, '');
    return EMOJI_DATA.filter(entry => entry[0].replace(/\uFE0F/g, '') === bare);
  }
  const tokens = normalized.split(' ');
  const expanded = tokens.map(token => [
    { option: token, alias: false },
    ...(Object.prototype.hasOwnProperty.call(ALIASES, token) ? ALIASES[token]! : []).map(option => ({ option: normalizeSearchText(option), alias: true })),
  ]);
  const scored: { entry: EmojiEntry; score: number; index: number }[] = [];
  for (const item of SEARCH_INDEX) {
    let score = 0;
    if (item.entry[0] === raw) score += 1000;
    if (item.name === normalized) score += 500;
    else if (item.name.startsWith(`${normalized} `)) score += 200;
    let matched = true;
    for (const options of expanded) {
      let best = 0;
      for (const { option, alias } of options) {
        const value = optionScore(option, item.name, item.words);
        // A direct name match always beats an alias match of the same kind.
        if (value) best = Math.max(best, alias ? value - 10 : value);
      }
      if (!best) {
        // Category words still find their section, ranked below name hits,
        // so "food" shows food named emojis before the whole category.
        const inCategory = options.some(({ option }) =>
          !option.includes(' ') && item.categoryWords.some(word => word === option || (option.length >= 2 && word.startsWith(option))));
        if (inCategory) best = 5;
      }
      if (!best) { matched = false; break; }
      score += best;
    }
    if (matched) scored.push({ entry: item.entry, score, index: item.index });
  }
  scored.sort((a, b) => b.score - a.score || a.entry[1].length - b.entry[1].length || a.index - b.index);
  return scored.map(item => item.entry);
}
