import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ui = readFileSync('client/ui.tsx', 'utf8');
const blur = readFileSync('client/GuardedBlurView.tsx', 'utf8');
const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');

describe('nutrition and home list rendering', () => {
  it('does not clip page content on Android', () => {
    // Clipping clipped Android cards and lists, so it stays off on every platform.
    expect(ui).toContain('removeClippedSubviews={false}');
    expect(ui).not.toContain("removeClippedSubviews={Platform.OS === 'android'}");
  });

  it('memoises food search rows with stable callbacks', () => {
    expect(log).toContain('const MemoFoodSearchRow = React.memo');
    expect(log).toContain('const stablePreview = useCallback');
    expect(log).toContain('const foodRow = useCallback');
  });

  it('renders the first search results first with a show all step', () => {
    expect(log).toContain('indianResults.slice(0, 12)');
    expect(log).toContain('Show all ${indianResults.length} foods');
  });
});

describe('blur budget', () => {
  it('keeps real blur for chrome only and tints cards and rows', () => {
    expect(blur).toContain("tier === 'card' || Platform.OS === 'android'");
    // The shared Card now paints one opaque layer, with no redundant tint or blur child.
    expect(ui.slice(ui.indexOf('export function Card'), ui.indexOf('export function Button'))).not.toContain('GuardedBlurView');
    expect(today).not.toContain('<GuardedBlurView intensity={45}');
  });
});
