import { eligibleChatLinkUrl, trimChatLinkTail } from './linkPreview';

export type RoomLibraryKind = 'documents' | 'media' | 'links';

export interface NamedRoomMember {
  userId: string;
  displayName: string;
  nickname?: string;
}

export function memberDisplayName(member?: NamedRoomMember | null): string {
  return member?.nickname?.trim() || member?.displayName?.trim() || 'Friend';
}

export function roomDisplayTitle(
  room: { name: string; memberCount: number; members: NamedRoomMember[] },
  me: string,
): string {
  if (room.memberCount === 2) {
    const other = room.members.find(member => member.userId !== me);
    if (other?.nickname?.trim()) return other.nickname.trim();
  }
  return room.name;
}

export function extractRoomLinks(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  // The same balanced bracket trimmer as rich text and link
  // previews. The old tail strip cut the closing bracket off a
  // Wikipedia link in the room library and kept sentence
  // brackets and quotes on other links, so the library opened a
  // different address than the message showed.
  // The library uses the same private gate as rich text and
  // previews. A local or reserved address stays plain text
  // here too and never becomes a tappable library row.
  return [...new Set(found
    .map(value => trimChatLinkTail(value))
    .filter(value => Boolean(eligibleChatLinkUrl(value))))];
}

export function roomLibraryKindForMessage(message: {
  kind: string;
  deleted?: boolean;
  text?: string;
  linkPreview?: unknown;
}): RoomLibraryKind[] {
  if (message.deleted) return [];
  if (message.kind === 'document') return ['documents'];
  // A link in a photo or video caption belongs in Links too,
  // not only in media. The caption rides in text on that row.
  if (message.kind === 'image' || message.kind === 'video') {
    return extractRoomLinks(message.text ?? '').length ? ['media', 'links'] : ['media'];
  }
  if (message.kind === 'text' && (message.linkPreview || extractRoomLinks(message.text ?? '').length)) return ['links'];
  return [];
}

export interface RoomLibraryLinkEntry {
  url: string;
  openUrl: string;
  isPreview: boolean;
}

// Every link in the message gets its own Links row. The old list
// kept only the preview link, so a second link in the same
// message or caption never appeared. Preview title, description
// and image belong to the preview link only, and that row opens
// the final redirected address like the chat card does.
export function roomLibraryLinkEntries(message: {
  text?: string;
  linkPreview?: { url?: string; finalUrl?: string } | null;
}): RoomLibraryLinkEntry[] {
  const previewUrl = message.linkPreview?.url
    && eligibleChatLinkUrl(message.linkPreview.url)
    ? message.linkPreview.url
    : '';
  const urls = extractRoomLinks(message.text ?? '');
  // The preview address is normalized on the server, so it can
  // differ from the typed link by a trailing slash or default
  // port. Match normalized forms or the same link lists twice.
  const normalize = (value: string): string => {
    try {
      const parsed = new URL(value);
      parsed.hash = '';
      parsed.hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
      if ((parsed.protocol === 'https:' && parsed.port === '443')
        || (parsed.protocol === 'http:' && parsed.port === '80')) parsed.port = '';
      return parsed.toString();
    } catch { return value; }
  };
  const previewKey = previewUrl ? normalize(previewUrl) : '';
  let previewMatched = false;
  const entries = urls.map(url => {
    const isPreview = Boolean(previewKey) && !previewMatched && normalize(url) === previewKey;
    if (isPreview) previewMatched = true;
    return {
      url: isPreview ? previewUrl : url,
      openUrl: isPreview ? (eligibleChatLinkUrl(message.linkPreview?.finalUrl || '') ? message.linkPreview!.finalUrl! : previewUrl) : url,
      isPreview,
    };
  });
  if (previewUrl && !previewMatched) {
    entries.unshift({
      url: previewUrl,
      openUrl: eligibleChatLinkUrl(message.linkPreview?.finalUrl || '') ? message.linkPreview!.finalUrl! : previewUrl,
      isPreview: true,
    });
  }
  return entries;
}

export const CHAT_PROFILE_TABS = [
  { id: 'documents', label: 'Documents' },
  { id: 'media', label: 'Images and videos' },
  { id: 'links', label: 'Links' },
] as const;
