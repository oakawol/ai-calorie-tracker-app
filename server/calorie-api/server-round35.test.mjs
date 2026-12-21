import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  minimalExifTiff, parseExifOrientation, stripImageMetadataBuffer,
  tiffHasSensitiveMetadata,
} from './image-metadata.mjs';
import { buildWeeklyReport, makeReportPdf, reportLines } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

function pngChunk(type, payload) {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(type, 4, 'ascii');
  payload.copy(chunk, 8);
  return chunk;
}

function pngWith(chunks) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...chunks,
    pngChunk('IDAT', Buffer.from([1, 2, 3, 4])),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

test('round35 png allowlist drops private and unknown ancillary chunks', () => {
  const png = pngWith([
    pngChunk('prVt', Buffer.from('GPSSECRET')),
    pngChunk('vpAg', Buffer.from('GPSSECRET')),
    pngChunk('tIME', Buffer.from([0x07, 0xe8, 1, 1, 0, 0, 0])),
    pngChunk('gAMA', Buffer.from([0, 0, 0xaf, 0xc8])),
  ]);
  const result = stripImageMetadataBuffer(png, 'image/png');
  assert.ok(result);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  assert.ok(result.buffer.includes(Buffer.from('gAMA')));
  assert.deepEqual(result.removed, ['prVt', 'vpAg', 'tIME']);
});

test('round35 png unknown critical chunk stays unparsed', () => {
  const png = pngWith([pngChunk('ABCD', Buffer.from('GPSSECRET'))]);
  assert.equal(stripImageMetadataBuffer(png, 'image/png'), null);
});

test('round35 png exif orientation survives as a minimal block only', () => {
  const dirty = Buffer.concat([minimalExifTiff(6), Buffer.from('GPSSECRET')]);
  const png = pngWith([pngChunk('eXIf', dirty)]);
  const result = stripImageMetadataBuffer(png, 'image/png');
  assert.ok(result);
  assert.equal(result.orientation, 6);
  assert.ok(!result.buffer.includes(Buffer.from('GPSSECRET')));
  const at = result.buffer.indexOf(Buffer.from('eXIf'));
  assert.ok(at > 0);
  const length = result.buffer.readUInt32BE(at - 4);
  assert.equal(parseExifOrientation(result.buffer.subarray(at + 4, at + 4 + length)), 6);
});

function tiffWith(entries, extra = Buffer.alloc(0)) {
  const head = Buffer.alloc(8);
  head.write('II', 0, 'ascii');
  head.writeUInt16LE(42, 2);
  head.writeUInt32LE(8, 4);
  const ifd = Buffer.alloc(2 + entries.length * 12 + 4);
  ifd.writeUInt16LE(entries.length, 0);
  entries.forEach(([tag, type, count, value], index) => {
    const at = 2 + index * 12;
    ifd.writeUInt16LE(tag, at);
    ifd.writeUInt16LE(type, at + 2);
    ifd.writeUInt32LE(count, at + 4);
    ifd.writeUInt32LE(value, at + 8);
  });
  return Buffer.concat([head, ifd, extra]);
}

test('round35 tiff allowlist flags private tags and clean structure passes', () => {
  const clean = tiffWith([[256, 4, 1, 32], [257, 4, 1, 24], [274, 3, 1, 1], [305, 2, 4, 0]]);
  assert.equal(tiffHasSensitiveMetadata(clean), false);
  const privateTag = tiffWith([[256, 4, 1, 32], [65000, 7, 4, 0]]);
  assert.equal(tiffHasSensitiveMetadata(privateTag), true);
  const camera = tiffWith([[256, 4, 1, 32], [272, 2, 4, 0]]);
  assert.equal(tiffHasSensitiveMetadata(camera), true);
});

