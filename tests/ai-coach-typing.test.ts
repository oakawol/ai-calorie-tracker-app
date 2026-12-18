import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');

describe('AI Coach instant typing', () => {
  it('keeps keystrokes inside an isolated uncontrolled composer', () => {
    expect(screen).toContain('const CoachComposer = memo(forwardRef');
    expect(screen).toContain('defaultValue=""');
    expect(screen).toContain('draftRef.current = value;');
    expect(screen).not.toContain('value={draft}');
    expect(screen).not.toContain('setDraft');
    expect(screen).not.toContain("const [draft, setDraft] = useState('')");
  });

  it('only flips send button state when text becomes empty or non empty', () => {
    expect(screen).toContain('setHasText(current => (current === next ? current : next))');
    expect(screen).toContain('const sendDisabled = busy || (!hasText && !hasPhoto)');
  });

  it('does not poll the recorder or rerender the screen while typing', () => {
    expect(screen).not.toContain('useAudioRecorderState');
    expect(screen).toContain('const CoachPlanHeader = memo(function CoachPlanHeader');
    expect(screen).toContain('const messageItems = useMemo(() => {');
    expect(screen).toContain('const renderMessage = useCallback');
    expect(screen).toContain('data={signedIn ? displayedMessageItems : []}');
    expect(screen).toContain('renderItem={renderMessage}');
  });

  it('keeps dictation paste send and clear working through the composer handle', () => {
    expect(screen).toContain('composerRef.current?.append(transcript)');
    expect(screen).toContain('composerRef.current?.clear()');
    expect(screen).toContain('onSend(draftRef.current)');
    expect(screen).toContain("setNativeProps({ text: draftRef.current })");
  });

  it('allows typing while the coach is thinking and keeps the same labels', () => {
    expect(screen).not.toContain('editable={!busy}');
    expect(screen).toContain('accessibilityLabel="Message your coach"');
    expect(screen).toContain('accessibilityLabel="Send message"');
    expect(screen).toContain('accessibilityLabel="Attach food photo"');
    expect(screen).toContain('accessibilityLabel="Start voice conversation"');
  });
});
