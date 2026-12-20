import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { unsubscribeToken, weeklyReportPdf, weeklyReportAttachment, weekRange } from './report.mjs';
import { readProviderJson } from './server-round5.mjs';
import { SQLITE_BUSY_TIMEOUT_PRAGMA } from './server-round17.mjs';

function loadEnvFile() {
const envPath = process.env.ENV_PATH || path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !process.env[key]) process.env[key] = val;
  }
}
}

// One user failing must never stop the run for everyone else. A bad
// diary, a PDF error, a provider failure or a database write error
// for one user is logged and the next user still gets their report.
export async function runWeeklyReports({ users, range, secret, from, apiKey, fetchImpl = fetch, markSent, recheck = null, log = console }) {
  let sent = 0;
  for (let user of users) {
    try {
      if (!user?.id || typeof user.email !== 'string' || !user.email.includes('@')) continue;
      if (user.last_sent_week === range.key) continue;
      if (recheck) {
        const fresh = await recheck(user);
        if (!fresh || fresh.last_sent_week === range.key
          || typeof fresh.email !== 'string' || !fresh.email.includes('@')) continue;
        user = { ...user, ...fresh };
      }
      const diary = JSON.parse(user.json);
      if (!diary || typeof diary !== 'object' || Array.isArray(diary)) continue;
      const { report, pdf } = weeklyReportPdf(diary, range);
      const token = unsubscribeToken(secret, user.id, user.unsubscribe_version || 0);
      const unsubscribe = `https://oakawol.online/calorie-api/reports/unsubscribe?u=${encodeURIComponent(user.id)}&t=${token}`;
      const html = `<div style="font-family:Arial,sans-serif;padding:24px;color:#2b2118">
    <h2>Your Oakawol weekly report</h2>
    <p>Hello ${String(report.name).replace(/[<>&"]/g, '')}, your report for ${range.start} to ${range.end} is attached as a PDF.</p>
    <p>You logged ${report.meals} meals on ${report.loggedDays} of 7 days. Average ${report.average.calories} kcal and ${report.average.protein} g protein on logged days.</p>
    <p>Small steps still move you forward.</p>
    <p style="color:#66523f;font-size:13px">Do not want these emails? <a href="${unsubscribe}">Turn off weekly report emails</a>. You can also change this in Profile.</p></div>`;
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': 'oakawol-calorie-tracker/1.0',
          'Idempotency-Key': `weekly-report-${user.id}-${range.key}`,
        },
        body: JSON.stringify({
          from, to: [user.email], subject: 'Your Oakawol weekly report',
          text: `Your weekly report for ${range.start} to ${range.end} is attached. Turn off these emails: ${unsubscribe}`,
          html,
          headers: {
            'List-Unsubscribe': `<${unsubscribe}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
          tags: [{ name: 'kind', value: 'weekly_report' }],
          attachments: [weeklyReportAttachment(pdf)],
        }),
      });
      const result = await readProviderJson(res, 262144).catch(() => ({}));
      if (!res.ok) {
        log.error('weekly report failed for one user', res.status, String(result.message || result.name || '').slice(0, 200));
        continue;
      }
      const messageId = typeof result.id === 'string' ? result.id : null;
      log.log('weekly report accepted by provider, message id:', messageId || 'unknown');
      markSent(user.id, range.key, messageId);
      sent += 1;
    } catch (error) {
      log.error('weekly report failed for one user', String(error?.message || error).slice(0, 200));
      continue;
    }
  }
  return sent;
}

async function main() {
loadEnvFile();
const SECRET = process.env.AUTH_SECRET || '';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const FROM = process.env.EMAIL_FROM || 'Oakawol Calorie Tracker <login@oakawol.online>';
const DB_PATH = process.env.DB_PATH || './calorie.db';
if (!SECRET || SECRET.length < 32) { console.error('AUTH_SECRET missing'); process.exit(1); }
if (!RESEND_API_KEY) { console.log('Weekly reports skipped. Email provider is not configured yet.'); process.exit(0); }
const db = new DatabaseSync(DB_PATH);
db.exec(SQLITE_BUSY_TIMEOUT_PRAGMA);
db.exec('CREATE TABLE IF NOT EXISTS report_prefs (user_id TEXT PRIMARY KEY, weekly_enabled INTEGER NOT NULL DEFAULT 1, last_sent_week TEXT, updated_at INTEGER NOT NULL)');
// Keep the provider message id so a missing email can be traced in the
// Resend dashboard. Older databases do not have the column yet.
const prefColumns = db.prepare('PRAGMA table_info(report_prefs)').all().map(row => row.name);
if (!prefColumns.includes('last_message_id')) db.exec('ALTER TABLE report_prefs ADD COLUMN last_message_id TEXT');
if (!prefColumns.includes('unsubscribe_version')) db.exec('ALTER TABLE report_prefs ADD COLUMN unsubscribe_version INTEGER NOT NULL DEFAULT 0');
const range = weekRange();
const users = db.prepare(`SELECT users.id, users.email, report_prefs.last_sent_week,
  COALESCE(report_prefs.unsubscribe_version, 0) AS unsubscribe_version
  FROM users JOIN diary ON diary.user_id = users.id
  LEFT JOIN report_prefs ON report_prefs.user_id = users.id
  WHERE COALESCE(report_prefs.weekly_enabled, 1) = 1`).all();
const sent = await runWeeklyReports({
  users,
  range,
  secret: SECRET,
  from: FROM,
  apiKey: RESEND_API_KEY,
  recheck: user => db.prepare(`SELECT users.id, users.email, diary.json, report_prefs.last_sent_week,
      COALESCE(report_prefs.unsubscribe_version, 0) AS unsubscribe_version
    FROM users JOIN diary ON diary.user_id = users.id
    LEFT JOIN report_prefs ON report_prefs.user_id = users.id
    WHERE users.id = ? AND COALESCE(report_prefs.weekly_enabled, 1) = 1`).get(user.id) || null,
  markSent: (userId, weekKey, messageId) => {
    db.prepare('INSERT INTO report_prefs (user_id, weekly_enabled, last_sent_week, last_message_id, updated_at) VALUES (?, 1, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET last_sent_week = excluded.last_sent_week, last_message_id = excluded.last_message_id, updated_at = excluded.updated_at')
      .run(userId, weekKey, messageId, Date.now());
  },
});
console.log(`Weekly reports sent: ${sent}`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