test('round35 tiff subifd tags are walked', () => {
  // Main IFD at 8 with one SubIFD pointer to a second IFD after it.
  const main = tiffWith([[256, 4, 1, 32], [330, 4, 1, 8 + 2 + 24 + 4]]);
  const subHead = Buffer.alloc(2 + 24 + 4);
  subHead.writeUInt16LE(2, 0);
  subHead.writeUInt16LE(256, 2);
  subHead.writeUInt16LE(4, 4);
  subHead.writeUInt32LE(1, 6);
  subHead.writeUInt32LE(16, 10);
  subHead.writeUInt16LE(34853, 14);
  subHead.writeUInt16LE(4, 16);
  subHead.writeUInt32LE(1, 18);
  subHead.writeUInt32LE(0, 22);
  assert.equal(tiffHasSensitiveMetadata(Buffer.concat([main, subHead])), true);

  const cleanSub = Buffer.from(subHead);
  cleanSub.writeUInt16LE(257, 14);
  assert.equal(tiffHasSensitiveMetadata(Buffer.concat([main, cleanSub])), false);

  const broken = tiffWith([[330, 4, 1, 9999]]);
  assert.equal(tiffHasSensitiveMetadata(broken), null);
});

const range = { start: '2026-12-14', end: '2026-12-20' };
const diaryWith = logs => ({
  profile: { displayName: 'Friend', waterGoalMl: 2500 },
  goals: { calories: 2000, protein: 100, carbs: 250, fat: 60, waterMl: 2500 },
  logs,
  waterLogs: [{ date: '2026-12-14', amountMl: 1000 }],
});

test('round35 weekly home meal micros come from ingredients', () => {
  const report = buildWeeklyReport(diaryWith([{
    date: '2026-12-14',
    name: 'Ghar ka khana',
    serving: '2 roti, 1 katori dal',
    scanFoodType: 'home_meal',
    macros: { calories: 420, protein: 16, carbs: 65, fat: 11 },
    ingredients: [
      { name: 'Roti', quantity: '2 roti', estimated_calories: 210, protein_g: 6, carbs_g: 36, fat_g: 2, fiber_g: 4, sugar_g: 1 },
      { name: 'Dal tadka', quantity: '1 katori', estimated_calories: 210, protein_g: 10, carbs_g: 29, fat_g: 9, fiber_g: 4, sugar_g: 1 },
    ],
  }]), range);
  assert.equal(report.microMatched, 1);
  // Stored ingredient fiber and sugar sum to the whole meal.
  assert.equal(report.micros.fiber_g, 8);
  assert.equal(report.micros.sugar_g, 2);
  const fiberRow = report.microRows.find(row => row.key === 'fiber_g');
  assert.equal(fiberRow.coveragePct, 100);
  // Catalogue ingredient matches fill vitamins the meal never stored.
  const ironRow = report.microRows.find(row => row.key === 'iron_mg');
  assert.equal(ironRow.known, true);
  assert.ok(ironRow.value > 0);
  assert.equal(ironRow.coveragePct, 100);
});

test('round35 weekly home meal unknown parts stay partial and unknown', () => {
  const report = buildWeeklyReport(diaryWith([{
    date: '2026-12-14',
    name: 'Ghar ka khana',
    serving: '2 roti and mystery sabzi',
    scanFoodType: 'home_meal',
    macros: { calories: 420, protein: 16, carbs: 65, fat: 11 },
    ingredients: [
      { name: 'Roti', quantity: '2 roti', estimated_calories: 210, protein_g: 6, carbs_g: 36, fat_g: 2 },
      { name: 'Mystery sabzi', quantity: 'some', estimated_calories: 210, protein_g: 10, carbs_g: 29, fat_g: 9 },
    ],
  }]), range);
  const ironRow = report.microRows.find(row => row.key === 'iron_mg');
  assert.equal(ironRow.known, true);
  assert.equal(ironRow.partial, true);
  assert.ok(ironRow.coveragePct < 100);
  // A gram quantity cannot scale a catalogue serving, so it stays unknown.
  const gramReport = buildWeeklyReport(diaryWith([{
    date: '2026-12-14',
    name: 'Ghar ka khana',
    serving: '1 plate',
    scanFoodType: 'home_meal',
    macros: { calories: 420, protein: 16, carbs: 65, fat: 11 },
    ingredients: [
      { name: 'Roti', quantity: '70 g', estimated_calories: 210, protein_g: 6, carbs_g: 36, fat_g: 2 },
    ],
  }]), range);
  assert.equal(gramReport.microRows.find(row => row.key === 'iron_mg').known, false);
});

