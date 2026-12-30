import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, PanResponder, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Car from 'lucide-react-native/icons/car';
import Clock from 'lucide-react-native/icons/clock';
import Flag from 'lucide-react-native/icons/flag';
import Lightbulb from 'lucide-react-native/icons/lightbulb';
import PawPrint from 'lucide-react-native/icons/paw-print';
import Search from 'lucide-react-native/icons/search';
import Shapes from 'lucide-react-native/icons/shapes';
import Smile from 'lucide-react-native/icons/smile';
import Trophy from 'lucide-react-native/icons/trophy';
import UtensilsCrossed from 'lucide-react-native/icons/utensils-crossed';
import X from 'lucide-react-native/icons/x';
import { EMOJI_CATEGORIES, EMOJI_DATA } from '../shared/emojiData';
import { replaceQuickReaction } from '../src/lib/emojiReactionPrefs';
import { searchEmojis } from '../src/lib/emojiReactions';
import { hapticButtonPress, hapticTabSelect } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

const COLUMNS = 6;
const HEADER_HEIGHT = 46;
const ROW_HEIGHT = 62;

type Row =
  | { kind: 'header'; key: string; title: string; category: number }
  | { kind: 'emojis'; key: string; emojis: string[] };

function chunk(emojis: string[], keyPrefix: string): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < emojis.length; i += COLUMNS) {
    rows.push({ kind: 'emojis', key: `${keyPrefix}-${i}`, emojis: emojis.slice(i, i + COLUMNS) });
  }
  return rows;
}

const CATEGORY_ICONS = [Smile, PawPrint, UtensilsCrossed, Trophy, Car, Lightbulb, Shapes, Flag];

// Header positions are indexed once with the rows: category jumps
// read a map instead of scanning every row, and scroll tracking
// binary searches the header offsets instead of walking all rows on
// every scroll event. Header offsets only grow, so the search is safe.
type RowIndex = {
  headerOffsets: number[];
  headerCategories: number[];
  categoryIndex: Map<number, number>;
};
type IndexedRows = { rows: Row[]; offsets: number[] } & RowIndex;

function indexRows(rows: Row[], offsets: number[]): RowIndex {
  const headerOffsets: number[] = [];
  const headerCategories: number[] = [];
  const categoryIndex = new Map<number, number>();
  rows.forEach((row, index) => {
    if (row.kind !== 'header') return;
    headerOffsets.push(offsets[index] ?? 0);
    headerCategories.push(row.category);
    if (!categoryIndex.has(row.category)) categoryIndex.set(row.category, index);
  });
  return { headerOffsets, headerCategories, categoryIndex };
}

// Rightmost header at or above the scroll limit wins, matching the
// old forward scan that kept the last header it passed.
function categoryAtOffset(headerOffsets: number[], headerCategories: number[], offsetY: number, fallback: number): number {
  const limit = offsetY + 1;
  let low = 0;
  let high = headerOffsets.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((headerOffsets[middle] ?? 0) <= limit) low = middle + 1;
    else high = middle;
  }
  return low > 0 ? headerCategories[low - 1] ?? fallback : fallback;
}

// Category rows are built once for the whole session. Every picker
// open and every search clear used to filter the full emoji list once
// per category and chunk it again. The data never changes at runtime,
// so the rows and their scroll offsets are shared as one section.
let categorySection: IndexedRows | null = null;
function getCategorySection(): IndexedRows {
  if (categorySection) return categorySection;
  const byCategory: string[][] = EMOJI_CATEGORIES.map(() => []);
  for (const entry of EMOJI_DATA) byCategory[entry[2]]?.push(entry[0]);
  const rows: Row[] = [];
  EMOJI_CATEGORIES.forEach((title, category) => {
    rows.push({ kind: 'header', key: `cat-${category}`, title, category });
    rows.push(...chunk(byCategory[category] ?? [], `cat-${category}`));
  });
  const offsets: number[] = [];
  let total = 0;
  for (const row of rows) {
    offsets.push(total);
    total += row.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT;
  }
  categorySection = { rows, offsets, ...indexRows(rows, offsets) };
  return categorySection;
}

