// Reply quotes embed a copy of the original text and media metadata.
// Deleting/hiding the target must scrub every dependent copy, not just
// remove the target row from the message list.
export interface RoomReplyQuote {
  id: string;
  userId?: string;
  senderName: string;
  kind: string;
  text: string;
  deleted: boolean;
  durationMs?: number;
  bytes?: number;
  fileName?: string;
  mimeType?: string;
  originalMimeType?: string;
  originalBytes?: number;
  width?: number;
  height?: number;
}
type QuotedMessage = { replyTo?: RoomReplyQuote | null };

export function scrubRoomReplyQuote<T extends QuotedMessage>(message: T, gone?: ReadonlySet<string>): T {
  const reply = message.replyTo;
  if (!reply || !gone?.has(reply.id)) return message;
  if (reply.deleted && reply.kind === 'deleted' && !reply.text && !reply.durationMs && !reply.bytes
    && !reply.fileName && !reply.mimeType && !reply.originalMimeType && !reply.originalBytes && !reply.width && !reply.height) return message;
  return { ...message, replyTo: {
    id: reply.id, userId: reply.userId, senderName: reply.senderName,
    kind: 'deleted', text: '', deleted: true, durationMs: 0, bytes: 0,
  } };
}
// A mutation/queue acknowledgement can contain the pre-delete quote
// captured before its HTTP response. Keep the local scrub for the
// same target until an explicit authoritative restore, then apply
// current-opening deletion IDs even if no local quote was loaded.
export function protectRoomReplyQuote<T extends QuotedMessage>(current: T | undefined, incoming: T, gone?: ReadonlySet<string>): T {
  if (current?.replyTo?.deleted && incoming.replyTo?.id === current.replyTo.id) {
    return scrubRoomReplyQuote(incoming, new Set([current.replyTo.id]));
  }
  return scrubRoomReplyQuote(incoming, gone);
}

export function scrubRoomReplyQuotes<T extends QuotedMessage>(messages: T[], gone?: ReadonlySet<string>): T[] {
  if (!gone?.size) return messages;
  let next: T[] | null = null;
  messages.forEach((message, index) => {
    const clean = scrubRoomReplyQuote(message, gone);
    if (clean === message) return;
    next ??= [...messages];
    next[index] = clean;
  });
  return next ?? messages;
}

// A confirmed undo-hide can restore dependent quote metadata from the
// authoritative returned target. An unsent/deleted target cannot.
export function restoreRoomReplyQuotes<T extends QuotedMessage>(
  messages: T[],
  target: RoomReplyQuote,
): T[] {
  if (target.deleted) return messages;
  let next: T[] | null = null;
  messages.forEach((message, index) => {
    if (message.replyTo?.id !== target.id || !message.replyTo.deleted) return;
    next ??= [...messages];
    next[index] = { ...message, replyTo: {
      id: target.id, userId: target.userId, senderName: target.senderName, kind: target.kind,
      text: target.text.slice(0, 200), deleted: false, durationMs: target.durationMs, bytes: target.bytes,
      fileName: target.fileName, mimeType: target.mimeType, originalMimeType: target.originalMimeType,
      originalBytes: target.originalBytes, width: target.width, height: target.height,
    } };
  });
  return next ?? messages;
}
