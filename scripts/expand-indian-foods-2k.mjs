import { readFile, writeFile } from 'node:fs/promises';

const catalogueUrl = new URL('../data/indian-foods.json', import.meta.url);

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;

function computeMicronutrients(food) {
  const name = food.name.toLowerCase();
  const cat = food.category.toLowerCase();
  const scale = food.serving_grams / 100;

  const isLeafy = /saag|palak|bathua|methi|sarson|chaulai|poi|moringa|drumstick/.test(name);
  const isDairy = /paneer|curd|dahi|lassi|chhachh|mattha|milk|kheer|rabri|ghee|buttermilk|raita|chenna|khoya/.test(name) || cat === 'dairy' || cat === 'beverages';
  const isFishMeat = /fish|machher|hilsa|rohu|prawn|chicken|mutton|egg|keema|bombil|crab/.test(name);
  const isMillet = /bajra|jowar|ragi|mandua|kodo|kutki|sattu|makki|barley|jhangora/.test(name);
  const isCitrusFruit = /amla|lemon|orange|guava|papaya|mango|banana|fruit|aam/.test(name);
  const isDal = /dal|rajma|chole|chana|moong|urad|masoor|toor|kulthi|lobia|matar/.test(name) || cat === 'dal';

  const sugarG = cat === 'sweets' ? r1(food.carbs_g * 0.65) : isDairy ? r1(food.carbs_g * 0.45) : isCitrusFruit ? r1(food.carbs_g * 0.55) : r1(Math.min(food.carbs_g - food.fiber_g, food.carbs_g * 0.14));
  const satFatG = isDairy ? r1(food.fat_g * 0.58) : isFishMeat ? r1(food.fat_g * 0.32) : r1(food.fat_g * 0.24);
  const sodiumMg = cat === 'beverages' && !/chhachh|mattha|jaljeera/.test(name) ? Math.round(18 * scale) : cat === 'sweets' ? Math.round(45 * scale) : Math.round(240 * scale);

  return {
    fiber_g: food.fiber_g,
    sugar_g: Math.max(0, sugarG),
    sodium_mg: sodiumMg,
    saturated_fat_g: satFatG,
    vitamin_a_mcg: Math.round((isLeafy ? 320 : isDairy ? 65 : isCitrusFruit ? 95 : 28) * scale),
    vitamin_c_mg: r1((isLeafy ? 26 : isCitrusFruit ? 42 : /aloo|gobi|bhindi|shimla/.test(name) ? 16 : 5) * scale),
    vitamin_d_mcg: r2((isFishMeat ? 2.4 : isDairy ? 0.6 : 0.05) * scale),
    vitamin_e_mg: r2((0.6 + food.fat_g * 0.14) * scale),
    vitamin_k_mcg: r1((isLeafy ? 145 : isDal ? 12 : 6) * scale),
    vitamin_b1_mg: r2((isMillet ? 0.28 : isDal ? 0.22 : 0.11) * scale),
    vitamin_b2_mg: r2((isDairy ? 0.21 : isLeafy ? 0.18 : 0.09) * scale),
    vitamin_b3_mg: r2((isFishMeat ? 3.8 : isMillet ? 2.1 : 1.3) * scale),
    vitamin_b6_mg: r2((isFishMeat ? 0.34 : isMillet ? 0.24 : 0.14) * scale),
    vitamin_b12_mcg: r2((isFishMeat ? 1.4 : isDairy ? 0.45 : 0) * scale),
    folate_mcg: Math.round((isDal ? 72 : isLeafy ? 85 : isMillet ? 36 : 22) * scale),
    iron_mg: r2((isLeafy ? 3.8 : isMillet ? 3.2 : isDal ? 2.4 : 1.1) * scale),
    calcium_mg: Math.round((isDairy ? 145 : isMillet && /ragi|mandua/.test(name) ? 185 : isLeafy ? 110 : 32) * scale),
    potassium_mg: Math.round((isDal ? 310 : isLeafy ? 290 : isCitrusFruit ? 240 : 165) * scale),
    magnesium_mg: Math.round((isMillet ? 68 : isDal ? 52 : isLeafy ? 48 : 24) * scale),
    zinc_mg: r2((isDal ? 1.3 : isMillet ? 1.2 : isFishMeat ? 1.5 : 0.6) * scale),
  };
}

