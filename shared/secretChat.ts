// Secret rooms are room wide. Any member can turn the room secret
// with /secret and turn it back with /unsecret. The command itself is
// never a message. Reveal state lives in memory only.

export const SECRET_NOTIFICATION_TEXT = 'Check your steps.';
export const SECRET_REVEAL_TAP_WINDOW_MS = 800;
export const SECRET_REVEAL_GRACE_MS = 10 * 60 * 1000;

export interface SecretRoomLike {
  secret?: boolean;
  unread?: number;
  mentionUnread?: number;
  muted?: boolean;
  mentionNotifications?: boolean;
}

export function secretChatCommand(text: string): boolean | null {
  const command = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (command === '/secret') return true;
  if (command === '/unsecret') return false;
  return null;
}

export function isSecretRoom(room: SecretRoomLike | null | undefined): boolean {
  return room?.secret === true;
}

// Normal Social hides secret rooms. The revealed list is the exact
// opposite: secret rooms only, so a normal room never mixes in.
export function roomVisibleInSocial(room: SecretRoomLike, secretRevealed: boolean): boolean {
  return secretRevealed ? isSecretRoom(room) : !isSecretRoom(room);
}

export function visibleSocialRooms<T extends SecretRoomLike>(rooms: T[], secretRevealed: boolean): T[] {
  return rooms.filter(room => roomVisibleInSocial(room, secretRevealed));
}

// Normal badge rule, one place for every normal total: secret rooms
// never count here. A muted room counts only its unread mentions,
// and only while mention alerts are on. The secret count below is
// tracked apart and added once for display, so the Social tab and
// OS badge show normal plus secret while the same secret number
// sits beside AI Coach as if it were Coach unread. The room row
// itself still shows the exact unread count.
export function badgeUnreadForRoom(room: SecretRoomLike): number {
  if (isSecretRoom(room)) return 0;
  const unread = Math.max(0, Math.floor(room.unread || 0));
  if (!room.muted) return unread;
  if (room.mentionNotifications === false) return 0;
  return Math.min(unread, Math.max(0, Math.floor(room.mentionUnread || 0)));
}

export function socialUnreadTotal(rooms: SecretRoomLike[]): number {
  return rooms.reduce((sum, room) => sum + badgeUnreadForRoom(room), 0);
}

export function socialUnreadRoomCount(rooms: SecretRoomLike[]): number {
  return rooms.filter(room => badgeUnreadForRoom(room) > 0).length;
}

// Exact secret unread count, never a name or room detail. Muted
// secret rooms still count, matching the old lock rule, and reading
// a secret room clears its share. Display caps at 99+ like every
// other unread badge, but this count stays exact so it clears right.
export function secretUnreadCount(rooms: SecretRoomLike[]): number {
  return rooms.reduce(
    (sum, room) => sum + (isSecretRoom(room) ? Math.max(0, Math.floor(room.unread || 0)) : 0),
    0,
  );
}

export function hasSecretUnread(rooms: SecretRoomLike[]): boolean {
  return secretUnreadCount(rooms) > 0;
}

// Displayed Social and OS badge total. Normal and secret are added
// exactly once here and nowhere else.
export function displayedSocialUnreadTotal(rooms: SecretRoomLike[]): number {
  return socialUnreadTotal(rooms) + secretUnreadCount(rooms);
}

export interface SecretRevealTapState {
  count: number;
  lastTapAt: number;
  revealed: boolean;
}

export function initialSecretRevealTapState(revealed = false): SecretRevealTapState {
  return { count: 0, lastTapAt: 0, revealed };
}

export function hiddenSecretRevealTapState(): SecretRevealTapState {
  return initialSecretRevealTapState(false);
}

// Three quick taps on the Groups pill unlock the reveal. Further
// taps keep it showing. It hides only after the ten minute grace
// timer that starts when leaving the secret chat or list while the
// app stays open, or at once when the app backgrounds or closes.
// Inactive alone never hides it. A slow tap before unlock restarts
// the count.
export function nextSecretRevealTap(
  state: SecretRevealTapState,
  now: number,
  windowMs = SECRET_REVEAL_TAP_WINDOW_MS,
): SecretRevealTapState {
  if (state.revealed) return { count: 0, lastTapAt: 0, revealed: true };
  const withinWindow = state.lastTapAt > 0 && now >= state.lastTapAt && now - state.lastTapAt <= windowMs;
  const count = withinWindow ? state.count + 1 : 1;
  if (count >= 3) {
    return { count: 0, lastTapAt: 0, revealed: true };
  }
  return { count, lastTapAt: now, revealed: false };
}

// Push data crosses FCM as strings only, so the secret flag can
// arrive as the string 'true' instead of a boolean. Both forms mean
// the same thing and both must tap Home with no pending room.
export function isSecretNotificationData(data: Record<string, unknown> | null | undefined): boolean {
  return data?.secret === true || data?.secret === 'true' || data?.type === 'secret_steps';
}

// The visible secret payload carries no room, message, music or
// thumbnail identifiers. Nothing in it can name or open the room.
export function secretNotificationData(): { url: '/'; type: 'secret_steps'; secret: true } {
  return { url: '/', type: 'secret_steps', secret: true };
}

// A secret notification tap opens Home only. It never opens Social
// and never carries the person into the secret room. The room opens
// only after the triple tap reveal inside Social.
export function notificationTapRoomId(data: Record<string, unknown> | null | undefined): string | undefined {
  if (isSecretNotificationData(data)) return undefined;
  return typeof data?.roomId === 'string' ? data.roomId : undefined;
}

export function notificationTapUrl(data: Record<string, unknown> | null | undefined): string | undefined {
  if (isSecretNotificationData(data)) return '/';
  if (typeof data?.url === 'string' && data.url.startsWith('/')) return data.url;
  return notificationTapRoomId(data) ? '/chat' : undefined;
}
