// Round 21 server helpers. Pure functions and small classes so the
// rules can be tested without booting the server. server.mjs wires
// them in.

// ------------------------------------------------------------------
// Weekly unsubscribe page headers. The link carries a signed token
// in its query, so the page must never leak that address onward:
// no referrer at all, no sniffing, and a content policy that only
// allows the inline styles the page already carries, the same
// https logo asset the email used, and a form post back to self.
// Nothing else may load, run, frame or base the page.
export const UNSUBSCRIBE_PAGE_HEADERS = Object.freeze({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src https://oakawol.online/email-logo.png; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
});

// ------------------------------------------------------------------
// Health model chains from the keys that actually exist.
//
// Full health used to name Luna, Qwen, Gemini and Command in every
// chain whether or not their keys were configured, so a missing
// key still read as a live fallback. Each chain now lists only
// the models whose key exists, in the same order the attempts
// run, and the named model fields point at the chain position
// they always meant or null when that provider cannot run. The
// chains list the real attempts, repeats included: extraction
// is Luna, Qwen, then every Gemini extraction model, and typed
// and voice parse are Luna, Qwen, Gemini, its fallback model,
// then the Luna retry. Coach voice and voice logging name their
// Gemini models only with a Gemini key. Chat names Gemini only
// with its key and otherwise the Cloudflare model only when
// Cloudflare is configured. Food sprite names its model only
// when Cloudflare is configured.
export function healthModelChains({
  pollinationsKey = '',
  aiGatewayKey = '',
  geminiKey = '',
  cohereKey = '',
  cloudflareConfigured = false,
  pollinationsModel = '',
  aiGatewayModel = '',
  geminiModel = '',
  geminiFallbackModel = '',
  extractionGeminiModels = [],
  cohereVisionModel = '',
  cloudflareChatModel = '',
  foodImageModel = '',
  geminiLiveModel = '',
  geminiLiveFallbackModel = '',
  geminiTranscribeLiveModel = '',
  geminiTranscribeModel = '',
} = {}) {
  const named = (key, model) => (key && model ? model : null);
  // One aligned entry per attempt that can actually run. Model
  // chain, provider chain and every fallback field read from this
  // array, so a missing first provider can never make the
  // fallback provider name the primary, and a key without a model
  // can never claim a slot or slice a real model off extraction.
  const scannerEntries = [
    { provider: 'pollinations', model: named(pollinationsKey, pollinationsModel) },
    { provider: 'vercel-ai-gateway', model: named(aiGatewayKey, aiGatewayModel) },
    { provider: 'gemini', model: named(geminiKey, geminiModel) },
    { provider: 'cohere', model: named(cohereKey, cohereVisionModel) },
  ].filter(entry => entry.model);
  const scannerChain = scannerEntries.map(entry => entry.model);
  const scannerProviders = scannerEntries.map(entry => entry.provider);
  const lunaEntry = scannerEntries.find(entry => entry.provider === 'pollinations');
  const qwenEntry = scannerEntries.find(entry => entry.provider === 'vercel-ai-gateway');
  const extractionGemini = geminiKey
    ? (Array.isArray(extractionGeminiModels) && extractionGeminiModels.length
      ? extractionGeminiModels.filter(Boolean)
      : [geminiModel].filter(Boolean))
      .map(model => ({ provider: 'gemini', model }))
    : [];
  const extractionEntries = [lunaEntry, qwenEntry, ...extractionGemini].filter(Boolean);
  const extractionChain = extractionEntries.map(entry => entry.model);
  const extractionProviders = extractionEntries.map(entry => entry.provider);
  // Typed and voice parse real attempts: Luna, Qwen, Gemini and
  // its fallback model inside the Gemini attempt, then Luna
  // once more with the retry prompt.
  const typedGeminiModels = geminiKey
    ? [...new Set([geminiModel, geminiFallbackModel].filter(Boolean))]
    : [];
  const typedEntries = [
    lunaEntry,
    qwenEntry,
    ...typedGeminiModels.map(model => ({ provider: 'gemini', model })),
    ...(lunaEntry ? [lunaEntry] : []),
  ].filter(Boolean);
  const typedChain = typedEntries.map(entry => entry.model);
  const typedProviders = typedEntries.map(entry => entry.provider);
  const chatEntries = [
    ...(geminiKey && geminiModel ? [{ provider: 'gemini', model: geminiModel }] : []),
    ...(cloudflareConfigured && cloudflareChatModel
      ? [{ provider: 'cloudflare', model: cloudflareChatModel },
        { provider: 'cloudflare', model: cloudflareChatModel }]
      : []),
  ];
  return {
    scannerConfigured: scannerChain.length > 0,
    scannerChain,
    scannerModel: scannerChain[0] || null,
    scannerFallbackModel: scannerChain[1] || null,
    scannerSecondFallbackModel: scannerChain[2] || null,
    scannerThirdFallbackModel: scannerChain[3] || null,
    scannerProviders,
    scannerProvider: scannerProviders[0] || null,
    scannerFallbackProvider: scannerProviders[1] || null,
    scannerSecondFallbackProvider: scannerProviders[2] || null,
    scannerThirdFallbackProvider: scannerProviders[3] || null,
    pollinationsConfigured: Boolean(pollinationsKey),
    pollinationsModel: named(pollinationsKey, pollinationsModel),
    scannerExtractionChain: extractionChain,
    scannerExtractionProviders: extractionProviders,
    scannerExtractionModel: extractionChain[0] || null,
    scannerExtractionFallbackModel: extractionChain[1] || null,
    scannerExtractionSecondFallbackModel: extractionChain[2] || null,
    scannerExtractionThirdFallbackModel: extractionChain[3] || null,
    scannerExtractionFourthFallbackModel: extractionChain[4] || null,
    scannerVisionFallbackModel: named(cohereKey, cohereVisionModel),
    scannerVisionFallbackConfigured: Boolean(cohereKey),
    scannerCommandVisionConfigured: Boolean(cohereKey),
    scannerCommandVisionModel: named(cohereKey, cohereVisionModel),
    vercelGatewayConfigured: Boolean(aiGatewayKey),
    vercelGatewayModel: named(aiGatewayKey, aiGatewayModel),
    typedLoggingChain: typedChain,
    typedLoggingProviders: typedProviders,
    typedLoggingModel: typedChain[0] || null,
    typedLoggingFallbackModel: typedChain[1] || null,
    typedLoggingSecondFallbackModel: typedChain[2] || null,
    typedLoggingThirdFallbackModel: typedChain[3] || null,
    typedLoggingFourthFallbackModel: typedChain[4] || null,
    voiceLoggingParserChain: typedChain,
    voiceLoggingParserProviders: typedProviders,
    voiceLoggingParserModel: typedChain[0] || null,
    voiceLoggingParserFallbackModel: typedChain[1] || null,
    voiceLoggingParserSecondFallbackModel: typedChain[2] || null,
    voiceLoggingParserThirdFallbackModel: typedChain[3] || null,
    voiceLoggingParserFourthFallbackModel: typedChain[4] || null,
    coachVoiceConfigured: Boolean(geminiKey),
    coachVoiceModel: named(geminiKey, geminiLiveModel),
    coachVoiceFallbackModel: named(geminiKey, geminiLiveFallbackModel),
    voiceLoggingConfigured: Boolean(geminiKey),
    voiceLoggingLiveModel: named(geminiKey, geminiTranscribeLiveModel),
    voiceLoggingFallbackModel: named(geminiKey, geminiTranscribeModel),
    chatConfigured: Boolean(geminiKey || cloudflareConfigured),
    chatChain: chatEntries.map(entry => entry.model),
    chatProviders: chatEntries.map(entry => entry.provider),
    chatModel: named(geminiKey, geminiModel)
      || (cloudflareConfigured && cloudflareChatModel ? cloudflareChatModel : null),
    chatFallbackModel: geminiKey && cloudflareConfigured && cloudflareChatModel
      ? cloudflareChatModel : null,
    foodSpriteConfigured: Boolean(cloudflareConfigured),
    foodSpriteModel: cloudflareConfigured && foodImageModel ? foodImageModel : null,
    foodImageConfigured: Boolean(cloudflareConfigured),
    foodImageModel: cloudflareConfigured && foodImageModel ? foodImageModel : null,
  };
}

