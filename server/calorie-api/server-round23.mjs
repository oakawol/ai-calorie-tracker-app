// Round 23 server helpers. Pure functions so the rules can be
// tested without booting the server. server.mjs wires them in.

// ------------------------------------------------------------------
// Typed and voice packet search health, from the same source list
// the photo packet search reports. Exa and Google Programmable
// Search only count when a key exists and an extraction model can
// read their results. Open Food Facts needs no key, so branded
// search is configured even with no Exa key at all, and the first
// provider named is the first source that can actually run, in
// the order the search tries them: Exa, then Google, then Open
// Food Facts.
export function voicePacketSearchHealth(sources = []) {
  const list = [...new Set((Array.isArray(sources) ? sources : [])
    .filter(source => typeof source === 'string' && source))];
  return {
    voiceLoggingBrandedSearch: list.length > 0,
    voiceLoggingSearchProvider: list[0] || null,
    voiceLoggingSearchProviders: list,
    voiceLoggingSearchSources: list,
    exaSearchConfigured: list.includes('exa_search'),
    googleProgrammableSearchConfigured: list.includes('google_programmable_search'),
  };
}

// ------------------------------------------------------------------
// Identity rescue duplicate key. Brand, product and variant alone
// do not prove two model identities are the same SKU: the same
// product at a different printed price or a different printed
// pack weight is a different pack, so price and pack weight are
// part of the key. A missing price or weight stays missing in the
// key, never a fake zero that would match a real printed value.
export function identityRescueKey(identity = {}) {
  const text = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const number = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0
      ? String(Math.round(parsed * 10) / 10) : '';
  };
  return [
    text(identity.brand),
    text(identity.food_name),
    text(identity.product_variant),
    number(identity.price_inr),
    number(identity.pack_weight_grams),
  ].join('|');
}

// ------------------------------------------------------------------
// Large pack estimate caps scale with the known pack or serving
// weight. A flat 20000 kcal cap rejected an honest 5 kg pack: at
// 9.5 kcal per gram a 5 kg pack can honestly hold 47510 kcal, and
// its carbs or fat can honestly pass the old 3000 g macro cap.
// With no known weight the old caps stay, so a small meal cannot
// claim large pack numbers without a large pack weight. Sodium
// scales at the same 40000 mg per 100 g cap the packet search
// candidate uses, which is 400 mg per gram of pack.
export function estimateCapsForGrams(grams) {
  const known = Number(grams);
  const weight = Number.isFinite(known) && known > 0 ? Math.min(known, 5000) : 0;
  return {
    calories: Math.max(20000, weight * 9.5 + 10),
    macro: Math.max(3000, weight + Math.max(0.5, weight * 0.02)),
    optional: Math.max(1000, weight + Math.max(0.5, weight * 0.02)),
    sodiumMg: Math.max(100000, weight * 400),
  };
}