test('round35 weekly food water counts in hydration with unknown coverage', () => {
  const report = buildWeeklyReport(diaryWith([
    {
      date: '2026-12-14', name: 'Dal', serving: '1 katori',
      macros: { calories: 200, protein: 10, carbs: 25, fat: 5 }, waterMl: 300,
    },
    {
      date: '2026-12-14', name: 'Roti', serving: '2 roti',
      macros: { calories: 200, protein: 6, carbs: 36, fat: 2 },
    },
  ]), range);
  assert.equal(report.totals.waterMl, 1000);
  assert.equal(report.totals.foodWaterMl, 300);
  assert.equal(report.totals.hydrationMl, 1300);
  assert.equal(report.totals.foodWaterCoveragePct, 50);
  assert.equal(report.totals.hydrationIsFloor, true);
  const day = report.days[0];
  assert.equal(day.hydrationMl, 1300);
  assert.equal(day.hydrationIsFloor, true);
  const lines = reportLines(report).join('\n');
  assert.match(lines, /Water in food: at least 300 ml, 50 percent coverage/);
  assert.match(lines, /Hydration: at least 1300 ml this week, some water is unknown/);
  assert.ok(!lines.includes('—'));
});

test('round35 weekly hydration exact only with full known coverage', () => {
  const diary = diaryWith([{
    date: '2026-12-14', name: 'Dal', serving: '1 katori',
    macros: { calories: 200, protein: 10, carbs: 25, fat: 5 }, waterMl: 300,
  }]);
  diary.waterLogs = range && Array.from({ length: 7 }, (_, index) => ({
    date: `2026-12-${14 + index}`, amountMl: 2000,
  }));
  const report = buildWeeklyReport(diary, range);
  assert.equal(report.totals.foodWaterCoveragePct, 100);
  assert.equal(report.totals.hydrationMl, 14300);
  assert.equal(report.totals.hydrationIsFloor, false);
});

test('round35 weekly report logo stays embedded and unchanged', () => {
  const report = buildWeeklyReport(diaryWith([]), range);
  const pdf = makeReportPdf(report);
  assert.ok(pdf.includes(Buffer.from('/Logo')));
  assert.ok(pdf.includes(Buffer.from('/Subtype /Image')));
  const source = fs.readFileSync(path.join(here, 'report.mjs'), 'utf8');
  assert.match(source, /import \{ APP_LOGO_PDF \} from '\.\/app-logo\.mjs';/);
  assert.match(source, /assemblePdf\(streams, \{ logo: true \}\)/);
});

