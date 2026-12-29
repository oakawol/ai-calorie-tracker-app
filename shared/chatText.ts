export interface ChatTextSegment { text: string; bold?: boolean; italic?: boolean; code?: boolean }
export interface ChatMessageLike { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; clientMessageId?: string }

export function parseChatMarkdown(content: string): ChatTextSegment[] {
  const segments: ChatTextSegment[] = [];
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  lines.forEach((rawLine, lineIndex) => {
    if (lineIndex > 0) segments.push({ text: '\n' });
    let line = rawLine.trimEnd();
    if (/^\s*```/.test(line)) return;
    let forceBold = false;
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
    if (heading) { line = heading[1] || ''; forceBold = true; }
    const bullet = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bullet) line = `${bullet[1] || ''}• ${bullet[2] || ''}`;
    const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*(?=\S)[^*\n]*?\S\*)/g;
    let last = 0;
    for (const match of line.matchAll(pattern)) {
      const index = match.index ?? 0;
      if (index > last) segments.push({ text: line.slice(last, index), bold: forceBold || undefined });
      const token = match[0];
      const isDouble = token.startsWith('**') || token.startsWith('__');
      const isCode = token.startsWith('`');
      const isItalic = !isDouble && !isCode && token.startsWith('*');
      const inner = isDouble ? token.slice(2, -2) : token.slice(1, -1);
      segments.push({
        text: inner,
        bold: isDouble || forceBold ? true : undefined,
        italic: isItalic ? true : undefined,
        code: isCode ? true : undefined,
      });
      last = index + token.length;
    }
    if (last < line.length) segments.push({ text: line.slice(last), bold: forceBold || undefined });
  });
  return segments.filter(segment => segment.text.length > 0);
}

export function mergeChatMessages<T extends ChatMessageLike>(current: T[], incoming: T[]): T[] {
  const merged: T[] = [];
  const seenIds = new Set<string>();
  const indexByClientId = new Map<string, number>();
  let changed = false;
  const add = (message: T, replaceOptimistic: boolean) => {
    const clientId = message.clientMessageId;
    if (seenIds.has(message.id)) return;
    if (clientId && indexByClientId.has(clientId)) {
      if (replaceOptimistic) {
        const index = indexByClientId.get(clientId)!;
        if (merged[index]!.id.startsWith('local-')) {
          seenIds.delete(merged[index]!.id);
          merged[index] = message;
          seenIds.add(message.id);
          changed = true;
        }
      }
      return;
    }
    if (clientId) indexByClientId.set(clientId, merged.length);
    merged.push(message);
    seenIds.add(message.id);
    if (replaceOptimistic) changed = true;
  };
  current.forEach(message => add(message, false));
  incoming.forEach(message => add(message, true));
  let sorted = true;
  if (merged.length > 1) {
    let lastCreatedAt = merged[0]!.createdAt;
    for (let index = 1; index < merged.length; index += 1) {
      const createdAt = merged[index]!.createdAt;
      if (lastCreatedAt > createdAt) { sorted = false; break; }
      lastCreatedAt = createdAt;
    }
  }
  // With no accepted incoming items and no dropped duplicates, the
  // unique prefix is precisely current, in the same order. Do not
  // compare every identity a second time on a duplicate server refresh.
  if (sorted && !changed && merged.length === current.length) return current;
  if (!sorted) merged.sort((a, b) => a.createdAt - b.createdAt);
  return merged;
}
