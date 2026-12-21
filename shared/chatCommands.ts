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
