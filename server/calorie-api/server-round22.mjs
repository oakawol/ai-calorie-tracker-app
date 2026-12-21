// Round 22 server helpers. Pure rules plus small fs sweeps so the
// fixes can be tested without booting the server. server.mjs,
// backup.mjs and report.mjs wire them in.
import fs from 'node:fs';
import path from 'node:path';

// ------------------------------------------------------------------
// Backup crash leftovers. A killed backup cannot run its finally,
// so its staging folder and partial archive stay in the backup
// folder forever. The next backup, already holding the backup
// lock so no live backup can own these names, sweeps exactly the
// staging folders and partial archives a crash can leave. Real
// archives, checksums and the lock itself never match.
export function isBackupCrashLeftover(name) {
  const base = path.basename(String(name || ''));
  if (/^\.staging-[A-Za-z0-9_-]+$/.test(base)) return true;
  return /^calorie-api-\d{8}T\d{6}Z(-\d+)?\.tar\.gz(?:\.sha256)?\.tmp-\d+$/.test(base);
}

export function sweepBackupCrashLeftovers(backupDir) {
  let removed = 0;
  let names = [];
  try { names = fs.readdirSync(backupDir); } catch { return 0; }
  for (const name of names) {
    if (!isBackupCrashLeftover(name)) continue;
    try {
      fs.rmSync(path.join(backupDir, name), { recursive: true, force: true });
      removed += 1;
    } catch { /* a stubborn leftover must not block the backup */ }
  }
  return removed;
}

// ------------------------------------------------------------------
// Credential temp files. Secure installs write secrets to a temp
// file beside the real env or service account file, then rename.
// A crash between write and rename leaves a secret temp behind.
// At boot, before any install can run in this process, sweep only
// the exact temp shapes those installs create: the env temp names
// (.env.tmp-<hex> and <env file>.tmp-<pid>-<hex>) and the service
// account temp (<target file>.tmp-<hex>). Real files never match.
export function isCredentialTempName(name, { envBase = '.env', targetBase = '' } = {}) {
  const base = path.basename(String(name || ''));
  if (/^\.env\.tmp-[0-9a-f]+$/i.test(base)) return true;
  if (envBase && new RegExp(`^${escapeRegExp(envBase)}\\.tmp-\\d+-[0-9a-f]+$`, 'i').test(base)) return true;
  if (targetBase && new RegExp(`^${escapeRegExp(targetBase)}\\.tmp-[0-9a-f]+$`, 'i').test(base)) return true;
  return false;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sweepCredentialTemps(dir, options = {}) {
  let removed = 0;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const name of names) {
    if (!isCredentialTempName(name, options)) continue;
    try {
      const full = path.join(dir, name);
      if (!fs.lstatSync(full).isFile()) continue;
      fs.unlinkSync(full);
      removed += 1;
    } catch { /* boot must go on even if one temp is stubborn */ }
  }
  return removed;
}

// ------------------------------------------------------------------
// Secure install page policy. The one time install links carry a
// token in the query and take secrets, so the page may load
// nothing external, frame nothing, base nothing and post only to
// itself. Inline styles stay for the page shell. The one inline
// upload script runs only with the per response nonce, and its
// same origin fetch is the only connection allowed.
export function secureInstallCsp(nonce) {
  const script = nonce ? `script-src 'nonce-${nonce}'; ` : '';
  return `default-src 'none'; ${script}style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
}

export function secureInstallHeaders(nonce) {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': secureInstallCsp(nonce),
  };
}

// ------------------------------------------------------------------
// Weekly report fiber goal. One source, same order as the app:
// a custom profile fiber goal wins, then a saved goals fiber,
// then the age and basis formula. A stale default in saved goals
// must never hide the user goal, and the PDF must not invent 30
// for a profile whose real goal is lower.
export function reportFiberGoalG(profile = {}, goals = {}) {
  const custom = Number(profile?.fiberGoalG);
  if (Number.isFinite(custom) && custom > 0) return Math.round(custom);
  const saved = Number(goals?.fiber);
  if (Number.isFinite(saved) && saved > 0) return Math.round(saved);
  const age = Number(profile?.age);
  if (!Number.isFinite(age) || age <= 0) return 30;
  const basis = profile?.sex === 'male' ? 'male'
    : profile?.sex === 'female' ? 'female'
      : profile?.sex === 'transgender' && ['male', 'female'].includes(profile?.calculationBasis)
        ? profile.calculationBasis : 'average';
  if (basis === 'average') return age < 50 ? 28 : 23;
  return basis === 'male' ? (age < 50 ? 30 : 25) : (age < 50 ? 25 : 21);
}

// ------------------------------------------------------------------
// Signed weight journey percent. Moving away from the goal is
// negative progress, never a positive percent from absolute
// values. Overshoot past the goal reads over 100. Missing journey
// numbers are unknown, not zero. A maintain journey where start
// equals goal is known, not unknown: staying at the goal reads
// 100, moving away reads 0, same as the app journey card. A tiny
// start to goal gap must never print a huge percent from a tiny
// denominator, so the signed percent caps at a sane 200 either
// way. Only the printed percent caps; the bar already clamps.
export const JOURNEY_PERCENT_CAP = 200;
export function signedJourneyPercent(start, latest, goal) {
  const s = Number(start);
  const l = Number(latest);
  const g = Number(goal);
  if (![s, l, g].every(value => Number.isFinite(value) && value > 0)) return null;
  if (Math.abs(s - g) < 0.05) return Math.abs(l - g) <= 0.05 ? 100 : 0;
  const percent = Math.round(((s - l) / (s - g)) * 100);
  return Math.max(-JOURNEY_PERCENT_CAP, Math.min(JOURNEY_PERCENT_CAP, percent));
}
