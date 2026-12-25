import { chatClockLabel, localCalendarDateForIntl } from './dates';

export interface PresenceMember {
  userId: string;
  online: boolean;
  lastSeenAt?: number;
  displayName?: string;
  nickname?: string;
  avatarId?: string;
  joinedAt?: number;
}

export function presenceMembersEqual(a: readonly PresenceMember[], b: readonly PresenceMember[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((member, index) => {
    const other = b[index]!;
    return member.userId === other.userId
      && member.online === other.online
      && member.lastSeenAt === other.lastSeenAt
      && member.displayName === other.displayName
      && member.nickname === other.nickname
      && member.avatarId === other.avatarId
      && member.joinedAt === other.joinedAt;
  });
}

export type HeaderStatusKind = 'recording' | 'typing' | 'active' | 'lastSeen' | 'group';

export interface HeaderStatus {
  kind: HeaderStatusKind;
  label: string;
  showOnlineDot: boolean;
}

// Formatters are built once. toLocaleTimeString and toLocaleDateString
// build a fresh Intl formatter on every call, and presence labels are
// rebuilt on every chat header render.
const LAST_SEEN_DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const LAST_SEEN_DAY_YEAR = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * English last seen label in the phone local timezone.
 * Today and yesterday stay short. Anything older carries the date.
 * Every form stays short enough to show the full time in the header.
 */
export function lastSeenLabel(at?: number, now = Date.now()): string {
  if (!at || !Number.isFinite(at) || at <= 0) return 'Last seen a while ago';
  // A server clock a little ahead must not show a future time.
  const date = new Date(Math.min(at, now));
  const today = new Date(now);
  const time = chatClockLabel(date.getTime());
  const dayGap = Math.round((startOfDay(today) - startOfDay(date)) / 86400000);
  if (dayGap <= 0) return `Last seen today ${time}`;
  if (dayGap === 1) return `Last seen yesterday ${time}`;
  const sameYear = date.getFullYear() === today.getFullYear();
  const day = (sameYear ? LAST_SEEN_DAY : LAST_SEEN_DAY_YEAR).format(localCalendarDateForIntl(date));
  return `Last seen ${day} ${time}`;
}

/** Android's narrow header uses a compact label; full status stays accessible. */
export function compactLastSeenLabel(label: string): string {
  const compact = label.replace(/^Last seen today /, 'Seen ').replace(/^Last seen /, '');
  return compact === 'a while ago' ? 'Seen a while ago' : compact.charAt(0).toUpperCase() + compact.slice(1);
}

export function memberPresenceLabel(member: PresenceMember, now = Date.now()): string {
  return member.online ? 'Active now' : lastSeenLabel(member.lastSeenAt, now);
}

/**
 * One header status with a fixed priority. Recording wins over typing.
 * Typing wins over presence. A two member room reads as a direct chat.
 * Bigger rooms always show the member and online counts.
 */
export function headerPresenceStatus(input: {
  members: PresenceMember[];
  memberCount: number;
  me: string;
  recordingLabel?: string;
  typingLabel?: string;
  now?: number;
}): HeaderStatus {
  if (input.recordingLabel) return { kind: 'recording', label: input.recordingLabel, showOnlineDot: true };
  if (input.typingLabel) return { kind: 'typing', label: input.typingLabel, showOnlineDot: true };
  const memberCount = Math.max(input.memberCount, input.members.length);
  const onlineOtherCount = Math.min(
    Math.max(0, memberCount - 1),
    input.members.filter(member => member.online && member.userId !== input.me).length,
  );
  if (memberCount === 2) {
    const other = input.members.find(member => member.userId !== input.me);
    if (other?.online) return { kind: 'active', label: 'Active now', showOnlineDot: true };
    if (other) return { kind: 'lastSeen', label: lastSeenLabel(other.lastSeenAt, input.now), showOnlineDot: false };
  }
  const memberWord = memberCount === 1 ? 'member' : 'members';
  return {
    kind: 'group',
    label: `${memberCount} ${memberWord} · ${onlineOtherCount} other online`,
    showOnlineDot: onlineOtherCount > 0,
  };
}
