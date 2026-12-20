export const SESSION_MAX_PER_USER = 20;
export const USER_ROOM_MAX = 200;
export const ROOM_MEMBER_MAX = 500;

export const SESSION_PRUNE_SQL = `DELETE FROM sessions
  WHERE user_id = ? AND token_hash NOT IN (
    SELECT token_hash FROM sessions WHERE user_id = ?
    ORDER BY created_at DESC, rowid DESC LIMIT ?
  )`;

export function roomJoinDenied({ alreadyMember = false, userRoomCount = 0, roomMemberCount = 0 } = {}) {
  if (alreadyMember) return null;
  if (Number(userRoomCount) >= USER_ROOM_MAX) {
    return { status: 429, error: 'You are in too many rooms. Leave a room first and try again.' };
  }
  if (Number(roomMemberCount) >= ROOM_MEMBER_MAX) {
    return { status: 403, error: 'This room is full. Ask the room owner for help.' };
  }
  return null;
}

export function backupRetentionAllowed(backupComplete) {
  return backupComplete === true;
}

export function backupEntryCounted({ isSymbolicLink = false } = {}, isRoot = false) {
  return isRoot || !isSymbolicLink;
}
