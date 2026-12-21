import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const aiChat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');

describe('memoised chat rows', () => {
  it('allocates chat animation values only once per mount', () => {
    expect(roomChat).not.toContain('useRef(new Animated.Value');
    expect(aiChat).not.toContain('useRef(new Animated.Value');
    expect(roomChat).toContain('useStableAnimatedValue(');
    expect(aiChat).toContain('useStableAnimatedValue(');
    expect(readFileSync('client/useStableAnimatedValue.ts', 'utf8')).toContain('if (ref.current === null) ref.current = new Animated.Value(initialValue)');
  });

  it('memoises room chat rows with a stable renderer', () => {
    expect(roomChat).toContain('const MemoChatRow = React.memo');
    expect(roomChat).toContain('renderItem={renderChatItem}');
    expect(roomChat).toContain('const renderChatRow = useCallback');
  });

  it('precomputes day and run flags instead of mutating during render', () => {
    expect(roomChat).toContain('firstOfRun: !prevMessage');
    expect(roomChat).not.toContain("let lastDay = '';\n  return");
  });

  it('memoises AI Coach rows', () => {
    expect(aiChat).toContain('const MemoCoachRow = React.memo');
    expect(aiChat).toContain('actionCard={actionCards[item.message.id]}');
  });
});
