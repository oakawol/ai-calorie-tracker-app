import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {attachmentPopoverLayout} from '../shared/attachmentPopover';

const source = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const popover = source.slice(source.indexOf('{attachMounted && !recording && !voicePreview'), source.indexOf('{!!toastText && (', source.indexOf('{attachMounted && !recording && !voicePreview')));
describe('attachment popover viewport and lifecycle', () => {
  it.each([320, 360, 390, 430, 834])('fits width %d and anchors above the composer', width => {
    const layout = attachmentPopoverLayout(width, 700, 44, 34, 44);
    expect(layout.bottom).toBe(86);
    expect(layout.left + layout.width).toBeLessThanOrEqual(width - 12);
    expect(layout.maxHeight).toBeGreaterThanOrEqual(288);
  });
  it('constrains a keyboard or multiline composer in a short viewport', () => {
    const layout=attachmentPopoverLayout(320, 390, 25, 180, 106);
    expect(layout.bottom).toBe(294);
    expect(layout.maxHeight).toBe(55);
    expect(attachmentPopoverLayout(320, 250, 25, 180, 106).maxHeight).toBe(0);
  });
  it('overlays after the composer without growing the chat list, and scrolls the games menu', () => {
    expect(source.indexOf('{attachMounted && !recording && !voicePreview')).toBeGreaterThan(source.indexOf('onAttachmentAnchorLayout={onAttachmentAnchorLayout}'));
    expect(popover).toContain('StyleSheet.absoluteFillObject');
    expect(popover).toContain("position: 'absolute', ...attachmentLayout");
    expect(popover).toContain('style={{ flexShrink: 1 }}');
    expect(popover).toContain("attachPanel === 'games'");
    expect(popover).toContain("CHAT_GAME_TYPES.map");
  });
  it('closes outside, blocks covered chat receipts, and handles back before room departure', () => {
    expect(popover).toContain('accessibilityLabel="Close attachments"');
    expect(popover).toContain("pointerEvents={showAttach ? 'box-none' : 'none'}");
    expect(source).toContain('showRoomSearch || showAttach');
    const hardwareBack=source.slice(source.indexOf("BackHandler.addEventListener('hardwareBackPress'"), source.indexOf('return () => subscription.remove();', source.indexOf("BackHandler.addEventListener('hardwareBackPress'")));
    expect(hardwareBack.indexOf('if (showAttach)')).toBeLessThan(hardwareBack.indexOf('leaveChat()'));
    expect(hardwareBack).toContain("if (attachPanel === 'games') setAttachPanel('main')");
  });
  it('does not let an obsolete close animation unmount a reopened popover', () => {
    const animation=source.slice(source.indexOf('const attachAnim'), source.indexOf('const [showCreate'));
    expect(animation).toContain('finished && current');
    expect(animation).toContain('current = false; animation.stop()');
    expect(source).toContain("if (!showAttach) { Keyboard.dismiss(); setAttachPanel('main'); }");
  });
});
