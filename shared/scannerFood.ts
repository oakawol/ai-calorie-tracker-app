import { isMixedPacketEstimate } from './packetSearch';
import type { Food, ScanSourceBadge, ScannerEstimate } from './types';

export interface ScannerFoodOptions {
  barcodeCode?: string;
  readingLabel?: boolean;
  packet?: boolean;
  dataUri?: string;
  kind?: 'photo' | 'voice' | 'text';
}

/**
 * Convert a scanner estimate into the preview food. food_type is
 * authoritative: a mixed meal keeps its whole-meal serving, ingredients and
 * totals, and the packet component weight never becomes the meal serving.
 */
export function foodFromScannerEstimate(estimate: ScannerEstimate, options: ScannerFoodOptions = {}): Food {
  if (options.kind === 'text') {
    const { transcript: _transcript, needs_pack_weight: _pack, pack_weight_grams: _weight,
      printed_per_serve_calories: _printed, label_serving_grams: _labelServing,
      source_badges: _badges, source_name: _source, source_url: _url, source_confidence: _confidence, ...clean } = estimate;
    // An older backend can still send a gated packet. Never turn absent
    // label nutrients into zero; a typed portion remains an estimate.
    const serving = clean.serving_description === '1 pack' && clean.ingredients?.length === 1
      ? clean.ingredients[0]!.quantity : clean.serving_description;
    estimate = { ...clean, serving_description: serving, ingredients: clean.ingredients?.map(item => ({ ...item, source: 'AI estimate' })) };
  }
  const macros = {
    calories: estimate.estimated_calories,
    protein: estimate.protein_g,
    carbs: estimate.carbs_g,
    fat: estimate.fat_g,
  };
  const isHomeMeal = estimate.food_type === 'home_meal' && !options.packet && !options.readingLabel;
  const isMixed = !options.packet && !options.readingLabel && isMixedPacketEstimate(estimate, 'photo');
  const actualBackLabel = options.kind !== 'voice' && options.kind !== 'text'
    && (options.readingLabel || options.packet || estimate.food_type === 'back_label');
  const readableLabel = Boolean(actualBackLabel && estimate.serving_grams && estimate.serving_grams > 0);
  const needsPackWeight = !isHomeMeal && estimate.needs_pack_weight === true && !readableLabel;
  const searchedPacket = estimate.source_badges?.some(badge =>
    badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts');
  const wholePackBasis = !isMixed && !isHomeMeal && Boolean(options.packet || searchedPacket || estimate.brand);
  const mealServingGrams = estimate.serving_grams && estimate.serving_grams > 0 &&
    !(isMixed && estimate.pack_weight_grams &&
      Math.abs(estimate.serving_grams - estimate.pack_weight_grams) <= 0.11)
    ? estimate.serving_grams
    : undefined;
  // The serving grams name the basis the nutrition values
  // were read on. Half a pack read at half the pack grams
  // keeps that basis in preview. The pack weight fills the
  // basis only when serving grams are missing.
  const servingGrams = isMixed || isHomeMeal
    ? mealServingGrams
    : needsPackWeight
      ? (estimate.serving_grams && estimate.serving_grams > 0 && (options.packet || options.readingLabel || estimate.food_type === 'back_label' || estimate.source_badges?.includes('back_label')) ? estimate.serving_grams : undefined)
      : estimate.serving_grams && estimate.serving_grams > 0
        ? estimate.serving_grams
        : options.readingLabel
          ? undefined
          : estimate.pack_weight_grams && estimate.pack_weight_grams > 0
            ? estimate.pack_weight_grams
            : undefined;
  const per100 = servingGrams ? 100 / servingGrams : undefined;
  const round1 = (value: number) => Math.round(value * 10) / 10;
  const printedServing = needsPackWeight && !isMixed && !isHomeMeal && Boolean(options.packet || options.readingLabel || estimate.food_type === 'back_label' || estimate.source_badges?.includes('back_label')) && Boolean(estimate.serving_grams && estimate.serving_grams > 0);
  const carriedOptional = isMixed || isHomeMeal || !needsPackWeight || printedServing;
  const missingNutrients = options.kind === 'text' || options.readingLabel || options.packet || needsPackWeight || searchedPacket || isMixed
    ? [...new Set([
        ...(estimate.unknown_nutrients ?? []).filter(key => key === 'fiber'
          ? !(carriedOptional && estimate.fiber_g !== undefined)
          : !(carriedOptional && estimate.sugar_g !== undefined)),
        ...(!(carriedOptional && estimate.fiber_g !== undefined) ? ['fiber'] : []),
        ...(!(carriedOptional && estimate.sugar_g !== undefined) ? ['sugar'] : []),
        ...(!(carriedOptional && estimate.sodium_mg !== undefined) ? ['sodium'] : []),
        ...(!(carriedOptional && estimate.saturated_fat_g !== undefined) ? ['saturated fat'] : []),
        ...(!(carriedOptional && estimate.trans_fat_g !== undefined) ? ['trans fat'] : []),
        ...(!(carriedOptional && estimate.added_sugar_g !== undefined) ? ['added sugar'] : []),
      ])]
    : [...new Set((estimate.unknown_nutrients ?? []).filter(key => key === 'fiber'
        ? estimate.fiber_g === undefined
        : estimate.sugar_g === undefined))];
  const badges = new Set<ScanSourceBadge>(estimate.source_badges ?? []);
  if (options.packet) {
    badges.add('front');
    badges.add('back_label');
  } else if (actualBackLabel) {
    badges.delete('front');
    badges.add('back_label');
  } else if (needsPackWeight && !isHomeMeal && options.kind !== 'voice') {
    badges.add('front');
  }
  if (isHomeMeal) {
    // A home meal never searched and never showed a packet
    // front or back label.
    badges.delete('front');
    badges.delete('back_label');
    badges.delete('google_search');
    badges.delete('web_search');
    badges.delete('open_food_facts');
  }
  if (options.kind === 'voice') {
    // Typed and voice words have no packet photo.
    badges.delete('front');
    badges.delete('back_label');
  }
  if (options.readingLabel) badges.delete('front');
  if (options.kind !== 'text' && (needsPackWeight || missingNutrients.length)) badges.add('unknown');
  const packQuantity = estimate.pack_weight_grams ? `${estimate.pack_weight_grams} g` : undefined;
  const quantity = isMixed || isHomeMeal
    ? estimate.quantity && estimate.quantity !== packQuantity ? estimate.quantity : undefined
    : needsPackWeight
      ? (printedServing ? estimate.quantity ?? `${estimate.serving_grams} g` : undefined)
      : wholePackBasis && estimate.pack_weight_grams && servingGrams === estimate.pack_weight_grams
        ? packQuantity
        : estimate.quantity ?? packQuantity;
  const keepOptional = carriedOptional;
  return {
    id: options.barcodeCode ? 'off-' + options.barcodeCode : 'ai-' + Date.now(),
    name: estimate.food_name,
    serving: readableLabel && estimate.serving_description === '1 pack' ? `${estimate.serving_grams} g` : needsPackWeight && !isMixed && !printedServing ? '1 pack' : estimate.serving_description,
    source: options.barcodeCode ? 'barcode' : 'ai_scan',
    ...(options.kind === 'text' ? { scanInputKind: 'text' as const, sourceName: 'AI estimate' } : {}),
    ...(estimate.food_type ? { scanFoodType: isMixed ? 'mixed' as const : estimate.food_type } : isMixed ? { scanFoodType: 'mixed' as const } : {}),
    ...(options.dataUri ? { image: options.dataUri } : {}),
    ...(estimate.transcript ? { transcript: estimate.transcript } : {}),
    ...(!options.packet && !options.readingLabel && estimate.ingredients?.length &&
        (isMixed || isHomeMeal || (!needsPackWeight && !searchedPacket))
      ? { ingredients: estimate.ingredients.map(item => ({ ...item })) }
      : {}),
    ...(estimate.brand ? { brand: estimate.brand } : {}),
    ...(estimate.ingredients_text ? { ingredientsText: estimate.ingredients_text } : {}),
    ...(estimate.pack_sizes_g?.length ? { packSizesG: estimate.pack_sizes_g } : {}),
    ...(quantity ? { quantity } : {}),
    ...(servingGrams ? { servingGrams } : {}),
    ...(keepOptional && estimate.fiber_g !== undefined ? { fiber: estimate.fiber_g } : {}),
    ...(keepOptional && estimate.sugar_g !== undefined ? { sugar: estimate.sugar_g } : {}),
    ...(keepOptional && estimate.sodium_mg !== undefined ? { sodiumMg: estimate.sodium_mg } : {}),
    ...(keepOptional && estimate.saturated_fat_g !== undefined ? { saturatedFat: estimate.saturated_fat_g } : {}),
    ...(keepOptional && estimate.trans_fat_g !== undefined ? { transFat: estimate.trans_fat_g } : {}),
    ...(keepOptional && estimate.added_sugar_g !== undefined ? { addedSugar: estimate.added_sugar_g } : {}),
    ...(keepOptional && (estimate.trans_fat_g !== undefined || estimate.added_sugar_g !== undefined)
      ? { micronutrients: {
          ...(estimate.trans_fat_g !== undefined ? { trans_fat_g: estimate.trans_fat_g } : {}),
          ...(estimate.added_sugar_g !== undefined ? { added_sugar_g: estimate.added_sugar_g } : {}),
        } }
      : {}),
    ...(options.packet
      ? { category: 'Packaged food', sourceName: searchedPacket && estimate.source_name ? 'Printed label plus ' + estimate.source_name : 'AI read front and back label' }
      : actualBackLabel
        ? { category: 'Packaged food', sourceName: searchedPacket && estimate.source_name ? 'Printed label plus ' + estimate.source_name : 'AI read your packet label' }
        : isMixed && searchedPacket
          ? { sourceName: estimate.source_name ? 'Exact packet part matched from ' + estimate.source_name : 'Exact packet part search' }
          : searchedPacket && !isHomeMeal
            ? { category: 'Packaged food', sourceName: estimate.source_name || 'Exact product search' }
            : {}),
    // Source origin only beside a real searched badge.
    ...(searchedPacket && !isHomeMeal && estimate.source_url ? { sourceUrl: estimate.source_url } : {}),
    ...(searchedPacket && !isHomeMeal && estimate.source_confidence ? { scanSourceConfidence: estimate.source_confidence } : {}),
    ...(options.barcodeCode ? { barcode: options.barcodeCode } : {}),
    ...(needsPackWeight ? {
      needsPackWeight: true,
      nutritionWarnings: [options.packet
        ? 'Pack weight or exact nutrition is still not readable from the two photos. Replace the back label with a clearer photo or check the printed numbers before saving.'
        : isMixed
          ? 'Exact pack part could not be matched safely. The mixed meal ingredients, serving and totals are preserved. Check the pack weight and label numbers for the packet part before saving.'
          : options.kind === 'voice'
            ? 'Pack weight and exact nutrition are not proven from your words. Scan the back label or check the pack weight and label numbers before saving.'
            : 'Pack weight and exact nutrition are not visible in this photo. Scan the back label or check the pack weight and label numbers before saving.'],
    } : {}),
    ...(missingNutrients.length ? { missingNutrients } : {}),
    ...(badges.size ? { scanSourceBadges: [...badges] } : {}),
    ...(per100 ? { nutritionPer100g: {
      calories: Math.round(macros.calories * per100),
      protein: round1(macros.protein * per100),
      carbs: round1(macros.carbs * per100),
      fat: round1(macros.fat * per100),
      ...(keepOptional && estimate.fiber_g !== undefined ? { fiber: round1(estimate.fiber_g * per100) } : {}),
      ...(keepOptional && estimate.sugar_g !== undefined ? { sugar: round1(estimate.sugar_g * per100) } : {}),
      ...(keepOptional && estimate.sodium_mg !== undefined ? { sodiumMg: Math.round(estimate.sodium_mg * per100) } : {}),
      ...(keepOptional && estimate.saturated_fat_g !== undefined ? { saturatedFat: round1(estimate.saturated_fat_g * per100) } : {}),
      ...(keepOptional && estimate.trans_fat_g !== undefined ? { transFat: round1(estimate.trans_fat_g * per100) } : {}),
      ...(keepOptional && estimate.added_sugar_g !== undefined ? { addedSugar: round1(estimate.added_sugar_g * per100) } : {}),
    } } : {}),
    macros,
  };
}
