import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cachedReadyChatLinkPreview } from '../shared/linkPreview';
import { mentionSuggestionRank } from '../shared/roomChatLogic';
import { musicDurationCorrectionMs, musicDurationsAgree } from '../shared/roomMusic';

const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const mediaCache = readFileSync('src/lib/chatMediaCache.ts', 'utf8');
const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const musicParty = readFileSync('client/RoomMusicParty.tsx', 'utf8');

describe('round41 media prime newest window wins', () => {
  it('touches saved window files before missing downloads', () => {
    const enqueue = roomChat.slice(
      roomChat.indexOf("for (const pass of ['saved', 'missing'] as const)"),
      roomChat.indexOf("enqueue('thumb');"),
    );
    expect(enqueue).toContain('cachedChatMediaLastAccessSync(');
    expect(enqueue).toContain('Date.now() - accessAt < 60000');
    expect(roomChat).toContain('touch: true,');
    expect(roomChat).toContain('next.accountId, true).catch');
    expect(roomChat).toContain('const savedNow = cachedChatMediaUriSync');
    expect(roomChat).toContain('expectedBytes: savedNow ? 0');
  });

  it('checks touch survival before serving a cached path', () => {
    expect(mediaCache).toContain('): File | null {');
    expect(mediaCache).toContain('if (ready) {');
    expect(mediaCache).toContain('export function cachedChatMediaLastAccessSync(');
    const touch = mediaCache.slice(
      mediaCache.indexOf('function touchFile('),
      mediaCache.indexOf('export function cachedChatMediaUriSync('),
    );
    expect(touch).toContain('return null;');
    expect(touch).not.toContain('return file;\n  } catch');
  });
});

describe('round41 link preview image cache clear', () => {
  it('registers sign out clear and room clear with generations', () => {
    expect(roomChat).toContain('registerChatMemoryCacheClear(clearRoomLinkPreviewImageCache);');
    expect(roomChat).toContain('registerChatMemoryRoomCacheClear(evictRoomLinkPreviewImageCache);');
    expect(roomChat).toContain('linkPreviewImageGeneration += 1;');
    expect(roomChat).toContain('linkPreviewRoomGenerations.set(roomId');
    expect(roomChat).toContain('generation !== linkPreviewImageGeneration');
    expect(mediaCache).toContain('export function registerChatMemoryRoomCacheClear(');
    const roomClear = mediaCache.slice(
      mediaCache.indexOf('export function clearChatMediaRoomCache('),
      mediaCache.indexOf('export function chatMediaCacheStats('),
    );
    expect(roomClear).toContain('for (const clear of chatMemoryRoomCacheClears)');
  });
});

describe('round41 cached ready link reuse', () => {
  it('reuses a ready card for a queued resend with its fragment', () => {
    const ready = {
      status: 'ready' as const,
      url: 'https://example.com/guide',
      finalUrl: 'https://example.com/new-guide',
      host: 'example.com',
      title: 'Guide',
      hasImage: true,
      fetchedAt: 123,
    };
    const reused = cachedReadyChatLinkPreview(
      'see https://example.com/guide#install now',
      [{ status: 'loading', url: 'https://example.com/guide', host: 'example.com' }, ready],
    );
    expect(reused?.status).toBe('ready');
    expect(reused?.url).toBe('https://example.com/guide#install');
    expect(reused?.finalUrl).toBe('https://example.com/new-guide#install');
    expect(reused?.hasImage).toBe(true);
    expect(cachedReadyChatLinkPreview('https://other.example/guide', [ready])).toBeUndefined();
    expect(cachedReadyChatLinkPreview('no link here', [ready])).toBeUndefined();
  });

  it('keeps the ready card ahead of the loading card in the queue', () => {
    const queued = screen.slice(
      screen.indexOf('linkPreview: entry.kind'),
      screen.indexOf('voiceNote: entry.kind'),
    );
    expect(queued.indexOf('cachedReadyChatLinkPreview')).toBeGreaterThanOrEqual(0);
    expect(queued.indexOf('cachedReadyChatLinkPreview')).toBeLessThan(queued.indexOf('loadingChatLinkPreview'));
  });
});

describe('round41 secret video upload notification', () => {
  it('uses one generic text for every parallel upload', () => {
    const config = videoQueue.slice(
      videoQueue.indexOf('showNotificationsEnabled: true,'),
      videoQueue.indexOf('return native;'),
    );
    expect(config).toContain('downloadTitle: SECRET_NOTIFICATION_TEXT');
    expect(config).toContain('downloadProgress: SECRET_NOTIFICATION_TEXT');
    expect(config).toContain('downloadFinished: SECRET_NOTIFICATION_TEXT');
    expect(config).toContain('groupText: SECRET_NOTIFICATION_TEXT');
    expect(config).not.toContain('Video upload');
    expect(config).not.toContain('Uploading video');
    expect(config).toContain('showCancelAction: false');
  });
});

describe('round41 music duration correction', () => {
  it('reports unknown and disagreeing sane lengths only', () => {
    expect(musicDurationCorrectionMs(0, 180000)).toBe(180000);
    expect(musicDurationCorrectionMs(180000, 181000)).toBe(0);
    expect(musicDurationCorrectionMs(60000, 180000)).toBe(180000);
    expect(musicDurationCorrectionMs(180000, 10000)).toBe(0);
    expect(musicDurationCorrectionMs(180000, 2000000)).toBe(0);
    expect(musicDurationCorrectionMs(180000, 500)).toBe(0);
    expect(musicDurationsAgree(180000, 181500)).toBe(true);
    expect(musicDurationsAgree(180000, 190000)).toBe(false);
  });

  it('lets a joined guest report a correction for agreement', () => {
    expect(musicParty).toContain('musicDurationCorrectionMs(music.durationMs, loadedMs)');
    expect(musicParty).toContain('music.status === \'idle\' || !joined');
    expect(musicParty).not.toContain('music.durationMs > 0) return;');
  });
});

describe('round41 mention suggestion rank', () => {
  it('ranks exact and prefix matches before substring matches', () => {
    const exact = { displayName: 'Sam', nickname: 'Sam' };
    const prefix = { displayName: 'Samir Khan' };
    const word = { displayName: 'Asha Sam' };
    const inside = { displayName: 'Osama' };
    expect(mentionSuggestionRank(exact, 'Sam', 'sam')).toBe(0);
    expect(mentionSuggestionRank(prefix, 'Samir Khan', 'sam')).toBe(1);
    expect(mentionSuggestionRank(word, 'Asha Sam', 'sam')).toBe(2);
    expect(mentionSuggestionRank(inside, 'Osama', 'sam')).toBe(3);
    const members = [inside, word, prefix, exact];
    const ranked = members
      .map((member, index) => ({ member, index }))
      .sort((a, b) => mentionSuggestionRank(a.member, a.member.displayName, 'sam')
        - mentionSuggestionRank(b.member, b.member.displayName, 'sam')
        || a.index - b.index)
      .slice(0, 2)
      .map(entry => entry.member.displayName);
    expect(ranked).toEqual(['Sam', 'Samir Khan']);
  });

  it('sorts by rank before the screen cuts the list', () => {
    const suggestions = screen.slice(
      screen.indexOf('const mentionSuggestions'),
      screen.indexOf('const openFullImageRef'),
    );
    expect(suggestions.indexOf('mentionSuggestionRank')).toBeGreaterThanOrEqual(0);
    expect(suggestions.indexOf('mentionSuggestionRank')).toBeLessThan(suggestions.indexOf('.slice(0, 5)'));
  });
});