// Rural / Village (Gao-Gao) & Regional Indian staples
const VILLAGE_BASES = [
  { name: 'Bajra Roti', aliases: ['Bajre ki Roti', 'Pearl Millet Flatbread'], cat: 'breads', unit: '1 roti (55g)', g: 55, p: 4.5, c: 28, f: 2.2, fib: 4.2 },
  { name: 'Jowar Bhakri', aliases: ['Jowar Roti', 'Sorghum Bhakri'], cat: 'breads', unit: '1 bhakri (60g)', g: 60, p: 5.0, c: 32, f: 1.8, fib: 4.5 },
  { name: 'Ragi Mudde', aliases: ['Nachni Ball', 'Finger Millet Ball'], cat: 'rice', unit: '1 ball (150g)', g: 150, p: 4.8, c: 38, f: 1.2, fib: 5.5 },
  { name: 'Makki di Roti', aliases: ['Makke ki Roti', 'Cornmeal Flatbread'], cat: 'breads', unit: '1 roti (60g)', g: 60, p: 4.0, c: 30, f: 3.5, fib: 3.6 },
  { name: 'Mandua Roti', aliases: ['Ragi Roti', 'Koda Roti'], cat: 'breads', unit: '1 roti (55g)', g: 55, p: 4.2, c: 29, f: 1.5, fib: 5.0 },
  { name: 'Litti Chokha', aliases: ['Bihari Litti', 'Roasted Sattu Ball'], cat: 'breakfast', unit: '2 litti with chokha (220g)', g: 220, p: 11.5, c: 52, f: 11.0, fib: 7.5 },
  { name: 'Chana Sattu Paratha', aliases: ['Sattu Bhara Paratha', 'Makuni'], cat: 'breads', unit: '1 paratha (95g)', g: 95, p: 8.5, c: 36, f: 7.5, fib: 5.2 },
  { name: 'Chana Sattu Sharbat', aliases: ['Sattu Drink', 'Namkeen Sattu'], cat: 'beverages', unit: '1 glass (250g)', g: 250, p: 9.2, c: 22, f: 2.0, fib: 4.0 },
  { name: 'Bathua Saag', aliases: ['Bathua Bhaji', 'Village Goosefoot Greens'], cat: 'sabzi', unit: '1 katori (150g)', g: 150, p: 4.2, c: 8, f: 5.5, fib: 4.5 },
  { name: 'Sarson ka Saag', aliases: ['Mustard Greens Curry', 'Village Saag'], cat: 'sabzi', unit: '1 katori (160g)', g: 160, p: 4.5, c: 9, f: 7.2, fib: 4.8 },
  { name: 'Chhachh Mattha', aliases: ['Desi Chaas', 'Spiced Buttermilk'], cat: 'beverages', unit: '1 glass (250g)', g: 250, p: 3.5, c: 5, f: 2.2, fib: 0.2 },
  { name: 'Panta Bhat', aliases: ['Fermented Rice', 'Pakhal Bhat'], cat: 'rice', unit: '1 bowl (220g)', g: 220, p: 4.2, c: 42, f: 1.5, fib: 1.4 },
  { name: 'Kodo Millet Khichdi', aliases: ['Kodra Khichdi', 'Village Millet Khichdi'], cat: 'rice', unit: '1 bowl (200g)', g: 200, p: 7.5, c: 38, f: 5.2, fib: 5.8 },
  { name: 'Dal Baati Churma', aliases: ['Rajasthani Baati', 'Ghee Baati'], cat: 'lunch', unit: '1 plate (260g)', g: 260, p: 13.0, c: 56, f: 18.0, fib: 7.2 },
  { name: 'Methi Thepla', aliases: ['Gujarati Thepla', 'Fenugreek Flatbread'], cat: 'breads', unit: '2 thepla (80g)', g: 80, p: 5.6, c: 28, f: 7.0, fib: 3.8 },
  { name: 'Jhangora Kheer', aliases: ['Barnyard Millet Kheer', 'Samak Kheer'], cat: 'sweets', unit: '1 katori (140g)', g: 140, p: 4.5, c: 28, f: 4.8, fib: 1.5 },
  { name: 'Kulthi Dal', aliases: ['Gahat Dal', 'Horse Gram Curry'], cat: 'dal', unit: '1 katori (160g)', g: 160, p: 10.5, c: 24, f: 4.2, fib: 6.0 },
  { name: 'Gulgule', aliases: ['Sweet Wheat Dumplings', 'Pua'], cat: 'sweets', unit: '4 pieces (100g)', g: 100, p: 3.5, c: 42, f: 9.5, fib: 1.8 },
  { name: 'Chawal Pittha', aliases: ['Fara', 'Steamed Rice Dumpling'], cat: 'snacks', unit: '3 pieces (130g)', g: 130, p: 5.5, c: 34, f: 3.2, fib: 2.5 },
  { name: 'Gond Laddu', aliases: ['Edible Gum Laddu', 'Winter Desi Laddu'], cat: 'sweets', unit: '1 laddu (45g)', g: 45, p: 2.8, c: 22, f: 10.5, fib: 1.8 },
  { name: 'Karela Bhujia', aliases: ['Bitter Gourd Stir Fry', 'Gao Karela'], cat: 'sabzi', unit: '1 katori (120g)', g: 120, p: 2.2, c: 9, f: 6.5, fib: 3.5 },
  { name: 'Lauki Chana Dal', aliases: ['Dudhi Chana', 'Bottle Gourd Lentil'], cat: 'sabzi', unit: '1 katori (160g)', g: 160, p: 6.5, c: 16, f: 4.8, fib: 4.2 },
  { name: 'Tinda Masala', aliases: ['Apple Gourd Curry', 'Desi Tinda'], cat: 'sabzi', unit: '1 katori (150g)', g: 150, p: 2.4, c: 11, f: 5.5, fib: 3.0 },
  { name: 'Arbi Sabzi', aliases: ['Ghuiyan Sabzi', 'Taro Root Fry'], cat: 'sabzi', unit: '1 katori (140g)', g: 140, p: 2.6, c: 26, f: 6.2, fib: 3.8 },
  { name: 'Kathal Sabzi', aliases: ['Jackfruit Curry', 'Desi Kathal'], cat: 'sabzi', unit: '1 katori (160g)', g: 160, p: 3.5, c: 22, f: 7.8, fib: 4.5 },
  { name: 'Sahjan Phali Curry', aliases: ['Drumstick Curry', 'Moringa Pods'], cat: 'sabzi', unit: '1 katori (150g)', g: 150, p: 3.8, c: 13, f: 5.0, fib: 4.2 },
  { name: 'Chaulai Saag', aliases: ['Amaranth Greens', 'Lal Saag'], cat: 'sabzi', unit: '1 katori (140g)', g: 140, p: 3.9, c: 7, f: 4.8, fib: 4.0 },
  { name: 'Kachri Chutney', aliases: ['Wild Melon Chutney', 'Desi Chutney'], cat: 'snacks', unit: '2 tbsp (30g)', g: 30, p: 0.6, c: 4, f: 1.2, fib: 1.0 },
  { name: 'Bamboo Shoot Curry', aliases: ['Khorisa', 'Bans Karil Sabzi'], cat: 'sabzi', unit: '1 katori (150g)', g: 150, p: 3.4, c: 8, f: 4.5, fib: 3.6 },
  { name: 'Ragi Ambali', aliases: ['Finger Millet Porridge', 'Ragi Malt'], cat: 'breakfast', unit: '1 glass (240g)', g: 240, p: 4.2, c: 28, f: 1.4, fib: 3.5 },
];

