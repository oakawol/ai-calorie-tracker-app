import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import { searchIndianFoods } from '../src/utils/foodSearch';

/**
 * Round 4 load work: food search index, direct Lucide icon imports and a
 * lazily loaded emoji picker. The ranking snapshot below is the exact
 * pre-index order, updated only for restored distinct source variants, so the candidate
 * superset can never quietly drop or reorder a result.
 */
const RANKING_SNAPSHOT: Record<string, string[]> = {
  'paneer sabzi': ['extra-paneer-sabzi-with-roti', 'indian-paneer-butter-masala', 'extra-paneer-butter-masala-with-naan', 'indian-matar-paneer', 'indian-shahi-paneer', 'indian-kadai-paneer', 'indian-palak-paneer', 'indian-paneer-tikka'],
  'paner sabji': ['indian-paneer-butter-masala', 'extra-paneer-butter-masala-with-naan', 'extra-paneer-sabzi-with-roti', 'indian-matar-paneer', 'indian-shahi-paneer', 'indian-kadai-paneer', 'indian-palak-paneer', 'indian-paneer-tikka'],
  roti: ['indian-roti', 'indian-sel-roti', 'indian-ragi-roti', 'indian-bajra-roti', 'indian-jowar-roti', 'indian-makki-roti', 'indian-missi-roti', 'indian-mandua-roti'],
  chapati: ['indian-roti', 'usda-171844-bread-chapati-or-roti-plain-commercially-prepared', 'usda-174075-bread-chapati-or-roti-whole-wheat-commercially-prepared-frozen', 'indian-sel-roti', 'indian-ragi-roti', 'indian-bajra-roti', 'indian-jowar-roti', 'indian-makki-roti'],
  'daal chawal': ['indian-dal-chawal', 'extra-dal-rice', 'indian-chana-dal', 'indian-lauki-chana-dal', 'indian-lauki-chana-dal-kumaoni-style', 'indian-lauki-chana-dal-garhwali-style', 'indian-lauki-chana-dal-haryanvi-style', 'indian-lauki-chana-dal-mp-malwa-style'],
  'aloo sabzi': ['indian-aloo-gobi', 'indian-aloo-methi', 'indian-aloo-tama', 'indian-aloo-matar', 'indian-aloo-palak', 'indian-aloo-tamatar', 'indian-aloo-phulkopir-dalna', 'usda-167708-tomato-and-vegetable-juice-low-sodium'],
  fruit: ['indian-apple', 'indian-banana', 'indian-mango', 'indian-orange', 'indian-kiwi', 'indian-strawberry', 'indian-grapes', 'indian-papaya'],
  apple: ['indian-apple', 'indian-dried-apple', 'indian-ice-apple', 'indian-fuji-apple', 'indian-gala-apple', 'indian-rose-apple', 'indian-star-apple', 'indian-malay-apple'],
  mango: ['indian-mango', 'extra-mango-ice-cream', 'indian-dried-mango', 'indian-kesar-mango', 'indian-langra-mango', 'indian-dasheri-mango', 'indian-alphonso-mango', 'indian-totapuri-mango'],
  'kiwi fruit': ['indian-kiwi', 'indian-kiwi-berry', 'indian-red-kiwi', 'indian-golden-kiwi', 'usda-327046-kiwifruit-green-raw', 'usda-168153-kiwifruit-green-raw'],
  eer: ['indian-paneer', 'extra-jaljeera', 'indian-sheermal', 'indian-jal-jeera', 'indian-neer-dosa', 'indian-aloo-jeera', 'indian-jeera-rice', 'extra-jeera-rice'],
  dosa: ['indian-dosa', 'indian-set-dosa', 'extra-set-dosa', 'indian-neer-dosa', 'indian-oats-dosa', 'indian-ragi-dosa', 'extra-ragi-dosa', 'indian-rava-dosa'],
  rajma: ['indian-rajma-chawal', 'extra-rajma-rice-bowl', 'extra-rajma-with-roti', 'indian-boiled-kidney-beans', 'usda-169885-beans-liquid-from-stewed-kidney-beans', 'usda-175242-beans-kidney-red-mature-seeds-cooked-boiled-with-salt', 'usda-175194-beans-kidney-red-mature-seeds-cooked-boiled-without-salt', 'usda-175244-beans-kidney-royal-red-mature-seeds-cooked-boiled-with-salt'],
  chai: ['extra-chai-without-sugar', 'indian-noon-chai', 'indian-black-tea', 'indian-green-tea', 'indian-chaas', 'indian-grapes', 'indian-cham-cham', 'indian-lemon-rice'],
  dahi: ['indian-plain-curd', 'indian-dahi-puri', 'indian-dahi-vada', 'extra-curd-rice', 'indian-hung-curd', 'extra-aloo-paratha-with-curd', 'extra-paneer-paratha-with-curd', 'indian-curd-rice'],
  strawberries: ['indian-strawberry', 'usda-167762-strawberries-raw', 'usda-173019-cereals-ready-to-eat-post-honey-bunches-of-oats-with-real-strawberries', 'indian-strawberry-guava', 'usda-173045-guavas-strawberry-raw', 'usda-175228-silk-strawberry-soy-yogurt', 'usda-175230-silk-banana-strawberry-soy-yogurt', 'usda-171300-yogurt-greek-strawberry-lowfat'],
  'custard apple': ['indian-custard-apple'],
  sabzi: ['extra-sabzi-with-roti', 'extra-vegetable-biryani', 'indian-arbi-sabzi', 'indian-karela-sabzi', 'extra-paneer-sabzi-with-roti', 'indian-arbi-sabzi-kumaoni-style', 'indian-arbi-sabzi-garhwali-style', 'indian-arbi-sabzi-haryanvi-style'],
  breakfast: ['usda-167734-breakfast-bar-corn-flake-crust-with-fruit', 'usda-169063-breakfast-bars-oats-sugar-raisins-coconut-include-granola-bar', 'usda-175069-tart-breakfast-low-fat', 'usda-172064-mcdonald-s-big-breakfast', 'usda-170198-beef-cured-breakfast-strips-cooked', 'usda-169781-sausage-egg-and-cheese-breakfast-biscuit', 'usda-171881-beverages-coffee-brewed-breakfast-blend', 'usda-174600-sausage-turkey-breakfast-links-mild-raw'],
  'paneer butter masala': ['indian-paneer-butter-masala', 'extra-paneer-butter-masala-with-naan'],
  'eer sab': ['extra-paneer-sabzi-with-roti'],
  'roti dal sabzi': ['extra-dal-with-roti', 'extra-sabzi-with-roti', 'extra-paneer-sabzi-with-roti', 'extra-chicken-curry-with-roti', 'indian-lauki-chana-dal-kumaoni-style', 'indian-lauki-chana-dal-garhwali-style', 'indian-lauki-chana-dal-haryanvi-style', 'indian-lauki-chana-dal-mp-malwa-style'],
  thali: ['extra-veg-thali', 'extra-bengali-thali', 'extra-chicken-thali', 'extra-gujarati-thali', 'extra-rajasthani-thali', 'extra-north-indian-thali', 'extra-south-indian-thali', 'indian-thalipeeth'],
  '': ['indian-bai', 'indian-fig', 'extra-jam', 'indian-sev', 'indian-abiu', 'indian-adai', 'indian-arsa', 'indian-bael'],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('round 4 performance', () => {
  it('keeps the verified ranking over the complete variant-preserving catalogue', () => {
    const foods = getBundledIndianFoods();
    expect(foods.length).toBeGreaterThan(3000);
    for (const [query, ids] of Object.entries(RANKING_SNAPSHOT)) {
      expect(
        searchIndianFoods(query, foods, [], 8).map(food => food.id),
        `query ${JSON.stringify(query)}`,
      ).toEqual(ids);
    }
    expect(searchIndianFoods('zzzzqqq', foods, [], 8)).toEqual([]);
  }, 60000);

  it('imports every Lucide icon directly, never through the barrel', () => {
    const files = [...sourceFiles('app'), ...sourceFiles('client'), ...sourceFiles('src')];
    const barrel = files.filter(file => readFileSync(file, 'utf8').includes("from 'lucide-react-native'"));
    expect(barrel).toEqual([]);
    const direct = files.reduce(
      (count, file) => count + (readFileSync(file, 'utf8').match(/from 'lucide-react-native\/icons\//g)?.length ?? 0),
      0,
    );
    expect(direct).toBeGreaterThan(250);
  });

  it('loads the emoji picker and dataset only when the picker opens', () => {
    const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
    expect(overlay).not.toContain("from './EmojiReactionPicker'");
    expect(overlay).not.toContain('emojiData');
    expect(overlay).not.toContain("from '../src/lib/emojiReactions'");
    expect(overlay).toContain("import('./EmojiReactionPicker')");
    expect(overlay).toContain("from '../src/lib/emojiReactionPrefs'");
    expect(overlay).toContain('cachedEmojiPicker');
    expect(overlay).toContain('Loading emoji reactions');
    const prefs = readFileSync('src/lib/emojiReactionPrefs.ts', 'utf8');
    expect(prefs).not.toContain('emojiData');
    const search = readFileSync('src/lib/emojiReactions.ts', 'utf8');
    expect(search).toContain("from './emojiReactionPrefs'");
  });
});
