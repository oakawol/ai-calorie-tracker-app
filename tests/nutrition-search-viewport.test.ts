import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const page = readFileSync('client/ui.tsx', 'utf8');

describe('Nutrition add flow viewport', () => {
  it('resets the retained scroll position on a new add flow or mode change', () => {
    expect(screen).toContain('<Page scrollRef={nutritionScrollRef}');
    expect(screen).toContain('nutritionScrollRef.current?.scrollTo({ y: 0, animated: false });');
    expect(screen).toContain('}, [mode, params.t]);');
    expect(screen).toContain('return () => cancelAnimationFrame(frame);');
    expect(page).toContain('ref={scrollRef}');
  });
  it('measures the search card in scroll content and reveals the input on focus', () => {
    expect(screen).toContain('onSearchLayout(event.nativeEvent.layout.y)');
    expect(screen).toContain('onFocus={onSearchFocus}');
    expect(screen).toContain('onSearchLayout={rememberSearchLayout}');
    expect(screen).toContain('onSearchFocus={revealSearchInput}');
    expect(screen).toContain('Math.max(0, searchCardYRef.current - 12)');
    expect(screen).toContain('keyboardShouldPersistTaps="handled"');
    expect(screen).not.toContain('autoFocus={true}');
  });
});