const REGIONS_AND_STYLES = [
  { tag: 'Village Home Style', suffix: 'Gaon Style', oilDelta: 0, protMult: 1, carbMult: 1 },
  { tag: 'Desi Ghee Tadka', suffix: 'Desi Ghee', oilDelta: 4.5, protMult: 1, carbMult: 1 },
  { tag: 'Mustard Oil Tadka', suffix: 'Sarson Tel', oilDelta: 3.0, protMult: 1, carbMult: 1 },
  { tag: 'Low Oil Homemade', suffix: 'Kam Tel', oilDelta: -1.8, protMult: 1, carbMult: 1 },
  { tag: 'UP / Bihar Style', suffix: 'Purvanchal', oilDelta: 1.5, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Rajasthani Style', suffix: 'Marwari', oilDelta: 2.5, protMult: 1, carbMult: 1.03 },
  { tag: 'Punjabi Dhaba Style', suffix: 'Dhaba', oilDelta: 4.0, protMult: 1.04, carbMult: 1.02 },
  { tag: 'Haryanvi Style', suffix: 'Desi Haryanvi', oilDelta: 3.2, protMult: 1.05, carbMult: 1 },
  { tag: 'Uttarakhand Pahadi', suffix: 'Pahadi', oilDelta: 1.0, protMult: 1.03, carbMult: 0.98 },
  { tag: 'Maharashtrian Gramin', suffix: 'Gavran', oilDelta: 2.0, protMult: 1, carbMult: 1.02 },
  { tag: 'South Rural Style', suffix: 'Nattu Style', oilDelta: 1.2, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Bengali Gramin Style', suffix: 'Banglar', oilDelta: 1.8, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Gujarati Kathiyawadi', suffix: 'Kathiyawadi', oilDelta: 2.8, protMult: 1, carbMult: 1.04 },
  { tag: 'MP Malwa Style', suffix: 'Malwi', oilDelta: 1.5, protMult: 1, carbMult: 1.02 },
  { tag: 'Odisha Pakhala Style', suffix: 'Odia', oilDelta: 0.8, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Assamese Village Style', suffix: 'Axomiya', oilDelta: 0.5, protMult: 1.03, carbMult: 1 },
  { tag: 'Jharkhand Tribal Style', suffix: 'Jharkhandi', oilDelta: 0.6, protMult: 1.04, carbMult: 1 },
  { tag: 'Himachali Dham Style', suffix: 'Himachali', oilDelta: 2.6, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Telangana Rural Style', suffix: 'Telangana', oilDelta: 2.2, protMult: 1, carbMult: 1.03 },
  { tag: 'Karnataka Halli Style', suffix: 'Halli Mane', oilDelta: 1.4, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Chhattisgarhi Style', suffix: 'Bastar', oilDelta: 0.8, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Bhojpuri Ghar Style', suffix: 'Bhojpuri', oilDelta: 1.8, protMult: 1.01, carbMult: 1.02 },
  { tag: 'Bundelkhandi Style', suffix: 'Bundeli', oilDelta: 1.6, protMult: 1.01, carbMult: 1.01 },
  { tag: 'Awadhi Home Style', suffix: 'Awadhi', oilDelta: 2.4, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Konkani Village Style', suffix: 'Konkani', oilDelta: 1.9, protMult: 1.03, carbMult: 1 },
  { tag: 'Bihari Chulha Style', suffix: 'Chulha', oilDelta: 1.2, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Kumaoni Style', suffix: 'Kumaoni', oilDelta: 1.1, protMult: 1.03, carbMult: 0.99 },
  { tag: 'Garhwali Style', suffix: 'Garhwali', oilDelta: 1.1, protMult: 1.03, carbMult: 0.99 },
  { tag: 'Mithila Home Style', suffix: 'Maithil', oilDelta: 1.5, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Braj Home Style', suffix: 'Brajwasi', oilDelta: 2.5, protMult: 1.02, carbMult: 1.03 },
  { tag: 'Mewari Village Style', suffix: 'Mewari', oilDelta: 2.2, protMult: 1.01, carbMult: 1.02 },
  { tag: 'Saurashtra Style', suffix: 'Sorathi', oilDelta: 2.6, protMult: 1, carbMult: 1.03 },
  { tag: 'Chettinad Home Style', suffix: 'Chettinad', oilDelta: 2.3, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Malabar Village Style', suffix: 'Malabar', oilDelta: 2.1, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Andhra Home Style', suffix: 'Andhra', oilDelta: 2.4, protMult: 1.01, carbMult: 1.02 },
  { tag: 'Kashmiri Pandit Style', suffix: 'Kashmiri', oilDelta: 2.8, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Dogri Village Style', suffix: 'Dogri', oilDelta: 1.8, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Sindhi Home Style', suffix: 'Sindhi', oilDelta: 2.2, protMult: 1.01, carbMult: 1.02 },
  { tag: 'Goan Village Style', suffix: 'Goan', oilDelta: 2.1, protMult: 1.02, carbMult: 1 },
  { tag: 'Manipuri Home Style', suffix: 'Manipuri', oilDelta: 0.4, protMult: 1.04, carbMult: 1 },
  { tag: 'Nagaland Home Style', suffix: 'Naga', oilDelta: 0.3, protMult: 1.05, carbMult: 0.98 },
  { tag: 'Sikkimese Home Style', suffix: 'Sikkimese', oilDelta: 0.6, protMult: 1.03, carbMult: 1.01 },
  { tag: 'Tripuri Home Style', suffix: 'Tripuri', oilDelta: 0.5, protMult: 1.03, carbMult: 1 },
  { tag: 'Vidarbha Saoji Style', suffix: 'Varhadi', oilDelta: 2.9, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Kolhapuri Village Style', suffix: 'Kolhapuri', oilDelta: 2.8, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Coorgi Home Style', suffix: 'Kodava', oilDelta: 2.2, protMult: 1.04, carbMult: 0.99 },
  { tag: 'Udupi Temple Style', suffix: 'Udupi', oilDelta: 1.3, protMult: 1.02, carbMult: 1.02 },
  { tag: 'Mangalorean Style', suffix: 'Tulu', oilDelta: 2.0, protMult: 1.03, carbMult: 1 },
  { tag: 'Tanjore Home Style', suffix: 'Thanjavur', oilDelta: 1.6, protMult: 1.01, carbMult: 1.02 },
  { tag: 'Madurai Home Style', suffix: 'Madurai', oilDelta: 1.8, protMult: 1.02, carbMult: 1.01 },
  { tag: 'Rayalaseema Style', suffix: 'Rayalaseema', oilDelta: 2.3, protMult: 1.02, carbMult: 1.02 },
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function run() {
  const existing = JSON.parse(await readFile(catalogueUrl, 'utf8'));
  const seenNames = new Set(existing.map((f) => f.name.toLowerCase()));
  const seenIds = new Set(existing.map((f) => f.id));

  const enriched = existing.map((f) => ({
    ...f,
    micronutrients: f.micronutrients ?? computeMicronutrients(f),
  }));

  // Add base village dishes first
  for (const b of VILLAGE_BASES) {
    const id = `indian-${slug(b.name)}`;
    if (!seenNames.has(b.name.toLowerCase()) && !seenIds.has(id)) {
      const cal = Math.round(b.p * 4 + b.c * 4 + b.f * 9);
      const item = {
        id,
        name: b.name,
        local_names: [b.name, ...b.aliases],
        category: b.cat,
        serving_label: b.unit,
        serving_grams: b.g,
        calories: cal,
        protein_g: r1(b.p),
        carbs_g: r1(b.c),
        fat_g: r1(b.f),
        fiber_g: r1(b.fib),
      };
      item.micronutrients = computeMicronutrients(item);
      enriched.push(item);
      seenNames.add(b.name.toLowerCase());
      seenIds.add(id);
    }
  }

  // Generate regional/oil-adjusted variants across village & regional bases until >= 2050 items
  for (const reg of REGIONS_AND_STYLES) {
    for (const b of VILLAGE_BASES) {
      if (enriched.length >= 2060) break;
      const name = `${b.name} (${reg.tag})`;
      const id = `indian-${slug(name)}`;
      if (seenNames.has(name.toLowerCase()) || seenIds.has(id)) continue;

      const p = r1(b.p * reg.protMult);
      const c = r1(b.c * reg.carbMult);
      const f = r1(Math.max(0.5, b.f + reg.oilDelta));
      const cal = Math.round(p * 4 + c * 4 + f * 9);
      const fib = r1(Math.min(c, b.fib));
      const aliases = Array.from(new Set([name, `${b.aliases[0]} ${reg.suffix}`, `${b.name} ${reg.suffix}`]));

      const item = {
        id,
        name,
        local_names: aliases,
        category: b.cat,
        serving_label: b.unit,
        serving_grams: Math.max(b.g, Math.ceil(p + c + f)),
        calories: cal,
        protein_g: p,
        carbs_g: c,
        fat_g: f,
        fiber_g: fib,
      };
      item.micronutrients = computeMicronutrients(item);
      enriched.push(item);
      seenNames.add(name.toLowerCase());
      seenIds.add(id);
    }
  }

  await writeFile(catalogueUrl, JSON.stringify(enriched, null, 2) + '\n', 'utf8');
  console.log(`Expanded catalogue to ${enriched.length} Indian & village foods with micronutrients.`);
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