// ------------------------------------------------------------------
// Scanner priority lane. Photo and voice scans hold a slot for up
// to 85 seconds. The identity call is short, 14 seconds, and the
// phone waits on it to name the food, so long scans must never
// fill every slot and starve it. Long work caps at the global
// limit minus the reserved short slots, and at the per user limit
// minus one, so a user with three long scans still gets their
// own identity call in. Short work may use the whole pool. No
// queue: a full lane answers busy at once, same as before.
export const SCANNER_RESERVED_SHORT_SLOTS = 2;

export class ScannerPrioritySemaphore {
  constructor({ globalMax = 12, perUserMax = 3, reservedShortSlots = SCANNER_RESERVED_SHORT_SLOTS } = {}) {
    this.globalMax = Number.isFinite(globalMax) ? Math.max(1, Math.floor(globalMax) || 1) : 1;
    this.perUserMax = Number.isFinite(perUserMax) ? Math.max(1, Math.floor(perUserMax) || 1) : 1;
    this.reservedShortSlots = Math.min(
      this.globalMax - 1,
      Number.isFinite(reservedShortSlots) ? Math.max(0, Math.floor(reservedShortSlots) || 0) : 0,
    );
    this.active = 0;
    this.activeLong = 0;
    this.activeShort = 0;
    this.byUser = new Map();
    this.longByUser = new Map();
  }

