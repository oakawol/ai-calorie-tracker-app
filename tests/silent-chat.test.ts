import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { silentChatCommand } from '../shared/silentChat';

const read = (path: string) => readFileSync(path, 'utf8');

describe('silent chat command', () => {
  it('recognises silent and unsilent commands only as the full message', () => {
    expect(silentChatCommand('/silent')).toBe(true);
    expect(silentChatCommand('  /SILENT ON  ')).toBe(true);
    expect(silentChatCommand('/unsilent')).toBe(false);
    expect(silentChatCommand('/silent off')).toBe(false);
    expect(silentChatCommand('/silent please')).toBeNull();
    expect(silentChatCommand('hello /silent')).toBeNull();
  });

  it('stores silent sending on the server and suppresses alerts', () => {
    const server = read('server/calorie-api/server.mjs');
    const screen = read('client/screens/RoomChatScreen.tsx');
    expect(server).toContain("ADD COLUMN send_silently");
    expect(server).toContain("section === 'silent-send'");
    expect(server).toContain('const senderSilent = sender?.send_silently === 1');
    expect(server).toContain('!senderSilent && (member.muted !== 1');
    expect(screen).toContain('silentChatCommand(draftRef.current)');
    expect(screen).toContain('Silent on. They will not get notifications.');
    expect(screen).toContain('/unsilent to turn off');
    // Local banner path: live silent messages are marked by the
    // server and the bridge stays quiet for them and for own sends.
    expect(server).toContain('payload.message.suppressNotification = true');
    expect(server).toContain("type: 'suppress_music_invite'");
    const bridge = read('client/ChatNotificationBridge.tsx');
    expect(bridge).toContain('suppressNotification');
    expect(bridge).toContain('event.message.userId === capturedOwner');
    expect(bridge).toContain('suppress_music_invite');
  });
});
