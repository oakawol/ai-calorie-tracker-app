export type RoomMediaFormatKind = 'image' | 'video' | 'audio' | 'document';

export interface RoomMediaFormat {
  kind: RoomMediaFormatKind;
  mimeType: string;
  extension: string;
  label: string;
}

const FORMAT_ROWS: Array<[RoomMediaFormatKind, string, string, string, string[]]> = [
  ['image', 'image/jpeg', 'jpg', 'JPEG', ['jpg', 'jpeg', 'jfif', 'pjpeg']],
  ['image', 'image/png', 'png', 'PNG', ['png']],
  ['image', 'image/webp', 'webp', 'WebP', ['webp']],
  ['image', 'image/heic', 'heic', 'HEIC', ['heic']],
  ['image', 'image/heif', 'heif', 'HEIF', ['heif']],
  ['image', 'image/avif', 'avif', 'AVIF', ['avif']],
  ['image', 'image/gif', 'gif', 'GIF', ['gif']],
  ['image', 'image/tiff', 'tiff', 'TIFF', ['tif', 'tiff']],
  ['image', 'image/bmp', 'bmp', 'BMP', ['bmp', 'dib']],
  ['image', 'image/svg+xml', 'svg', 'SVG', ['svg']],
  ['video', 'video/mp4', 'mp4', 'MP4', ['mp4']],
  ['video', 'video/quicktime', 'mov', 'MOV', ['mov', 'qt']],
  ['video', 'video/x-m4v', 'm4v', 'M4V', ['m4v']],
  ['video', 'video/webm', 'webm', 'WebM', ['webm']],
  ['video', 'video/x-matroska', 'mkv', 'MKV', ['mkv']],
  ['video', 'video/x-msvideo', 'avi', 'AVI', ['avi']],
  ['video', 'video/3gpp', '3gp', '3GP', ['3gp', '3gpp']],
  ['video', 'video/mpeg', 'mpeg', 'MPEG', ['mpeg', 'mpg', 'mpe']],
  ['video', 'video/mp2t', 'ts', 'TS', ['ts', 'mts', 'm2ts']],
  ['audio', 'audio/mpeg', 'mp3', 'MP3', ['mp3']],
  ['audio', 'audio/mp4', 'm4a', 'M4A', ['m4a']],
  ['audio', 'audio/aac', 'aac', 'AAC', ['aac']],
  ['audio', 'audio/wav', 'wav', 'WAV', ['wav', 'wave']],
  ['audio', 'audio/ogg', 'ogg', 'OGG', ['ogg', 'oga']],
  ['audio', 'audio/opus', 'opus', 'Opus', ['opus']],
  ['audio', 'audio/flac', 'flac', 'FLAC', ['flac']],
  ['audio', 'audio/amr', 'amr', 'AMR', ['amr']],
  ['audio', 'audio/aiff', 'aiff', 'AIFF', ['aif', 'aiff']],
  ['audio', 'audio/webm', 'weba', 'WebM audio', ['weba']],
  ['document', 'application/pdf', 'pdf', 'PDF', ['pdf']],
  ['document', 'application/msword', 'doc', 'DOC', ['doc']],
  ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'DOCX', ['docx']],
  ['document', 'application/vnd.ms-excel', 'xls', 'XLS', ['xls']],
  ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'XLSX', ['xlsx']],
  ['document', 'application/vnd.ms-powerpoint', 'ppt', 'PPT', ['ppt']],
  ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'PPTX', ['pptx']],
  ['document', 'text/plain', 'txt', 'TXT', ['txt']],
  ['document', 'application/zip', 'zip', 'ZIP', ['zip']],
  ['document', 'text/csv', 'csv', 'CSV', ['csv']],
  ['document', 'text/markdown', 'md', 'Markdown', ['md', 'markdown']],
  ['document', 'application/rtf', 'rtf', 'RTF', ['rtf']],
  ['document', 'application/vnd.oasis.opendocument.text', 'odt', 'ODT', ['odt']],
  ['document', 'application/vnd.oasis.opendocument.spreadsheet', 'ods', 'ODS', ['ods']],
  ['document', 'application/vnd.oasis.opendocument.presentation', 'odp', 'ODP', ['odp']],
  ['document', 'application/json', 'json', 'JSON', ['json']],
  ['document', 'application/epub+zip', 'epub', 'EPUB', ['epub']],
];

export const ROOM_MEDIA_FORMATS: RoomMediaFormat[] = FORMAT_ROWS.map(([kind, mimeType, extension, label]) => ({
  kind,
  mimeType,
  extension,
  label,
}));

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-ms-bmp': 'image/bmp',
  'video/m4v': 'video/x-m4v',
  'video/x-mpeg': 'video/mpeg',
  'video/mpeg4': 'video/mp4',
  'audio/mp3': 'audio/mpeg',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/x-aac': 'audio/aac',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-flac': 'audio/flac',
  'audio/x-aiff': 'audio/aiff',
  'application/x-zip-compressed': 'application/zip',
  'text/rtf': 'application/rtf',
};

const BY_MIME = new Map(ROOM_MEDIA_FORMATS.map(format => [format.mimeType, format]));
const BY_EXTENSION = new Map<string, RoomMediaFormat>();
for (const [kind, mimeType, extension, label, extensions] of FORMAT_ROWS) {
  for (const item of extensions) BY_EXTENSION.set(item, { kind, mimeType, extension, label });
}

export function roomMediaExtensionFromName(name: string | null | undefined): string {
  const clean = String(name || '').split(/[?#]/)[0]!.split(/[\\/]/).pop() || '';
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).trim().toLowerCase() : '';
}

export function cleanRoomMediaMimeType(mimeType: string | null | undefined): string {
  const clean = String(mimeType || '').split(';')[0]!.trim().toLowerCase();
  return MIME_ALIASES[clean] || clean;
}

export function roomMediaFormatForMime(mimeType: string | null | undefined): RoomMediaFormat | null {
  return BY_MIME.get(cleanRoomMediaMimeType(mimeType)) ?? null;
}

export function roomMediaFormatForName(name: string | null | undefined): RoomMediaFormat | null {
  return BY_EXTENSION.get(roomMediaExtensionFromName(name)) ?? null;
}

export function classifyRoomMediaFile(
  mimeType: string | null | undefined,
  name: string | null | undefined,
): RoomMediaFormat | null {
  const byName = roomMediaFormatForName(name);
  const byMime = roomMediaFormatForMime(mimeType);
  const extension = roomMediaExtensionFromName(name);
  if (byMime && ((extension === 'webm' && byMime.mimeType === 'audio/webm')
    || (extension === 'mp4' && byMime.mimeType === 'audio/mp4'))) return byMime;
  if (byName && byMime && byName.kind !== byMime.kind) return byName;
  return byName ?? byMime;
}

export function roomMediaFormatLabel(
  mimeType: string | null | undefined,
  name?: string | null,
): string {
  return classifyRoomMediaFile(mimeType, name)?.label
    || roomMediaExtensionFromName(name).toUpperCase()
    || 'File';
}

export function roomMediaFormatsForKind(kind: RoomMediaFormatKind): RoomMediaFormat[] {
  return ROOM_MEDIA_FORMATS.filter(format => format.kind === kind);
}

export const ROOM_MEDIA_LIMITS = {
  image: 25 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
  document: 25 * 1024 * 1024,
} as const;

export function roomMediaLimitLabel(kind: RoomMediaFormatKind): string {
  return `${Math.round(ROOM_MEDIA_LIMITS[kind] / 1024 / 1024)} MB`;
}
