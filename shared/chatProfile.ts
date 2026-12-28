import { eligibleChatLinkUrl, linkPreviewOpenUrl, trimChatLinkTail } from './linkPreview';

export type RoomLibraryKind = 'documents' | 'media' | 'links';

export interface NamedRoomMember {
  userId: string;
  displayName: string;
  nickname?: string;
}

export function memberDisplayName(member?: NamedRoomMember | null): string {
  const nickname = typeof member?.nickname === 'string' ? member.nickname.trim() : '';
  const displayName = typeof member?.displayName === 'string' ? member.displayName.trim() : '';
  return nickname || displayName || 'Friend';
}

/** Every chat surface represents the first actual *other* participant in
 * server/member order, never a shared icon or the current account. An
 * unknown account must not guess which member is the other person. */
export function chatRoomPeer<T extends { userId: string }>(
  room: { members: readonly T[] }, me: string,
): T | undefined {
  if (typeof me !== 'string' || !me.trim() || !Array.isArray(room.members)) return undefined;
  const owner = me.trim();
  return room.members.find(member =>
    typeof member?.userId === 'string' && !!member.userId.trim()
    && member.userId === member.userId.trim() && member.userId !== owner,
  );
}

export function roomDisplayTitle(
  room: { name: string; memberCount: number; members: NamedRoomMember[] },
  me: string,
): string {
  if (room.memberCount === 2) {
    const peer = chatRoomPeer(room, me);
    if (peer) return memberDisplayName(peer);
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

/** A plain edit or reaction cannot change a library page when neither version
 * has library content. If the previous row is unknown it may have lost a link. */
export function mayAffectRoomLibrary(message: { kind: string; text?: string; linkPreview?: { url?: string } | null }): boolean {
  return message.kind === 'document' || message.kind === 'image' || message.kind === 'video'
    || (message.kind === 'text' && (!!message.linkPreview?.url || /https?:\/\//i.test(message.text || '')));
}

/** Keep at most one deletion index per still-live, immutable history snapshot.
 * The opening's mutable tombstone set remains checked by the caller on every use. */
export function createLibraryDeletionLookup() {
  const bySnapshot = new WeakMap<readonly { id: string; deleted?: boolean }[], Set<string>>();
  return (rows: readonly { id: string; deleted?: boolean }[], id: string): boolean => {
    let deleted = bySnapshot.get(rows);
    if (!deleted) {
      deleted = new Set<string>();
      for (const row of rows) if (row.deleted) deleted.add(row.id);
      bySnapshot.set(rows, deleted);
    }
    return deleted.has(id);
  };
}

export function chatSearchCountLabel(visible: number, search: string, roomId: string,
  result: { roomId: string; query: string; total?: number; hasMore?: boolean } | null): string {
  const query = search.trim().toLowerCase();
  const matches = `${visible} ${visible === 1 ? 'match' : 'matches'}`;
  if (!result || result.roomId !== roomId || result.query !== query) return `${matches} loaded`;
  if (result.hasMore === false) return matches;
  return typeof result.total === 'number' && Number.isFinite(result.total) && result.total >= visible
    ? `${visible} of ${result.total}` : `${matches} loaded`;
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
      // Keep the source section in the row key so two sections of one
      // page don't share an identity when metadata stripped the fragment.
      url: isPreview && !url.includes('#') ? previewUrl : url,
      openUrl: isPreview ? linkPreviewOpenUrl({ url: previewUrl, finalUrl: message.linkPreview?.finalUrl }, url) || previewUrl : url,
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
  { id: 'media', label: 'Media' },
  { id: 'links', label: 'Links' },
] as const;
