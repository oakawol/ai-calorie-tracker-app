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

export function applyRoomReceipts<T extends { userId: string; createdAt: number; queued?: boolean; delivered: boolean; read: boolean }>(
  messages: T[],
  receipts: RoomReceipt[],
): T[] {
  if (!receipts.length) return messages;
  let changed = false;
  const next = messages.map(message => {
    if (message.queued) {
      if (!message.delivered && !message.read) return message;
      changed = true;
      return { ...message, delivered: false, read: false };
    }
    const others = receipts.filter(receipt => receipt.userId !== message.userId
      && (receipt.joinedAt === undefined || receipt.joinedAt <= message.createdAt));
    if (!others.length) return message;
    const read = message.read || others.every(receipt => receipt.readAt >= message.createdAt);
    const delivered = message.delivered || read
      || others.every(receipt => Math.max(receipt.deliveredAt, receipt.readAt) >= message.createdAt);
    if (delivered === message.delivered && read === message.read) return message;
    changed = true;
    return { ...message, delivered, read };
  });
  return changed ? next : messages;
}

export function mergeRoomMessageReceiptState<T extends { queued?: boolean; delivered: boolean; read: boolean }>(
  current: T | undefined,
  incoming: T,
): T {
  if (!current || incoming.queued) return incoming;
  const read = current.read || incoming.read;
  return { ...incoming, delivered: current.delivered || incoming.delivered || read, read };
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
  const names = [...new Set([...memberNames, 'everyone'].map(name => name.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  const segments: RichTextSegment[] = [];
  let rest = String(text || '');
  while (rest.length > 0) {
    const url = extractFirstUrl(rest);
    const urlIndex = url ? rest.indexOf(url) : -1;
    let mentionIndex = -1;
    let mentionText = '';
    for (const name of names) {
      const needle = `@${name}`;
      const index = rest.toLowerCase().indexOf(needle.toLowerCase());
      if (index < 0) continue;
      const after = rest[index + needle.length];
      if (after && /[\p{L}\p{N}_]/u.test(after)) continue;
      if (mentionIndex < 0 || index < mentionIndex || (index === mentionIndex && needle.length > mentionText.length)) {
        mentionIndex = index;
        mentionText = rest.slice(index, index + needle.length);
      }
    }
    const candidates = [
      url && urlIndex >= 0 ? { index: urlIndex, text: url, url } : null,
      mentionIndex >= 0 ? { index: mentionIndex, text: mentionText, mention: true } : null,
    ].filter(Boolean) as Array<{ index: number; text: string; url?: string; mention?: boolean }>;
    if (!candidates.length) {
      segments.push({ text: rest });
      break;
    }
    candidates.sort((a, b) => a.index - b.index || b.text.length - a.text.length);
    const next = candidates[0]!;
    if (next.index > 0) segments.push({ text: rest.slice(0, next.index) });
    segments.push({ text: next.text, mention: next.mention, url: next.url });
    rest = rest.slice(next.index + next.text.length);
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

export function normalizeWaveform(samples: number[], bars = 32): number[] {
  const clean = samples.filter(value => Number.isFinite(value)).map(value => Math.min(1, Math.max(0, value)));
  if (!clean.length) return Array.from({ length: bars }, () => 0.18);
  const out: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    const start = Math.floor((i * clean.length) / bars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * clean.length) / bars));
    const slice = clean.slice(start, end);
    out.push(Math.max(0.12, Math.min(1, Math.max(...slice))));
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
