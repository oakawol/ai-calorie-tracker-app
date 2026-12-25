import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ credentials: vi.fn(), oracle: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/lib/scannerSettings', () => ({ getScannerCredentials: state.credentials }));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: state.oracle }));
import { audioUriToPayload, estimateVoiceMeal, transcribeVoiceMeal } from '../src/services/voiceMealLogger';
const estimate = { food_name: 'Roti aur dal', serving_description: '2 roti, 1 katori dal', estimated_calories: 420, protein_g: 16, carbs_g: 65, fat_g: 11, fiber_g: 8, sugar_g: 2, ingredients: [{ name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 }, { name: 'Dal', quantity: '1 katori dal', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 21, fat_g: 7, fiber_g: 4, sugar_g: 1 }], confidence: 'medium', transcript: '2 roti aur ek katori dal' };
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
    expect(JSON.parse(options.body).contents[0].parts[0].text).toContain('Transcript as JSON data: "2 roti aur ek katori dal"');
    request.mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'char roti aur thoda sa chawal' }] } }] })));
    request.mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ food_name: '4 rotis and rice', serving_description: '4 roti, thoda sa chawal', estimated_calories: 470, protein_g: 14, carbs_g: 80, fat_g: 10, fiber_g: 7, sugar_g: 1, ingredients: [{ name: 'Roti', quantity: '4 roti', source: 'typical recipe estimate', estimated_calories: 320, protein_g: 10, carbs_g: 56, fat_g: 6, fiber_g: 6, sugar_g: 1 }, { name: 'Rice', quantity: 'thoda sa chawal', source: 'typical recipe estimate', estimated_calories: 150, protein_g: 4, carbs_g: 24, fat_g: 4, fiber_g: 1, sugar_g: 0 }], confidence: 'high' }) }] } }] })));
    const heard = await estimateVoiceMeal({ audioBase64: audio, mimeType: 'audio/mp4' });
    expect(heard.transcript).toBe('char roti aur thoda sa chawal');
    expect(heard.food_name).toContain('4 rotis');
    expect(request.mock.calls[1]![0]).toContain('gemini-transcribe-1:generateContent');
    expect(request.mock.calls[1]![0]).not.toContain(key);
    const transcribeBody = JSON.parse(request.mock.calls[1]![1].body);
    expect(transcribeBody.contents[0].parts[0]).toEqual({ inlineData: { data: audio, mimeType: 'audio/m4a' } });
    expect(transcribeBody.generationConfig.audioTranscriptionConfig.languageCodes).toEqual(['hi-IN', 'en-IN']);
    expect(transcribeBody.generationConfig.audioTranscriptionConfig.mode).toBe('VERBATIM');
    expect(JSON.parse(request.mock.calls[2]![1].body).contents[0].parts[0].text).toContain('char roti aur thoda sa chawal');
    expect(state.oracle).not.toHaveBeenCalled();
  });
  it('rejects malformed, ambiguous, unsupported and oversized descriptions before any network call', async () => {
    for (const input of [{}, { text: '' }, { text: 'a'.repeat(2001) }, { text: 'dal', audioBase64: audio }, { audioBase64: 'bad', mimeType: 'audio/wav' }, { audioBase64: audio }, { audioBase64: audio, mimeType: 'text/plain' }, { audioBase64: 'AAAA'.repeat(2900000), mimeType: 'audio/wav' }]) {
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
    const dalEstimate = { ...estimate, food_name: 'Dal', serving_description: '1 katori dal', estimated_calories: 180, protein_g: 10, carbs_g: 21, fat_g: 7, fiber_g: 4, sugar_g: 1, ingredients: [estimate.ingredients[1]], transcript: 'dal' };
    state.oracle.mockResolvedValue(dalEstimate);
    expect(await estimateVoiceMeal({ text: ' dal ' })).toEqual(dalEstimate);
    expect(state.oracle).toHaveBeenCalledWith('/scanner/voice', { text: 'dal', correction: false }, expect.any(AbortSignal));
    state.oracle.mockResolvedValue(null);
    await expect(estimateVoiceMeal({ text: 'dal' })).rejects.toThrow('No meal');
    state.oracle.mockResolvedValue({ transcript: '100gm paneer and 3 banana' });
    expect(await transcribeVoiceMeal({ audioBase64: audio, mimeType: 'audio/wav' })).toBe('100gm paneer and 3 banana');
    expect(state.oracle).toHaveBeenLastCalledWith('/scanner/voice', { audioBase64: audio, mimeType: 'audio/wav', transcriptOnly: true }, expect.any(AbortSignal));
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
    await vi.advanceTimersByTimeAsync(150000); await pending;
  });
});

describe('cancelled voice requests', () => {
  it('does not read credentials or start a request when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(estimateVoiceMeal({ text: 'dal' }, controller.signal)).rejects.toThrow('timed out');
    await expect(transcribeVoiceMeal({ audioBase64: audio, mimeType: 'audio/wav' }, controller.signal)).rejects.toThrow('timed out');
    expect(state.credentials).not.toHaveBeenCalled();
    expect(state.oracle).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it('does not start request if cancelled while reading settings', async () => {
    const controller = new AbortController();
    state.credentials.mockImplementationOnce(async () => {
      controller.abort();
      return { mode: 'proxy' };
    });
    await expect(estimateVoiceMeal({ text: 'dal' }, controller.signal)).rejects.toThrow('timed out');
    expect(state.oracle).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it('rejects a late successful transport after abort for estimate and transcription', async () => {
    state.credentials.mockResolvedValue({ mode: 'proxy' });
    const first = new AbortController();
    state.oracle.mockImplementationOnce(async () => {
      first.abort();
      return estimate;
    });
    await expect(estimateVoiceMeal({ text: 'dal' }, first.signal)).rejects.toThrow('timed out');
    const second = new AbortController();
    state.oracle.mockImplementationOnce(async () => {
      second.abort();
      return { transcript: 'dal' };
    });
    await expect(transcribeVoiceMeal({ audioBase64: audio, mimeType: 'audio/wav' }, second.signal)).rejects.toThrow('timed out');
  });
});
