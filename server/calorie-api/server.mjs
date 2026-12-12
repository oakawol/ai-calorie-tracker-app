import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.PORT || 8793);
const DB_PATH = process.env.DB_PATH || './calorie.db';
const SECRET = process.env.AUTH_SECRET || '';
const EMAIL_FROM = process.env.EMAIL_FROM || 'Oakawol Calorie Tracker <login@oakawol.online>';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const SMTP_HOST = process.env.SMTP_HOST || '';
const emailConfigured = Boolean(RESEND_API_KEY || SMTP_HOST);
if (!SECRET || SECRET.length < 32) { console.error('AUTH_SECRET missing or too short'); process.exit(1); }

const db = new DatabaseSync(DB_PATH);
db.exec(`
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS otp (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS diary (user_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL);
`);
const hmac = value => crypto.createHmac('sha256', SECRET).update(value).digest('hex');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const now = () => Date.now();
function rateLimit(key, limit, windowMs) {
  const row = db.prepare('SELECT count, window_start FROM rate WHERE key = ?').get(key);
  const t = now();
  if (!row || t - row.window_start > windowMs) {
    db.prepare('INSERT INTO rate (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = ?').run(key, t, t);
    return true;
  }
  if (row.count >= limit) return false;
  db.prepare('UPDATE rate SET count = count + 1 WHERE key = ?').run(key);
  return true;
}
async function sendEmail(to, code) {
  const subject = `${code} is your Oakawol Calorie Tracker code`;
  const text = `Your sign in code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`;
  const html = `<div style="font-family:Arial,sans-serif;padding:24px"><h2>Oakawol Calorie Tracker</h2><p>Your sign in code is</p><p style="font-size:34px;letter-spacing:8px;font-weight:bold">${code}</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p></div>`;
  if (RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text, html }),
    });
    if (!res.ok) throw new Error('email provider rejected');
    return;
  }
  const nodemailer = (await import('nodemailer')).default;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
  });
  await transport.sendMail({ from: EMAIL_FROM, to, subject, text, html });
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}
function readBody(req, cap = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > cap) { reject(new Error('too large')); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
const validEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
function sessionUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const tokenHash = sha(auth.slice(7));
  const row = db.prepare('SELECT users.id, users.email, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?').get(tokenHash);
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, email: row.email, tokenHash };
}
const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  if (['https://oakawol.online', 'https://www.oakawol.online'].includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return json(res, 200, { ok: true, service: 'oakawol-calorie-api', emailConfigured, emailProvider: RESEND_API_KEY ? 'resend' : SMTP_HOST ? 'smtp' : null, from: EMAIL_FROM });
    }
    if (req.method === 'POST' && url.pathname === '/auth/otp/request') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!validEmail(email)) return json(res, 400, { error: 'Enter a valid email address.' });
      if (!rateLimit(`otp-ip:${ip}`, 10, 3600000) || !rateLimit(`otp-email:${email}`, 3, 900000)) {
        return json(res, 429, { error: 'Too many codes requested. Wait a few minutes and try again.' });
      }
      if (!emailConfigured) return json(res, 503, { error: 'Email sign in is not switched on yet. The server email provider is not configured.', code: 'email_not_configured' });
      const code = String(crypto.randomInt(100000, 1000000));
      db.prepare('INSERT INTO otp (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, created_at = excluded.created_at')
        .run(email, hmac(`${email}:${code}`), now() + 600000, now());
      try { await sendEmail(email, code); }
      catch { db.prepare('DELETE FROM otp WHERE email = ?').run(email); return json(res, 502, { error: 'The code email could not be sent. Try again shortly.' }); }
      return json(res, 200, { ok: true, message: 'Code sent. Check your inbox.' });
    }
    if (req.method === 'POST' && url.pathname === '/auth/otp/verify') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      if (!validEmail(email) || !/^\d{6}$/.test(code)) return json(res, 400, { error: 'Enter the 6 digit code from your email.' });
      if (!rateLimit(`verify-ip:${ip}`, 30, 900000)) return json(res, 429, { error: 'Too many attempts. Wait a few minutes.' });
      const row = db.prepare('SELECT code_hash, expires_at, attempts FROM otp WHERE email = ?').get(email);
      if (!row || row.expires_at < now()) return json(res, 400, { error: 'That code expired. Request a new one.' });
      if (row.attempts >= 5) { db.prepare('DELETE FROM otp WHERE email = ?').run(email); return json(res, 429, { error: 'Too many wrong codes. Request a new one.' }); }
      const expected = Buffer.from(row.code_hash);
      const actual = Buffer.from(hmac(`${email}:${code}`));
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        db.prepare('UPDATE otp SET attempts = attempts + 1 WHERE email = ?').run(email);
        return json(res, 400, { error: 'That code is not correct.' });
      }
      db.prepare('DELETE FROM otp WHERE email = ?').run(email);
      let user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
      if (!user) {
        user = { id: crypto.randomUUID(), email };
        db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').run(user.id, email, now());
      }
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(sha(token), user.id, now() + 30 * 86400000, now());
      return json(res, 200, { token, user });
    }
    const user = sessionUser(req);
    if (req.method === 'GET' && url.pathname === '/me') {
      if (!user) return json(res, 401, { error: 'Sign in again.' });
      return json(res, 200, { user: { id: user.id, email: user.email } });
    }
    if (url.pathname === '/diary' && (req.method === 'GET' || req.method === 'PUT')) {
      if (!user) return json(res, 401, { error: 'Sign in again.' });
      if (req.method === 'GET') {
        const row = db.prepare('SELECT json, updated_at FROM diary WHERE user_id = ?').get(user.id);
        return json(res, 200, { data: row ? JSON.parse(row.json) : null, updatedAt: row?.updated_at ?? null });
      }
      if (!rateLimit(`diary:${user.id}`, 600, 3600000)) return json(res, 429, { error: 'Sync is too frequent. Try again shortly.' });
      const body = await readBody(req, 2 * 1024 * 1024);
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) return json(res, 400, { error: 'Invalid diary data.' });
      db.prepare('INSERT INTO diary (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at')
        .run(user.id, JSON.stringify(body.data), now());
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/auth/logout') {
      if (user) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(user.tokenHash);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'DELETE' && url.pathname === '/account') {
      if (!user) return json(res, 401, { error: 'Sign in again.' });
      db.prepare('DELETE FROM diary WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (error?.message === 'too large') return json(res, 413, { error: 'Request too large.' });
    return json(res, 400, { error: 'Request could not be processed.' });
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`calorie api on ${PORT} emailConfigured=${emailConfigured}`));
