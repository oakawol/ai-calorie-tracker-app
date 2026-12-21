import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const providerReasons = readFileSync('server/calorie-api/server-round5.mjs', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8').replace(/\r\n/g, '\n');

function section(startMarker: string, endMarker: string) {
  const start = server.indexOf(startMarker);
  const end = server.indexOf(endMarker, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return server.slice(start, end);
}

describe('scanner attempt logging', () => {
  it('logs provider model outcome code and reason in one format', () => {
    expect(server).toContain('function logScannerAttempt(scope, provider, model, outcome, code, reason)');
    expect(server).toContain('attempt provider=${scannerLogToken(provider)} model=${scannerLogToken(model)} outcome=${scannerLogToken(outcome)} code=${scannerLogToken(code)} reason=${cleanReason}');
    expect(providerReasons).toContain('provider_response_too_large|voice_mismatch|ECONNRESET');
    expect(server).toContain("error.scannerReason = 'not_food_low_confidence';");
  });

  it('identifies every photo attempt and its failure low confidence and not food outcome', () => {
    const photo = section('async function photoEstimate', 'function scannerGate');
    expect(photo).toContain("{ provider: 'pollinations', model: POLLINATIONS_MODEL");
    expect(photo).toContain("{ provider: 'vercel', model: AI_GATEWAY_MODEL");
    expect(photo).toContain("{ provider: 'gemini', model: GEMINI_MODEL");
    expect(photo).toContain("{ provider: 'cohere', model: COHERE_VISION_MODEL");
    expect(photo).toContain("logScannerAttempt('meal scan', attempt.provider, attempt.model, 'fallback', 'scanner_low_confidence', 'low_confidence')");
    expect(photo).toContain("logScannerAttempt('meal scan', attempt.provider, attempt.model, 'rejected', 'photo_not_food', `not_food_vote_${notFoodVotes}`)");
    expect(photo).toContain("logScannerAttemptFailure('meal scan', attempt.provider, attempt.model, error)");
    expect(photo).toContain("logScannerAttemptFailure('meal scan final', lastFailure.provider, lastFailure.model, lastFailure.error)");
    expect(photo).not.toContain('meal scan fallback reason=low_confidence');
    expect(photo).not.toContain('meal scan rejected reason=not_food');
    expect(photo).not.toContain('meal scan attempt failed code=');
  });

  it('identifies Gemini model attempts without duplicate photo logs', () => {
    const gemini = section('async function geminiEstimate', 'async function geminiTranscribeRecorded');
    expect(gemini).toContain('options.onAttemptModel?.(model);');
    expect(gemini).toContain("logScannerAttemptFailure('meal scan', 'gemini', model, error)");
    expect(server).toContain('models: [GEMINI_MODEL], logAttemptFailure: false');
  });

  it('identifies packet identity and extraction attempts', () => {
    const identity = section('async function packetIdentityRescue', 'async function photoEstimate');
    expect(identity).toContain("{ provider: 'pollinations', model: POLLINATIONS_MODEL");
    expect(identity).toContain("{ provider: 'vercel', model: AI_GATEWAY_MODEL");
    expect(identity).toContain("{ provider: 'gemini', model: GEMINI_MODEL");
    expect(identity).toContain("{ provider: 'cohere', model: COHERE_VISION_MODEL");
    expect(identity).toContain("logScannerAttemptFailure('meal scan identity', attempt.provider, attempt.model, error)");
    expect(identity).toContain("'packet_identity_not_found', 'identity_not_found'");
    expect(identity).toContain("'packet_identity_unresolved', 'search_did_not_validate'");
    expect(identity).not.toContain('meal scan identity fallback code=');

    const extraction = section('async function extractPacketCandidate', 'async function exaPacketSearch');
    expect(extraction).toContain("{ provider: 'pollinations', model: POLLINATIONS_MODEL");
    expect(extraction).toContain("{ provider: 'vercel', model: AI_GATEWAY_MODEL");
    expect(extraction).toContain("provider: 'gemini',");
    expect(extraction).toContain('logScannerAttemptFailure(`packet extraction search_provider=${provider}`, attempt.provider, attempt.model, error)');
    expect(extraction).toContain("'packet_candidate_rejected', reason");
    expect(extraction).toContain("parsed.confidence === 'low' ? 'low_confidence'");
  });

  it('identifies voice parse attempts', () => {
    const voice = section('async function voiceTextEstimate', 'async function cloudflareVisionEstimate');
    expect(voice).toContain("{ provider: 'pollinations', model: POLLINATIONS_MODEL");
    expect(voice).toContain("{ provider: 'vercel', model: AI_GATEWAY_MODEL");
    expect(voice).toContain("const geminiAttempt = { provider: 'gemini', model: GEMINI_MODEL, run: null };");
    expect(voice).toContain("logScannerAttemptFailure('voice parse', attempt.provider, attempt.model, error)");
    expect(voice).not.toContain('voice parse fallback code=');
  });
});
