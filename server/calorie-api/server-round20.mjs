// Round 20 server helpers. Pure functions and SQL builders so the
// rules can be tested without booting the server. server.mjs wires
// them in.

import { EMAIL_LOGO_URL } from './email-template.mjs';
import { cappedPushBadge } from './server-round17.mjs';

// ------------------------------------------------------------------
// Batched unread badges for a push fanout.
//
// unreadBadgeFor ran one capped count query per recipient, so a
// 500 member room paid 500 queries for one message. This keeps the
// exact same rules in one statement per group of recipients: secret
// rooms always count, normal muted rooms count mentions only (and
// only when mention notifications are on), own, deleted, already
// read and delete for me rows never count, and each recipient caps
// at 100. Recipients group 100 to a statement, so the query count
// stays flat while a room grows inside a group and a 500 member
// room costs 5 statements, not 500. Each branch keeps its own
// LIMIT 100, so no recipient scan runs past the badge cap.
export const BADGE_RECIPIENT_GROUP_MAX = 100;
export const BADGE_COUNT_CAP = 100;

const BADGE_BRANCH_SQL = `SELECT ? AS user_id, COUNT(*) AS count FROM (
    SELECT 1 FROM room_messages
    JOIN room_members ON room_members.room_id = room_messages.room_id AND room_members.user_id = ?
    JOIN rooms ON rooms.id = room_messages.room_id
    WHERE room_messages.user_id != ? AND room_messages.deleted = 0 AND room_messages.rowid > room_members.last_read_seq
      AND (COALESCE(rooms.secret, 0) = 1 OR room_members.muted = 0 OR (room_members.mention_notifications != 0 AND room_messages.mentions_json LIKE ?))
      AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
    LIMIT ${BADGE_COUNT_CAP})`;

export function unreadBadgesFor(db, userIds) {
  const ids = [...new Set((userIds || []).filter(id => typeof id === 'string' && id))];
  const badges = new Map();
  if (!ids.length) return badges;
  try {
    for (let start = 0; start < ids.length; start += BADGE_RECIPIENT_GROUP_MAX) {
      const group = ids.slice(start, start + BADGE_RECIPIENT_GROUP_MAX);
      const sql = group.map(() => BADGE_BRANCH_SQL).join('\nUNION ALL\n');
      const params = [];
      for (const userId of group) {
        params.push(userId, userId, userId, `%"${userId}"%`, userId);
      }
      for (const row of db.prepare(sql).all(...params)) {
        badges.set(row.user_id, cappedPushBadge(row.count));
      }
    }
  } catch {
    // Same fallback unreadBadgeFor always gave on a failed read:
    // one unread, never a badge that silently clears to zero.
    for (const userId of ids) if (!badges.has(userId)) badges.set(userId, 1);
  }
  for (const userId of ids) if (!badges.has(userId)) badges.set(userId, 0);
  return badges;
}

// ------------------------------------------------------------------
// Packet search health, built from the keys that actually exist.
//
// The chain used to name the Pollinations model and the Exa source
// whether or not their keys were configured, and the front packet
// boolean only looked at Exa even though Google Programmable
// Search and Open Food Facts also search. Extraction models list
// only when their key exists. Exa and Google sources list only
// when their key exists and an extraction model can read their
// results, which is the same gate the search functions apply.
// Open Food Facts needs no key and no extraction model, so packet
// search is configured whenever any of the three sources can run.
export function packetSearchHealth({
  pollinationsKey = '',
  aiGatewayKey = '',
  geminiKey = '',
  exaKey = '',
  googleSearchKey = '',
  googleSearchCx = '',
  pollinationsModel = '',
  aiGatewayModel = '',
  geminiModel = '',
  extractionGeminiModels = [],
} = {}) {
  // Real extraction attempts: Luna, Qwen, then every Gemini
  // extraction model in order, repeats included.
  const geminiModels = geminiKey
    ? (Array.isArray(extractionGeminiModels) && extractionGeminiModels.length
      ? extractionGeminiModels.filter(Boolean)
      : [geminiModel].filter(Boolean))
    : [];
  const models = [
    ...(pollinationsKey && pollinationsModel ? [pollinationsModel] : []),
    ...(aiGatewayKey && aiGatewayModel ? [aiGatewayModel] : []),
    ...geminiModels,
  ];
  const canExtract = models.length > 0;
  const sources = [
    ...(exaKey && canExtract ? ['exa_search'] : []),
    ...(googleSearchKey && googleSearchCx && canExtract ? ['google_programmable_search'] : []),
    'open_food_facts',
  ];
  return {
    configured: sources.length > 0,
    model: models[0] || null,
    models,
    sources,
    chain: [...(models[0] ? [models[0]] : []), ...sources],
  };
}

// ------------------------------------------------------------------
// Weekly unsubscribe page. Same logo asset and app name as the
// email that carried the link, so the page reads as the same app.
// The form action stays the relative query the caller built.
export const UNSUBSCRIBE_IP_RATE_LIMIT = 30;
export const UNSUBSCRIBE_IP_RATE_WINDOW_MS = 60000;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function unsubscribePageHtml({ title, message, action = '' } = {}) {
  const form = action
    ? `<form method="post" action="${String(action).replace(/"/g, '%22')}"><button type="submit" style="background:#ffb347;color:#3a2410;border:0;border-radius:14px;padding:14px 22px;font-size:16px;font-weight:bold;cursor:pointer">Turn off weekly report emails</button></form>`
    : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} | Oakawol Calorie Tracker</title></head>
<body style="margin:0;background:#120c07;font-family:Arial,sans-serif;color:#fff7e8">
<div style="max-width:560px;margin:0 auto;padding:40px 20px">
<div style="display:flex;align-items:center;gap:12px">
<img src="${EMAIL_LOGO_URL}" width="52" height="52" alt="Oakawol Calorie Tracker logo" style="display:block;border:0;border-radius:14px">
<div style="font-size:20px;font-weight:bold">Oakawol Calorie Tracker</div>
</div>
<h1 style="font-size:30px;margin:34px 0 12px">${escapeHtml(title)}</h1>
<p style="font-size:16px;line-height:1.6;color:#d8c3a5;margin:0 0 26px">${escapeHtml(message)}</p>
${form}
</div>
</body>
</html>`;
}
