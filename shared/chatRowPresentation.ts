import type { ChatThemeSpec } from './chatThemes';
import { roomTickState, type RoomTickState } from './roomChatLogic';

interface ReceiptMessage {
  id: string;
  userId: string;
  kind: string;
  queued?: boolean;
  read?: boolean;
  delivered?: boolean;
}

/** Messages already follow the visible chronological/tap order. */
export function latestOutgoingReceiptId(messages: readonly ReceiptMessage[], me: string): string | null {
  if (!me) return null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.userId === me && message.kind !== 'system') return message.id;
  }
  return null;
}

/** One normal outgoing status. Queued rows remain explicit while awaiting delivery. */
export function chatRowReceipt(
  message: ReceiptMessage,
  album: readonly ReceiptMessage[] | null,
  me: string,
  latestOutgoingId: string | null,
): RoomTickState | null {
  if (!me || message.userId !== me || message.kind === 'system') return null;
  if (message.queued || album?.some(item => item.userId === me && item.queued)) return 'queued';
  const latest = message.id === latestOutgoingId ? message : album?.find(item => item.id === latestOutgoingId);
  if (latest && latest.userId === me && latest.kind !== 'system') {
    // Album head receipts can be older than the latest uploaded member.
    // Use the actual latest member rather than borrowing its head's Read.
    return roomTickState(latest);
  }
  return null;
}

/** Wallpaper tint is translucent and rounded by the caller. A dark
 * neutral scrim on an arbitrary photo is needed for contrast; curated
 * themes use their own readable receiver palette instead. */
export function chatTimestampColors(
  theme: ChatThemeSpec | null | undefined,
  photo: boolean,
  muted: string,
): { color: string; backgroundColor: string; pill: boolean } {
  if (photo) return { color: '#FFFFFF', backgroundColor: 'rgba(34,36,42,0.84)', pill: true };
  if (theme) {
    const backgroundColor = /^#[0-9a-f]{6}$/i.test(theme.rxBg) ? `${theme.rxBg}DB` : theme.rxBg;
    return { color: theme.rxText, backgroundColor, pill: true };
  }
  return { color: muted, backgroundColor: 'transparent', pill: false };
}