  tryAcquire(userId, lane = 'long') {
    const short = lane === 'short';
    const mine = this.byUser.get(userId) || 0;
    const myLong = this.longByUser.get(userId) || 0;
    if (this.active >= this.globalMax || mine >= this.perUserMax) return null;
    if (!short) {
      if (this.activeLong >= this.globalMax - this.reservedShortSlots) return null;
      if (this.perUserMax > 1 && myLong >= this.perUserMax - 1) return null;
    }
    this.active += 1;
    if (short) this.activeShort += 1;
    else {
      this.activeLong += 1;
      this.longByUser.set(userId, myLong + 1);
    }
    this.byUser.set(userId, mine + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      if (short) this.activeShort = Math.max(0, this.activeShort - 1);
      else {
        this.activeLong = Math.max(0, this.activeLong - 1);
        const leftLong = (this.longByUser.get(userId) || 1) - 1;
        if (leftLong <= 0) this.longByUser.delete(userId);
        else this.longByUser.set(userId, leftLong);
      }
      const left = (this.byUser.get(userId) || 1) - 1;
      if (left <= 0) this.byUser.delete(userId);
      else this.byUser.set(userId, left);
    };
  }

  stats() {
    return {
      active: this.active,
      activeLong: this.activeLong,
      activeShort: this.activeShort,
      reservedShortSlots: this.reservedShortSlots,
      users: this.byUser.size,
    };
  }
}

// ------------------------------------------------------------------
// Badge reads only for visible recipients. A badge number rides
// only on a visible banner, so members who are muted, already
// looking at the room, sent silently, or hold no push token never
// need their unread count read at all. The caller decides who is
// visible; this keeps the badge query to exactly those members
// who also hold a token the banner can land on.
export function visibleBadgeRecipientIds(members, { visibleIds, tokensByUser } = {}) {
  const visible = visibleIds instanceof Set ? visibleIds : new Set(visibleIds || []);
  const ids = [];
  for (const member of members || []) {
    const userId = member?.user_id;
    if (!userId || !visible.has(userId) || ids.includes(userId)) continue;
    if (!(tokensByUser?.get(userId)?.length)) continue;
    ids.push(userId);
  }
  return ids;
}

