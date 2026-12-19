import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) },
}));

import { EMOJI_CATEGORIES, EMOJI_DATA } from '../shared/emojiData';
import {
  addRecentReaction,
  DEFAULT_QUICK_REACTIONS,
  parseStoredEmojis,
  replaceQuickReaction,
  searchEmojis,
} from '../src/lib/emojiReactions';

const picker = readFileSync('client/EmojiReactionPicker.tsx', 'utf8');
const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

describe('emoji reaction picker', () => {
  it('ships a large categorized dataset', () => {
    expect(EMOJI_DATA.length).toBeGreaterThan(1500);
    expect(EMOJI_CATEGORIES).toEqual([
      'Smileys & People', 'Animals & Nature', 'Food & Drink', 'Activity',
      'Travel & Places', 'Objects', 'Symbols', 'Flags',
    ]);
    for (let category = 0; category < 8; category += 1) {
      expect(EMOJI_DATA.some(entry => entry[2] === category)).toBe(true);
    }
  });

  it('searches by name and common aliases', () => {
    expect(searchEmojis('fire').map(entry => entry[0])).toContain('🔥');
    expect(searchEmojis('laugh').map(entry => entry[0])).toContain('😂');
    expect(searchEmojis('heart').map(entry => entry[0])).toContain('❤️');
    expect(searchEmojis('india').length).toBeGreaterThan(0);
    expect(searchEmojis('zzzzqqq')).toEqual([]);
    expect(searchEmojis('')).toEqual([]);
  });

  it('keeps recent reactions newest first without duplicates', () => {
    expect(addRecentReaction(['🔥', '😂'], '😂')).toEqual(['😂', '🔥']);
    expect(addRecentReaction(['🔥'], '🥹')).toEqual(['🥹', '🔥']);
  });

  it('customizes a quick slot and swaps duplicates', () => {
    expect(replaceQuickReaction(DEFAULT_QUICK_REACTIONS, 0, '🔥')[0]).toBe('🔥');
    const swapped = replaceQuickReaction(DEFAULT_QUICK_REACTIONS, 0, '😂');
    expect(swapped).toEqual(['😂', '❤️', '😮', '😢', '😡', '👍']);
    expect(replaceQuickReaction(DEFAULT_QUICK_REACTIONS, 9, '🔥')).toEqual(DEFAULT_QUICK_REACTIONS);
  });

  it('parses stored prefs safely', () => {
    expect(parseStoredEmojis('["🔥","🔥","😂"]', [])).toEqual(['🔥', '😂']);
    expect(parseStoredEmojis('not json', DEFAULT_QUICK_REACTIONS, 6)).toEqual(DEFAULT_QUICK_REACTIONS);
    expect(parseStoredEmojis('["🔥"]', DEFAULT_QUICK_REACTIONS, 6)).toEqual(DEFAULT_QUICK_REACTIONS);
    expect(parseStoredEmojis('["this is not an emoji at all","🔥"]', [])).toEqual(['🔥']);
    expect(parseStoredEmojis('[" ","🔥"]', [])).toEqual(['🔥']);
  });

  it('ranks exact search matches first and drops substring noise', () => {
    expect(searchEmojis('fire')[0]?.[0]).toBe('🔥');
    expect(searchEmojis('thumbs up')[0]?.[0]).toBe('👍');
    expect(searchEmojis('thumbs-up')[0]?.[0]).toBe('👍');
    expect(searchEmojis('cat').map(entry => entry[0])).toContain('🐱');
    expect(searchEmojis('cat').map(entry => entry[0])).not.toContain('🪪');
    expect(searchEmojis('key')[0]?.[0]).toBe('🔑');
    expect(searchEmojis('key').map(entry => entry[0])).not.toContain('🐒');
    expect(searchEmojis('ok').map(entry => entry[0])).toContain('👌');
    expect(searchEmojis('ok').map(entry => entry[0])).not.toContain('🍪');
    expect(searchEmojis('birthday').map(entry => entry[0])).toContain('🎂');
    expect(searchEmojis('coffee').map(entry => entry[0])).toContain('☕');
    expect(searchEmojis('party').map(entry => entry[0])).toContain('🎉');
    expect(searchEmojis('🔥').map(entry => entry[0])).toEqual(['🔥']);
  });

  it('includes every default quick reaction and common missing emojis', () => {
    const have = new Set(EMOJI_DATA.map(entry => entry[0]));
    for (const emoji of DEFAULT_QUICK_REACTIONS) expect(have.has(emoji)).toBe(true);
    for (const emoji of ['👍', '👎', '👏', '👌', '👀', '👑', '💎', '🎂', '🎉', '🎁', '👋']) {
      expect(have.has(emoji)).toBe(true);
    }
    expect(have.size).toBe(EMOJI_DATA.length);
  });

  it('matches the Instagram sheet layout and stays virtualized', () => {
    for (const label of ['Your Reactions', 'Customize', 'Recent', 'Search emoji', 'FlatList', 'getItemLayout']) {
      expect(picker).toContain(label);
    }
    expect(picker).not.toContain('BlurView');
    expect(overlay).toContain('setPickerOpen(true)');
    expect(overlay).toContain('quickReactions.map');
  });

  it('dismisses on outside tap and drag down', () => {
    expect(overlay).toContain('accessibilityLabel="Close message options"');
    expect(overlay).toContain('onPress={onClose}');
    expect(overlay).toContain('onStartShouldSetResponder={() => true}');
    expect(picker).toContain('gesture.dy > 64');
    expect(picker).toContain('gesture.vy > 1.2');
    expect(picker).toContain('onStartShouldSetResponder={() => true}');
  });

  it('does not send a reaction when the finger slides off the button', () => {
    const pressOut = overlay.slice(overlay.indexOf('onPressOut='), overlay.indexOf('onPress={() => {', overlay.indexOf('onPressOut=')));
    expect(pressOut).not.toContain('send(');
    expect(overlay).toContain('send({ burst: true })');
  });

  it('fits narrow Android screens and avoids the search keyboard', () => {
    expect(picker).toContain('quickButton: { flex: 1, maxWidth: 54');
    expect(picker).toContain('categoryButton: { flex: 1, maxWidth: 40');
    expect(overlay).toContain('KeyboardAvoidingView');
    expect(overlay).toContain('chatKeyboardBehavior(Platform.OS)');
  });

  it('guards rapid menu taps and prefs load races', () => {
    expect(overlay).toContain('claimMenuAction');
    expect(overlay).toContain('prefsLoadedRef');
    expect(overlay).toContain('addRecentReaction(prefs.recent, emoji)');
  });

  it('stops the swipe spring on grab and ignores hold then drag', () => {
    expect(swipe).toContain('translateX.stopAnimation()');
    expect(swipe).toContain('heldBeforeDrag');
    expect(swipe).toContain('disabledRef.current');
  });
});
