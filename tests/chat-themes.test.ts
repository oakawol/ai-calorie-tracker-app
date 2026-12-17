import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_ROOM_WALLPAPER_PRESET_IDS, ANIMATED_CHAT_THEMES, findChatTheme } from '../shared/chatThemes';

describe('animated chat wallpapers pack', () => {
  it('includes all 15 animated themes including 5 pure #000000 AMOLED themes', () => {
    expect(ANIMATED_CHAT_THEMES).toHaveLength(15);
    const amoled = ANIMATED_CHAT_THEMES.filter(theme => theme.category === 'amoled');
    expect(amoled).toHaveLength(5);
    for (const theme of amoled) {
      expect(theme.bgColors[0]).toBe('#000000');
    }
  });

  it('resolves both new animated themes and legacy presets', () => {
    expect(findChatTheme('oled-void')?.label).toBe('OLED Void');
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
