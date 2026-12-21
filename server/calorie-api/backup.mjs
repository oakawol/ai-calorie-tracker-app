import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { backupPathExcluded } from './server-round8.mjs';
import { backupRetentionDeletes, clampBackupRetentionDays } from './server-round10.mjs';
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

function includedBytes(target, isRoot = true) {
  if (!fs.existsSync(target) || backupPathExcluded(target)) return 0;
  const linkStat = fs.lstatSync(target);
  if (!backupEntryCounted({ isSymbolicLink: linkStat.isSymbolicLink() }, isRoot)) return 0;
  const stat = linkStat.isSymbolicLink() ? fs.statSync(target) : linkStat;
  if (stat.isFile()) return stat.size;
  if (!stat.isDirectory()) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(target)) {
    total += includedBytes(path.join(target, entry), false);
  }
  return total;
}

function copyIncluded(source, target) {
  fs.mkdirSync(target, { mode: 0o700 });
  if (!fs.existsSync(source)) return;
  fs.cpSync(source, target, {
    recursive: true,
    force: true,
    filter: candidate => {
      if (backupPathExcluded(candidate)) return false;
      if (candidate === source) return true;
      try { return backupEntryCounted({ isSymbolicLink: fs.lstatSync(candidate).isSymbolicLink() }); }
      catch { return false; }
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
  for (const entry of backupRetentionDeletes(entries, cutoff)) {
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
sweepBackupCrashLeftovers(BACKUP_DIR);
let name;
try {
  name = backupArchiveName(`calorie-api-${stamp()}`, entry => fs.existsSync(path.join(BACKUP_DIR, entry)));
} catch (error) {
  releaseLock();
  throw error;
}
const archive = path.join(BACKUP_DIR, `${name}.tar.gz`);
const tempArchive = `${archive}.tmp-${process.pid}`;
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
  fs.renameSync(tempArchive, archive);
  fsyncDirectorySync(BACKUP_DIR);
  const hasher = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(archive)) hasher.update(chunk);
  const digest = hasher.digest('hex');
  fs.writeFileSync(`${archive}.sha256`, `${digest}  ${path.basename(archive)}\n`, { mode: 0o600 });
  fsyncFileSync(`${archive}.sha256`);
  fsyncDirectorySync(BACKUP_DIR);
  backupComplete = true;
  console.log(`backup complete ${path.basename(archive)}`);
} finally {
  try { fs.unlinkSync(tempArchive); } catch {}
  if (staging) fs.rmSync(staging, { recursive: true, force: true });
  if (backupRetentionAllowed(backupComplete)) {
    try { runRetention(); } catch {}
  }
  releaseLock();
}
