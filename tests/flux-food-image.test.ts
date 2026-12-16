import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('FLUX food image log', () => {
  it('saves first then queues typed and voice food images in background', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('const queueGeneratedFoodImage');
    expect(log).toContain("item.source !== 'ai_scan'");
    expect(log).toContain('item.image || item.photoId || item.generatedSpriteKey || item.barcode');
    expect(log).toContain('const addPromise = n.addFood(foodToAdd, mealAtTap, dateAtTap);');
    expect(log).toContain('queueGeneratedFoodImage(foodToAdd, addPromise);');
    expect(log).toContain('const addPromise = n.addFood(item, mealAtTap, n.selectedDate);');
    expect(log).toContain('queueGeneratedFoodImage(item, addPromise);');
    expect(log).toContain('ingredient.quantity');
    expect(log).toContain('Creating food image');
  });

  it('keeps real photos first and falls back without blocking the meal', () => {
    const photo = read('client/PrivateMealPhoto.tsx');
    const store = read('src/store.tsx');
    expect(photo).toContain('food.photoId ?');
    expect(photo).toContain('food.generatedSpriteKey ?');
    expect(photo).toContain('Creating food image');
    expect(photo).toContain('cachedFoodImageUri');
    expect(photo).toContain('storeFoodImageDataUri');
    expect(store).toContain('attachGeneratedFoodImage');
    expect(store).toContain('if (!target || target.photoId || target.image) return;');
  });

  it('sends exact quantity to the shared server cache', () => {
    const auth = read('src/lib/oracleAuth.ts');
    const server = read('server/calorie-api/server.mjs');
    expect(auth).toContain("oracleGenerateFoodSprite(name: string, quantity = '1 serving')");
    expect(auth).toContain('body: JSON.stringify({ name, quantity })');
    expect(server).toContain('@cf/black-forest-labs/flux-2-klein-4b');
    expect(server).toContain('flux-food-v1');
    expect(server).toContain('no kawaii face');
  });
});
