import { cleanFaceLensSpec, type FaceLensSpec } from './faceLenses';
import { cleanStepsSnapshot, type StepsSnapshot } from './stepsCard';
import { roomMediaFormatsForKind } from './roomMediaFormats';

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
  joinedAts: number[];
  minRead: number[];
  minDelivered: number[];
}

export function applyRoomReceipts<T extends { userId: string; createdAt: number; queued?: boolean; delivered: boolean; read: boolean }>(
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
    const summary: SenderReceiptSummary = {
      alwaysCount: 0,
      alwaysMinRead: Number.POSITIVE_INFINITY,
      alwaysMinDelivered: Number.POSITIVE_INFINITY,
      joinedAts: [],
      minRead: [],
      minDelivered: [],
    };
    for (const receipt of alwaysReceipts) {
      if (receipt.userId === senderId) continue;
      summary.alwaysCount += 1;
      summary.alwaysMinRead = Math.min(summary.alwaysMinRead, receipt.readAt);
      summary.alwaysMinDelivered = Math.min(
        summary.alwaysMinDelivered,
        Math.max(receipt.deliveredAt, receipt.readAt),
      );
    }
    let minRead = Number.POSITIVE_INFINITY;
    let minDelivered = Number.POSITIVE_INFINITY;
    for (const receipt of datedReceipts) {
      if (receipt.userId === senderId) continue;
      minRead = Math.min(minRead, receipt.readAt);
      minDelivered = Math.min(minDelivered, Math.max(receipt.deliveredAt, receipt.readAt));
      summary.joinedAts.push(receipt.joinedAt as number);
      summary.minRead.push(minRead);
      summary.minDelivered.push(minDelivered);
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
      const read = message.read || minRead >= message.createdAt;
      const delivered = message.delivered || read || minDelivered >= message.createdAt;
      if (delivered === message.delivered && read === message.read) continue;
      updated = { ...message, delivered, read };
    }
    next ??= [...messages];
    next[index] = updated;
  }
  return next ?? messages;
}

export function mergeRoomMessageReceiptState<T extends { queued?: boolean; delivered: boolean; read: boolean }>(
  current: T | undefined,
  incoming: T,
): T {
  if (!current || incoming.queued) return incoming;
  const read = current.read || incoming.read;
  const delivered = current.delivered || incoming.delivered || read;
  if (read === incoming.read && delivered === incoming.delivered) return incoming;
  return { ...incoming, delivered, read };
}

export function isHdRoomImage(message: { bytes?: number; width?: number; height?: number; original?: boolean }): boolean {
  if (message.original) return true;
  const longest = Math.max(message.width ?? 0, message.height ?? 0);
  if (longest >= 1600) return true;
  return longest === 0 && (message.bytes ?? 0) >= 2 * 1024 * 1024;
}

export interface RichTextSegment { text: string; mention?: boolean; url?: string }

export function extractFirstUrl(text: string): string | null {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[)\].,!?;:]+$/, '');
}

