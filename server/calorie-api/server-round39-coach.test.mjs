import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

// Slice the real voice helpers out of the server source. The
// server file starts a server on import so it cannot load here.
async function voiceMealHelpers() {
  const { foodAliasSpans } = await import('./server-round24.mjs');
  const slice = (from, to) => {
    const start = serverSource.indexOf(from);
    const end = serverSource.indexOf(to, start);
    assert.ok(start >= 0 && end > start, from + ' .. ' + to);
    return serverSource.slice(start, end);
  };
  const code = [
    slice('const BAD_VOICE_WORDS', 'function cleanTranscript'),
    slice('const FOOD_ALIASES', '// True zero drinks only'),
    slice('function isTrueZeroDrink', 'class ScannerError'),
    slice('const round1 =', 'function macroCaloriesPlausible'),
    slice('function ingredientTotals', 'function normalizeEstimateIngredients'),
    slice('function formatQuantity', 'function assertFiberSugarKnownOrHonestlyUnknown'),
    'return { quantitiesForFood, ambiguousQuantityFoods, referenceVoiceMeal, voiceEstimateMismatch };',
  ].join('\n');
  return new Function('foodAliasSpans', code)(foodAliasSpans);
}

const rotiOnly = {
  food_name: 'Roti',
  serving_description: '2 roti',
  estimated_calories: 210,
  protein_g: 6,
  carbs_g: 44,
  fat_g: 2,
  confidence: 'high',
  ingredients: [
    { name: 'Roti', quantity: '2 roti', source: 'estimate', estimated_calories: 210, protein_g: 6, carbs_g: 44, fat_g: 2 },
  ],
};

test('round39 server negated egg is never required', async () => {
  const { quantitiesForFood, voiceEstimateMismatch } = await voiceMealHelpers();
  for (const transcript of [
    'egg nahi khaya sirf 2 roti khayi',
    'no egg only 2 roti',
    '2 roti without egg',
    'bina anda 2 roti khayi',
    'ande ke bina 2 roti khayi',
    'egg free 2 roti khayi',
    'egg aur paneer nahi khaya sirf 2 roti khayi',
    'no egg and paneer only 2 roti',
  ]) {
    assert.equal(voiceEstimateMismatch(transcript, rotiOnly), false, transcript);
  }
  const withEgg = {
    ...rotiOnly,
    food_name: 'Egg and Roti',
    serving_description: '1 egg and 2 roti',
    estimated_calories: 288,
    ingredients: [
      { name: 'Egg', quantity: '1 egg', source: 'estimate', estimated_calories: 78, protein_g: 6, carbs_g: 1, fat_g: 5 },
      ...rotiOnly.ingredients,
    ],
  };
  assert.equal(voiceEstimateMismatch('egg nahi khaya sirf 2 roti khayi', withEgg), true);
  assert.deepEqual(
    quantitiesForFood('2 egg nahi khaye 1 egg aur 2 roti khayi', 'egg'),
    [{ value: 1, unit: 'count' }],
  );
  assert.match(serverSource, /never include a negated food/);
});

test('round39 server reference meal skips a negated paneer', async () => {
  const { referenceVoiceMeal } = await voiceMealHelpers();
  const meal = referenceVoiceMeal('100 gram paneer nahi 2 banana khaye');
  assert.equal(meal.food_name, 'Banana');
  assert.equal(meal.serving_description, '2 medium banana');
  assert.equal(meal.ingredients.length, 1);
});
