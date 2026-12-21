// Round 16 chat state helpers. Pure functions so the rules can be
// tested without booting the server. server.mjs wires them in.

export function normalizeChatName(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function effectiveMemberName(member) {
  return normalizeChatName(member?.nickname) || normalizeChatName(member?.display_name);
}

// A nickname must not collide with what another member is shown as.
// The old check compared nicknames only, so a nickname could equal
// another member display name and mentions and sender labels became
// ambiguous. Both names of every other member are reserved here.
export function nicknameCollisionProblem(nickname, members, targetUserId) {
  const clean = normalizeChatName(nickname);
  if (!clean) return null;
  if (clean === 'everyone') return 'reserved';
  const duplicate = (members || []).some(member => member.user_id !== targetUserId
    && (normalizeChatName(member.nickname) === clean
      || normalizeChatName(member.display_name) === clean));
  return duplicate ? 'duplicate' : null;
}

// Join name fallback. Joining must not fail because the profile
// name is already shown in the room, as a display name or a
// nickname, or because it is the reserved mention name. The
// display name stays as the profile name and a unique nickname
// carries the shown name instead, so mentions and sender labels
// stay unambiguous from the first message. No collision means
// no nickname, exactly as before.
export function joinNicknameFallback(displayName, members) {
  const clean = String(displayName || '').replace(/\s+/g, ' ').trim() || 'Friend';
  const taken = new Set(['everyone']);
  for (const member of members || []) {
    const nickname = normalizeChatName(member?.nickname);
    const shown = normalizeChatName(member?.display_name);
    if (nickname) taken.add(nickname);
    if (shown) taken.add(shown);
  }
  if (!taken.has(normalizeChatName(clean))) return null;
  for (let suffix = 2; suffix < 10000; suffix += 1) {
    const tail = ` ${suffix}`;
    const candidate = `${clean.slice(0, 40 - tail.length).trimEnd()}${tail}`;
    if (!taken.has(normalizeChatName(candidate))) return candidate;
  }
  return null;
}

// Profile display name guard. The profile route writes the name into
// every room at once. It must not take a name another member is
// shown as in a room where this person has no nickname covering the
// display name. Rooms where the person is nicknamed hide the display
// name, so those rooms cannot collide. Reserved names never pass.
export function profileNameProblem(displayName, roomMemberLists, userId) {
  const clean = normalizeChatName(displayName);
  if (!clean) return null;
  if (clean === 'everyone') return 'reserved';
  for (const members of roomMemberLists || []) {
    const me = (members || []).find(member => member.user_id === userId);
    if (!me || normalizeChatName(me.nickname)) continue;
    const duplicate = members.some(member => member.user_id !== userId
      && effectiveMemberName(member) === clean);
    if (duplicate) return 'duplicate';
  }
  return null;
}

// Owner leave transfer: the earliest remaining member owns the room.
// Joined time first, then the member row order the caller supplies
// (rowid order from the query) so same millisecond joins are stable.
export function earliestRemainingMember(members, leavingUserId) {
  const remaining = (members || [])
    .map((member, index) => ({ member, index }))
    .filter(({ member }) => member.user_id !== leavingUserId)
    .sort((a, b) => ((a.member.joined_at || 0) - (b.member.joined_at || 0)) || (a.index - b.index));
  return remaining[0]?.member ?? null;
}

// Typing throttle. Repeated true inside the window is noise, but a
// true right after a false is a real transition and must go out at
// once. The old rule throttled every true, so stop then start
// typing inside 400 ms left the room showing nothing. A room change
// is also a transition.
export const TYPING_THROTTLE_MS = 400;
export function typingEventAllowed({ typing, roomId, lastValue, lastRoomId, lastAt, now }) {
  const value = typing === true;
  if (lastValue !== value) return true;
  if (lastRoomId !== roomId) return true;
  return now - (lastAt || 0) >= TYPING_THROTTLE_MS;
}

// Session expiry push cleanup. Push tokens are per user, not per
// session, so they are deleted only when no valid session remains
// for the user on any device.
export function shouldDeletePushTokensOnExpiry({ expired, otherValidSessions }) {
  return expired === true && !(Number(otherValidSessions) > 0);
}