test('round35 backup follows a root link and archives real files', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round35-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const realPhotos = path.join(dir, 'real-photos');
  const realChat = path.join(dir, 'real-chat');
  fs.mkdirSync(realPhotos);
  fs.mkdirSync(realChat);
  fs.writeFileSync(path.join(realPhotos, 'meal.txt'), 'real photo bytes');
  fs.writeFileSync(path.join(realChat, 'chat.txt'), 'real chat bytes');
  fs.symlinkSync(path.join(dir, 'outside-secret.txt'), path.join(realPhotos, 'linked.txt'));
  fs.writeFileSync(path.join(dir, 'outside-secret.txt'), 'never archive me');
  const photoLink = path.join(dir, 'photos');
  const chatLink = path.join(dir, 'chat-media');
  fs.symlinkSync(realPhotos, photoLink);
  fs.symlinkSync(realChat, chatLink);
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE t (id INTEGER)');
  db.close();
  const backupDir = path.join(dir, 'backups');
  execFileSync(process.execPath, [path.join(here, 'backup.mjs')], {
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PHOTO_DIR: photoLink,
      CHAT_MEDIA_DIR: chatLink,
      BACKUP_DIR: backupDir,
    },
    timeout: 60000,
  });
  const archive = fs.readdirSync(backupDir).find(name => name.endsWith('.tar.gz'));
  assert.ok(archive);
  const listing = execFileSync('/usr/bin/tar', ['-tzf', path.join(backupDir, archive)], { encoding: 'utf8' });
  assert.match(listing, /photos\/meal\.txt/);
  assert.match(listing, /chat-media\/chat\.txt/);
  assert.ok(!listing.includes('linked.txt'));
  const meal = execFileSync('/usr/bin/tar', ['-xzOf', path.join(backupDir, archive), './photos/meal.txt'], { encoding: 'utf8' });
  assert.equal(meal, 'real photo bytes');
});

test('round35 backup broken root link fails instead of empty archive', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'round35-backup-broken-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE t (id INTEGER)');
  db.close();
  const photoLink = path.join(dir, 'photos');
  fs.symlinkSync(path.join(dir, 'gone'), photoLink);
  assert.throws(() => execFileSync(process.execPath, [path.join(here, 'backup.mjs')], {
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PHOTO_DIR: photoLink,
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      BACKUP_DIR: path.join(dir, 'backups'),
    },
    timeout: 60000,
    stdio: 'pipe',
  }));
});

// Round35 packet fixes. Luna extraction first, one Exa
// search, then Open Food Facts only. Unknown stays unknown,
// printed label values win over search, and the printed
// logo identity is exact.
import {
  cleanPacketSearchCandidate as r35Clean,
  mergeMixedPacketComponentEstimate as r35MergeMixed,
  mergePacketSearchEstimate as r35Merge,
  normalizePacketText as r35Normalize,
  openFoodFactsCandidate as r35Off,
  packetCandidateWithSourceEvidence as r35Evidence,
  packetComponentName as r35ComponentName,
  packetIdentityMatches as r35Identity,
  packetSearchQuery as r35Query,
} from './packet-search.mjs';
import { identityRescueKey as r35RescueKey } from './server-round23.mjs';

