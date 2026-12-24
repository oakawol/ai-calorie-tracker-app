import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {chatClockLabel,chatTimeLabel} from '../shared/dates';
import {lastSeenLabel} from '../shared/presenceStatus';
import {DM_CHAT_DARK,DM_CHAT_LIGHT,contrastRatio} from '../shared/chatContrast';
import {floatingChatHeaderClearance} from '../shared/floatingChatHeader';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
describe('premium room chat',()=>{
  it('formats local clock explicitly as twelve hours, including midnight and noon',()=>{
    const midnight=new Date(2026,11,24,0,5);
    const noon=new Date(2026,11,24,12,5);
    const evening=new Date(2026,11,24,19,54);
    expect(chatClockLabel(midnight.getTime())).toBe('12:05 am');
    expect(chatClockLabel(noon.getTime())).toBe('12:05 pm');
    expect(chatTimeLabel(evening.getTime(),evening)).toBe('7:54 pm');
    expect(lastSeenLabel(evening.getTime(),evening.getTime())).toBe('Last seen today 7:54 pm');
  });
  it('keeps the blue palette readable in both appearances',()=>{
    for(const palette of [DM_CHAT_DARK,DM_CHAT_LIGHT]) {
      expect(contrastRatio(palette.ownText,palette.own)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.otherText,palette.other)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('keeps text timestamp above group, receipts below, and correct viewport reserve',()=>{
    const rows=screen.slice(screen.indexOf('const renderChatRow ='),screen.indexOf('const renderChatRowRef'));
    expect(rows).not.toContain('inlineTextMeta');
    expect(rows).toContain("message.kind !== 'system' && firstOfRun");
    expect(rows).toContain("{own && (lastOfRun || tick === 'queued')");
    expect(rows).toContain('{messageMeta}');
    expect(screen).toContain('marginTop: chatTopClearance');
    expect(screen).toContain('viewOffset: 8');
    expect(floatingChatHeaderClearance(320,24)).toBe(154);
    expect(screen).toContain('const showSharedWallpaper = wallpaperPreferenceReady && sharedWallpaperVisible');
    expect(screen).toContain('const activeThemeId = !showSharedWallpaper ? null');
    expect(screen).toContain("selection.kind === 'clean' ? 'clean' : 'shared'");
    expect(screen).toContain('wallpaperPreferenceRevisionRef.current += 1');
  });
});
