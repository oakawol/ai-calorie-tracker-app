import crypto from 'node:crypto';
import fs from 'node:fs';

export const WS_CONTROL_MAX_PAYLOAD = 125;
export const SAVED_MESSAGES_MAX = 100;
export const PROVIDER_ITEMS_MAX = 20;
export const OFF_ROWS_MAX = 40;
export const SAAVN_RESULTS_MAX = 24;
export const SAAVN_ENCRYPTED_URL_MAX = 4096;
export const ORPHAN_LIST_PAGES_MAX = 100;

export function trimSavedMessages(messages, max = SAVED_MESSAGES_MAX) {
  const list = Array.isArray(messages) ? messages : [];
  const cap = Math.max(1, Math.floor(Number(max) || SAVED_MESSAGES_MAX));
  return list.length > cap ? list.slice(list.length - cap) : list;
}

export function providerList(value, max = PROVIDER_ITEMS_MAX) {
  if (!Array.isArray(value)) return [];
  const cap = Math.max(0, Math.floor(Number(max) || 0));
  return value.slice(0, cap);
}

export function diaryVersionEtag(updatedAt) {
  const version = Math.floor(Number(updatedAt) || 0);
  return version > 0 ? `"diary-${version}"` : '"diary-empty"';
}

export function linkPruneTargets(maxCount, maxBytes) {
  return {
    maxCount: Math.max(1, Math.floor((Number(maxCount) || 0) * 0.9)),
    maxBytes: Math.max(1, Math.floor((Number(maxBytes) || 0) * 0.9)),
  };
}

export class ControlFrameLimiter {
  constructor(max = 120, windowMs = 60000, now = Date.now) {
    this.max = Math.max(1, Math.floor(Number(max) || 120));
    this.windowMs = Math.max(1, Math.floor(Number(windowMs) || 60000));
    this.now = now;
    this.windowStart = 0;
    this.count = 0;
  }

  allow() {
    const at = this.now();
    if (at - this.windowStart >= this.windowMs) {
      this.windowStart = at;
      this.count = 0;
    }
    if (this.count >= this.max) return false;
    this.count += 1;
    return true;
  }
}

export function orphanNextToken(seenTokens, page, removed, pageCount) {
  if (!page?.truncated || removed >= 100 || pageCount >= ORPHAN_LIST_PAGES_MAX) return null;
  const token = page.nextContinuationToken;
  if (!token || seenTokens.has(token)) return null;
  seenTokens.add(token);
  return token;
}

export function backupArchiveName(baseName, exists) {
  if (!exists(`${baseName}.tar.gz`)) return baseName;
  for (let suffix = 2; suffix <= 1000; suffix += 1) {
    const candidate = `${baseName}-${suffix}`;
    if (!exists(`${candidate}.tar.gz`)) return candidate;
  }
  throw new Error('Backup archive name could not be made.');
}

export function acquireFileLock(lockPath) {
  const token = `${process.pid}:${crypto.randomBytes(8).toString('hex')}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let fd = null;
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, token);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      return () => {
        try {
          if (fs.readFileSync(lockPath, 'utf8') === token) fs.unlinkSync(lockPath);
        } catch {}
      };
    } catch (error) {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(lockPath); } catch {}
      }
      if (error?.code !== 'EEXIST') throw error;
      let ownerPid = 0;
      let ownerToken = '';
      try {
        ownerToken = fs.readFileSync(lockPath, 'utf8');
        ownerPid = Number(ownerToken.split(':')[0]) || 0;
      } catch {
        continue;
      }
      // An empty lock file may be freshly created by another process between
      // openSync('wx') and writeFileSync(token). Treat it as held during a
      // brief grace window before considering it stale.
      if (ownerToken === '') {
        try {
          if (Date.now() - fs.statSync(lockPath).mtimeMs < 1000) return null;
        } catch {
          continue;
        }
      }
      let alive = false;
      if (ownerPid > 0) {
        try {
          process.kill(ownerPid, 0);
          alive = true;
        } catch (killError) {
          alive = killError?.code === 'EPERM';
        }
      }
      if (alive) return null;
      try {
        if (fs.readFileSync(lockPath, 'utf8') === ownerToken) fs.unlinkSync(lockPath);
      } catch {}
    }
  }
  return null;
}

export function fsyncFileSync(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function fsyncDirectorySync(dirPath) {
  let fd = null;
  try {
    fd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(fd);
  } catch {
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}