const r35ServerSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const r35Candidate = (overrides = {}) => r35Clean({
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Masala Munch',
  variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  pack_weight_g: 56.2,
  serving_size_g: 28.1,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
  },
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
  ...overrides,
});
const r35Estimate = {
  brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
};
const r35Item = (snippet, title = 'Kurkure Masala Munch 56.2 g MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const r35Per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const r35PerPack = 'energy 292 kcal protein 3.8 g carbohydrate 33.3 g fat 16 g';
const r35Proves = (snippet, title) =>
  Boolean(r35Evidence(r35Candidate(), [r35Item(snippet, title)], r35Estimate));

test('round35 packet serving basis headings name their basis', () => {
  assert.equal(r35Proves(`Nutrition per 100 g: ${r35Per100}`), true);
  assert.equal(r35Proves(`Pack nutrition: ${r35PerPack}`), true);
  assert.equal(r35Proves(`Serving nutrition (56.2 g): ${r35PerPack}`), true);
  assert.equal(r35Proves(`Per container: ${r35PerPack}`), true);
  // Serving and pack headings never prove per 100 g values.
  for (const heading of [
    '28.1 g serving:', 'Serving nutrition:', 'Pack nutrition:',
    'Nutrition per-serving:', 'Nutrition / serving:', 'Per piece:',
  ]) {
    assert.equal(r35Proves(`${heading} ${r35Per100}`), false, heading);
  }
});

test('round35 packet nutrient serving gross shipping weight never prove pack', () => {
  for (const title of [
    'Kurkure Masala Munch gross weight 56.2 g MRP Rs 20',
    'Kurkure Masala Munch shipping weight 56.2 g MRP Rs 20',
    'Kurkure Masala Munch protein 56.2 g MRP Rs 20',
    'Kurkure Masala Munch 56.2 g per serving MRP Rs 20',
    'Kurkure Masala Munch 56.2 g serving MRP Rs 20',
    'Kurkure Masala Munch 56.2 g gross weight MRP Rs 20',
  ]) {
    assert.equal(r35Proves(`Nutrition per 100 g: ${r35Per100}`, title), false, title);
  }
  assert.equal(r35Proves(
    `Nutrition per 100 g: ${r35Per100}`,
    'Kurkure Masala Munch net weight 56.2 g MRP Rs 20',
  ), true);
});

test('round35 packet printed needs flag wins and search fail keeps printed', () => {
  const printed = {
    food_type: 'back_label', needs_pack_weight: true,
    brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_grams: 56.2, serving_grams: 56.2,
    serving_description: '1 pack (56.2 g)',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, confidence: 'high', source_badges: ['back_label'],
  };
  const merged = r35Merge(printed, r35Candidate(), 'photo');
  // Printed core and fiber win, search fills only missing sugar.
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.sugar_g, 1.9);
  assert.equal(merged.needs_pack_weight, undefined);
  // A complete printed label finishes with no search even
  // when the model still flagged needs_pack_weight, and a
  // failed search keeps the printed known values.
  assert.match(r35ServerSource, /const printedLabel = kind !== 'voice' && !isIdentityRescuePlaceholder\(estimate\) && \(/);
  assert.doesNotMatch(r35ServerSource, /printedLabel = kind !== 'voice' && estimate\.needs_pack_weight !== true/);
  assert.match(r35ServerSource, /const printedBackLabel = kind === 'photo'/);
});

test('round35 packet specific token subset never matches', () => {
  const subset = r35Candidate({
    brand: 'Tata Sampann', product_name: 'Dal',
    variant: undefined, price_inr: undefined,
  });
  assert.equal(r35Identity({
    brand: 'Tata Sampann', food_name: 'Tata Sampann Moong Dal', claims: [],
  }, subset), false);
  const exact = r35Candidate({
    brand: 'Tata Sampann', product_name: 'Moong Dal',
    variant: undefined, price_inr: undefined,
  });
  assert.equal(r35Identity({
    brand: 'Tata Sampann', food_name: 'Tata Sampann Moong Dal', claims: [],
  }, exact), true);
  // A generic estimate can still be completed by the
  // specific candidate.
  assert.equal(r35Identity({
    brand: 'Tata Sampann', food_name: 'Tata Sampann Dal', claims: [],
  }, exact), true);
});

test('round35 packet sale per serving slash price never prove printed price', () => {
  for (const priceText of [
    'sale price Rs 20', 'offer price Rs 20', 'selling price Rs 20',
    'discounted price Rs 20', 'Rs 20 per serving', 'Rs 20/serving',
    'Rs 20/piece', 'price per serving Rs 20',
  ]) {
    assert.equal(r35Proves(
      `Nutrition per 100 g: ${r35Per100}`,
      `Kurkure Masala Munch 56.2 g ${priceText}`,
    ), false, priceText);
  }
  assert.equal(r35Proves(
    `Nutrition per 100 g: ${r35Per100}`,
    'Kurkure Masala Munch 56.2 g MRP Rs 20',
  ), true);
  assert.equal(r35Proves(
    `Nutrition per 100 g: ${r35Per100}`,
    'Kurkure Masala Munch 56.2 g Rs 20 per pack',
  ), true);
});

test('round35 packet approx roughly near plus minus slash never exact', () => {
  for (const energy of [
    'roughly energy 519 kcal', 'energy roughly 519 kcal',
    'energy near 519 kcal', 'energy ±519 kcal',
    'energy +/- 519 kcal', 'energy 519 ± 5 kcal',
    'energy 519 +/- 5 kcal',
  ]) {
    assert.equal(r35Proves(
      `Nutrition per 100 g: ${energy} protein 6.7 g carbohydrate 59.3 g fat 28.5 g`,
    ), false, energy);
  }
  assert.equal(r35Proves(`Nutrition per 100 g: ${r35Per100}`), true);
});

test('round35 packet OFF empty brands tags serving larger pack sodium string', () => {
  const off = r35Off({
    code: '12345678', product_name: 'Masala Munch',
    brands: [], brands_tags: ['en:kurkure'],
    quantity: '56.2 g', serving_size: '100 g',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5, sodium_100g: '0.8',
    },
  });
  assert.equal(off.brand, 'kurkure');
  // A serving larger than the pack stays unknown, the exact
  // core candidate stands, and string sodium is known.
  assert.equal(off.serving_size_g, undefined);
  assert.equal(off.nutrition_per_100g.sodium_mg, 800);
  const saltString = r35Off({
    code: '12345678', product_name: 'Masala Munch',
    brands: '', brands_tags: ['en:kurkure'], quantity: '56.2 g',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5, salt_100g: '2',
    },
  });
  assert.equal(saltString.nutrition_per_100g.sodium_mg, 800);
});

