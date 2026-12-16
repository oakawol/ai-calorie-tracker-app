import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appendCaption, base64ToBytes, bytesToBase64, coachVoiceStatus } from '../shared/coachVoice';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('AI Coach voice conversation', () => {
  it('round trips PCM bytes and formats captions', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
    expect(appendCaption('28 g ', 'protein bacha hai.')).toBe('28 g protein bacha hai.');
    expect(coachVoiceStatus('speaking', false)).toContain('interrupt');
  });

  it('keeps the approved minimal blue orb screen on both themes', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain("dark ? '#000000' : '#FFFFFF'");
    expect(modal).toContain("colors={['#1D4ED8', '#3B82F6', '#93C5FD', '#FFFFFF']}");
    expect(modal).toContain('Ask AI Coach');
    expect(modal).toContain('More voice options');
    expect(modal).toContain('Share transcript');
    expect(modal).not.toContain('Camera · Photo · Share');
    expect(modal).toContain('socketGenerationRef');
    expect(modal).toContain('captionRoleRef');
    expect(modal).toContain('Turn captions off');
    expect(modal).toContain('Voice settings');
    expect(modal).toContain('Mute microphone');
    expect(modal).toContain('End voice chat');
    expect(modal).toContain('bargeIn()');
    expect(modal).toContain('hapticStrongSelection');
    expect(modal).not.toContain('GEMINI_API_KEY');
  });

  it('opens voice from AI Coach and preserves transcript history', () => {
    const screen = read('client/screens/AiChatScreen.tsx');
    expect(screen).toContain('Start voice conversation');
    expect(screen).toContain('<AiCoachVoiceModal');
    expect(screen).toContain('applyVoiceResult');
    const server = read('server/calorie-api/server.mjs');
    expect(server).toContain("url.pathname === '/chat/voice/socket'");
    expect(server).toContain('saveVoiceTranscript');
    expect(server).toContain('coach_voice_usage');
  });

  it('declares native audio permissions and module', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['@equationalapplications/expo-two-way-audio']).toBeTruthy();
    expect(pkg.scripts.postinstall).toBe('patch-package');
    expect(read('patches/@equationalapplications+expo-two-way-audio+0.2.1.patch')).toContain('promise.resolver');
    const app = JSON.parse(read('app.json')).expo;
    expect(app.android.permissions).toContain('android.permission.RECORD_AUDIO');
    expect(app.android.permissions).toContain('android.permission.MODIFY_AUDIO_SETTINGS');
    expect(app.ios.infoPlist.NSMicrophoneUsageDescription).toContain('voice conversation');
    expect(app.orientation).toBe('portrait');
  });
});