export default function EmojiReactionPicker({ quick, recent, onQuickChange, onSelect, onClose }: {
  quick: string[];
  recent: string[];
  onQuickChange: (quick: string[]) => void;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const dark = useColorScheme() !== 'light';
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [customizing, setCustomizing] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [activeCategory, setActiveCategory] = useState(recent.length ? -1 : 0);
  const listRef = useRef<FlatList<Row>>(null);
  const pendingCategoryRef = useRef<number | null>(null);
  // The responder is created once, so it must read the latest onClose.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [dragResponder] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderRelease: (_event, gesture) => {
      // A long drag or a short fast flick down both dismiss the sheet.
      if (gesture.dy > 64 || (gesture.dy > 24 && gesture.vy > 1.2)) onCloseRef.current();
    },
  }));

  const { rows, offsets, headerOffsets, headerCategories, categoryIndex } = useMemo<IndexedRows>(() => {
    const trimmed = query.trim();
    if (trimmed) {
      const results = searchEmojis(trimmed).map(entry => entry[0]);
      const searchRows: Row[] = [
        { kind: 'header', key: 'search-header', title: results.length ? 'Results' : 'No emojis found', category: -2 },
        ...chunk(results, 'search'),
      ];
      const searchOffsets: number[] = [];
      let total = 0;
      for (const row of searchRows) {
        searchOffsets.push(total);
        total += row.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT;
      }
      return { rows: searchRows, offsets: searchOffsets, ...indexRows(searchRows, searchOffsets) };
    }
    const section = getCategorySection();
    if (!recent.length) return section;
    const recentRows: Row[] = [
      { kind: 'header', key: 'recent-header', title: 'Recent', category: -1 },
      ...chunk(recent, 'recent'),
    ];
    const recentHeight = HEADER_HEIGHT + (recentRows.length - 1) * ROW_HEIGHT;
    const recentOffsets: number[] = [];
    let total = 0;
    for (const row of recentRows) {
      recentOffsets.push(total);
      total += row.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT;
    }
    // Shift the shared section index by the recent block instead of
    // rescanning every category row for this picker open.
    const shiftedCategoryIndex = new Map<number, number>([[-1, 0]]);
    section.categoryIndex.forEach((index, category) => {
      shiftedCategoryIndex.set(category, index + recentRows.length);
    });
    return {
      rows: [...recentRows, ...section.rows],
      offsets: [...recentOffsets, ...section.offsets.map(offset => offset + recentHeight)],
      headerOffsets: [0, ...section.headerOffsets.map(offset => offset + recentHeight)],
      headerCategories: [-1, ...section.headerCategories],
      categoryIndex: shiftedCategoryIndex,
    };
  }, [query, recent]);

  const jumpToCategory = (category: number) => {
    void hapticTabSelect();
    setActiveCategory(category);
    if (query.trim()) {
      pendingCategoryRef.current = category;
      setQuery('');
      return;
    }
    const index = categoryIndex.get(category);
    if (index !== undefined) listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
    else listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  useEffect(() => {
    if (query.trim() || pendingCategoryRef.current == null) return;
    const category = pendingCategoryRef.current;
    pendingCategoryRef.current = null;
    const index = categoryIndex.get(category);
    if (index !== undefined) listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
    else listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [categoryIndex, query]);

  // Keep the category bar honest while scrolling by hand, not only on taps.
  const trackCategoryOnScroll = (offsetY: number) => {
    if (query.trim()) return;
    const current = categoryAtOffset(headerOffsets, headerCategories, offsetY, recent.length ? -1 : 0);
    setActiveCategory(previous => (previous === current ? previous : current));
  };

  const pickEmoji = (emoji: string) => {
    if (customizing) {
      if (selectedSlot == null) return;
      void hapticButtonPress();
      onQuickChange(replaceQuickReaction(quick, selectedSlot, emoji));
      setSelectedSlot(null);
      return;
    }
    void hapticTabSelect();
    onSelect(emoji);
  };

  const bg = dark ? '#0A0A0F' : '#FFFFFF';
  const barBg = dark ? '#1C1C24' : '#F1F1F5';
  const text = dark ? '#FFFFFF' : '#111111';
  const muted = dark ? '#9A9AA5' : '#6B7280';
  const searchBg = dark ? '#2A2D33' : '#ECECF1';

  return (
    <View
      style={[styles.sheet, { backgroundColor: bg }]}
      onStartShouldSetResponder={() => true}
      accessibilityLabel="Emoji reactions"
    >
      <View {...dragResponder.panHandlers} style={styles.handleZone}>
        <View style={[styles.handle, { backgroundColor: dark ? '#5A5A64' : '#C9C9D2' }]} />
      </View>
      <View style={[styles.searchPill, { backgroundColor: searchBg }]}>
        <Search size={21} color={muted} strokeWidth={2.2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={muted}
          style={[styles.searchInput, { color: text }]}
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={() => Keyboard.dismiss()}
          accessibilityLabel="Search emoji"
        />
        {!!query && (
          <FeedbackPressable
            accessibilityLabel="Clear emoji search"
            onPress={() => setQuery('')}
            style={styles.clearSearch}
          >
            <X size={19} color={muted} strokeWidth={2.4} />
          </FeedbackPressable>
        )}
      </View>

      <View style={styles.sectionHead}>
        <Text style={[styles.sectionTitle, { color: text }]}>Your Reactions</Text>
        <FeedbackPressable
          accessibilityLabel={customizing ? 'Done customizing reactions' : 'Customize reactions'}
          onPress={() => { void hapticButtonPress(); setCustomizing(current => !current); setSelectedSlot(null); }}
        >
          <Text style={styles.customize}>{customizing ? 'Done' : 'Customize'}</Text>
        </FeedbackPressable>
      </View>
      {customizing && (
        <Text style={[styles.hint, { color: muted }]}>
          {selectedSlot == null ? 'Tap a reaction slot, then tap any emoji below.' : 'Now tap any emoji below to put it in that slot.'}
        </Text>
      )}
      <View style={styles.quickRow}>
        {quick.map((emoji, slot) => (
          <FeedbackPressable
            key={`${slot}-${emoji}`}
            accessibilityLabel={customizing ? `Reaction slot ${slot + 1} ${emoji}` : `React ${emoji}`}
            onPress={() => {
              if (customizing) { void hapticTabSelect(); setSelectedSlot(slot); return; }
              void hapticTabSelect();
              onSelect(emoji);
            }}
            style={[
              styles.quickButton,
              customizing && selectedSlot === slot && styles.quickSelected,
              customizing && selectedSlot !== slot && styles.quickDim,
            ]}
          >
            <Text style={styles.quickEmoji}>{emoji}</Text>
          </FeedbackPressable>
        ))}
      </View>

      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={row => row.key}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={64}
        onScroll={event => trackCategoryOnScroll(event.nativeEvent.contentOffset.y)}
        getItemLayout={(_data, index) => ({
          length: rows[index]?.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT,
          offset: offsets[index] ?? 0,
          index,
        })}
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({ offset: offsets[index] ?? 0, animated: false });
        }}
        renderItem={({ item }) => item.kind === 'header' ? (
          <Text style={[styles.listHeader, { color: text }]}>{item.title}</Text>
        ) : (
          <View style={styles.emojiRow}>
            {item.emojis.map(emoji => (
              <FeedbackPressable
                key={emoji}
                accessibilityLabel={`Emoji ${emoji}`}
                onPress={() => pickEmoji(emoji)}
                style={({ pressed }) => [styles.emojiButton, pressed && styles.emojiPressed]}
              >
                <Text style={styles.emoji}>{emoji}</Text>
              </FeedbackPressable>
            ))}
            {item.emojis.length < COLUMNS && <View style={{ flex: COLUMNS - item.emojis.length }} />}
          </View>
        )}
      />

      <View style={[styles.categoryBar, { backgroundColor: barBg, paddingBottom: Math.max(22, insets.bottom + 12) }]}>
        <FeedbackPressable
          accessibilityLabel="Recent emojis"
          onPress={() => jumpToCategory(-1)}
          style={[styles.categoryButton, activeCategory === -1 && { backgroundColor: dark ? '#34343F' : '#FFFFFF' }]}
        >
          <Clock size={23} color={activeCategory === -1 ? text : muted} strokeWidth={2.1} />
        </FeedbackPressable>
        {CATEGORY_ICONS.map((Icon, category) => (
          <FeedbackPressable
            key={EMOJI_CATEGORIES[category]}
            accessibilityLabel={EMOJI_CATEGORIES[category]}
            onPress={() => jumpToCategory(category)}
            style={[styles.categoryButton, activeCategory === category && { backgroundColor: dark ? '#34343F' : '#FFFFFF' }]}
          >
            <Icon size={23} color={activeCategory === category ? text : muted} strokeWidth={2.1} />
          </FeedbackPressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', height: '78%', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingTop: 8, overflow: 'hidden' },
  handleZone: { alignItems: 'center', paddingVertical: 8 },
  handle: { width: 44, height: 5, borderRadius: 3 },
  searchPill: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 18, borderRadius: 999, paddingHorizontal: 18, height: 52 },
  searchInput: { flex: 1, fontSize: 18, paddingVertical: 0 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, marginTop: 20 },
  sectionTitle: { fontSize: 21, fontWeight: '700' },
  customize: { color: '#7C8CF8', fontSize: 17, fontWeight: '600' },
  hint: { paddingHorizontal: 22, marginTop: 6, fontSize: 14 },
  clearSearch: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 18, marginTop: 10 },
  // Flex with a cap, not a fixed 54: six fixed slots overflow a 320dp
  // Android screen and clip the outer reactions.
  quickButton: { flex: 1, maxWidth: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  quickSelected: { borderWidth: 2, borderColor: '#7C8CF8', backgroundColor: 'rgba(124,140,248,0.18)' },
  quickDim: { opacity: 0.55 },
  quickEmoji: { fontSize: 40, lineHeight: 48 },
  list: { flex: 1, marginTop: 6 },
  listContent: { paddingHorizontal: 14, paddingBottom: 12 },
  listHeader: { height: HEADER_HEIGHT, fontSize: 21, fontWeight: '700', paddingHorizontal: 8, paddingTop: 14 },
  emojiRow: { height: ROW_HEIGHT, flexDirection: 'row' },
  emojiButton: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  emojiPressed: { backgroundColor: 'rgba(127,127,140,0.22)', transform: [{ scale: 0.9 }] },
  emoji: { fontSize: 40, lineHeight: 48 },
  categoryBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 22 },
  // Nine fixed 40dp buttons plus padding need 384dp, wider than a typical
  // 360dp Android screen, so the end categories were clipped off screen.
  categoryButton: { flex: 1, maxWidth: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
