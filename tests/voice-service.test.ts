import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ credentials: vi.fn(), oracle: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/lib/scannerSettings', () => ({ getScannerCredentials: state.credentials }));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: state.oracle }));
import { audioUriToPayload, estimateVoiceMeal } from '../src/services/voiceMealLogger';
const estimate = { food_name: 'Roti aur dal', serving_description: '2 roti, 1 katori dal', estimated_calories: 420, protein_g: 16, carbs_g: 65, fat_g: 11, confidence: 'medium' };
const audio = 'AAAA'.repeat(30);
const key = 'test-secret';
let request: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks(); request = vi.fn(); vi.stubGlobal('fetch', request);
  state.credentials.mockResolvedValue({ mode: 'byok', apiKey: key });
  state.oracle.mockRejectedValue(new Error('Sign in with your Oakawol email account to use the server scanner.'));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('voice meal service with mocked transports', () => {
  it('sends Hinglish text and audio with a private header and validates the returned preview', async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: 'private reasoning' }, { text: JSON.stringify(estimate) }] } }] })));
    expect(await estimateVoiceMeal({ text: '  2 roti aur ek katori dal  ' })).toEqual(estimate);
    const [url, options] = request.mock.calls[0]!;
    expect(url).not.toContain(key); expect(options.headers['x-goog-api-key']).toBe(key);
    expect(JSON.parse(options.body).contents[0].parts[1]).toEqual({ text: 'Meal description: 2 roti aur ek katori dal' });
    request.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(estimate) }] } }] })));
    await estimateVoiceMeal({ audioBase64: audio, mimeType: 'audio/mp4' });
    expect(JSON.parse(request.mock.calls[1]![1].body).contents[0].parts[1]).toEqual({ inlineData: { data: audio, mimeType: 'audio/m4a' } });
    expect(state.oracle).not.toHaveBeenCalled();
  });
  it('rejects malformed, ambiguous, unsupported and oversized descriptions before any network call', async () => {
    for (const input of [{}, { text: '' }, { text: 'a'.repeat(2001) }, { text: 'dal', audioBase64: audio }, { audioBase64: 'bad', mimeType: 'audio/wav' }, { audioBase64: audio }, { audioBase64: audio, mimeType: 'text/plain' }, { audioBase64: 'AAAA'.repeat(2100000), mimeType: 'audio/wav' }]) {
      await expect(estimateVoiceMeal(input)).rejects.toThrow();
    }
    await expect(audioUriToPayload('https://example.com/audio.wav')).rejects.toThrow('recording made in this app');
    expect(request).not.toHaveBeenCalled(); expect(state.oracle).not.toHaveBeenCalled();
  });
  it('requires configured credentials or a signed-in proxy session and forwards only the meal data', async () => {
    state.credentials.mockResolvedValue({ mode: 'byok', apiKey: '' });
    await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow('Profile');
    state.credentials.mockResolvedValue({ mode: 'proxy', apiKey: '' });
    await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow('Sign in');
    state.oracle.mockResolvedValue(estimate);
    expect(await estimateVoiceMeal({ text: ' dal ' })).toEqual(estimate);
    expect(state.oracle).toHaveBeenCalledWith('/scanner/voice', { text: 'dal' }, expect.any(AbortSignal));
    state.oracle.mockResolvedValue(null);
    await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow('No meal');
    expect(request).not.toHaveBeenCalled();
  });
  it('redacts upstream errors and rejects hallucinated or invalid nutrition', async () => {
    for (const [status, message] of [[403, 'authorize'], [429, 'quota'], [500, 'temporarily']] as const) {
      request.mockResolvedValue(new Response(key, { status }));
      await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow(message);
    }
    for (const answer of [null, { ...estimate, estimated_calories: -1 }, { ...estimate, food_name: '' }]) {
      request.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })));
      await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow();
    }
  });
  it('aborts a stalled request at the service timeout', async () => {
    vi.useFakeTimers();
    request.mockImplementation((_url: string, options: RequestInit) => new Promise((_resolve, reject) => { options.signal!.addEventListener('abort', () => reject(new Error(key))); }));
    const pending = expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(45000); await pending;
  });
});