test('round35 packet M&M possessive cache query joined identity', () => {
  assert.equal(r35Normalize("M&M's Peanut"), 'mm peanut');
  assert.equal(r35Normalize('M&Ms Peanut'), 'mm peanut');
  assert.equal(r35Normalize('MM Peanut'), 'mm peanut');
  const candidate = r35Candidate({
    brand: 'MM', product_name: 'Peanut',
    variant: undefined, price_inr: undefined,
  });
  assert.equal(r35Identity({
    brand: "M&M's", food_name: "M&M's Peanut", claims: [],
  }, candidate), true);
  // One cache and rescue identity, and the query names the
  // joined brand once inside the food name.
  assert.equal(
    r35RescueKey({ brand: "M&M's", food_name: "M&M's Peanut" }),
    r35RescueKey({ brand: 'MM', food_name: 'MM Peanut' }),
  );
  assert.equal(r35Query({ brand: 'MM', food_name: "M&M's Peanut" }), "M&M's Peanut");
  assert.match(r35ServerSource, /packetCacheIdentityText\(estimate\.brand\)/);
});

test('round35 packet negative cache conflict malformed extraction safe', () => {
  // Ambiguous Open Food Facts listings and a malformed Luna
  // extraction are never proof there is no exact pack, so
  // neither writes a negative cache entry. One Exa search
  // still runs before Open Food Facts, Luna first.
  assert.match(r35ServerSource, /if \(picked\.conflict\) return \{ candidate: null, providerError: true \};/);
  assert.match(r35ServerSource, /malformed_extraction/);
  assert.match(r35ServerSource, /typeof parsed\.exact_match !== 'boolean'/);
  assert.match(r35ServerSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\);/);
  const exaAt = r35ServerSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = r35ServerSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  const extraction = r35ServerSource.slice(r35ServerSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  assert.match(r35ServerSource, /packetSearchOnce: null/);
});

test('round35 packet mixed component identity ingredient name dedupe', () => {
  const mixed = {
    food_type: 'mixed', brand: 'Kurkure',
    food_name: 'Kurkure Masala Munch with dal',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    needs_pack_weight: true, estimated_calories: 442,
    protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5, confidence: 'medium',
    ingredients: [
      {
        name: 'Kurkure style homemade chips', quantity: '30 g',
        source: 'AI estimate', estimated_calories: 150,
        protein_g: 2, carbs_g: 20, fat_g: 7, fiber_g: 1, sugar_g: 0.5,
      },
      {
        name: 'Kurkure Masala Munch', quantity: '1 pack',
        source: 'AI estimate', estimated_calories: 292,
        protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      },
      {
        name: 'Dal', quantity: '1 bowl', source: 'AI estimate',
        estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5,
        fiber_g: 3, sugar_g: 1,
      },
    ],
  };
  // The ingredient naming the printed variant is the packet
  // component, never the first brand word lookalike.
  assert.equal(r35ComponentName(mixed), 'Kurkure Masala Munch');
  const candidate = r35Candidate({ product_name: 'Kurkure Masala Munch' });
  const merged = r35MergeMixed(mixed, candidate, 'photo');
  assert.equal(merged.ingredients[1].estimated_calories, 292);
  // The exact ingredient name carries brand and variant once.
  assert.equal(merged.ingredients[1].name, 'Kurkure Masala Munch');
  assert.equal(merged.ingredients[0].name, 'Kurkure style homemade chips');
});

