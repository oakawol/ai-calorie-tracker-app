export interface PresenceMember {
  userId: string;
  online: boolean;
  lastSeenAt?: number;
}

export type HeaderStatusKind = 'recording' | 'typing' | 'active' | 'lastSeen' | 'group';

export interface HeaderStatus {
  kind: HeaderStatusKind;
  label: string;
  showOnlineDot: boolean;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * English last seen label in the phone local timezone.
 * Today and yesterday stay short. The past week names the weekday.
 * Anything older carries the full date so it never reads as recent.
 */
export function lastSeenLabel(at?: number, now = Date.now()): string {
  if (!at || !Number.isFinite(at) || at <= 0) return 'Last seen a while ago';
  const date = new Date(at);
  const today = new Date(now);
  const time = date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const dayGap = Math.round((startOfDay(today) - startOfDay(date)) / 86400000);
  if (dayGap <= 0) return `Last seen today at ${time}`;
  if (dayGap === 1) return `Last seen yesterday at ${time}`;
  if (dayGap < 7) {
    const weekday = date.toLocaleDateString('en-IN', { weekday: 'long' });
    return `Last seen ${weekday} at ${time}`;
  }
  const sameYear = date.getFullYear() === today.getFullYear();
  const day = date.toLocaleDateString('en-IN', sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
  return `Last seen ${day} at ${time}`;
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
  if (input.recordingLabel) return { kind: 'recording', label: input.recordingLabel, showOnlineDot: false };
  if (input.typingLabel) return { kind: 'typing', label: input.typingLabel, showOnlineDot: false };
  const onlineCount = input.members.filter(member => member.online).length;
  if (input.memberCount === 2) {
    const other = input.members.find(member => member.userId !== input.me);
    if (other?.online) return { kind: 'active', label: 'Active now', showOnlineDot: true };
    if (other) return { kind: 'lastSeen', label: lastSeenLabel(other.lastSeenAt, input.now), showOnlineDot: false };
  }
  const memberWord = input.memberCount === 1 ? 'member' : 'members';
  return {
    kind: 'group',
    label: `${input.memberCount} ${memberWord} · ${onlineCount} online`,
    showOnlineDot: onlineCount > 1,
  };
}
