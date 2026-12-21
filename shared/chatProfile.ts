import { trimChatLinkTail } from './linkPreview';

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
  return [...new Set(found.map(value => trimChatLinkTail(value)).filter(Boolean))];
}

export function roomLibraryKindForMessage(message: {
  kind: string;
  deleted?: boolean;
  text?: string;
  linkPreview?: unknown;
}): RoomLibraryKind[] {
  if (message.deleted) return [];
  if (message.kind === 'document') return ['documents'];
  if (message.kind === 'image' || message.kind === 'video') return ['media'];
  if (message.kind === 'text' && (message.linkPreview || extractRoomLinks(message.text ?? '').length)) return ['links'];
  return [];
}

export const CHAT_PROFILE_TABS = [
  { id: 'documents', label: 'Documents' },
  { id: 'media', label: 'Images and videos' },
  { id: 'links', label: 'Links' },
] as const;
