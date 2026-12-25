import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  aiJobKey,
  aiStatusAt,
  backgroundAiJobs,
  findDuplicateAiJob,
  foregroundAiJob,
  type AiJobSnapshot,
} from '../shared/aiProcessing';

const job = (patch: Partial<AiJobSnapshot>): AiJobSnapshot => ({
  id: 'one',
  key: 'food-text:500 ml dudh',
  title: 'Understanding your meal',
  statuses: ['Hang tight. Loading the macros.'],
  readyLabel: 'Meal macros ready hain',
  status: 'processing',
  foreground: true,
  createdAt: 1000,
  ...patch,
});

describe('AI processing sheet state', () => {
  it('normalizes duplicate keys for the same meal', () => {
    expect(aiJobKey('food-text', '  500   ML Dudh ')).toBe('food-text:500 ml dudh');
    expect(aiJobKey('food-photo')).toBe('food-photo');
  });

  it('rotates honest status lines without fake percent', () => {
    const statuses = ['Loading the macros.', 'Quantity check ho raha hai.', 'Bas thoda sa aur.'];
    expect(aiStatusAt(statuses, 0)).toBe(statuses[0]);
    expect(aiStatusAt(statuses, 2600)).toBe(statuses[1]);
    expect(aiStatusAt(statuses, 5200)).toBe(statuses[2]);
    expect(aiStatusAt(statuses, 7800)).toBe(statuses[0]);
    expect(aiStatusAt([], 1000)).toContain('Loading the macros');
  });

  it('finds duplicates and separates sheet from background pills', () => {
    const foreground = job({});
    const background = job({ id: 'two', key: 'barcode:123', foreground: false, status: 'ready' });
    expect(findDuplicateAiJob([foreground, background], 'food-text:500 ml dudh')).toBe(foreground);
    expect(foregroundAiJob([background, foreground])).toBe(foreground);
    expect(backgroundAiJobs([background, foreground])).toEqual([background]);
  });

  it('hides global AI overlays only while AI Coach chat is open', () => {
    const coach = job({
      id: 'coach',
      key: 'ai-chat:one',
      title: 'AI is thinking of a reply',
      foreground: false,
    });
    const food = job({ id: 'food', key: 'food-photo', foreground: false, status: 'ready' });
    const sheet = job({ id: 'sheet', key: 'ai-chat:two', foreground: true });

    expect(backgroundAiJobs([coach, food], true)).toEqual([]);
    expect(foregroundAiJob([sheet], true)).toBeUndefined();
    expect(backgroundAiJobs([coach, food], false)).toEqual([coach, food]);
    expect(foregroundAiJob([sheet], false)).toBe(sheet);
  });

  it('wires every long AI flow through the shared sheet', () => {
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    const voice = readFileSync('client/VoiceMealCard.tsx', 'utf8');
    const chat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    const sheet = readFileSync('client/AiProcessing.tsx', 'utf8');

    expect(log).toContain("aiJobKey('food-text'");
    expect(log).toContain("aiJobKey(readingLabel ? 'barcode-label' : 'food-photo'");
    expect(log).toContain("aiJobKey('barcode'");
    expect(log).toContain('Confirm pack weight');
    expect(log).toContain('Scan back label');
    expect(log).toContain('Photos for AI');
    expect(log).toContain('1 · Front');
    expect(log).toContain('2 · Back label');
    expect(log).toContain('Both photos go together');
    expect(log).toContain('One AI request · More context');
    expect(log).toContain('Analyze both photos');
    expect(log).toContain('scanPacketPhotos');
    expect(log).toContain('Unknown · Not invented');
    expect(log).toContain('Choose back label from gallery');
    expect(log).toContain('visible={!!food && !foodCamera.open}');
    expect(log).toContain("aiJobKey('food-correction'");
    expect(voice).toContain('transcribeVoiceMeal');
    expect(voice).toContain('estimateVoiceMeal({ text, correction: editedRef.current }, request.signal)');
    expect(chat).toContain("aiJobKey('ai-chat'");
    expect(chat).toContain('showAfterMs: attachedPhoto ? 1800 : 3200');
    expect(chat).toContain('aiProcessing.setAiCoachChatOpen(true)');
    expect(chat).toContain('aiProcessing.setAiCoachChatOpen(false)');
    expect(sheet).toContain('backgroundAiJobs(jobs, aiCoachChatOpen)');
    expect(sheet).toContain('foregroundAiJob(jobs, aiCoachChatOpen)');
    expect(sheet).toContain('Process in Background');
    expect(sheet).toContain('useReducedMotion');
    expect(sheet).toContain('controller.abort()');
    expect(sheet).toContain('findDuplicateAiJob');
  });
});
