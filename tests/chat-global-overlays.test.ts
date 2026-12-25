import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import {
  chatRouteBlocksGlobalOverlays, getChatOverlayImmersive, setChatFullBleed,
  setChatImmersive, subscribeChatOverlayImmersive,
} from '../shared/chatImmersive';
import { floatingChatHeaderLayout } from '../shared/floatingChatHeader';

const source = (path: string) => readFileSync(path, 'utf8');
const transform = (text: string) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function run(text: string, scope: Record<string, unknown>) {
  return new Function(...Object.keys(scope), transform(text))(...Object.values(scope));
}
const update = source('client/UpdatePill.tsx');
const reminder = source('client/ReminderPrompt.tsx');
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

afterEach(() => {
  setChatImmersive(false);
  setChatFullBleed(false);
});

describe('global presentation follows the current immersive chat', () => {
  it('reads current full-bleed signal at lazy mount and releases only after both flags clear', () => {
    setChatImmersive(true);
    expect(getChatOverlayImmersive()).toBe(true);
    const listener = vi.fn();
    const remove = subscribeChatOverlayImmersive(listener);
    setChatFullBleed(true);
    setChatImmersive(false);
    expect(listener).not.toHaveBeenCalled();
    expect(getChatOverlayImmersive()).toBe(true);
    setChatFullBleed(false);
    expect(listener).toHaveBeenCalledOnce();
    expect(getChatOverlayImmersive()).toBe(false);
    remove();
    setChatImmersive(true);
    expect(listener).toHaveBeenCalledOnce();
    expect(chatRouteBlocksGlobalOverlays('/chat', true)).toBe(true);
    expect(chatRouteBlocksGlobalOverlays('/chat/', false)).toBe(false);
    expect(chatRouteBlocksGlobalOverlays('/ai-chat', false)).toBe(true);
    expect(chatRouteBlocksGlobalOverlays('/progress', true)).toBe(false);
  });

  it('the shared hook reads the current native foreground and immersive snapshots before its first paint', () => {
    const appState = { currentState: 'active', addEventListener: vi.fn(() => ({ remove: vi.fn() })) };
    const appOverlayCode = ts.transpileModule(source('client/useAppOverlayPresentation.ts'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module: Record<string, unknown> = {};
    new Function('require', 'exports', appOverlayCode)((id: string) => {
      if (id === 'react') return { useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() };
      if (id === 'react-native') return { AppState: appState };
      return { chatRouteBlocksGlobalOverlays, getChatOverlayImmersive, subscribeChatOverlayImmersive };
    }, module);
    const canPresent = module.canPresentAppOverlay as (path: string) => boolean;
    const usePresent = module.useAppOverlayPresentation as (path: string) => boolean;
    setChatFullBleed(true);
    expect(usePresent('/chat')).toBe(false);
    expect(canPresent('/chat')).toBe(false);
    expect(usePresent('/progress')).toBe(true);
    setChatFullBleed(false);
    expect(usePresent('/chat')).toBe(true);
    expect(usePresent('/ai-chat')).toBe(false);
    appState.currentState = 'inactive';
    expect(usePresent('/')).toBe(false);
    expect(canPresent('/chat')).toBe(false);
    appState.currentState = 'active';
    expect(usePresent('/chat')).toBe(true);
  });

  it('hides the OTA presentation that otherwise completely overlaps the profile name, and restores ready state on exit', () => {
    expect(update).toContain('top: insets.top + (onboarding ? 104 : 68)');
    for (const width of [360, 390, 430]) {
      const header = floatingChatHeaderLayout(width);
      const statusTop = 4 + header.pillHeight - 16, statusBottom = statusTop + 15;
      // The permanent compact header still needs overlay suppression:
      // the legacy OTA pill overlaps its presence line / chat surface.
      expect(Math.min(statusBottom, 114) - Math.max(statusTop, 68)).toBeGreaterThan(0);
    }
    const start = update.indexOf('  if (!supported || !canPresent || state ===');
    const end = update.indexOf('\n', start);
    const guard = update.slice(start, end);
    const scope = { supported: true, state: 'ready', dismissedKey: '', updateKey: 'v2', canPresent: false };
    expect(run(guard + '\nreturn true;', scope)).toBeNull();
    expect(run(guard + '\nreturn true;', { ...scope, canPresent: true })).toBe(true);
    expect(run(guard + '\nreturn true;', { ...scope, canPresent: true, dismissedKey: 'v2:ready' })).toBeNull();
    expect(update).toContain('await applyAppUpdate();');
  });

  it('keeps the OTA background check and download alive, but suspends the decorative interval when hidden', () => {
    const start = update.indexOf('  useEffect(() => {');
    const end = update.indexOf('  // Background checks run', start);
    const effects = update.slice(start, end);
    const checkForAppUpdateInBackground = vi.fn(), downloadAppUpdate = vi.fn(async () => {});
    const setInterval = vi.fn((_callback: () => void, _delay: number) => 1);
    const clearInterval = vi.fn();
    let cleanup: (() => void)[] = [];
    const scope = {
      useEffect: (fn: () => (() => void) | undefined) => { const c = fn(); if (c) cleanup.push(c); },
      supported: true, canPresent: false, state: 'available', dismissedKey: '', updateKey: 'v2',
      checkForAppUpdateInBackground, downloadAppUpdate,
      AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
      BACKGROUND_CHECK_INTERVAL_MS: 120000, setInterval, clearInterval, setDots: vi.fn(),
    };
    run(effects, scope);
    expect(checkForAppUpdateInBackground).toHaveBeenCalledOnce();
    expect(downloadAppUpdate).toHaveBeenCalledOnce();
    expect(setInterval.mock.calls).toHaveLength(1);
    expect(setInterval.mock.calls[0]?.[1]).toBe(120000);
    cleanup.forEach(fn => fn());
    cleanup = [];
    setInterval.mockClear();
    run(effects, { ...scope, canPresent: true });
    expect(setInterval.mock.calls.map(call => call[1])).toEqual([120000, 420]);
    cleanup.forEach(fn => fn());
    expect(source('client/useAppOverlayPresentation.ts')).toContain("AppState.currentState === 'active'");
  });
});

describe('reminder prompt does not interrupt an immersive conversation', () => {
  const start = reminder.indexOf('  useEffect(() => {\n    if (!n.ready || !n.profile.onboardingCompleted');
  const end = reminder.indexOf('\n  useEffect(() => {\n    if (!visible', start);
  const effect = reminder.slice(start, end);
  function fixture() {
    const checkedFor = { current: '' }, checkingFor = { current: '' }, pathnameRef = { current: '/chat' };
    const promptScope = { accountId: 'owner' };
    const promptScopeRef = { current: promptScope };
    const timers: (() => void)[] = [];
    const setVisible = vi.fn();
    const getReminderSettings = vi.fn(async () => ({ supported: true, enabled: false }));
    let current = true, cleanup: (() => void) | undefined;
    const scope = {
      n: { ready: true, profile: { onboardingCompleted: true }, appSettings: { automaticReminders: false }, updateAppSettings: vi.fn() },
      checkedFor, checkingFor, checkKey: 'owner:ready', accountId: 'owner', promptScope, promptScopeRef,
      useEffect: (f: () => (() => void) | undefined) => { cleanup = f(); },
      getReminderSettings, getReminderPromptState: async () => null, setPromptState: vi.fn(),
      shouldShowReminderPrompt: () => true, reminderPlan: () => [{}],
      pathname: '/chat', pathnameRef, APP_LAUNCHED_AT: 0,
      canPresentAppOverlay: () => current,
      setTimeout: (callback: () => void) => { timers.push(callback); return timers.length; },
      clearTimeout: vi.fn(), setVisible, Date: { now: () => 5000 },
    };
    return { checkedFor, checkingFor, pathnameRef, promptScopeRef, timers, setVisible, getReminderSettings, setCurrent: (value: boolean) => { current = value; }, mount: (canPresent: boolean) => run(effect, { ...scope, canPresent }), cleanup: () => cleanup?.() };
  }

  it('defers an eligible deep-link conversation without reading or marking the prompt checked, then schedules after leaving', async () => {
    const f = fixture();
    f.mount(false);
    await settle();
    expect(f.getReminderSettings).not.toHaveBeenCalled();
    expect(f.checkedFor.current).toBe('');
    f.mount(true);
    await settle();
    expect(f.timers).toHaveLength(1);
    f.timers[0]!();
    expect(f.setVisible).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.checkedFor.current).toBe('owner:ready');
    f.cleanup();
  });

  it('a pending reminder timer cannot show after chat entry even before effect cleanup, and exit can retry', async () => {
    const f = fixture();
    f.mount(true);
    await settle();
    expect(f.timers).toHaveLength(1);
    f.setCurrent(false);
    f.timers[0]!();
    expect(f.setVisible).not.toHaveBeenCalled();
    expect(f.checkedFor.current).toBe('');
    expect(f.checkingFor.current).toBe('');
    f.cleanup();
    f.setCurrent(true);
    f.mount(true);
    await settle();
    f.timers[1]!();
    expect(f.setVisible).toHaveBeenCalledExactlyOnceWith(true);
    f.cleanup();
  });

  it('a pending reminder timer cannot display after switching owners before effect cleanup', async () => {
    const f = fixture();
    f.mount(true);
    await settle();
    expect(f.timers).toHaveLength(1);
    f.promptScopeRef.current = { accountId: 'new-owner' };
    f.timers[0]!();
    expect(f.setVisible).not.toHaveBeenCalled();
    expect(f.checkedFor.current).toBe('');
    f.cleanup();
  });

  it('suspends an already visible prompt on navigation without decline or acceptance, and restores it on exit', () => {
    const marker = '  if (!visible || !canPresent) return null;';
    expect(reminder).toContain(marker);
    const guard = marker + '\nreturn true;';
    expect(run(guard, { visible: true, canPresent: false })).toBeNull();
    expect(run(guard, { visible: true, canPresent: true })).toBe(true);
    expect(reminder).toContain('if (!visible || !canPresent) return;');
    expect(reminder).toContain('entrance.stop(); swing?.stop();');
    expect(reminder).toContain('const next = declineReminderPrompt(promptState);');
    expect(reminder).toContain('const next = acceptReminderPrompt(promptState);');
  });
});
