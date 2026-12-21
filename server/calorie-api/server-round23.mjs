// Round 23 server helpers. Pure functions so the rules can be
// tested without booting the server. server.mjs wires them in.
import { canonicalPacketClaim } from './packet-search.mjs';

// ------------------------------------------------------------------
// Typed and voice packet search health, from the same source list
// the photo packet search reports. The settled order is Exa
// first, then Open Food Facts only. There is no Google
// Programmable route, so a stale source name for it is dropped
// here and never reported as configured. Open Food Facts needs
// no key, so branded search is configured even with no Exa key.
export function voicePacketSearchHealth(sources = []) {
  const list = [...new Set((Array.isArray(sources) ? sources : [])
    .filter(source => typeof source === 'string' && source
      && source !== 'google_programmable_search'))];
  return {
    voiceLoggingBrandedSearch: list.length > 0,
    voiceLoggingSearchProvider: list[0] || null,
    voiceLoggingSearchProviders: list,
    voiceLoggingSearchSources: list,
    exaSearchConfigured: list.includes('exa_search'),
    googleProgrammableSearchConfigured: false,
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
  // Punctuation never splits an identity: Haldiram's beside
  // Haldirams beside Haldiram and No palm-oil beside No Palm
  // Oil are one key. The possessive brand ending folds exactly
  // as normalizePacketText folds it, so one logo read three
  // ways is one rescue identity. Printed claims are part of
  // the key, so a claim variant is never skipped as a
  // duplicate of the regular pack.
  const text = value => String(value || '').toLowerCase().normalize('NFKD')
    .replace(/(?<=[a-z])[!|](?=[a-z])/g, 'i')
    .replace(/['’]s(?![a-z0-9])/g, '')
    .replace(/['’](?=[a-z0-9])/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .trim().split(' ')
    .filter(token => token && token !== 's')
    .map(token => token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')
      ? token.slice(0, -1)
      : token)
    .join(' ');
  const number = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0
      ? String(Math.round(parsed * 10) / 10) : '';
  };
  // Equivalent claim wordings are one identity: palm oil free
  // beside no palm oil must not rescue search a second time.
  const claims = [...new Set((Array.isArray(identity.claims) ? identity.claims : [])
    .flatMap(claim => canonicalPacketClaim(claim).split(' + '))
    .map(claim => claim.trim()).filter(Boolean))].sort();
  return [
    text(identity.brand),
    text(identity.food_name),
    text(identity.product_variant),
    number(identity.price_inr),
    number(identity.pack_weight_grams),
    number(identity.printed_per_serve_calories),
    number(identity.label_serving_grams),
    ...claims,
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

// Physical caps for a known pack weight. The flat caps above
// only stop absurd numbers with no known weight. A known
// 50 g pack cannot hold 3000 g of protein or 20000 kcal, and
// its fiber, sugar and added sugar cannot pass the pack
// weight either. Unknown weight returns null and no physical
// cap applies.
export function physicalCapsForKnownGrams(grams) {
  const known = Number(grams);
  if (!Number.isFinite(known) || known <= 0 || known > 20000) return null;
  const mass = known + Math.max(0.5, known * 0.02);
  return {
    calories: known * 9.5 + 10,
    macro: mass,
    macroTotal: mass,
    optional: mass,
    sodiumMg: known * 400,
  };
}
