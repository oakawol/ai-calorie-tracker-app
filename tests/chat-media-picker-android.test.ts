import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isSystemPickerActive, withSystemPicker } from '../shared/systemPicker';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const camera = readFileSync('client/ChatCamera.tsx', 'utf8');

describe('Android media picker keeps the chat open', () => {
  it('picker activity is not treated as closing the app', async () => {
    expect(isSystemPickerActive()).toBe(false);
    await withSystemPicker(async () => {
      expect(isSystemPickerActive()).toBe(true);
      await withSystemPicker(async () => {
        expect(isSystemPickerActive()).toBe(true);
      });
      expect(isSystemPickerActive()).toBe(true);
    });
    expect(isSystemPickerActive()).toBe(false);
    await expect(withSystemPicker(async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(isSystemPickerActive()).toBe(false);
  });

  it('every chat media picker uses the guard and real background still hides secret chat', () => {
    expect(screen).toContain("if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();");
    expect(screen).toContain('const pickGalleryAssets = async');
    expect(screen).toContain('withSystemPicker(async () => {');
    expect(screen).toContain('withSystemPicker(() => picker.getDocumentAsync');
    expect(camera).toContain('const picked = await withSystemPicker(async () => {');
    // Gallery, document, wallpaper and icon pickers in the room
    // screen, plus the camera gallery picker.
    expect(screen.match(/withSystemPicker\(/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('Android message list keeps enough rows mounted and own media lands without blank scroll', () => {
    expect(screen).toContain("initialNumToRender={Platform.OS === 'android' ? 10 : 12}");
    expect(screen).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(screen).toContain("windowSize={Platform.OS === 'android' ? 5 : 7}");
    expect(screen).toContain('const ownMedia = ownLast && !!last && last.kind !== \'text\';');
    expect(screen).toContain('listRef.current?.scrollToOffset({ offset: Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current), animated: !ownMedia });');
  });
});