// ------------------------------------------------------------------
// Exact pack fallback. A packet estimate that still needs the
// pack weight is an honest unknown, not a final answer while
// fallback models remain: Luna unknown keeps as the best unknown
// and Qwen, Gemini and Command each get the same scanner copy to
// find the exact pack. The first unknown wins as best, because
// Luna read the pack first and a later unknown adds nothing. An
// exact estimate, even a low confidence one, beats any unknown.
// A fallback identity that differs from the first searched
// identity never searches again; it finishes exact only from
// the photo itself or the first search candidate. After every
// attempt the best unknown returns as unknown, never dressed up
// as exact.
export function scannerEstimateOutcome(estimate) {
  if (!estimate) return 'none';
  if (estimate.needs_pack_weight === true) return 'unknown_pack';
  // A packet or back label with no pack weight is an honest
  // unknown even when the model forgot the needs flag. It
  // never finishes exact and fallback models still read it.
  if ((estimate.food_type === 'packet' || estimate.food_type === 'back_label')
    && !(estimate.pack_weight_grams > 0)) return 'unknown_pack';
  return estimate.confidence === 'low' ? 'exact_low' : 'exact';
}

export function keepBestUnknownEstimate(current, candidate) {
  if (scannerEstimateOutcome(candidate) !== 'unknown_pack') return current || null;
  return current || candidate;
}

// Packet search runs once per photo scan. The first identity that
// reaches search spends that one Exa then Open Food Facts search
// for the whole scan, across Luna, Qwen, Gemini, Command and the
// identity rescue. A fallback model still reads the same scanner
// copy and can only finish exact two ways without a second
// search: the first search candidate matches its identity, or
// the photo itself proves the exact pack. Printed proof is a
// back label read (packet and label kinds, or a back_label
// photo) with a readable pack weight and core nutrition; missing
// optional values stay unknown. Front proof is stricter: a
// packet front with readable pack weight, core nutrition and
// every optional value, never a low confidence guess. Anything
// else stays needs_pack_weight after every fallback.
export function photoExactPackProof(estimate, kind = 'photo') {
  // The identity rescue placeholder is never printed proof.
  // Its one calorie and zero macros only keep the shape valid.
  if (!estimate || estimate.identity_rescue_placeholder === true) return null;
  if (estimate.needs_pack_weight === true) return null;
  if (!(estimate.pack_weight_grams > 0)) return null;
  const core = ['estimated_calories', 'protein_g', 'carbs_g', 'fat_g']
    .every(field => Number.isFinite(estimate[field]) && estimate[field] >= 0);
  const trueZeroDrink = estimate.estimated_calories === 0
    && estimate.protein_g === 0 && estimate.carbs_g === 0 && estimate.fat_g === 0
    && !/\b(candy|candies|sweet|sweets|gummy|gummies|lollipop|toffee|chocolate|lozenge|jelly)\b/i.test(String(estimate.food_name || ''))
    && (/\b(diet|zero sugar|sugar free|zero calorie|no sugar) (coke|cola|pepsi|soda|drink|energy drink|lemonade|iced tea)\b|\b(coke|pepsi|sprite|fanta|cola|soda) zero\b/i.test(String(estimate.food_name || '')));
  if (!core || (!(estimate.estimated_calories > 0) && !trueZeroDrink)) return null;
  // Typed and voice words never print a label: a back_label
  // food type or badge there is a model claim, never proof.
  const printed = kind !== 'voice' && (kind === 'packet' || kind === 'label'
    || estimate.food_type === 'back_label'
    || Boolean(estimate.source_badges?.includes('back_label')));
  if (printed) return 'printed';
  const optionalComplete = ['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']
    .every(field => Number.isFinite(estimate[field]) && estimate[field] >= 0);
  if (kind === 'photo' && estimate.food_type === 'packet'
    && optionalComplete && estimate.confidence !== 'low') return 'front';
  return null;
}

// Identity rescue reads a front identity and searches it. A home
// or mixed meal must never become a searched pack, a back label
// carries printed numbers and no front identity to rescue, and
// two not food votes already settled the photo. Those three
// never enter rescue, whatever the attempts did.
export function identityRescueAllowed({ kind = 'photo', sawHomeOrMixed = false, sawBackLabel = false, notFoodVotes = 0 } = {}) {
  if (sawHomeOrMixed || sawBackLabel) return false;
  if (kind === 'label') return false;
  if (notFoodVotes >= 2) return false;
  return true;
}