// Round 35 chat findings, appended: join nickname collision
// fallback, finished rematch opponent left, OG apostrophe,
// edit mention badge, secret exact.
test('round35 chat join nickname collision fallback', async () => {
  const { joinNicknameFallback } = await import('./server-round16.mjs');
  const members = [
    { user_id: 'a', display_name: 'Sam', nickname: null },
    { user_id: 'b', display_name: 'Jo', nickname: 'Sam 2' },
    { user_id: 'c', display_name: 'Bee', nickname: 'Bestie' },
  ];
  assert.equal(joinNicknameFallback('Aviral', members), null);
  assert.equal(joinNicknameFallback('sam', members), 'sam 3');
  assert.equal(joinNicknameFallback('Bestie', members), 'Bestie 2');
  assert.equal(joinNicknameFallback('Everyone', members), 'Everyone 2');
  assert.equal(joinNicknameFallback('everyone', []), 'everyone 2');
  const long = joinNicknameFallback('x'.repeat(40), [
    { user_id: 'a', display_name: 'x'.repeat(40), nickname: null },
  ]);
  assert.equal(long.length, 40);
  assert.match(long, / 2$/);
  const source = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
  assert.match(source, /joinNicknameFallback\(joinName, roomMembers\(room\.id\)\)/);
  assert.match(source, /joinNicknameFallback\(creatorName, \[\]\)/);
});

test('round35 chat finished rematch opponent left', async () => {
  const {
    abandonChatGameForUser, applyChatGameAction, createChatGame,
  } = await import('./chat-games.mjs');
  const invited = createChatGame({ gameType: 'dice', hostId: 'user-1', hostName: 'One', at: 1000 });
  const finished = {
    ...invited, status: 'finished', guestId: 'user-2', guestName: 'Two',
    winner: 'host', rematchRequestedBy: null,
  };
  assert.throws(
    () => applyChatGameAction(finished, {
      userId: 'user-1', action: { type: 'rematch', expectedVersion: finished.version },
      at: 2000, memberIds: ['user-1', 'user-3'],
    }),
    /left this room/,
  );
  const requested = applyChatGameAction(finished, {
    userId: 'user-1', action: { type: 'rematch', expectedVersion: finished.version },
    at: 2000, memberIds: ['user-1', 'user-2'],
  });
  assert.equal(requested.rematchRequestedBy, 'host');
  const left = abandonChatGameForUser(requested, 'user-2', 3000, ['user-1']);
  assert.equal(left.status, 'finished');
  assert.equal(left.winner, 'host');
  assert.equal(left.rematchRequestedBy, null);
  assert.equal(left.leftBy, 'guest');
  const source = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
  assert.match(source, /game_json LIKE '%"status":"finished"%'/);
});

