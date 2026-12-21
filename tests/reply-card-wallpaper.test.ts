import { describe, expect, it } from 'vitest';
import { REPLY_CARD_HEIGHT, WALLPAPER_CONTRAST, replyCardSummary } from '../shared/replyCard';

const base = { senderName: 'Aviral', text: '', bytes: 0, durationMs: 0 };

describe('reply card summary', () => {
  it('formats steps with tabular numbers and distance', () => {
    const summary = replyCardSummary({
      ...base,
      kind: 'steps',
      steps: { steps: 7887, goal: 8000, distanceKm: 5.9 },
    });
    expect(summary.label).toBe('Replying to');
    expect(summary.sender).toBe('Aviral');
    expect(summary.text).toBe('7,887 of 8,000 steps · 113 left · estimated 5.90 km');
  });

  it('formats every media variant', () => {
    expect(replyCardSummary({ ...base, kind: 'image' })).toMatchObject({ text: 'Photo', showThumbnail: true });
    expect(replyCardSummary({ ...base, kind: 'video', durationMs: 24000 })).toMatchObject({ text: 'Video · 0:24', showThumbnail: true });
    expect(replyCardSummary({ ...base, kind: 'voice', durationMs: 18000 }).text).toBe('Voice note · 0:18');
    expect(replyCardSummary({ ...base, kind: 'document', fileName: 'Weekly Report.pdf', bytes: 245760 }).text)
      .toBe('Weekly Report.pdf · 240 KB');
    expect(replyCardSummary({
      ...base,
      kind: 'text',
      text: 'https://oakawol.online',
      linkPreview: { host: 'oakawol.online', title: 'Oakawol Calorie Tracker' },
    }).text).toBe('oakawol.online · Oakawol Calorie Tracker');
    expect(replyCardSummary({ ...base, kind: 'text', text: '🔥🔥💪' }).emojiOnly).toBe(true);
    expect(replyCardSummary({ ...base, kind: 'text', text: 'hello' }, true).label).toBe('Edit message');
  });

  it('keeps one fixed card height', () => {
    expect(REPLY_CARD_HEIGHT).toBe(84);
  });
});

describe('wallpaper contrast tokens', () => {
  it('uses the approved scrim and dark pill', () => {
    expect(WALLPAPER_CONTRAST.scrimColors[0]).toBe('rgba(0,0,0,0.58)');
    expect(WALLPAPER_CONTRAST.scrimHeight).toBe(190);
    expect(WALLPAPER_CONTRAST.pillBackground).toBe('rgba(0,0,0,0.62)');
    expect(WALLPAPER_CONTRAST.pillText).toBe('#FFFFFF');
  });
});
