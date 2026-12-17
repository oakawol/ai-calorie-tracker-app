import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_ROOM_WALLPAPER_PRESET_IDS, ANIMATED_CHAT_THEMES, findChatTheme } from '../shared/chatThemes';

describe('animated chat wallpapers pack', () => {
  it('includes 10 unique animated themes and excludes OLED presets', () => {
    expect(ANIMATED_CHAT_THEMES).toHaveLength(10);
    expect(ANIMATED_CHAT_THEMES.some(theme => theme.id.startsWith('oled-'))).toBe(false);
    const ids = new Set(ANIMATED_CHAT_THEMES.map(theme => theme.id));
    expect(ids.size).toBe(10);
  });

  it('resolves both new animated themes and legacy presets', () => {
    expect(findChatTheme('oled-void')).toBeNull();
    expect(findChatTheme('anime')?.pattern).toBe('anime');
    expect(findChatTheme('candy')?.isLight).toBe(true);
    expect(findChatTheme('farm-night')?.label).toBe('Farm Night');
    expect(findChatTheme('unknown-id')).toBeNull();
  });

  it('keeps server ROOM_WALLPAPER_PRESETS aligned and posts wallpaper change update', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    for (const id of ALL_ROOM_WALLPAPER_PRESET_IDS) {
      expect(server).toContain(`'${id}'`);
    }
    expect(server).toContain('changed the chat wallpaper');
  });
});
