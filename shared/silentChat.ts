export function silentChatCommand(text: string): boolean | null {
  const command = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (command === '/silent' || command === '/silent on') return true;
  if (command === '/unsilent' || command === '/silent off') return false;
  return null;
}
