import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('client/RoomProfile.tsx', 'utf8');
describe('chat profile room/account lifecycle', () => {
  it('prevents duplicate end-reached requests before loading paints and invalidates closed or switched sessions', () => {
    const load = source.slice(source.indexOf('const loadLibrary ='), source.indexOf('// Closing or changing room/account'));
    expect(load).toContain('libraryInFlightRef.current[kind] !== null');
    expect(load.indexOf('libraryInFlightRef.current[kind] = seq')).toBeLessThan(load.indexOf('await roomLibrary'));
    expect(load).toContain('mountedRef.current && visibleRef.current');
    expect(load).toContain('ownerRef.current === me && activeChatMediaCacheAccount() === targetAccount');
    expect(load).toContain('roomIdRef.current === targetRoomId && librarySeqRef.current[kind] === seq');
    expect(load.indexOf('if (!isCurrent()) return;')).toBeLessThan(load.indexOf('primeRoomMediaCache(targetRoomId'));
    expect(load).toContain('if (libraryInFlightRef.current[kind] === seq) libraryInFlightRef.current[kind] = null');
    expect(source).toContain("const kinds: RoomLibraryKind[] = ['documents', 'media', 'links']");
    expect(source).toContain('librarySeqRef.current[kind] += 1');
  });

  it('exposes actual native iOS dismissal without assuming Android emits it', () => {
    expect(source).toContain('onDismiss?: () => void');
    expect(source).toContain("onDismiss={Platform.OS === 'ios' ? onDismiss : undefined}");
  });

  it('closes child native sheets with the parent and clears old-room rows before the next modal paints', () => {
    expect(source).toContain('<Modal visible={visible && showNicknames}');
    expect(source).toContain('message={visible ? videoMessage : null}');
    const reset = source.slice(source.indexOf('// Closing or changing room/account'), source.indexOf('  useEffect(() => {', source.indexOf('// Closing or changing room/account')));
    expect(reset).toContain('useLayoutEffect');
    expect(reset).toContain('setShowNicknames(false)');
    expect(reset).toContain('setVideoMessage(null)');
    expect(reset).toContain('setLibrary(empty)');
    expect(reset).toContain('if (!visible) return;');
  });

  it('rechecks document ownership and visibility after native sharing availability resolves', () => {
    const document = source.slice(source.indexOf('const openDocument ='), source.indexOf('const openVideo ='));
    expect(document).toContain('activeChatMediaCacheAccount() === targetAccount && ownerRef.current === me');
    const availability = document.indexOf('const sharingAvailable');
    const guard = document.indexOf('if (!isCurrent()) return;', availability);
    expect(availability).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(availability);
    expect(guard).toBeLessThan(document.indexOf('await Sharing.shareAsync'));
    expect(guard).toBeLessThan(document.indexOf('await Share.share'));
  });

  it('does not publish a late nickname update from a different account', () => {
    const nickname = source.slice(source.indexOf('const saveNickname ='), source.indexOf('const openDocument ='));
    expect(nickname).toContain('activeChatMediaCacheAccount() === targetAccount');
    expect(nickname.indexOf('if (!accountCurrent()) return;')).toBeLessThan(nickname.indexOf('onNicknameSaved(result.room'));
    expect(nickname).toContain('if (uiCurrent())');
    expect(nickname).toContain('nicknameSaveOperationRef.current === operation');
  });
});
