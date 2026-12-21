import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { backupPathExcluded } from './server-round8.mjs';
import { BACKUP_KEEP_NEWEST, backupRetentionDeletes, clampBackupRetentionDays } from './server-round10.mjs';
import {
  acquireFileLock, backupArchiveName, fsyncDirectorySync, fsyncFileSync,
} from './server-round12.mjs';
import { backupEntryCounted, backupRetentionAllowed } from './server-round14.mjs';
import { SQLITE_BUSY_TIMEOUT_PRAGMA } from './server-round17.mjs';
import { sweepBackupCrashLeftovers } from './server-round22.mjs';

const execFileAsync = promisify(execFile);
const DB_PATH = process.env.DB_PATH || './calorie.db';
const PHOTO_DIR = process.env.PHOTO_DIR || './data/photos';
const CHAT_MEDIA_DIR = process.env.CHAT_MEDIA_DIR || './data/chat-media';
const BACKUP_DIR = process.env.BACKUP_DIR || '/home/ubuntu/backups/calorie-api';
const RETENTION_DAYS = clampBackupRetentionDays(process.env.BACKUP_RETENTION_DAYS || 14);

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\..+$/, 'Z');
}

// A root path may itself be a symlink, for example photos moved to a
// bigger disk. The root link is followed on purpose so the archive
// holds the real files, never a link pointing outside the backup.
// Links inside the tree stay excluded. A broken root link is an
// error, never a silent empty backup, while a root that simply does
// not exist yet still reads as empty on a fresh install.
function rootStat(target) {
  let linkStat;
  try {
    linkStat = fs.lstatSync(target);
  } catch (error) {
    // ENOENT is the only genuinely absent optional root. Permission,
    // invalid-path and I/O failures must not produce an empty archive.
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (!linkStat.isSymbolicLink()) return linkStat;
  try {
    return fs.statSync(target);
  } catch {
    throw new Error(`Backup source is a broken link: ${target}`);
  }
}

function includedBytes(target, isRoot = true) {
  if (backupPathExcluded(target)) return 0;
  if (isRoot) {
    const stat = rootStat(target);
    if (!stat) return 0;
    if (stat.isFile()) return stat.size;
    if (!stat.isDirectory()) return 0;
    let total = 0;
    for (const entry of fs.readdirSync(target)) {
      total += includedBytes(path.join(target, entry), false);
    }
    return total;
  }
  let linkStat;
  try {
    linkStat = fs.lstatSync(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return 0;
    throw error;
  }
  if (!backupEntryCounted({ isSymbolicLink: linkStat.isSymbolicLink() }, false)) return 0;
  if (linkStat.isFile()) return linkStat.size;
  if (!linkStat.isDirectory()) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(target)) {
    total += includedBytes(path.join(target, entry), false);
  }
  return total;
}

function copyIncluded(source, target) {
  fs.mkdirSync(target, { mode: 0o700 });
  const stat = rootStat(source);
  if (!stat) return;
  if (!stat.isDirectory()) {
    throw new Error(`Backup source is not a folder: ${source}`);
  }
  // Copy from the real folder behind a root link. Copying the link
  // itself would archive a pointer to a path that may not exist on
  // restore, with none of the photos inside.
  const realSource = fs.realpathSync(source);
  fs.cpSync(realSource, target, {
    recursive: true,
    force: true,
    filter: candidate => {
      if (backupPathExcluded(candidate)) return false;
      if (candidate === realSource) return true;
      // Failing to read a candidate after the DB snapshot must abort
      // rather than silently omit a possibly referenced original.
      return backupEntryCounted({ isSymbolicLink: fs.lstatSync(candidate).isSymbolicLink() });
    },
  });
}

function runRetention() {
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  const entries = [];
  for (const entry of fs.readdirSync(BACKUP_DIR)) {
    if (!/^calorie-api-\d{8}T\d{6}Z(-\d+)?\.tar\.gz(\.sha256)?$/.test(entry)) continue;
    try {
      entries.push({ name: entry, mtimeMs: fs.statSync(path.join(BACKUP_DIR, entry)).mtimeMs });
    } catch {}
  }
  // Keep the configured newest backups as before, but never let an
  // interrupted archive lacking its checksum displace a complete pair.
  const names = new Set(entries.map(entry => entry.name));
  const complete = entries.filter(entry => entry.name.endsWith('.tar.gz') && names.has(entry.name + '.sha256'))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
  const keepComplete = new Set(complete.slice(0, BACKUP_KEEP_NEWEST).map(entry => entry.name));
  for (const entry of backupRetentionDeletes(entries, cutoff)) {
    const archiveName = entry.endsWith('.sha256') ? entry.slice(0, -7) : entry;
    if (keepComplete.has(archiveName)) continue;
    try { fs.unlinkSync(path.join(BACKUP_DIR, entry)); } catch {}
  }
}

fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
try { fs.chmodSync(BACKUP_DIR, 0o700); } catch {}
const releaseLock = acquireFileLock(path.join(BACKUP_DIR, '.backup.lock'));
if (!releaseLock) {
  console.log('backup skipped another backup is running');
  process.exit(0);
}
// Under the lock no live backup can own a staging folder or a
// partial archive, so crash leftovers from a killed backup are
// swept here before this backup makes its own.
let name;
try {
  sweepBackupCrashLeftovers(BACKUP_DIR);
  name = backupArchiveName(`calorie-api-${stamp()}`, entry => fs.existsSync(path.join(BACKUP_DIR, entry)));
} catch (error) {
  releaseLock();
  throw error;
}
const archive = path.join(BACKUP_DIR, `${name}.tar.gz`);
const tempArchive = `${archive}.tmp-${process.pid}`;
const tempDigest = `${archive}.sha256.tmp-${process.pid}`;
let archivePublished = false;
let digestPublished = false;
let staging = null;
let backupComplete = false;
try {
  const sourceBytes = includedBytes(DB_PATH) + includedBytes(PHOTO_DIR) + includedBytes(CHAT_MEDIA_DIR);
  const disk = fs.statfsSync(BACKUP_DIR);
  const freeBytes = Number(disk.bavail) * Number(disk.bsize);
  const neededBytes = sourceBytes * 2 + 100 * 1024 * 1024;
  if (freeBytes < neededBytes) {
    throw new Error(`Backup space is low. Free ${freeBytes} bytes and need ${neededBytes} bytes.`);
  }
  staging = fs.mkdtempSync(path.join(BACKUP_DIR, '.staging-'));
  fs.chmodSync(staging, 0o700);
  const dbCopy = path.join(staging, 'calorie.db');
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    db.exec(SQLITE_BUSY_TIMEOUT_PRAGMA);
    db.exec(`VACUUM INTO '${dbCopy.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  fs.chmodSync(dbCopy, 0o600);
  copyIncluded(PHOTO_DIR, path.join(staging, 'photos'));
  copyIncluded(CHAT_MEDIA_DIR, path.join(staging, 'chat-media'));
  await execFileAsync('/usr/bin/tar', ['-czf', tempArchive, '-C', staging, '.'], { timeout: 10 * 60 * 1000 });
  fs.chmodSync(tempArchive, 0o600);
  fsyncFileSync(tempArchive);
  const hasher = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(tempArchive)) hasher.update(chunk);
  const digest = hasher.digest('hex');
  fs.writeFileSync(tempDigest, `${digest}  ${path.basename(archive)}\n`, { mode: 0o600, flag: 'wx' });
  fsyncFileSync(tempDigest);
  fs.renameSync(tempArchive, archive);
  archivePublished = true;
  fs.renameSync(tempDigest, `${archive}.sha256`);
  digestPublished = true;
  fsyncDirectorySync(BACKUP_DIR);
  backupComplete = true;
  console.log(`backup complete ${path.basename(archive)}`);
} finally {
  try {
    try { fs.unlinkSync(tempArchive); } catch {}
    try { fs.unlinkSync(tempDigest); } catch {}
    if (!backupComplete) {
      if (archivePublished) { try { fs.unlinkSync(archive); } catch {} }
      if (digestPublished) { try { fs.unlinkSync(`${archive}.sha256`); } catch {} }
    }
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    if (backupRetentionAllowed(backupComplete)) {
      try { runRetention(); } catch {}
    }
  } finally { releaseLock(); }
}
