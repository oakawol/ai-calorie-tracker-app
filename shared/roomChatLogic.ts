import { scrubRoomReplyQuotes, type RoomReplyQuote } from './roomReplyPrivacy';
import { mediaBatchIdentity } from './mediaBatch';
import type { AlbumMyReaction } from './chatReactions';
import { cleanFaceLensSpec, type FaceLensSpec } from './faceLenses';
import { cleanStepsSnapshot, type StepsSnapshot } from './stepsCard';
import { roomMediaFormatsForKind } from './roomMediaFormats';
import { eligibleChatLinkUrl, trimChatLinkTail } from './linkPreview';

export type { FaceLensSpec };
export type { StepsSnapshot };

export type RoomTickState = 'queued' | 'sent' | 'delivered' | 'read';

export function roomTickState(message: { queued?: boolean; delivered?: boolean; read?: boolean }): RoomTickState {
  if (message.queued) return 'queued';
  if (message.read) return 'read';
  if (message.delivered) return 'delivered';
  return 'sent';
}

export interface RoomReceipt {
  userId: string;
  deliveredAt: number;
  readAt: number;
  deliveredSeq?: number;
  readSeq?: number;
  joinedAt?: number;
}

// Per sender receipt summary. Others must all reach a message, so
// only the minimum read and delivered times matter. A late joiner
// counts only for messages at or after their join time, so dated
// receipts keep prefix minima by join time and a message reads the
// prefix up to its own time. Receipts with no join time always
// count. This replaces a filter and scan of every receipt for
// every message.
interface SenderReceiptSummary {
  alwaysCount: number;
  alwaysMinRead: number;
  alwaysMinDelivered: number;
  alwaysMinReadSeq: number;
  alwaysMinDeliveredSeq: number;
  joinedAts: number[];
  minRead: number[];
  minDelivered: number[];
  minReadSeq: number[];
  minDeliveredSeq: number[];
}

export function applyRoomReceipts<T extends { userId: string; createdAt: number; seq?: number; queued?: boolean; delivered: boolean; read: boolean }>(
  messages: T[],
  receipts: RoomReceipt[],
): T[] {
  if (!receipts.length) return messages;
  if (messages.every(message => (message.queued ? !message.delivered && !message.read : message.read && message.delivered))) return messages;
  let alwaysReceipts: RoomReceipt[] | null = null;
  let datedReceipts: RoomReceipt[] | null = null;
  const summaryBySender = new Map<string, SenderReceiptSummary>();
  const summaryFor = (senderId: string): SenderReceiptSummary => {
    const cached = summaryBySender.get(senderId);
    if (cached) return cached;
    if (!alwaysReceipts || !datedReceipts) {
      alwaysReceipts = [];
      datedReceipts = [];
      for (const receipt of receipts) {
        if (receipt.joinedAt === undefined) alwaysReceipts.push(receipt);
        // A NaN join time never satisfies joinedAt <= createdAt.
        else if (!Number.isNaN(receipt.joinedAt)) datedReceipts.push(receipt);
      }
      datedReceipts.sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
    }
    // Sequence wins over time when every counted receipt
    // carries one: two messages in one millisecond have one
    // time but two sequences, and a time only receipt marked
    // the later one read or delivered too. A missing sequence
    // poisons the minimum to NaN and time stays the fallback
    // for an older server.
    const readSeqOf = (receipt: RoomReceipt) => receipt.readSeq ?? Number.NaN;
    const deliveredSeqOf = (receipt: RoomReceipt) => (
      receipt.deliveredSeq === undefined && receipt.readSeq === undefined
        ? Number.NaN
        : Math.max(receipt.deliveredSeq ?? 0, receipt.readSeq ?? 0)
    );
    const summary: SenderReceiptSummary = {
      alwaysCount: 0,
      alwaysMinRead: Number.POSITIVE_INFINITY,
      alwaysMinDelivered: Number.POSITIVE_INFINITY,
      alwaysMinReadSeq: Number.POSITIVE_INFINITY,
      alwaysMinDeliveredSeq: Number.POSITIVE_INFINITY,
      joinedAts: [],
      minRead: [],
      minDelivered: [],
      minReadSeq: [],
      minDeliveredSeq: [],
    };
    for (const receipt of alwaysReceipts) {
      if (receipt.userId === senderId) continue;
      summary.alwaysCount += 1;
      summary.alwaysMinRead = Math.min(summary.alwaysMinRead, receipt.readAt);
      summary.alwaysMinDelivered = Math.min(
        summary.alwaysMinDelivered,
        Math.max(receipt.deliveredAt, receipt.readAt),
      );
      summary.alwaysMinReadSeq = Math.min(summary.alwaysMinReadSeq, readSeqOf(receipt));
      summary.alwaysMinDeliveredSeq = Math.min(summary.alwaysMinDeliveredSeq, deliveredSeqOf(receipt));
    }
    let minRead = Number.POSITIVE_INFINITY;
    let minDelivered = Number.POSITIVE_INFINITY;
    let minReadSeq = Number.POSITIVE_INFINITY;
    let minDeliveredSeq = Number.POSITIVE_INFINITY;
    for (const receipt of datedReceipts) {
      if (receipt.userId === senderId) continue;
      minRead = Math.min(minRead, receipt.readAt);
      minDelivered = Math.min(minDelivered, Math.max(receipt.deliveredAt, receipt.readAt));
      minReadSeq = Math.min(minReadSeq, readSeqOf(receipt));
      minDeliveredSeq = Math.min(minDeliveredSeq, deliveredSeqOf(receipt));
      summary.joinedAts.push(receipt.joinedAt as number);
      summary.minRead.push(minRead);
      summary.minDelivered.push(minDelivered);
      summary.minReadSeq.push(minReadSeq);
      summary.minDeliveredSeq.push(minDeliveredSeq);
    }
    summaryBySender.set(senderId, summary);
    return summary;
  };
  let next: T[] | null = null;
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!;
    if (!message.queued && message.read && message.delivered) continue;
    let updated: T | null = null;
    if (message.queued) {
      if (!message.delivered && !message.read) continue;
      updated = { ...message, delivered: false, read: false };
    } else {
      const summary = summaryFor(message.userId);
      // Count of dated others who had joined by this message.
      let low = 0;
      let high = summary.joinedAts.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (summary.joinedAts[mid]! <= message.createdAt) low = mid + 1;
        else high = mid;
      }
      if (summary.alwaysCount + low === 0) continue;
      const minRead = Math.min(
        summary.alwaysMinRead,
        low > 0 ? summary.minRead[low - 1]! : Number.POSITIVE_INFINITY,
      );
      const minDelivered = Math.min(
        summary.alwaysMinDelivered,
        low > 0 ? summary.minDelivered[low - 1]! : Number.POSITIVE_INFINITY,
      );
      const minReadSeq = Math.min(
        summary.alwaysMinReadSeq,
        low > 0 ? summary.minReadSeq[low - 1]! : Number.POSITIVE_INFINITY,
      );
      const minDeliveredSeq = Math.min(
        summary.alwaysMinDeliveredSeq,
        low > 0 ? summary.minDeliveredSeq[low - 1]! : Number.POSITIVE_INFINITY,
      );
      const seq = typeof message.seq === 'number' && message.seq > 0 ? message.seq : null;
      const read = message.read || (seq !== null && Number.isFinite(minReadSeq)
        ? minReadSeq >= seq
        : minRead >= message.createdAt);
      const delivered = message.delivered || read || (seq !== null && Number.isFinite(minDeliveredSeq)
        ? minDeliveredSeq >= seq
        : minDelivered >= message.createdAt);
      if (delivered === message.delivered && read === message.read) continue;
      updated = { ...message, delivered, read };
    }
    next ??= [...messages];
    next[index] = updated;
  }
  return next ?? messages;
}

export function mergeRoomMessageReceiptState<T extends { queued?: boolean; queueSeq?: number; delivered: boolean; read: boolean }>(
  current: T | undefined,
  incoming: T,
): T {
  if (!current || incoming.queued) return incoming;
  const read = current.read || incoming.read;
  const delivered = current.delivered || incoming.delivered || read;
  // The queue's tap-order stamp is session-local, never echoed by the
  // server. Keep it when confirming or updating the same message.
  const inheritQueueSeq = incoming.queueSeq === undefined && typeof current.queueSeq === 'number';
  if (!inheritQueueSeq && read === incoming.read && delivered === incoming.delivered) return incoming;
  return inheritQueueSeq ? { ...incoming, delivered, read, queueSeq: current.queueSeq } : { ...incoming, delivered, read };
}

