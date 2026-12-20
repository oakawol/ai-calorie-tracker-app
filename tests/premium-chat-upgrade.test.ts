import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChatMarkdown } from '../shared/chatText';
import { parseQueuedRoomEntries } from '../shared/roomChatLogic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('premium chat upgrade markdown', () => {
  it('renders italic and inline code without breaking multiplication', () => {
    const segments = parseChatMarkdown('Eat *slowly* and use `protein`.\n2 * 3 * 4 stays maths.');
    expect(segments.find(segment => segment.text === 'slowly')?.italic).toBe(true);
    expect(segments.find(segment => segment.text === 'protein')?.code).toBe(true);
    expect(segments.map(segment => segment.text).join('')).toContain('2 * 3 * 4 stays maths.');
  });

  it('hides code fence markers', () => {
    const segments = parseChatMarkdown('```\nconst x = 1;\n```');
    expect(segments.map(segment => segment.text).join('')).not.toContain('```');
  });
});

describe('premium chat upgrade offline queue', () => {
  it('keeps a queued video file reference', () => {
    const entries = parseQueuedRoomEntries(JSON.stringify([{
      clientId: 'video123',
      roomId: 'room1',
      kind: 'video',
      text: 'clip',
      fileUri: 'file:///tmp/clip.mp4',
      mimeType: 'video/mp4',
      durationMs: 1200,
      createdAt: 10,
      attempts: 0,
    }]));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.kind).toBe('video');
    expect(entries[0]?.fileUri).toBe('file:///tmp/clip.mp4');
  });
});

describe('premium chat upgrade source contracts', () => {
  it('keeps blur guarded and out of opaque AI Coach cards', () => {
    const room = read('client/screens/RoomChatScreen.tsx');
    expect(room).toContain('presetWallpaperDark');
    expect(room).toContain('wallpaperContrast');
    expect(room).not.toContain("GuardedBlurView intensity={56} tint={colorScheme === 'light' ? 'light' : 'dark'} fallbackColor={colorScheme === 'light' ? 'rgba(255,255,255,0.78)' : 'rgba(26,26,34,0.72)'} />\n          <LinearGradient colors={colors.bg");
    expect(room).toContain('removeClippedSubviews={false}');
    expect(room).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 8}");
    expect(room).toContain("windowSize={Platform.OS === 'android' ? 5 : 3}");
    expect(room).toContain('reactionSeqRef');
    expect(room).toContain('pinSeqRef');
  });

  it('uses fresh waveform seek callbacks and reduced motion', () => {
    const waveform = read('client/WaveformScrub.tsx');
    expect(waveform).toContain('onSeekRef.current');
    expect(waveform).toContain('useReducedMotion');
    expect(waveform).toContain('onAccessibilityAction');
  });

  it('guards socket identity and downloads through body timeouts', () => {
    const roomChat = read('src/lib/roomChat.ts');
    expect(roomChat).toContain('if (socket !== current) return;');
    expect(roomChat).toContain('fetchBytesWithTimeout');
    expect(roomChat).toContain("parsed.type === 'pong'");
    expect(roomChat).toContain('while (linkPreviewImageCache.size >= 40)');
  });

  it('preserves the minimal AI Coach redesign', () => {
    const aiChat = read('client/screens/AiChatScreen.tsx');
    expect(aiChat).toContain("chatDayLabel(at)");
    expect(aiChat).toContain('const [toolsOpen, setToolsOpen] = useState(false);');
    expect(aiChat).toContain("mode === 'fast' ? 'Fast' : 'Smart'");
    expect(aiChat).toContain('hitSlop={{ top: 10, bottom: 10, left: 8, right: 12 }}');
    expect(aiChat).not.toContain("Based on today");
    expect(aiChat).toContain('accessibilityLabel="Coach memory"');
  });

  it('bounds AI Coach photo thumbnails', () => {
    const aiChat = read('client/screens/AiChatScreen.tsx');
    expect(aiChat).toContain('messagePhotoThumbsRef.current.size > 8');
    expect(aiChat).toContain('photo.uri');
    expect(aiChat).not.toContain('data:${photo.mimeType};base64,${photo.base64}');
  });
});