test('round35 chat OG apostrophe quote aware attributes', async () => {
  const { parseLinkPreviewHtml } = await import('./link-preview.mjs');
  const preview = parseLinkPreviewHtml(
    `<meta property="og:title" content="It's a great day">
     <meta content='Say "hi" now' property="og:description">
     <meta property="og:site_name" content="O'Brien News">
     <meta property="og:image" content="https://example.com/it's.jpg">`,
    'https://example.com/page',
  );
  assert.equal(preview.title, "It's a great day");
  assert.equal(preview.description, 'Say "hi" now');
  assert.equal(preview.siteName, "O'Brien News");
  assert.equal(preview.imageUrl, "https://example.com/it's.jpg");
  const angled = parseLinkPreviewHtml(
    '<meta property="og:title" content="Score 3 > 2, it\'s over">',
    'https://example.com/page',
  );
  assert.equal(angled.title, "Score 3 > 2, it's over");
});

test('round35 chat secret exact text stays', () => {
  const source = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
  assert.match(source, /const SECRET_NOTIFICATION_TEXT = 'Check your steps\.';/);
});

test('round35 chat join fallback and edit mention badge integration', async t => {
  const { spawn } = await import('node:child_process');
  const crypto = (await import('node:crypto')).default;
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  const tokens = {
    'user-1': 'round35-chat-token-one',
    'user-2': 'round35-chat-token-two',
    'user-3': 'round35-chat-token-three',
    'user-4': 'round35-chat-token-four',
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorie-api-round35-chat-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  const now = Date.now();
  for (const [userId, token] of Object.entries(tokens)) {
    db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(userId, `${userId}@example.com`, now);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), userId, now + 86400000, now);
  }
  db.close();
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'food-sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'round35-chat-test-secret-0123456789abcdef',
      GEMINI_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '', POLLINATIONS_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let attempt = 0; attempt < 50 && !up; attempt += 1) {
    try {
      const res = await fetch(`${base}/health`);
      up = res.ok;
    } catch { /* not up yet */ }
    if (!up) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(up, true);
  const call = async (token, method, route, body) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  const created = await call(tokens['user-1'], 'POST', '/rooms', { name: 'Round35 chat room', displayName: 'Sam' });
  assert.equal(created.status, 201);
  const room = created.body.room;

  let res = await call(tokens['user-2'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Sam' });
  assert.equal(res.status, 200);
  let member = res.body.room.members.find(item => item.userId === 'user-2');
  assert.equal(member.displayName, 'Sam');
  assert.equal(member.nickname, 'Sam 2');

  res = await call(tokens['user-3'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Everyone' });
  assert.equal(res.status, 200);
  member = res.body.room.members.find(item => item.userId === 'user-3');
  assert.equal(member.displayName, 'Everyone');
  assert.equal(member.nickname, 'Everyone 2');

  res = await call(tokens['user-4'], 'POST', '/rooms/join', { code: room.inviteCode, displayName: 'Sam' });
  assert.equal(res.status, 200);
  member = res.body.room.members.find(item => item.userId === 'user-4');
  assert.equal(member.nickname, 'Sam 3');

  const sent = await call(tokens['user-2'], 'POST', `/rooms/${room.id}/messages`, {
    kind: 'text', text: 'hello room',
  });
  assert.equal(sent.status, 201);
  const messageId = sent.body.message.id;
  let rooms = await call(tokens['user-1'], 'GET', '/rooms');
  assert.equal(rooms.body.rooms[0].unread, 1);
  assert.equal(rooms.body.rooms[0].mentionUnread, 0);

  res = await call(tokens['user-2'], 'PUT', `/rooms/${room.id}/messages/${messageId}`, {
    text: 'hello @everyone',
  });
  assert.equal(res.status, 200);
  rooms = await call(tokens['user-1'], 'GET', '/rooms');
  assert.equal(rooms.body.rooms[0].unread, 1);
  assert.equal(rooms.body.rooms[0].mentionUnread, 1);

  res = await call(tokens['user-2'], 'PUT', `/rooms/${room.id}/messages/${messageId}`, {
    text: 'hello room again',
  });
  assert.equal(res.status, 200);
  rooms = await call(tokens['user-1'], 'GET', '/rooms');
  assert.equal(rooms.body.rooms[0].unread, 1);
  assert.equal(rooms.body.rooms[0].mentionUnread, 0);
});