export function parseRichTextSegments(text: string, memberNames: string[]): RichTextSegment[] {
  const source = String(text || '');
  if (!source) return [];
  const needles = [...new Set([...memberNames, 'everyone'].map(name => name.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map(name => `@${name}`.toLowerCase());
  const lower = source.toLowerCase();
  const urlPattern = /https?:\/\/[^\s<>"']+/gi;
  const segments: RichTextSegment[] = [];
  let offset = 0;
  while (offset < source.length) {
    urlPattern.lastIndex = offset;
    const urlMatch = urlPattern.exec(source);
    const urlIndex = urlMatch ? urlMatch.index : -1;
    const urlText = urlMatch ? urlMatch[0].replace(/[)\].,!?;:]+$/, '') : '';
    let mentionIndex = -1;
    let mentionLength = 0;
    const mentionSearchEnd = urlIndex >= 0 ? urlIndex : source.length;
    let atIndex = lower.indexOf('@', offset);
    while (atIndex >= 0 && atIndex < mentionSearchEnd && mentionIndex < 0) {
      for (const needle of needles) {
        if (!lower.startsWith(needle, atIndex)) continue;
        const after = source[atIndex + needle.length];
        if (after && /[\p{L}\p{N}_]/u.test(after)) continue;
        mentionIndex = atIndex;
        mentionLength = needle.length;
        break;
      }
      if (mentionIndex < 0) atIndex = lower.indexOf('@', atIndex + 1);
    }
    const useUrl = urlIndex >= 0 && (mentionIndex < 0 || urlIndex < mentionIndex
      || (urlIndex === mentionIndex && urlText.length > mentionLength));
    const nextIndex = useUrl ? urlIndex : mentionIndex;
    if (nextIndex < 0) {
      segments.push({ text: source.slice(offset) });
      break;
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
  return segments.filter(segment => segment.text.length > 0);
}

export function mentionedNames(text: string, memberNames: string[]): string[] {
  const found = new Set<string>();
  for (const segment of parseRichTextSegments(text, memberNames)) {
    if (segment.mention) found.add(segment.text.slice(1).toLowerCase());
  }
  return [...found];
}

// The mention being typed at the end of a draft, or null. The @
// must start a word, so an email address never opens suggestions.
// The end is not trimmed: picking a member inserts "@Name " and
// that trailing space matches no member name, so the list closes,
// while "@Gym " still matches a multiword name like "Gym Dost".
export function mentionQueryForDraft(value: string): string | null {
  const match = value.match(/(?:^|\s)@([\p{L}\p{N} ]{0,40})$/u);
  return match ? (match[1] ?? '').trimStart().toLowerCase() : null;
}

export function normalizeWaveform(samples: number[], bars = 32): number[] {
  const clean = samples.filter(value => Number.isFinite(value)).map(value => Math.min(1, Math.max(0, value)));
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

export interface AlbumCountMessage {
  id: string;
  albumId?: string;
  albumCount?: number;
  deleted?: boolean;
}

// A deleted or hidden album photo leaves its siblings carrying
// the old album count, so the grid kept reserving height and an
// overlay for a photo that is gone. Refresh the siblings to the
// actual remaining count: the known count minus the removed
// photos of that album, never below the siblings still loaded.
// Removed ids that are not in the list change nothing, because
// their album is not known here.
export function refreshAlbumCountsAfterRemoval<T extends AlbumCountMessage>(
  messages: T[],
  removedIds: Iterable<string>,
): T[] {
  const removed = new Set(removedIds);
  if (!removed.size) return messages;
  const removedByAlbum = new Map<string, number>();
  for (const message of messages) {
    if (removed.has(message.id) && message.albumId && !message.deleted) {
      removedByAlbum.set(message.albumId, (removedByAlbum.get(message.albumId) ?? 0) + 1);
    }
  }
  if (!removedByAlbum.size) return messages;
  const loadedByAlbum = new Map<string, number>();
  for (const message of messages) {
    if (!removed.has(message.id) && message.albumId && !message.deleted) {
      loadedByAlbum.set(message.albumId, (loadedByAlbum.get(message.albumId) ?? 0) + 1);
    }
  }
  let changed = false;
  const next = messages.map(message => {
    if (removed.has(message.id) || !message.albumId || message.deleted) return message;
    const gone = removedByAlbum.get(message.albumId);
    if (!gone) return message;
    const loaded = loadedByAlbum.get(message.albumId) ?? 0;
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
// actual count on it. Siblings decremented at delete time take
// that actual count back, forward only.
export function refreshAlbumCountsAfterRestore<T extends AlbumCountMessage>(
  messages: T[],
  restored: AlbumCountMessage,
): T[] {
  if (!restored.albumId || typeof restored.albumCount !== 'number') return messages;
  let changed = false;
  const next = messages.map(message => {
    if (message.id === restored.id || message.albumId !== restored.albumId || message.deleted) {
      return message;
    }
    const actual = Math.max(message.albumCount ?? 0, restored.albumCount!);
    if (actual === message.albumCount) return message;
    changed = true;
    return { ...message, albumCount: actual };
  });
  return changed ? next : messages;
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
        createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
        attempts: typeof entry.attempts === 'number' ? entry.attempts : 0,
      });
    }
    return entries.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}