// An edit answer is a snapshot from when the edit landed. Socket
// updates that arrived while it was in flight are newer: a delete
// must stay deleted, reactions must not rewind, and delivered or
// read receipts must not drop back to single tick.
export function mergeEditedRoomMessage<T extends {
  queued?: boolean;
  delivered: boolean;
  read: boolean;
  deleted?: boolean;
  editedAt?: number;
  reactions?: unknown;
  albumMyReaction?: unknown;
}>(
  current: T | undefined,
  incoming: T,
): T {
  if (!current) return incoming;
  if (current.deleted) return current;
  if ((current.editedAt ?? 0) > (incoming.editedAt ?? 0)) return mergeRoomMessageReceiptState(incoming, current);
  const merged = mergeRoomMessageReceiptState(current, incoming);
  return {
    ...merged,
    deleted: current.deleted ?? merged.deleted,
    reactions: current.reactions ?? merged.reactions,
    ...('albumMyReaction' in current
      ? { albumMyReaction: current.albumMyReaction }
      : {}),
  };
}

export function isHdRoomImage(message: { bytes?: number; width?: number; height?: number; original?: boolean }): boolean {
  if (message.original) return true;
  const longest = Math.max(message.width ?? 0, message.height ?? 0);
  if (longest >= 1600) return true;
  return longest === 0 && (message.bytes ?? 0) >= 2 * 1024 * 1024;
}

export interface RichTextSegment { text: string; mention?: boolean; url?: string }

// One balanced bracket trimmer for rich text, the room library
// link list and link previews. See shared/linkPreview.ts.
export const trimChatUrlTail = trimChatLinkTail;

export function extractFirstUrl(text: string): string | null {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return trimChatUrlTail(match[0]);
}

// Case folding can change length: dotted capital I folds to two
// code units and sharp s folds to ss. Folding the whole message
// and reusing folded indexes on the original text shifted every
// mention after such a character and sliced the wrong name.
// Fold once with an index map back to the original text, so a
// folded match always slices the exact original name.
// Greek sigma has two lowercase forms. The final form depends
// on word position so per character folding must map both
// lowercase forms and the capital form to one shared form.
// A name ending in final sigma then matches typed capitals.
const FOLD_SPECIALS: Record<string, string> = {
  'ß': 'ss', 'ẞ': 'ss', 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl',
  'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st',
  'Σ': 'σ', 'ς': 'σ',
};

export function foldMentionText(value: string): string {
  let folded = '';
  for (const char of value) folded += FOLD_SPECIALS[char] ?? char.toLowerCase();
  return folded;
}

function foldWithIndex(source: string): {
  folded: string;
  sourceIndex: number[];
  foldedIndex: number[];
} {
  let folded = '';
  const sourceIndex: number[] = [];
  const foldedIndex: number[] = new Array(source.length + 1).fill(0);
  let index = 0;
  for (const char of source) {
    foldedIndex[index] = folded.length;
    const part = FOLD_SPECIALS[char] ?? char.toLowerCase();
    for (let unit = 0; unit < part.length; unit += 1) sourceIndex.push(index);
    folded += part;
    index += char.length;
  }
  foldedIndex[source.length] = folded.length;
  sourceIndex.push(source.length);
  return { folded, sourceIndex, foldedIndex };
}

function codePointBefore(source: string, index: number): string {
  if (index <= 0) return '';
  const pair = source.slice(Math.max(0, index - 2), index);
  const chars = [...pair];
  return chars[chars.length - 1] ?? '';
}

function codePointAt(source: string, index: number): string {
  if (index >= source.length) return '';
  return [...source.slice(index, index + 2)][0] ?? '';
}

const MENTION_WORD_CHAR = /[\p{L}\p{N}\p{M}\p{Pc}]/u;

// Server parity: an email address or glued word is not a
// mention. An at sign after a letter, digit, mark, connector
// punctuation or dot never highlights, exactly like the server
// ping scan. Combining marks count, so a Hindi name ending in
// a matra still glues the at sign to the word before it.
function mentionBoundaryBefore(source: string, atIndex: number): boolean {
  const before = codePointBefore(source, atIndex);
  return !before || (!MENTION_WORD_CHAR.test(before) && before !== '.');
}

// A name may itself carry punctuation, like Mary-Jane, O'Brien
// or Dr. Aviral, and the longest name wins. What follows the
// name decides the boundary: a word character glues it to a
// longer word, and joining punctuation followed by a word
// character glues it too, so the short name inside a hyphenated
// or dotted word never pings the wrong person. A possessive
// apostrophe s still counts as a mention of that person.
function mentionBoundaryAfter(source: string, endIndex: number): boolean {
  const after = codePointAt(source, endIndex);
  if (!after) return true;
  if (MENTION_WORD_CHAR.test(after)) return false;
  if ("-'’._".includes(after)) {
    const following = codePointAt(source, endIndex + after.length);
    if (following && MENTION_WORD_CHAR.test(following)) {
      if ((after === "'" || after === '’') && /[sS]/.test(following)) {
        const afterPossessive = codePointAt(source, endIndex + after.length + following.length);
        return !afterPossessive || !MENTION_WORD_CHAR.test(afterPossessive);
      }
      return false;
    }
  }
  return true;
}

