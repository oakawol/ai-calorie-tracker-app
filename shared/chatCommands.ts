import { secretChatCommand } from './secretChat';
import { silentChatCommand } from './silentChat';

// One exact toggle command check for text and captions.
// A command runs as a setting change and never sends as
// message text or media caption text.
export type ChatToggleCommand =
  | { kind: 'secret'; value: boolean }
  | { kind: 'silent'; value: boolean };

export function chatToggleCommand(text: string): ChatToggleCommand | null {
  const secret = secretChatCommand(text);
  if (secret !== null) return { kind: 'secret', value: secret };
  const silent = silentChatCommand(text);
  if (silent !== null) return { kind: 'silent', value: silent };
  return null;
}

// Queued sends keep the setting that was live when they were
// tapped. A toggle that jumps ahead of them would send those
// earlier messages under the new secret or silent setting.
// Refuse the change until this room queue has drained. A
// repeat of the current value changes nothing and may pass.
export function chatToggleBlockedByQueue(
  command: ChatToggleCommand,
  currentValue: boolean | undefined,
  queuedRoomIds: Iterable<string>,
  roomId: string,
): boolean {
  if (currentValue === command.value) return false;
  for (const queuedRoomId of queuedRoomIds) {
    if (queuedRoomId === roomId) return true;
  }
  return false;
}
