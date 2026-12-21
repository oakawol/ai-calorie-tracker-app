import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeProduct } from '../shared/normalizeFood';
import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('round 46 fixes', () => {
  it('profile name cap and imperial weight range match reality', () => {
    expect(read('client/screens/ProfileScreen.tsx')).toContain('displayName.length > 100');
    expect(read('client/screens/ProgressScreen.tsx')).toContain('between 67 and 881 lb');
  });

  it('album banner claims once and own message syncs badge', () => {
    const notifications = read('src/services/chatNotifications.ts');
    expect(notifications).toContain('message.albumId');
    expect(notifications).toContain('claimSeenBanner(seenChatBanners, bannerKey, 500)');
    expect(read('client/ChatNotificationBridge.tsx')).toContain(
      'if (event.message.userId === capturedOwner) { scheduleBadgeSync(); return; }',
    );
  });

  it('search keeps total and cursor with a load older page', () => {
    const screen = read('client/screens/RoomChatScreen.tsx');
    expect(screen).toContain('total: result.searchTotal');
    expect(screen).toContain('Load older search results');
    expect(screen).toContain('roomMessages(roomId, cursor, query)');
  });

  it('media download and photo upload stream from file', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain('downloadRoomFile');
    expect(roomChat).toContain('roomMediaDownload');
    expect(roomChat).toContain('roomVideoDownload');
    expect(roomChat).not.toContain('new File(fileUri).arrayBuffer()');
    expect(read('src/lib/roomFileDownload.ts')).toContain('createDownloadResumable');
  });

  it('voice note uploads raw with waveform params', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain("params.set('voiceNote', '1')");
    expect(roomChat).toContain('voiceNote: true, waveform: entry.waveform');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('Uploading voice note');
  });

  it('printed serving basis survives unknown pack preview', () => {
    const food = foodFromScannerEstimate({
      food_type: 'back_label',
      food_name: 'Kurkure',
      serving_description: '1 serving (28.1 g)',
      estimated_calories: 146,
      protein_g: 1.9,
      carbs_g: 16.6,
      fat_g: 8,
      fiber_g: 1,
      sodium_mg: 181,
      serving_grams: 28.1,
      needs_pack_weight: true,
      confidence: 'medium',
      source_badges: ['back_label', 'unknown'],
    }, { packet: true });
    expect(food.serving).toBe('1 serving (28.1 g)');
    expect(food.servingGrams).toBe(28.1);
    expect(food.fiber).toBe(1);
    expect(food.sodiumMg).toBe(181);
    expect(food.nutritionPer100g?.calories).toBeGreaterThan(500);
  });

  it('exact merge marks missing fiber unknown and unproven printed core returns null', () => {
    const candidate = cleanPacketSearchCandidate({
      exact_match: true,
      brand: 'Kurkure',
      product_name: 'Masala Munch',
      variant: 'Masala Munch',
      price_inr: 20,
      claims: [],
      pack_weight_g: 56.2,
      serving_size_g: 28.1,
      nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, sugar_g: 3.4 },
      nutrition_per_pack: {
        calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, sugar_g: 1.9,
      },
      source_name: 'Blinkit',
      source_url: 'https://blinkit.com/prn/x/prid/1',
      confidence: 'high',
    }, [{ title: 'blinkit.com' }])!;
    const estimate = {
      food_type: 'packet',
      food_name: 'Kurkure Masala Munch',
      brand: 'Kurkure',
      product_variant: 'Masala Munch',
      price_inr: 20,
      serving_description: '1 pack',
      needs_pack_weight: true,
      estimated_calories: 104,
      protein_g: 1,
      carbs_g: 12,
      fat_g: 6,
      confidence: 'medium',
    } as never;
    const merged = mergePacketSearchEstimate(estimate, candidate, 'voice');
    expect(merged?.unknown_nutrients).toEqual(['fiber']);
    const contradictory = mergePacketSearchEstimate({
      ...(estimate as object),
      food_type: 'back_label',
      estimated_calories: 100,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      source_badges: ['back_label'],
    } as never, candidate, 'photo');
    expect(contradictory?.needs_pack_weight).toBe(true);
    expect(contradictory?.source_badges).not.toContain('web_search');
    expect(contradictory?.unknown_nutrients).toEqual(['fiber', 'sugar']);
  });

  it('barcode serving bigger than pack falls back to per 100g', () => {
    const food = normalizeProduct({
      product_name: 'Test Chips',
      quantity: '50 g',
      product_quantity: 50,
      product_quantity_unit: 'g',
      serving_quantity: 100,
      serving_quantity_unit: 'g',
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 25,
        'energy-kcal_serving': 500, proteins_serving: 5, carbohydrates_serving: 60, fat_serving: 25,
      },
    });
    expect(food?.servingGrams).toBe(100);
    expect(food?.macros.calories).toBe(500);
    expect(food?.quantity).toContain('50');
  });

  it('barcode energy and sodium conflicts stay honest', () => {
    const conflict = normalizeProduct({
      product_name: 'Conflict Chips',
      nutriments: {
        'energy-kcal_100g': 500, 'energy-kj_100g': 418,
        proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 25,
      },
    });
    expect(conflict).toBeNull();
    const sodium = normalizeProduct({
      product_name: 'Sodium Chips',
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 25,
        sodium_100g: 1, salt_100g: 0.1,
      },
    });
    expect(sodium?.sodiumMg).toBeUndefined();
  });
});