// One bare domain gate for highlight and suggestion. Labels
// and endings may carry combining marks and joiners so Indic
// and other unicode domains count beside punycode endings.
// The server ping scan uses the same label and ending shapes.
const BARE_DOMAIN_LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}\u200c\u200d-]{0,61}[\p{L}\p{N}\p{M}])?`;
const BARE_DOMAIN_ENDING = String.raw`(?:xn--[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,57}[\p{L}\p{N}])?|\p{L}(?:[\p{L}\p{M}]{0,61}[\p{L}\p{M}]))`;
const BARE_DOMAIN_SOURCE = String.raw`(?:${BARE_DOMAIN_LABEL}\.){1,20}${BARE_DOMAIN_ENDING}(?::\d{1,5})?[/?#][^\s<>"']*`;
const BARE_DOMAIN_TAIL_PATTERN = new RegExp(`${BARE_DOMAIN_SOURCE}$`, 'iu');

export function parseRichTextSegments(text: string, memberNames: string[]): RichTextSegment[] {
  const source = String(text || '');
  if (!source) return [];
  // Only an explicit HTTP(S) URL or an @mention can produce a
  // non-plain segment. Bare paths still matter when excluding mentions.
  if (!source.includes('@') && !/https?:\/\//i.test(source)) return [{ text: source }];
  const needles = [...new Set(
    [...memberNames, 'everyone']
      .map(name => name.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map(name => foldMentionText(name)),
  )].sort((a, b) => b.length - a.length);
  const { folded, sourceIndex, foldedIndex } = foldWithIndex(source);
  // A bare domain path is still a link span for mentions.
  // The at sign inside it names a profile on that site and
  // never highlights here or pings on the server. Only a
  // full web address becomes a tappable link segment.
  const urlPattern = new RegExp(
    String.raw`(?:https?:\/\/[^\s<>"']+|(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?[/?#][^\s<>"']*|localhost(?::\d{1,5})?[/?#][^\s<>"']*|${BARE_DOMAIN_SOURCE})`,
    'giu',
  );
  const segments: RichTextSegment[] = [];
  let offset = 0;
  let urlMatch = urlPattern.exec(source);
  while (offset < source.length) {
    // A sequence of mentions before the next URL shares the same
    // lookahead. Never scan the remaining text again for each mention.
    if (urlMatch && urlMatch.index < offset) {
      urlPattern.lastIndex = offset;
      urlMatch = urlPattern.exec(source);
    }
    const urlIndex = urlMatch ? urlMatch.index : -1;
    let mentionIndex = -1;
    let mentionLength = 0;
    const mentionSearchEnd = urlIndex >= 0 ? urlIndex : source.length;
    let atIndex = source.indexOf('@', offset);
    while (atIndex >= 0 && atIndex < mentionSearchEnd && mentionIndex < 0) {
      if (!mentionBoundaryBefore(source, atIndex)) {
        atIndex = source.indexOf('@', atIndex + 1);
        continue;
      }
      const foldedAt = foldedIndex[atIndex]!;
      for (const needle of needles) {
        if (!folded.startsWith(`@${needle}`, foldedAt)) continue;
        const endIndex = sourceIndex[foldedAt + 1 + needle.length]!;
        if (!mentionBoundaryAfter(source, endIndex)) continue;
        mentionIndex = atIndex;
        mentionLength = endIndex - atIndex;
        break;
      }
      if (mentionIndex < 0) atIndex = source.indexOf('@', atIndex + 1);
    }
    // Mentions are searched strictly before the URL, so a tie is impossible.
    const useUrl = urlMatch !== null && mentionIndex < 0;
    const urlText = useUrl ? trimChatUrlTail(urlMatch![0]) : '';
    const nextIndex = useUrl ? urlIndex : mentionIndex;
    if (nextIndex < 0) {
      segments.push({ text: source.slice(offset) });
      break;
    }
    if (useUrl && eligibleChatLinkUrl(urlText) === null) {
      // A dead or ineligible link stays plain text. Scanning
      // continues after it so a later mention or eligible
      // link in the same message still works.
      segments.push({ text: source.slice(offset, urlIndex + urlText.length) });
      offset = urlIndex + urlText.length;
      continue;
    }
    if (nextIndex > offset) segments.push({ text: source.slice(offset, nextIndex) });
    if (useUrl) {
      segments.push({ text: urlText, url: urlText });
      offset = urlIndex + urlText.length;
    } else {
      segments.push({ text: source.slice(mentionIndex, mentionIndex + mentionLength), mention: true });
      offset = mentionIndex + mentionLength;
    }
  }
  const merged: RichTextSegment[] = [];
  for (const segment of segments) {
    if (!segment.text) continue;
    const previous = merged[merged.length - 1];
    if (previous && !previous.mention && !previous.url && !segment.mention && !segment.url) {
      previous.text += segment.text;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

export interface MentionMemberLike {
  userId: string;
  displayName: string;
  nickname?: string;
}

// Names owned by exactly one member, counting both the nickname
// and the display name like the server ping scan. A name shared
// by two members pings nobody on the server, so it must not
// highlight in the bubble and must not be offered as a mention
// suggestion either. Picking it inserted an ambiguous mention
// that looked right and notified no one.
export function uniqueMentionNames(members: MentionMemberLike[]): string[] {
  const owners = new Map<string, { name: string; ids: Set<string> }>();
  for (const member of members) {
    for (const raw of [member.nickname, member.displayName]) {
      const name = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!name) continue;
      const folded = foldMentionText(name);
      if (folded === 'everyone') continue;
      if (!owners.has(folded)) owners.set(folded, { name, ids: new Set() });
      owners.get(folded)!.ids.add(member.userId);
    }
  }
  return [...owners.values()].filter(entry => entry.ids.size === 1).map(entry => entry.name);
}

// A suggestion inserts the member display name, so that exact
// name must be unique owned. Everyone is never a suggestion:
// that mention pings the whole room, not that one member.
export function mentionSuggestionNameIsUnique(
  members: MentionMemberLike[],
  displayName: string,
  foldedUniqueNames?: ReadonlySet<string>,
): boolean {
  const folded = foldMentionText(displayName.replace(/\s+/g, ' ').trim());
  if (!folded || folded === 'everyone') return false;
  // A caller scanning many members passes the folded set once.
  // The set must come from uniqueMentionNames for those members.
  if (foldedUniqueNames) return foldedUniqueNames.has(folded);
  return uniqueMentionNames(members).some(name => foldMentionText(name) === folded);
}

// The name a suggestion inserts for one member. The shown
// name wins when it is unique. A shared nickname falls back
// to a unique display name and a shared display name falls
// back to a unique nickname so either typed name can still
// offer a mention that pings exactly this member.
export function mentionSuggestionName(
  members: MentionMemberLike[],
  member: MentionMemberLike,
  foldedUniqueNames?: ReadonlySet<string>,
): string | null {
  const shown = member.nickname?.trim() || member.displayName.trim();
  const candidates = [shown, member.displayName.trim(), member.nickname?.trim() || ''];
  for (const candidate of candidates) {
    if (candidate && mentionSuggestionNameIsUnique(members, candidate, foldedUniqueNames)) return candidate;
  }
  return null;
}

export function mentionedNames(text: string, memberNames: string[]): string[] {
  const found = new Set<string>();
  for (const segment of parseRichTextSegments(text, memberNames)) {
    if (segment.mention) found.add(foldMentionText(segment.text.slice(1)));
  }
  return [...found];
}

// The mention being typed at the cursor or null. The cursor
// may sit inside the draft with more text after it and only
// the text before the cursor names the query. The boundary
// matches the rich text mention boundary. An emoji or a
// closing bracket before the at sign opens suggestions just
// like a space does. A word character or a dot before it
// never does so an email stays quiet. An at sign inside a
// link path also stays quiet. The query carries every
// character a display name can carry.
const MENTION_QUERY_CHARS = String.raw`[\p{L}\p{N}\p{M}\p{S}\p{Extended_Pictographic} .,!?;:'’‘"“”()\[\]{}<>+\-–—/\\|#$%^&*=~` + '`' + String.raw`_•·…¡¿«»‹›「」『』【】〈〉《》（）［］｛｝\u200d\ufe0f]`;
const MENTION_QUERY_PATTERN = new RegExp(
  String.raw`@(${MENTION_QUERY_CHARS}{0,60})$`,
  'u',
);

function mentionCursorAt(value: string, cursor?: number): number {
  if (cursor === undefined || !Number.isFinite(cursor)) return value.length;
  return Math.min(value.length, Math.max(0, Math.floor(cursor)));
}

function mentionQueryMatch(
  value: string,
  cursor?: number,
): { atIndex: number; query: string; cursor: number } | null {
  const at = mentionCursorAt(value, cursor);
  const head = value.slice(0, at);
  const match = head.match(MENTION_QUERY_PATTERN);
  if (!match) return null;
  const atIndex = head.length - match[0].length;
  if (!mentionBoundaryBefore(head, atIndex)) return null;
  const tokenStart = Math.max(
    head.lastIndexOf(' ', atIndex - 1),
    head.lastIndexOf('\n', atIndex - 1),
    head.lastIndexOf('\t', atIndex - 1),
  ) + 1;
  const tokenBefore = head.slice(tokenStart, atIndex);
  if (/(?:https?:\/\/|www\.)[^\s]*$/i.test(tokenBefore)) return null;
  if (BARE_DOMAIN_TAIL_PATTERN.test(tokenBefore)) return null;
  if (/^[^\s]*(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?[/?#][^\s]*$/i.test(tokenBefore)) return null;
  if (/^[^\s]*localhost(?::\d{1,5})?[/?#][^\s]*$/i.test(tokenBefore)) return null;
  return { atIndex, query: (match[1] ?? '').trimStart().toLowerCase(), cursor: at };
}

export function mentionQueryForDraft(value: string, cursor?: number): string | null {
  return mentionQueryMatch(value, cursor)?.query ?? null;
}

export function mentionNameMatchesQuery(name: string, query: string): boolean {
  return foldMentionText(name).includes(foldMentionText(query));
}

// A member answers to the nickname and to the display name.
// Typing either one offers the member. The inserted name
// stays the name shown in the suggestion row.
export function mentionMemberMatchesQuery(
  member: { displayName: string; nickname?: string },
  query: string,
): boolean {
  return mentionNameMatchesQuery(member.displayName, query)
    || (!!member.nickname?.trim() && mentionNameMatchesQuery(member.nickname, query));
}

// Suggestion rank for one member. An exact name wins first and
// a name prefix wins next. A later word prefix beats a plain
// substring match. The caller sorts by this rank before it cuts
// the list so a strong match late in the room still shows.
export function mentionSuggestionRank(
  member: { displayName: string; nickname?: string },
  insertedName: string,
  query: string,
): number {
  const foldedQuery = foldMentionText(query.trim());
  if (!foldedQuery) return 1;
  const names = [insertedName, member.displayName, member.nickname || '']
    .map(name => foldMentionText(name.replace(/\s+/g, ' ').trim()))
    .filter(Boolean);
  if (names.some(name => name === foldedQuery)) return 0;
  if (names.some(name => name.startsWith(foldedQuery))) return 1;
  if (names.some(name => name.split(' ').some(word => word.startsWith(foldedQuery)))) return 2;
  return 3;
}

/** Four fixed ranks, stable within each bucket. Keep only five candidates
 * per rank instead of sorting the whole roster and normalizing names again
 * on every comparator call. A later exact hit still outranks early prefixes. */
export function topMentionSuggestions<T extends MentionMemberLike>(
  members: T[],
  me: string,
  query: string,
  foldedUniqueNames: ReadonlySet<string>,
): { member: T; name: string }[] {
  const buckets: { member: T; name: string }[][] = [[], [], [], []];
  const onlyOneRank = !foldMentionText(query.trim());
  for (const member of members) {
    if (member.userId === me || !mentionMemberMatchesQuery(member, query)) continue;
    const name = mentionSuggestionName(members, member, foldedUniqueNames);
    if (!name) continue;
    const bucket = buckets[mentionSuggestionRank(member, name, query)]!;
    if (bucket.length < 5) bucket.push({ member, name });
    if (buckets[0]!.length === 5 || (onlyOneRank && buckets[1]!.length === 5)) break;
  }
  const result: { member: T; name: string }[] = [];
  for (const bucket of buckets) {
    for (const entry of bucket) {
      result.push(entry);
      if (result.length === 5) return result;
    }
  }
  return result;
}

// Picking a suggestion replaces exactly the typed query.
// Text after the cursor stays. A typed tail with no space
// in it belongs to the same typed word and goes with the
// query so the rest of that word never repeats after the
// picked name. Slicing by index keeps the prefix untouched
// and keeps a dollar sign in the name literal.
export function replaceMentionQueryAtCursor(
  draft: string,
  name: string,
  cursor?: number,
): { text: string; cursor: number } {
  const match = mentionQueryMatch(draft, cursor);
  if (!match) return { text: draft, cursor: mentionCursorAt(draft, cursor) };
  const tail = draft.slice(match.cursor);
  const typedWordContinues = match.cursor > 0 && !/\s/.test(draft[match.cursor - 1]!);
  const suffix = typedWordContinues ? tail.replace(/^\S+/, '') : tail;
  const existingSeparator = /^\s/.test(suffix);
  const inserted = `@${name}${existingSeparator ? '' : ' '}`;
  const text = `${draft.slice(0, match.atIndex)}${inserted}${suffix}`;
  // Skip the existing separator just as we advance past an inserted
  // space at the end. Otherwise continuing to type in the middle of a
  // draft attaches new letters directly to the completed mention.
  const separatorLength = existingSeparator ? (suffix.startsWith('\r\n') ? 2 : 1) : 0;
  return { text, cursor: match.atIndex + inserted.length + separatorLength };
}

export function replaceMentionQuery(draft: string, name: string, cursor?: number): string {
  return replaceMentionQueryAtCursor(draft, name, cursor).text;
}

export function normalizeWaveform(samples: number[], bars = 32): number[] {
  const clean: number[] = [];
  for (const value of samples) if (Number.isFinite(value)) clean.push(Math.min(1, Math.max(0, value)));
  if (!clean.length) return Array.from({ length: bars }, () => 0.18);
  const out: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    const start = Math.floor((i * clean.length) / bars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * clean.length) / bars));
    let peak = 0;
    for (let index = start; index < end; index += 1) {
      if (clean[index]! > peak) peak = clean[index]!;
    }
    out.push(Math.max(0.12, Math.min(1, peak)));
  }
  return out;
}

export function meteringToLevel(meteringDb: number | undefined): number {
  if (typeof meteringDb !== 'number' || !Number.isFinite(meteringDb)) return 0.06;
  const normalized = Math.min(1, Math.max(0, (meteringDb + 55) / 50));
  return Math.min(1, Math.max(0.04, Math.pow(normalized, 0.72)));
}

export const ROOM_DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;

const DOCUMENT_EXTENSIONS = new Set(roomMediaFormatsForKind('document').map(format => format.extension));

export function documentExtension(name: string): string {
  const clean = String(name || '').split(/[\\/]/).pop() ?? '';
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function isAllowedRoomDocument(name: string, size: number): boolean {
  return size > 0 && size <= ROOM_DOCUMENT_MAX_BYTES && DOCUMENT_EXTENSIONS.has(documentExtension(name));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

export const ROOM_ALBUM_MAX_PHOTOS = 30;

// One Media pick sends photos and videos together, at most 30
// items in total. Selection order is kept: each run of photos
// beside each other is one album (a lone photo stays single)
// and every video goes on its own between those runs.
export const ROOM_MEDIA_MAX_ITEMS = 30;

export type MixedMediaGroup<T> =
  | { kind: 'album'; items: T[] }
  | { kind: 'photo'; items: [T] }
  | { kind: 'video'; items: [T] };

export function mixedMediaGroups<T extends { type?: string | null }>(assets: readonly T[]): MixedMediaGroup<T>[] {
  const groups: MixedMediaGroup<T>[] = [];
  let photos: T[] = [];
  const flushPhotos = () => {
    if (photos.length === 1) groups.push({ kind: 'photo', items: [photos[0]!] });
    else if (photos.length > 1) groups.push({ kind: 'album', items: photos });
    photos = [];
  };
  for (const asset of assets.slice(0, ROOM_MEDIA_MAX_ITEMS)) {
    if (asset.type === 'video') {
      flushPhotos();
      groups.push({ kind: 'video', items: [asset] });
    } else {
      photos.push(asset);
    }
  }
  flushPhotos();
  return groups;
}

export function cleanAlbumFields(value: { albumId?: unknown; albumIndex?: unknown; albumCount?: unknown }): { albumId?: string; albumIndex?: number; albumCount?: number } {
  const albumId = typeof value.albumId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value.albumId) ? value.albumId : undefined;
  const albumCount = typeof value.albumCount === 'number' && Number.isInteger(value.albumCount) && value.albumCount >= 2 && value.albumCount <= ROOM_ALBUM_MAX_PHOTOS ? value.albumCount : undefined;
  const albumIndex = typeof value.albumIndex === 'number' && Number.isInteger(value.albumIndex) && albumCount !== undefined && value.albumIndex >= 0 && value.albumIndex < albumCount ? value.albumIndex : undefined;
  if (!albumId || albumCount === undefined || albumIndex === undefined) return {};
  return { albumId, albumIndex, albumCount };
}

// Album grid shape comes from the album total, not from how many
// photos have loaded so far. Pagination can hand the bubble two
// photos of a nine photo album first; sizing the grid from the
// loaded count jumped the row height as the rest arrived. The
// layout count caps at the tiles the grid shows, four in safe
// mode and five otherwise, the height is reserved for that
// layout, and the overlay counts the photos past the layout.
export function albumGridLayout(albumTotal: number, safeMode = false): {
  layoutCount: number;
  extra: number;
  height: number;
} {
  const total = Number.isFinite(albumTotal) ? Math.max(1, Math.floor(albumTotal)) : 1;
  const layoutCount = Math.min(total, safeMode ? 4 : 5);
  const heights = [240, 190, 210, 250, 280];
  return {
    layoutCount,
    extra: Math.max(0, total - layoutCount),
    height: heights[layoutCount - 1]!,
  };
}

// An album id is only unique per sender, like a client message
// id. Two senders can upload albums with the same album id in
// one room. Grouping, reactions and counts must scope the
// album id by sender or the two albums merge into one bubble
// with mixed photos, reactions and counts.
export function albumIdentity(message: {
  userId?: string;
  albumId?: string;
}): string | null {
  return message.albumId
    ? `${message.userId || 'unknown'}|${message.albumId}`
    : null;
}

export interface AlbumCountMessage {
  id: string;
  userId?: string;
  albumId?: string;
  albumIndex?: number;
  albumCount?: number;
  albumCanonicalId?: string;
  albumCaption?: string;
  albumMyReaction?: AlbumMyReaction | null;
  deleted?: boolean;
}

// Server actual album state for one sender album, carried on a
// deleted, hidden or cleanup event. It lets loaded siblings
// refresh even when the removed photo itself was never loaded
// on this phone, where a local decrement has nothing to count.
export interface AlbumActualUpdate {
  userId?: string;
  albumId?: string;
  albumCount?: number;
  // Null clears a stale canonical or caption, for example when
  // the album head that carried the caption was deleted. A
  // missing field keeps the loaded value.
  albumCanonicalId?: string | null;
  albumCaption?: string | null;
  // My reaction state after the removal, for the viewer the
  // event was sent to. Null clears it when the removed photo
  // held mine. Missing keeps the loaded value.
  albumMyReaction?: AlbumMyReaction | null;
}

export function applyAlbumActualUpdates<T extends AlbumCountMessage>(
  messages: T[],
  updates: readonly AlbumActualUpdate[],
): T[] {
  const byAlbum = new Map<string, AlbumActualUpdate>();
  for (const update of updates) {
    const identity = albumIdentity(update);
    if (identity) byAlbum.set(identity, update);
  }
  if (!byAlbum.size) return messages;
  let changed = false;
  const next = messages.map(message => {
    if (message.deleted) return message;
    const identity = albumIdentity(message);
    const update = identity ? byAlbum.get(identity) : undefined;
    if (!update) return message;
    const albumCount = typeof update.albumCount === 'number'
      ? update.albumCount
      : message.albumCount;
    const albumCanonicalId = 'albumCanonicalId' in update
      ? update.albumCanonicalId ?? undefined
      : message.albumCanonicalId;
    const albumCaption = 'albumCaption' in update
      ? update.albumCaption ?? undefined
      : message.albumCaption;
    const albumMyReaction = 'albumMyReaction' in update
      ? update.albumMyReaction ?? null
      : message.albumMyReaction;
    if (albumCount === message.albumCount
      && albumCanonicalId === message.albumCanonicalId
      && albumCaption === message.albumCaption
      && JSON.stringify(albumMyReaction ?? null) === JSON.stringify(message.albumMyReaction ?? null)) return message;
    changed = true;
    return { ...message, albumCount, albumCanonicalId, albumCaption, albumMyReaction };
  });
  return changed ? next : messages;
}

// A deleted or hidden album photo leaves its siblings carrying
// the old album count, so the grid kept reserving height and an
// overlay for a photo that is gone. Refresh the siblings to the
// actual remaining count: the known count minus the removed
// photos of that sender album, never below the siblings still
// loaded. Removed photos that were never loaded refresh their
// siblings from the album state the event carries.
export function refreshAlbumCountsAfterRemoval<T extends AlbumCountMessage>(
  messages: T[],
  removedIds: Iterable<string>,
  removedInfo: readonly AlbumActualUpdate[] = [],
): T[] {
  const removed = new Set(removedIds);
  if (!removed.size && !removedInfo.length) return messages;
  // A server actual count wins exactly. It already accounts for
  // the removed photo, so decrementing again would undercount.
  const actualAlbums = new Set(
    removedInfo
      .filter(info => typeof info.albumCount === 'number')
      .map(info => albumIdentity(info))
      .filter(Boolean),
  );
  const withActual = applyAlbumActualUpdates(messages, removedInfo);
  const removedByAlbum = new Map<string, number>();
  for (const message of withActual) {
    if (!removed.has(message.id) || message.deleted) continue;
    const identity = albumIdentity(message);
    if (identity && !actualAlbums.has(identity)) {
      removedByAlbum.set(identity, (removedByAlbum.get(identity) ?? 0) + 1);
    }
  }
  // Removed photos that were never loaded still decrement their
  // loaded siblings when the event names their album. Without
  // this an unloaded deleted or hidden photo kept reserving
  // grid height and overlay count on the siblings on screen.
  const loadedRemovedIds = new Set(
    withActual.filter(message => removed.has(message.id)).map(message => message.id),
  );
  for (const info of removedInfo) {
    const identity = albumIdentity(info);
    if (!identity || actualAlbums.has(identity)) continue;
    const infoId = (info as AlbumCountMessage).id;
    if (infoId && loadedRemovedIds.has(infoId)) continue;
    removedByAlbum.set(identity, (removedByAlbum.get(identity) ?? 0) + 1);
  }
  if (!removedByAlbum.size) return withActual;
  const loadedByAlbum = new Map<string, number>();
  for (const message of withActual) {
    if (removed.has(message.id) || message.deleted) continue;
    const identity = albumIdentity(message);
    if (identity) loadedByAlbum.set(identity, (loadedByAlbum.get(identity) ?? 0) + 1);
  }
  let changed = withActual !== messages;
  const next = withActual.map(message => {
    if (removed.has(message.id) || message.deleted) return message;
    const identity = albumIdentity(message);
    const gone = identity ? removedByAlbum.get(identity) : undefined;
    if (!gone) return message;
    const loaded = loadedByAlbum.get(identity!) ?? 0;
    const known = typeof message.albumCount === 'number' && message.albumCount > 0
      ? message.albumCount
      : loaded + gone;
    const actual = Math.max(loaded, known - gone);
    if (actual === message.albumCount) return message;
    changed = true;
    return { ...message, albumCount: actual };
  });
  return changed ? next : messages;
}

// Undo of a delete for me restores one photo with the server
// actual count on it. Siblings of that sender album take the
// actual count, canonical and caption back exactly.
export function refreshAlbumCountsAfterRestore<T extends AlbumCountMessage>(
  messages: T[],
  restored: AlbumCountMessage,
): T[] {
  const identity = albumIdentity(restored);
  if (!identity || typeof restored.albumCount !== 'number') return messages;
  let changed = false;
  const next = messages.map(message => {
    if (message.id === restored.id || message.deleted
      || albumIdentity(message) !== identity) {
      return message;
    }
    // The restored row carries the server actual count for this
    // sender album. It wins exactly, not forward only: a sibling
    // decremented for a different removal must not keep the
    // album overcounted after the undo.
    const albumCanonicalId = restored.albumCanonicalId ?? message.albumCanonicalId;
    const albumCaption = restored.albumCaption ?? message.albumCaption;
    const albumMyReaction = 'albumMyReaction' in restored
      ? restored.albumMyReaction ?? null
      : message.albumMyReaction;
    if (restored.albumCount === message.albumCount
      && albumCanonicalId === message.albumCanonicalId
      && albumCaption === message.albumCaption
      && JSON.stringify(albumMyReaction ?? null) === JSON.stringify(message.albumMyReaction ?? null)) return message;
    changed = true;
    return {
      ...message,
      albumCount: restored.albumCount,
      albumCanonicalId,
      albumCaption,
      albumMyReaction,
    };
  });
  return changed ? next : messages;
}

// One stable sender scoped key per display row. A client id or
// album id alone collides across senders, which recycled rows
// into each other in the list. This is the single key builder
// for the list, the heavy window anchor and load older: a
// hand built key in one place named a row the list never made
// (a system stack, or a deleted album photo that renders as a
// plain message), so the anchor missed and the window jumped.
export interface ChatDisplayKeyMessage {
  id: string;
  userId?: string;
  kind?: string;
  deleted?: boolean;
  albumId?: string;
  albumCount?: number;
  clientMessageId?: string;
}

export function chatDisplayKeyForMessage(message: ChatDisplayKeyMessage): string {
  const mediaBatch = mediaBatchIdentity(message);
  if (mediaBatch) return `media-batch-${mediaBatch}`;
  if (message.kind === 'system') {
    return `stack-${message.userId}|${message.clientMessageId ?? message.id}`;
  }
  if (message.kind === 'image' && message.albumId
    && (message.albumCount ?? 0) > 1 && !message.deleted) {
    return `album-${albumIdentity(message) ?? message.albumId}`;
  }
  return `message-${message.userId}|${message.clientMessageId ?? message.id}`;
}

export function chatDisplayItemKey(item: {
  kind: string;
  key?: string;
  message?: ChatDisplayKeyMessage;
}): string {
  if (item.kind === 'message' && item.message) {
    return chatDisplayKeyForMessage(item.message);
  }
  return item.key ?? '';
}

// Heavy chat renders a window of the newest items. Slicing by
// count from the end dropped the oldest visible item on every
// arrival while scrolled up, so the row under the finger moved.
// An anchor key pins the window start to one item: arrivals
// grow the window below the viewport instead of shifting it.
// The anchored window is capped at limit plus 25 rows. Without
// a cap, a long stay scrolled up in a busy heavy chat grew the
// rendered list without bound and Android wobbled under it.
// Rows past the cap wait below: the new messages pill clears
// the anchor and lands on the newest window. No anchor, or an
// anchor that left the list, keeps the plain newest window.
export const HEAVY_ANCHOR_GROWTH = 25;

export function heavyWindowSlice<T>(
  items: readonly T[],
  limit: number,
  anchorKey: string | null,
  keyOf: (item: T) => string,
  latestStartKey: string | null = null,
): { visible: T[]; hidden: number; anchorIndex: number; capped: boolean; hiddenBelow: number } {
  const safeLimit = Math.max(1, Math.floor(limit) || 1);
  if (anchorKey) {
    const anchorIndex = items.findIndex(item => keyOf(item) === anchorKey);
    if (anchorIndex >= 0) {
      const end = Math.min(items.length, anchorIndex + safeLimit + HEAVY_ANCHOR_GROWTH);
      return {
        visible: items.slice(anchorIndex, end),
        hidden: anchorIndex,
        anchorIndex,
        capped: end < items.length,
        hiddenBelow: items.length - end,
      };
    }
  }
  const newestStart = Math.max(0, items.length - safeLimit);
  // Following newest must keep the existing head row on ordinary
  // appends too. Dropping one tall row for one short text changes
  // every retained index and makes the native content end shrink.
  // Reuse the last real head within the same bounded growth budget.
  // At the hard cap, compact once to the newest window; never cap
  // the tail or hide new messages when following the bottom.
  const retainedStart = !anchorKey && latestStartKey
    ? items.findIndex(item => keyOf(item) === latestStartKey) : -1;
  const start = retainedStart >= 0 && retainedStart <= newestStart
    && items.length - retainedStart <= safeLimit + HEAVY_ANCHOR_GROWTH
    ? retainedStart : newestStart;
  return {
    visible: items.slice(start),
    hidden: start,
    anchorIndex: -1,
    capped: false,
    hiddenBelow: 0,
  };
}

// The anchored row can leave the list or change identity while
// scrolled up: it is hidden or deleted, an album shrinks to one
// photo so its key flips from album to message, a partial album
// page completes so a message key flips to album, or a system
// stack splits. Falling back to the newest window then jumps
// the whole chat. Reanchor instead: first to the current row
// that still carries one of the anchored row message ids, then
// to the next surviving row after it, then the nearest before.
export function heavyReanchorKey<T>(
  previous: readonly T[],
  current: readonly T[],
  anchorKey: string | null,
  keyOf: (item: T) => string,
  identitiesOf: (item: T) => readonly string[],
): string | null {
  if (!anchorKey) return null;
  if (current.some(item => keyOf(item) === anchorKey)) return anchorKey;
  const previousIndex = previous.findIndex(item => keyOf(item) === anchorKey);
  if (previousIndex < 0) return null;
  const anchoredIds = new Set(identitiesOf(previous[previousIndex]!));
  if (anchoredIds.size) {
    const sameRow = current.find(item => identitiesOf(item).some(id => anchoredIds.has(id)));
    if (sameRow) return keyOf(sameRow);
  }
  const currentKeys = new Set(current.map(keyOf));
  for (let index = previousIndex + 1; index < previous.length; index += 1) {
    const key = keyOf(previous[index]!);
    if (currentKeys.has(key)) return key;
  }
  for (let index = previousIndex - 1; index >= 0; index -= 1) {
    const key = keyOf(previous[index]!);
    if (currentKeys.has(key)) return key;
  }
  return null;
}

// Heavy safe mode changes every album grid from five tiles to
// four and drops its reserved height. Crossing the image
// threshold in either direction while the room is open, by an
// arrival or a delete, resized every album row at once and the
// list jumped. Latch heavy for the open room: once heavy it
// stays heavy until the room closes or changes, so album
// heights and the shown tile count never flip mid scroll.
export interface HeavyChatLatch {
  roomId: string | null;
  heavy: boolean;
}

export function latchedHeavyChat(
  previous: HeavyChatLatch,
  roomId: string | null,
  computed: boolean,
): HeavyChatLatch {
  if (!roomId) return { roomId: null, heavy: false };
  if (previous.roomId !== roomId) return { roomId, heavy: computed };
  return { roomId, heavy: previous.heavy || computed };
}

// Heavy chat can switch from false to true after opening when a cold
// history refresh brings in more images. Its performance policy must
// not also resize every existing album. Freeze grid geometry at reveal,
// while letting hidden opening measurement use the latest heavy mode.
export interface AlbumGridOpeningMode {
  roomId: string | null;
  token: number;
  safeMode: boolean;
}

export function albumGridModeForOpening(
  previous: AlbumGridOpeningMode | null,
  roomId: string | null,
  token: number,
  openingHidden: boolean,
  heavy: boolean,
): AlbumGridOpeningMode {
  if (!previous || previous.roomId !== roomId || previous.token !== token || openingHidden) {
    return { roomId, token, safeMode: heavy };
  }
  return previous;
}

// Two viewability sources feed one union and source order is
// not display order. A tall row at the top can arrive through
// the tall source after smaller rows below it arrived through
// the item source. Sorting the union by display order keeps
// the first viewable row the topmost row on screen.
export function buildChatDisplayOrder<T>(
  orderedItems: readonly T[],
  keyOf: (item: T) => string,
): ReadonlyMap<string, number> {
  const order = new Map<string, number>();
  orderedItems.forEach((item, index) => {
    const key = keyOf(item);
    if (!order.has(key)) order.set(key, index);
  });
  return order;
}

export function sortChatViewableByDisplayOrder<T>(
  viewableItems: readonly T[],
  orderedItems: readonly T[],
  keyOf: (item: T) => string,
  orderIndex?: ReadonlyMap<string, number>,
): T[] {
  if (viewableItems.length < 2 || !orderedItems.length) return [...viewableItems];
  const order = orderIndex ?? buildChatDisplayOrder(orderedItems, keyOf);
  return [...viewableItems].sort((a, b) => {
    const aOrder = order.get(keyOf(a));
    const bOrder = order.get(keyOf(b));
    if (aOrder === undefined && bOrder === undefined) return 0;
    if (aOrder === undefined) return 1;
    if (bOrder === undefined) return -1;
    return aOrder - bOrder;
  });
}

// Search pages are server snapshots. A row deleted/hidden since the
// request was started must not display stale text or media.
export function filterDeletedChatSearchRows<T extends {
  id: string; roomId: string; deleted?: boolean; editedAt?: number;
  text?: string; senderName?: string; fileName?: string; replyTo?: RoomReplyQuote | null;
}>(
  results: readonly T[],
  currentMessages: readonly T[],
  roomId: string | null,
  deletedIds?: ReadonlySet<string>,
  query?: string,
): T[] {
  if (!results.length) return [];
  const knownDeleted = new Set(deletedIds);
  const normalizedQuery = query?.toLowerCase();
  const latest = new Map<string, T>();
  // A server search page is often much smaller than the in-memory
  // history. Index only targets the page can use while retaining all
  // history deletions for quote scrubbing (including off-page targets).
  // Full local search already includes nearly every current row, so
  // skip the extra set in that path.
  const wanted = results.length * 2 < currentMessages.length
    ? new Set(results.filter(message => message.roomId === roomId && !message.deleted).map(message => message.id))
    : null;
  for (const message of currentMessages) {
    if (message.roomId !== roomId) continue;
    if (message.deleted) knownDeleted.add(message.id);
    if (wanted && !wanted.has(message.id)) continue;
    const previous = latest.get(message.id);
    if (!previous || (message.editedAt ?? 0) >= (previous.editedAt ?? 0)) latest.set(message.id, message);
  }
  const rows: T[] = [];
  for (const message of results) {
    if (message.roomId !== roomId || message.deleted || knownDeleted.has(message.id)) continue;
    const current = latest.get(message.id);
    if (current && (current.editedAt ?? 0) > (message.editedAt ?? 0)) {
      if (normalizedQuery && ![current.text, current.senderName, current.fileName].some(value => value?.toLowerCase().includes(normalizedQuery))) continue;
      rows.push(current);
    } else rows.push(message);
  }
  return scrubRoomReplyQuotes(rows, knownDeleted);
}

// The heavy window anchor may only be taken while the latched
// heavy mode is on and search is closed, and it names the
// first row actually viewable, never the first rendered row.
// Anchoring in a light chat left a stale key that sliced the
// window the moment heavy latched on, anchoring from search
// rows named a row the real list never made, and anchoring to
// the rendered window start pinned rows far above the finger.
// Rows with no message ids, like the unread divider, are
// skipped so the anchor always names a real message row.
export function firstViewableHeavyAnchor<T>(
  viewableItems: readonly T[],
  heavy: boolean,
  searching: boolean,
  keyOf: (item: T) => string,
  identitiesOf: (item: T) => readonly string[],
  orderedItems?: readonly T[],
): { key: string; ids: string[] } | null {
  if (!heavy || searching) return null;
  const ordered = orderedItems
    ? sortChatViewableByDisplayOrder(viewableItems, orderedItems, keyOf)
    : viewableItems;
  for (const item of ordered) {
    const ids = identitiesOf(item);
    if (ids.length) return { key: keyOf(item), ids: [...ids] };
  }
  return null;
}

// Leaving the bottom is different from heavy latching on.
// The rendered rows are already the newest window so the
// anchor names its first real row. The slice then keeps
// every rendered row and the newest rows until the anchor
// clears. Anchoring at the first viewable row dropped the
// rendered rows above the viewport and Android wobbled.
export function heavyBottomExitAnchor<T>(
  renderedItems: readonly T[],
  heavy: boolean,
  searching: boolean,
  keyOf: (item: T) => string,
  identitiesOf: (item: T) => readonly string[],
): { key: string; ids: string[] } | null {
  if (!heavy || searching) return null;
  for (const item of renderedItems) {
    const ids = identitiesOf(item);
    if (ids.length) return { key: keyOf(item), ids: [...ids] };
  }
  return null;
}

// Bottom distance bands. Within 90px the chat counts as
// at the bottom for following, pills and unread clearing,
// but that band is not the truly end: a content or layout
// change there used to snap the list the last 90px to the
// end and yank rows the person was reading. A snap on a
// layout change only keeps the end when the list was
// truly at the end before the change.
export const CHAT_AT_BOTTOM_DISTANCE_PX = 90;
export const CHAT_TRULY_AT_END_DISTANCE_PX = 2;

export function chatDistanceFromEnd(
  contentHeight: number,
  layoutHeight: number,
  offsetY: number,
): number {
  return contentHeight - layoutHeight - offsetY;
}

// A focused composer follows the measured native end, not VirtualizedList's
// last-cell estimate (which excludes trailing padding). Native layout clamps
// overscroll when a viewport grows; only a real positive end gap needs a command.
export function composerFollowEndOffset(contentHeight: number, layoutHeight: number, offsetY: number): number | null {
  if (![contentHeight, layoutHeight, offsetY].every(Number.isFinite) || layoutHeight <= 0 || contentHeight <= 0) return null;
  const end = Math.max(0, contentHeight - layoutHeight);
  return end - Math.max(0, offsetY) >= CHAT_TRULY_AT_END_DISTANCE_PX ? end : null;
}

/**
 * Android virtual rows can alternate their estimates after a programmatic
 * scroll. A content/scroll callback must never be able to arm the next
 * correction itself. Only a new focus, input, keyboard or message intent
 * replenishes this small budget, and an identical target is issued once.
 */
export function createBoundedComposerFollower() {
  const targets: number[] = [];
  let remaining = 0;
  let animateText = false;
  const take = (contentHeight: number, layoutHeight: number, offsetY: number): number | null => {
    if (!remaining) return null;
    const target = composerFollowEndOffset(contentHeight, layoutHeight, offsetY);
    if (target === null || targets.some(previous => Math.abs(previous - target) < CHAT_TRULY_AT_END_DISTANCE_PX)) return null;
    targets.push(target);
    remaining -= 1;
    return target;
  };
  return {
    arm(shortText = false) { remaining = 3; targets.length = 0; animateText = shortText; },
    cancel() { remaining = 0; targets.length = 0; animateText = false; },
    hasBudget() { return remaining > 0; },
    wantsTextAnimation() { return animateText; },
    take,
    takeScroll(contentHeight: number, layoutHeight: number, offsetY: number, stableGeometry: boolean, reducedMotion: boolean) {
      const offset = take(contentHeight, layoutHeight, offsetY);
      if (offset === null) return null;
      // One native glide for a normal short append, never an animated
      // scroll into an unmeasured album/long history or resizing keyboard.
      const animated = animateText && stableGeometry && !reducedMotion
        && offset - Math.max(0, offsetY) <= 120;
      animateText = false;
      // Once the short glide begins, later layout callbacks must not
      // interrupt it with another snap for the same sent message.
      if (animated) remaining = 0;
      return { offset, animated };
    },
  };
}

// Photo/album appends can report several estimated content heights while
// virtual cells and upload chrome settle. A single send may issue only
// bounded, forward corrections; stale geometry must never move it back
// or repeat a target before native scroll acknowledgement arrives.
export function createMediaAppendFollower() {
  let remaining = 3;
  let lastRequested = -Infinity;
  return {
    // A distinct incoming media part gets a small new correction budget,
    // but an unacknowledged target from the same burst stays a high-water
    // mark. An old native echo cannot make us reissue or reverse it.
    renew() { remaining = 3; },
    hasBudget() { return remaining > 0; },
    take(contentHeight: number, layoutHeight: number, offsetY: number): number | null {
      if (!remaining) return null;
      const target = composerFollowEndOffset(contentHeight, layoutHeight, offsetY);
      if (target === null || target - lastRequested < CHAT_TRULY_AT_END_DISTANCE_PX) return null;
      lastRequested = target;
      remaining -= 1;
      return target;
    },
  };
}

export function shouldSnapChatToEndOnLayoutChange(input: {
  atBottom: boolean;
  distanceBefore: number;
  distanceAfter: number;
  dragging?: boolean;
}): boolean {
  // A finger or momentum scroll always wins over a snap.
  return !input.dragging
    && input.atBottom
    && input.distanceAfter >= CHAT_TRULY_AT_END_DISTANCE_PX
    && input.distanceBefore < CHAT_TRULY_AT_END_DISTANCE_PX;
}

// Typing lane removal shrinks the content by the lane
// height. Scrolled up past the lane, no visible row moves
// and no compensating scroll may run. Nearer the end, the
// shrinking max offset would clamp and drop every visible
// row by the shortfall, so the offset compensates by
// exactly that shortfall before the lane leaves and the
// rows stay where they were, truly at the new end.
export function typingLaneRemovalCompensationPx(
  laneHeight: number,
  distanceBefore: number,
): number {
  if (!Number.isFinite(laneHeight) || laneHeight <= 0) return 0;
  if (!Number.isFinite(distanceBefore)) return 0;
  return Math.min(laneHeight, Math.max(0, laneHeight - distanceBefore));
}

// Following the newest message: at the bottom everything
// follows, and my own new send follows from anywhere. My own
// queued message confirming is not a new send. Its server copy
// carries the same client id, and when the confirmation lands
// last after I scrolled up waiting for the upload, treating
// the id change as an append yanked the list to the bottom.
export interface FollowMessageLike {
  id: string;
  userId: string;
  clientMessageId?: string;
  queued?: boolean;
}

export function shouldFollowAppendedMessage(
  previous: readonly FollowMessageLike[],
  current: readonly FollowMessageLike[],
  me: string,
  trulyAtEnd: boolean,
  dragging = false,
): boolean {
  // No follow scroll fights a finger or momentum scroll.
  // The near bottom band alone is not the truly end.
  if (dragging) return false;
  const last = current[current.length - 1];
  const previousLast = previous[previous.length - 1];
  // When reading history a peer arrival never follows. Avoid scanning
  // the entire history for confirmations or previously seen identities.
  if (!last || (!trulyAtEnd && last.userId !== me)) return false;
  if (!previousLast) return trulyAtEnd || last.userId === me;
  const { userId, clientMessageId, id } = last;
  const sameIdentity = (message: FollowMessageLike) => message.userId === userId
    && (clientMessageId ? message.clientMessageId === clientMessageId
      : !message.clientMessageId && message.id === id);
  if (sameIdentity(previousLast)) return false;
  // Check confirmations and deletions/reorders in one history pass, without
  // building two compound strings for each row on the message-send path.
  const confirmationCanFollow = trulyAtEnd && userId === me && !last.queued && !!clientMessageId;
  let known = false;
  for (let index = previous.length - 2; index >= 0; index -= 1) {
    const message = previous[index]!;
    if (!sameIdentity(message)) continue;
    if (!confirmationCanFollow) return false;
    if (message.queued) return true;
    known = true;
  }
  return !known && (trulyAtEnd || userId === me);
}

export interface QueuedRoomEntry {
  clientId: string;
  roomId: string;
  kind: 'text' | 'image' | 'video' | 'voice' | 'document' | 'steps';
  text: string;
  replyTo?: string;
  mimeType?: string;
  fileUri?: string;
  fileName?: string;
  size?: number;
  durationMs?: number;
  waveform?: number[];
  audioFile?: boolean;
  width?: number;
  height?: number;
  original?: boolean;
  albumId?: string;
  albumIndex?: number;
  albumCount?: number;
  filter?: string;
  filterIntensity?: number;
  lensSpec?: FaceLensSpec;
  lensOverlayUri?: string;
  steps?: StepsSnapshot;
  createdAt: number;
  attempts: number;
  // Tap order reservation. One sequence per send tap, shared
  // by every photo of an album, stamped before any async file
  // copy so a later tap can never jump an album still copying.
  queueSeq?: number;
}

// Queue order is send order. Album photos carry baseAt plus
// their index, so a message queued in the same few milliseconds
// interleaved into the album on a plain createdAt sort after a
// restart or a load merge, splitting the album send. An album
// sorts as one block at its base time, photos by album index
// inside it. Everything else sorts by createdAt, and the
// client id breaks exact ties so the order never depends on
// which snapshot a flusher happened to hold.
const EPOCH_MS_FLOOR = 1_000_000_000_000;

export function compareQueuedEntries(
  a: Pick<QueuedRoomEntry, 'clientId' | 'createdAt' | 'albumId' | 'albumIndex' | 'queueSeq'>,
  b: Pick<QueuedRoomEntry, 'clientId' | 'createdAt' | 'albumId' | 'albumIndex' | 'queueSeq'>,
): number {
  const baseAt = (entry: typeof a) => {
    const base = entry.albumId
      ? entry.createdAt - (entry.albumIndex ?? 0)
      : entry.createdAt;
    return Number.isFinite(base) ? base : 0;
  };
  // Single consistent total-order tuple across entries with and without
  // queueSeq so sorting is strictly transitive. Production queueSeq is a
  // monotonic epoch-ms timestamp on the same timeline as baseAt (group 0);
  // non-epoch counter queueSeq values sort in group 1 so they cannot
  // invert legacy epoch-ms entries.
  const orderTuple = (entry: typeof a): [number, number] => {
    const base = baseAt(entry);
    if (typeof entry.queueSeq === 'number' && Number.isFinite(entry.queueSeq)) {
      return entry.queueSeq >= EPOCH_MS_FLOOR
        ? [0, entry.queueSeq]
        : [1, entry.queueSeq];
    }
    return [base >= EPOCH_MS_FLOOR ? 0 : 1, base];
  };
  const [groupA, keyA] = orderTuple(a);
  const [groupB, keyB] = orderTuple(b);
  if (groupA !== groupB) return groupA - groupB;
  const keyDiff = keyA - keyB;
  if (keyDiff !== 0) return keyDiff;
  const baseDiff = baseAt(a) - baseAt(b);
  if (baseDiff !== 0) return baseDiff;
  if (a.albumId && a.albumId === b.albumId) {
    const indexDiff = (a.albumIndex ?? 0) - (b.albumIndex ?? 0);
    if (indexDiff !== 0) return indexDiff;
  } else {
    // Same base time, different blocks: one block key decides
    // for the whole album. Comparing createdAt here interleaved
    // two albums tapped in one millisecond photo by photo, and
    // a text at the album base split the block.
    const blockA = a.albumId ?? a.clientId;
    const blockB = b.albumId ?? b.clientId;
    if (blockA !== blockB) return blockA < blockB ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0;
}

export function sortQueuedEntries<T extends Pick<QueuedRoomEntry, 'clientId' | 'createdAt' | 'albumId' | 'albumIndex' | 'queueSeq'>>(
  entries: readonly T[],
): T[] {
  return [...entries].sort(compareQueuedEntries);
}

// Display order for my queued bubbles. Bubble append order is
// file copy finish order, not tap order: an album tapped first
// copies for a while, a text tapped after it shows at once, and
// the album bubble then appended below the text. Confirmation
// replaced each bubble in place, so the wrong order stayed even
// after the server order was album then text. Queued bubbles
// carry their queueSeq, and a confirmed bubble keeps it for the
// session, so the movable rows resort by tap order inside the
// slots they already hold. Confirmed rows from other people
// never move. Settled rows retain authoritative server order;
// pending tap blocks slot around them without changing that order.
export interface QueuedBubbleLike {
  id: string;
  clientMessageId?: string;
  queued?: boolean;
  queueSeq?: number;
  albumId?: string;
  albumIndex?: number;
  createdAt: number;
  seq?: number;
}

export function resortQueuedBubbles<T extends QueuedBubbleLike>(messages: readonly T[]): T[] {
  const movable = messages.filter(
    message => message.queued || typeof message.queueSeq === 'number',
  );
  if (movable.length < 2) return [...messages];
  const hasSeq = (entry: T): entry is T & { seq: number } =>
    !entry.queued && typeof entry.seq === 'number' && Number.isFinite(entry.seq);
  // An album remains one pending tap block until every movable tile
  // is confirmed and sequenced. An early acknowledgment must not
  // move that tile out of the block while the other tiles upload.
  const pendingAlbums = new Set<string>();
  for (const row of movable) {
    if (row.albumId && !hasSeq(row)) pendingAlbums.add(row.albumId);
  }
  const blocks = new Map<string, { baseAt: number; queueSeq?: number }>();
  for (const row of movable) {
    if (!row.albumId || !pendingAlbums.has(row.albumId)) continue;
    const rawBase = row.createdAt - (row.albumIndex ?? 0);
    const baseAt = Number.isFinite(rawBase) ? rawBase : 0;
    const queueSeq = typeof row.queueSeq === 'number' && Number.isFinite(row.queueSeq) ? row.queueSeq : undefined;
    const block = blocks.get(row.albumId);
    if (!block) {
      blocks.set(row.albumId, { baseAt, queueSeq });
    } else {
      block.baseAt = Math.min(block.baseAt, baseAt);
      if (queueSeq !== undefined) block.queueSeq = Math.min(block.queueSeq ?? queueSeq, queueSeq);
    }
  }
  const tapEntry = (row: T) => {
    // A confirmed tile may now carry the server's creation time.
    // Normalize all in-flight album members to one shared tap key
    // so their album index, not confirmation time, orders the tiles.
    const block = row.albumId ? blocks.get(row.albumId) : undefined;
    return {
      clientId: row.clientMessageId ?? row.id,
      createdAt: block ? block.baseAt + (row.albumIndex ?? 0) : row.createdAt,
      albumId: row.albumId,
      albumIndex: row.albumIndex,
      queueSeq: block?.queueSeq ?? row.queueSeq,
    };
  };
  const compareTap = (a: T, b: T) => compareQueuedEntries(tapEntry(a), tapEntry(b));
  const settled: (T & { seq: number })[] = [];
  const pending: T[] = [];
  for (const row of movable) {
    if (hasSeq(row) && !(row.albumId && pendingAlbums.has(row.albumId))) settled.push(row);
    else pending.push(row);
  }
  settled.sort((a, b) => a.seq - b.seq || compareTap(a, b));
  pending.sort(compareTap);

  // Merge two stable chains instead of a mixed pairwise comparator:
  // settled rows always retain their authoritative sequence, pending
  // rows retain tap order, and a newly acknowledged later text does
  // not jump ahead of an earlier still-pending album.
  const sorted: T[] = [];
  let settledIndex = 0;
  let pendingIndex = 0;
  while (settledIndex < settled.length && pendingIndex < pending.length) {
    const a = settled[settledIndex]!;
    const b = pending[pendingIndex]!;
    const takePending = compareTap(b, a) < 0;
    sorted.push(takePending ? pending[pendingIndex++]! : settled[settledIndex++]!);
  }
  while (settledIndex < settled.length) sorted.push(settled[settledIndex++]!);
  while (pendingIndex < pending.length) sorted.push(pending[pendingIndex++]!);
  let cursor = 0;
  return messages.map(message => (
    message.queued || typeof message.queueSeq === 'number'
      ? sorted[cursor++]!
      : message
  ));
}

// The album upload bar tracks one album at a time: the
// earliest queued album in the open room, because queue order
// is upload order. Sending a second album used to overwrite
// the tracked album, so the bar showed the waiting album with
// the uploading album progress, cancel cancelled the waiting
// album instead of the uploading one, and the first album
// failed state was cleared or overwritten by the second. The
// tracked album only advances once its queue rows drain, and
// a drained tracked album with nothing behind it stays for
// the sent flash until the screen clears it.
export interface AlbumUploadTrack {
  albumId: string;
  total: number;
  roomId: string;
}

export function earliestQueuedAlbumUpload(
  entries: readonly QueuedRoomEntry[],
  roomId: string | null,
): AlbumUploadTrack | null {
  if (!roomId) return null;
  // Only the earliest album tile in this room matters for the upload
  // bar. Scan local candidates once; sorting every text and other room
  // queue entry on each progress update allocates and compares needlessly.
  let first: QueuedRoomEntry | null = null;
  for (const entry of entries) {
    if (entry.roomId !== roomId || !entry.albumId || (entry.albumCount ?? 0) <= 1) continue;
    if (!first || compareQueuedEntries(entry, first) < 0) first = entry;
  }
  return first ? { albumId: first.albumId!, total: first.albumCount!, roomId } : null;
}

export function chooseAlbumUploadTrack(
  current: AlbumUploadTrack | null,
  entries: readonly QueuedRoomEntry[],
  roomId: string | null,
): AlbumUploadTrack | null {
  if (current && current.roomId === roomId) {
    if (entries.some(entry => entry.roomId === roomId && entry.albumId === current.albumId)) return current;
    // Keep the finished bar for its sent flash until the caller's timer.
    return earliestQueuedAlbumUpload(entries, roomId) ?? current;
  }
  return earliestQueuedAlbumUpload(entries, roomId);
}

export function parseQueuedRoomEntries(raw: string | null): QueuedRoomEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const entries: QueuedRoomEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Partial<QueuedRoomEntry>;
      if (typeof entry.clientId !== 'string' || typeof entry.roomId !== 'string') continue;
      if (!['text', 'image', 'video', 'voice', 'document', 'steps'].includes(String(entry.kind))) continue;
      if (seen.has(entry.clientId)) continue;
      if (entry.kind === 'steps' && !cleanStepsSnapshot(entry.steps)) continue;
      seen.add(entry.clientId);
      entries.push({
        clientId: entry.clientId,
        roomId: entry.roomId,
        kind: entry.kind as QueuedRoomEntry['kind'],
        text: typeof entry.text === 'string' ? entry.text.slice(0, 2000) : '',
        replyTo: typeof entry.replyTo === 'string' ? entry.replyTo : undefined,
        mimeType: typeof entry.mimeType === 'string' ? entry.mimeType : undefined,
        fileUri: typeof entry.fileUri === 'string' ? entry.fileUri : undefined,
        fileName: typeof entry.fileName === 'string' ? entry.fileName : undefined,
        size: typeof entry.size === 'number' ? entry.size : undefined,
        durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : undefined,
        waveform: Array.isArray(entry.waveform) ? entry.waveform.filter(value => typeof value === 'number').slice(0, 64) : undefined,
        audioFile: entry.audioFile === true ? true : undefined,
        width: typeof entry.width === 'number' ? entry.width : undefined,
        height: typeof entry.height === 'number' ? entry.height : undefined,
        original: entry.original === true,
        ...cleanAlbumFields(entry),
        filter: typeof entry.filter === 'string' ? entry.filter : undefined,
        filterIntensity: typeof entry.filterIntensity === 'number' ? entry.filterIntensity : undefined,
        lensSpec: cleanFaceLensSpec(entry.lensSpec) ?? undefined,
        lensOverlayUri: typeof entry.lensOverlayUri === 'string' ? entry.lensOverlayUri : undefined,
        steps: cleanStepsSnapshot(entry.steps) ?? undefined,
        createdAt: typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now(),
        attempts: typeof entry.attempts === 'number' ? entry.attempts : 0,
        queueSeq: typeof entry.queueSeq === 'number' && Number.isFinite(entry.queueSeq) ? entry.queueSeq : undefined,
      });
    }
    return sortQueuedEntries(entries);
  } catch {
    return [];
  }
}
