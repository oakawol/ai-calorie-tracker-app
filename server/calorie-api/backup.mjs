import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const execFileAsync = promisify(execFile);
const DB_PATH = process.env.DB_PATH || './calorie.db';
const PHOTO_DIR = process.env.PHOTO_DIR || './data/photos';
const CHAT_MEDIA_DIR = process.env.CHAT_MEDIA_DIR || './data/chat-media';
const BACKUP_DIR = process.env.BACKUP_DIR || '/home/ubuntu/backups/calorie-api';
const RETENTION_DAYS = Number(process.env.BACKUP_RETENTION_DAYS || 14);

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\..+$/, 'Z');
}

fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
try { fs.chmodSync(BACKUP_DIR, 0o700); } catch {}
const name = `calorie-api-${stamp()}`;
const staging = fs.mkdtempSync(path.join(BACKUP_DIR, '.staging-'));
try {
  fs.chmodSync(staging, 0o700);
  const dbCopy = path.join(staging, 'calorie.db');
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${dbCopy.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  fs.chmodSync(dbCopy, 0o600);
  const photoCopy = path.join(staging, 'photos');
  fs.mkdirSync(photoCopy, { mode: 0o700 });
  if (fs.existsSync(PHOTO_DIR)) {
    fs.cpSync(PHOTO_DIR, photoCopy, { recursive: true, force: true });
  }
  const chatCopy = path.join(staging, 'chat-media');
  fs.mkdirSync(chatCopy, { mode: 0o700 });
  if (fs.existsSync(CHAT_MEDIA_DIR)) {
    fs.cpSync(CHAT_MEDIA_DIR, chatCopy, { recursive: true, force: true });
  }
  const archive = path.join(BACKUP_DIR, `${name}.tar.gz`);
  const tempArchive = `${archive}.tmp-${process.pid}`;
  await execFileAsync('/usr/bin/tar', ['-czf', tempArchive, '-C', staging, '.'], { timeout: 10 * 60 * 1000 });
  fs.chmodSync(tempArchive, 0o600);
  fs.renameSync(tempArchive, archive);
  const hasher = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(archive)) hasher.update(chunk);
  const digest = hasher.digest('hex');
  fs.writeFileSync(`${archive}.sha256`, `${digest}  ${path.basename(archive)}\n`, { mode: 0o600 });
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  for (const entry of fs.readdirSync(BACKUP_DIR)) {
    if (!/^calorie-api-\d{8}T\d{6}Z\.tar\.gz(\.sha256)?$/.test(entry)) continue;
    const file = path.join(BACKUP_DIR, entry);
    if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
  }
  console.log(`backup complete ${path.basename(archive)}`);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
