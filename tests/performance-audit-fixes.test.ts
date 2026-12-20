import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');
const aiChat = read('client/screens/AiChatScreen.tsx');
const roomChat = read('client/screens/RoomChatScreen.tsx');
const wallpaper = read('client/AnimatedChatWallpaper.tsx');
const orbit = read('client/OrbitCoachBot.tsx');
const cache = read('src/lib/chatMediaCache.ts');

describe('AI Coach row memo', () => {
  it('passes only the row action card with a custom comparator', () => {
    expect(aiChat).toContain('actionCard: ActionCardState | undefined;');
    expect(aiChat).toContain('actionCard={actionCards[item.message.id]}');
    expect(aiChat).toContain('prev.item.message === next.item.message');
    expect(aiChat).toContain('prev.actionCard === next.actionCard');
    expect(aiChat).toContain('prev.renderRow === next.renderRow');
  });

  it('keeps the row renderer stable across card status changes', () => {
    const row = aiChat.slice(
      aiChat.indexOf('const renderMessageRow = useCallback'),
      aiChat.indexOf('const renderMessage = useCallback'),
    );
    // The whole record in deps rebuilt the renderer on any card change,
    // which defeated the row memo for every visible row.
    expect(row).not.toContain('[actionCards,');
    expect(row).toContain('renderActionCard(message.id, actionCard)');
    expect(aiChat).toContain(
      'function renderActionCard(messageId: string, card: ActionCardState | undefined)',
    );
  });

  it('memoises the Orbit bot rendered in every assistant row', () => {
    expect(orbit).toContain('export default memo(OrbitCoachBot);');
    expect(orbit).not.toContain('export default function OrbitCoachBot');
  });
});

describe('wallpaper momentum pause', () => {
  it('pauses room wallpaper through momentum, not just the drag', () => {
    expect(roomChat).toContain('onMomentumScrollBegin={() => {');
    expect(roomChat).toContain('chatScrollResumeRef.current = setTimeout(() => setChatScrolling(false), 120);');
    expect(roomChat).toContain('onMomentumScrollEnd={() => setChatScrolling(false)}');
    expect(roomChat).not.toContain('onScrollEndDrag={() => setChatScrolling(false)}');
  });

  it('pauses coach wallpaper while scrolling and through momentum', () => {
    expect(aiChat).toContain('paused={!screenFocused || coachScrolling}');
    expect(aiChat).toContain('onMomentumScrollBegin={() => {');
    expect(aiChat).toContain('coachScrollResumeRef.current = setTimeout(() => setCoachScrolling(false), 120);');
    expect(aiChat).toContain('onMomentumScrollEnd={() => setCoachScrolling(false)}');
  });

  it('freezes wallpaper phase on pause instead of snapping to zero', () => {
    expect(wallpaper).not.toContain('drift.setValue(0);\n      pulse.setValue(0);');
    expect(wallpaper).toContain('duration: Math.max(1, duration * (1 - phase))');
    expect(wallpaper).toContain('duration: Math.max(1, 5000 * Math.abs(target - phase))');
    expect(wallpaper).toContain('drift.stopAnimation(value => { if (!cancelled) startDrift(value); });');
  });
});

describe('Android message and coach list tuning', () => {
  it('matches the Android audit values on both message lists', () => {
    expect(roomChat).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
    expect(roomChat).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(roomChat).toContain("updateCellsBatchingPeriod={Platform.OS === 'android' ? 16 : 16}");
    expect(aiChat).toContain("initialNumToRender={Platform.OS === 'android' ? 6 : 12}");
    expect(aiChat).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 8}");
    expect(aiChat).toContain("updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}");
    expect(roomChat).toContain("windowSize={Platform.OS === 'android' ? 5 : 7}");
    expect(aiChat).toContain("windowSize={Platform.OS === 'android' ? 3 : 5}");
  });
});

describe('chat media cache listings', () => {
  const prune = cache.slice(
    cache.indexOf('function pruneDirectory('),
    cache.indexOf('function touchFile('),
  );
  const touch = cache.slice(
    cache.indexOf('function touchFile('),
    cache.indexOf('export function cachedChatMediaUriSync'),
  );

  it('prunes from a single folder listing plus one thumbnail listing', () => {
    expect(prune.match(/listRawFiles\(directory\)/g)).toHaveLength(1);
    expect(prune).not.toContain('listFiles(directory)');
    // Thumbnail cleanup is one listing for all pruned identities.
    expect(prune.match(/listFiles\(mediaDirectory\(accountId, roomId, kind, true\)\)/g)).toHaveLength(1);
    expect(prune).toContain('return survivors;');
  });

  it('touch returns the survivor without relisting the folder', () => {
    expect(touch).not.toContain('storedFile(');
    expect(touch).toContain('const survivors = pruneDirectory(accountId, roomId, kind, thumb);');
    expect(touch).toContain('survivors.find(candidate => candidate.uri === file.uri)');
  });

  it('save confirms the written file from prune survivors', () => {
    expect(cache).toContain('const ready = findChatMediaCacheFile(survivors, options.messageId);');
    expect(cache).not.toContain(
      'const ready = storedFile(accountId, options.roomId, options.kind, options.messageId, thumb);',
    );
  });
});
