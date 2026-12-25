import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
function run(code: string, result: string, scope: Record<string, unknown>) {
  return new Function(...Object.keys(scope), ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + ';return ' + result)(...Object.values(scope));
}

function renameFixture() {
  const start = screen.indexOf('const closeCoachMenu =');
  const end = screen.indexOf('// A different account', start);
  const ownerRef = { current: 'owner' };
  const coachMenuSessionRef = { current: null };
  const renameDraftRef = { current: '' };
  const renameFlightRef = { current: new Set() };
  const setMenuFor = vi.fn();
  const setRenameText = vi.fn();
  const setRenameBusy = vi.fn();
  const setError = vi.fn();
  let rows = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  const pending: { resolve: (v: { id: string; title: string }) => void; reject: (err: Error) => void }[] = [];
  const request = vi.fn(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  const callbacks = run(screen.slice(start, end), '({openCoachMenu,closeCoachMenu,changeCoachRenameDraft,saveCoachChatName})', {
    useCallback: (f: unknown) => f, ownerRef, coachMenuSessionRef, renameDraftRef, renameFlightRef, setMenuFor, setRenameText, setRenameBusy, setError,
    conversationListEpochRef:{current:0}, setConversations: (fn: (v: typeof rows) => typeof rows) => { rows = fn(rows); },
    oracleRenameChatConversation: request,
  });
  return { ...callbacks, ownerRef, coachMenuSessionRef, renameDraftRef, renameFlightRef, setMenuFor, setRenameText, setRenameBusy, setError, request, pending, rows: () => rows };
}

describe('Coach options and delayed initial draft ownership', () => {
  it('double tapping Save submits exactly one rename and preserves a newly opened sheet', async () => {
    const f = renameFixture();
    f.openCoachMenu({ id: 'a', title: 'A' }); f.changeCoachRenameDraft('A renamed');
    const first = f.saveCoachChatName(); await f.saveCoachChatName();
    expect(f.request).toHaveBeenCalledOnce();
    f.closeCoachMenu();
    f.openCoachMenu({ id: 'b', title: 'B' }); f.changeCoachRenameDraft('B unsaved');
    f.pending[0]!.resolve({ id: 'a', title: 'A renamed' }); await first;
    expect(f.rows()[0]?.title).toBe('A renamed');
    expect(f.coachMenuSessionRef.current).toMatchObject({ id: 'b' });
    expect(f.renameDraftRef.current).toBe('B unsaved');
    expect(f.setMenuFor).toHaveBeenLastCalledWith({ id: 'b', title: 'B' });
  });

  it('keeps a newer same-sheet draft and releases the lock so it can be saved', async () => {
    const f = renameFixture();
    f.openCoachMenu({ id: 'a', title: 'A' }); f.changeCoachRenameDraft('first');
    const first = f.saveCoachChatName();
    f.changeCoachRenameDraft('second');
    f.pending[0]!.resolve({ id: 'a', title: 'first' }); await first;
    expect(f.renameDraftRef.current).toBe('second');
    expect(f.setRenameBusy).toHaveBeenLastCalledWith(false);
    const second = f.saveCoachChatName();
    expect(f.request).toHaveBeenCalledTimes(2);
    f.pending[1]!.resolve({ id: 'a', title: 'second' }); await second;
    expect(f.coachMenuSessionRef.current).toBeNull();
    expect(f.renameDraftRef.current).toBe('');
    expect(f.rows()[0]?.title).toBe('second');
  });

  it('suppresses stale failure and account switch completion, preserving the new menu lock', async () => {
    const f = renameFixture();
    f.openCoachMenu({ id: 'a', title: 'A' }); f.changeCoachRenameDraft('old');
    const first = f.saveCoachChatName();
    f.ownerRef.current = 'new-owner';
    f.closeCoachMenu();
    f.openCoachMenu({ id: 'a', title: 'New owner A' }); f.changeCoachRenameDraft('new owner draft');
    const second = f.saveCoachChatName();
    f.pending[0]!.reject(new Error('old failure')); await first;
    expect(f.setError).not.toHaveBeenCalled();
    expect(f.renameDraftRef.current).toBe('new owner draft');
    expect(f.setRenameBusy).toHaveBeenLastCalledWith(true);
    f.pending[1]!.resolve({ id: 'a', title: 'new owner draft' }); await second;
    expect(f.renameFlightRef.current.size).toBe(0);
  });

  it('reopening the same conversation waits for its old pending rename', async () => {
    const f = renameFixture();
    f.openCoachMenu({ id: 'a', title: 'A' }); f.changeCoachRenameDraft('first');
    const first = f.saveCoachChatName();
    f.closeCoachMenu(); f.openCoachMenu({ id: 'a', title: 'A' }); f.changeCoachRenameDraft('second');
    expect(f.setRenameBusy).toHaveBeenLastCalledWith(true);
    await f.saveCoachChatName(); expect(f.request).toHaveBeenCalledOnce();
    f.pending[0]!.resolve({ id: 'a', title: 'first' }); await first;
    expect(f.coachMenuSessionRef.current).toMatchObject({ id: 'a' });
    expect(f.renameDraftRef.current).toBe('second');
    expect(f.setRenameBusy).toHaveBeenLastCalledWith(false);
  });

  function promptFixture() {
    const start = screen.indexOf('const appliedInitialPromptRef');
    const end = screen.indexOf('const sendRef', start);
    const ownerRef = { current: 'A' };
    const append = vi.fn();
    let fire!: () => void;
    const promptNavigationRef = run(screen.slice(start, end), 'promptNavigationRef', {
      useRef: (current: unknown) => ({ current }),
      useEffect: (f: () => void) => f(),
      initialPrompt: 'private prompt',
      ownerRef, composerRef: { current: { append } },
      setTimeout: (fn: () => void) => { fire = fn; return 1; }, clearTimeout: vi.fn(),
    });
    const invalidateStart = screen.indexOf('const invalidateCoachComposer');
    const invalidateEnd = screen.indexOf('const [screenFocused', invalidateStart);
    const invalidate = run(screen.slice(invalidateStart, invalidateEnd), 'invalidateCoachComposer', {
      useCallback: (f: unknown) => f, promptNavigationRef, conversationIntentRef: { current: 0 }, cancelDictation: vi.fn(), dictationJobRef: { current: null },
    });
    return { ownerRef, append, fire, invalidate };
  }

  it('blocks delayed prompt after a manual conversation change or an account switch', () => {
    const manual = promptFixture(); manual.invalidate(); manual.fire(); expect(manual.append).not.toHaveBeenCalled();
    const owner = promptFixture(); owner.ownerRef.current = 'B'; owner.fire(); expect(owner.append).not.toHaveBeenCalled();
  });

  it('keeps initial prompt available for the one automatic startup draft adoption', () => {
    const f = promptFixture(); f.invalidate(true); f.fire(); expect(f.append).toHaveBeenCalledExactlyOnceWith('private prompt');
    const startup = screen.slice(screen.indexOf('const openConversation ='), screen.indexOf('const loadEarlierMessages ='));
    expect(startup).toContain('adoptUnassignedDraft && activeIdRef.current === null && !conversationDraftsRef.current.has(id)');
    expect(startup).toContain('invalidateCoachComposer(adoptingStartupDraft)');
  });
});

describe('nested Coach chrome ownership', () => {
  it('parent may publish the next DM layout before Coach cleanup without it being undone', () => {
    const start = screen.indexOf('const ownsChatChrome =');
    const end = screen.indexOf('const closeCoachMenu', start);
    let immersive = false, fullBleed = false, cleanup!: () => void;
    const setChatImmersive = vi.fn((value: boolean) => { immersive = value; });
    const setChatFullBleed = vi.fn((value: boolean) => { fullBleed = value; });
    const scope = {
      onBack: () => {}, useFocusEffect: (f: () => () => void) => { cleanup = f(); }, useCallback: (f: unknown) => f,
      focusedRef: { current: false }, setScreenFocused: vi.fn(), aiProcessing: { setAiCoachChatOpen: vi.fn() },
      setChatImmersive, setChatFullBleed, cancelCoachScroll: vi.fn(), setCoachScrolling: vi.fn(), coachGestureRef: { current: false }, coachScrollResumeRef: { current: null }, cancelDictation: vi.fn(),
    };
    run(screen.slice(start, end), 'undefined', scope);
    setChatImmersive(true); setChatFullBleed(true); cleanup();
    expect(immersive).toBe(true); expect(fullBleed).toBe(true);
    expect(setChatImmersive.mock.calls).toEqual([[true]]); expect(setChatFullBleed.mock.calls).toEqual([[true]]);
    run(screen.slice(start, end), 'undefined', { ...scope, onBack: undefined }); cleanup();
    expect(immersive).toBe(false); expect(fullBleed).toBe(false);
  });
});
