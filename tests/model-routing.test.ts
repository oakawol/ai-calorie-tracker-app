import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('approved model routing', () => {
  it('keeps every model chain in the approved order', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8').replace(/\r\n/g, '\n');
    const voice = readFileSync('server/calorie-api/coach-voice.mjs', 'utf8');
    const settings = readFileSync('client/screens/SettingsScreen.tsx', 'utf8');

    expect(server).toContain("const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'");
    expect(server).toContain("const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite'");
    expect(server).toContain("const SCANNER_CLOUDFLARE_MODEL = process.env.SCANNER_CLOUDFLARE_MODEL || '@cf/google/gemma-4-26b-a4b-it'");
    const photoStart = server.indexOf('async function photoEstimate');
    const photoEnd = server.indexOf('function scannerGate', photoStart);
    const photo = server.slice(photoStart, photoEnd);
    expect(photo).toContain('() => geminiEstimate(parts, false, null, { ...options, models: [GEMINI_MODEL] }),\n    () => cohereVisionEstimate(prompt, images, options),');
    expect(photo).not.toContain('cloudflareVisionEstimate');
    expect(server).toContain('() => cloudflareTextEstimate(voiceParsePrompt(transcript, false)),\n    () => geminiEstimate');
    expect(voice).toContain("process.env.GEMINI_LIVE_MODEL || 'gemini-4-live'");
    expect(voice).toContain("process.env.GEMINI_LIVE_FALLBACK_MODEL || 'gemini-3.8-live'");
    expect(voice).toContain("process.env.GEMINI_TRANSCRIBE_LIVE_MODEL || 'gemini-transcribe-live-1'");

    const chatStart = server.indexOf('async function chatWithFallback');
    const chatEnd = server.indexOf('function cleanChatTitle', chatStart);
    const chat = server.slice(chatStart, chatEnd);
    expect(chat.indexOf('geminiChatText')).toBeLessThan(chat.indexOf('cloudflareChat'));
    expect(server).not.toContain('cohereChat');
    expect(server).toContain("const COHERE_VISION_MODEL = process.env.COHERE_VISION_MODEL || 'command-a-vision-07-2025'");
    expect(settings).toContain('Google Gemini 3.5 Flash Lite reads the photo first');
    expect(settings).toContain('the same photo automatically goes to Command A Vision');
    expect(settings).toContain('DeepSeek V4.1 Flash 1017 through Vercel AI Gateway');
    expect(settings).toContain('the server also searches the web to match one exact pack');
    expect(settings).toContain('AI Coach text tries Gemini 3.5 Flash Lite first');
    expect(settings).toContain('Cloudflare Workers AI Gemma 4 26B is the fallback');
    expect(settings).toContain('Voice conversation uses Gemini 4 Live first with Gemini 3.8 Live as backup');
    expect(settings).toContain('Typed food logging uses Gemma 4 first with Gemini as fallback');
    expect(settings).toContain('Generated food images use FLUX.2 klein 4B');
  });
});
