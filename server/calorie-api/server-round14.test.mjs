import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { isSafeSvg } from './room-media-formats.mjs';
import {
  ROOM_MEMBER_MAX, SESSION_MAX_PER_USER, SESSION_PRUNE_SQL, USER_ROOM_MAX,
  backupEntryCounted, backupRetentionAllowed, roomJoinDenied,
} from './server-round14.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const backupSource = fs.readFileSync(new URL('./backup.mjs', import.meta.url), 'utf8');

test('safe svg rejects unquoted and entity encoded external references', () => {
  const unsafe = [
    '<svg><image href=https://example.com/x.png /></svg>',
    '<svg><a href=javascript:alert(1)><text>x</text></a></svg>',
    '<svg><image href="&#106;avascript:alert(1)"/></svg>',
    '<svg><image href="java&#x0A;script:alert(1)"/></svg>',
    '<svg><image xlink:href=https://example.com/x.png /></svg>',
    '<svg><image href="https:example.com/x.png"/></svg>',
    '<svg><image href="\\\\example.com\\x.png"/></svg>',
    '<svg><rect style="fill:url(&#104;ttps://example.com/x.png)"/></svg>',
    '<svg><a><set attributeName="href" to="javascript:alert(1)"/><text>x</text></a></svg>',
    '<svg><form action=https://example.com/collect></form></svg>',
  ];
  for (const svg of unsafe) assert.equal(isSafeSvg(Buffer.from(svg)), false, svg);
  const safe = [
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
    '<svg><use href="#shape"/></svg>',
    '<svg><rect fill="url(#gradient)"/></svg>',
    '<svg><image href="data:image/png;base64,iVBORw0KGgo="/></svg>',
  ];
  for (const svg of safe) assert.equal(isSafeSvg(Buffer.from(svg)), true, svg);
});

test('room caps block new joins only and keep existing members working', () => {
  assert.equal(roomJoinDenied({ userRoomCount: USER_ROOM_MAX - 1, roomMemberCount: ROOM_MEMBER_MAX - 1 }), null);
  assert.equal(roomJoinDenied({ userRoomCount: USER_ROOM_MAX }).status, 429);
  assert.equal(roomJoinDenied({ roomMemberCount: ROOM_MEMBER_MAX }).status, 403);
  assert.equal(roomJoinDenied({
    alreadyMember: true,
    userRoomCount: USER_ROOM_MAX + 10,
    roomMemberCount: ROOM_MEMBER_MAX + 10,
  }), null);
  assert.match(serverSource, /roomJoinDenied\(\{\s*userRoomCount:/);
  assert.match(serverSource, /roomJoinDenied\(\{\s*alreadyMember,/);
});

test('session prune keeps only the newest sessions for one user', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)');
  const insert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)');
  for (let index = 0; index < SESSION_MAX_PER_USER + 5; index += 1) {
    insert.run(`token-${index}`, 'user-1', 9999999999999, index);
  }
  insert.run('other-token', 'user-2', 9999999999999, 0);
  db.prepare(SESSION_PRUNE_SQL).run('user-1', 'user-1', SESSION_MAX_PER_USER);
  const rows = db.prepare('SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY created_at ASC').all('user-1');
  assert.equal(rows.length, SESSION_MAX_PER_USER);
  assert.equal(rows[0].token_hash, 'token-5');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').get('user-2').count, 1);
  db.close();
  assert.match(serverSource, /db\.prepare\(SESSION_PRUNE_SQL\)\.run\(user\.id, user\.id, SESSION_MAX_PER_USER\)/);
});

test('backup retention runs only after a complete backup and nested links are skipped', () => {
  assert.equal(backupRetentionAllowed(true), true);
  assert.equal(backupRetentionAllowed(false), false);
  assert.equal(backupRetentionAllowed(undefined), false);
  assert.equal(backupEntryCounted({ isSymbolicLink: true }, true), true);
  assert.equal(backupEntryCounted({ isSymbolicLink: true }), false);
  assert.equal(backupEntryCounted({ isSymbolicLink: false }), true);
  assert.match(backupSource, /backupComplete = true;/);
  assert.match(backupSource, /if \(backupRetentionAllowed\(backupComplete\)\)/);
  assert.match(backupSource, /fs\.lstatSync\(target\)/);
  assert.match(backupSource, /fs\.lstatSync\(candidate\)\.isSymbolicLink\(\)/);
});

test('food image download streams with etag and a download limit', () => {
  const start = serverSource.indexOf('const foodSpriteMatch');
  const end = serverSource.indexOf("if (req.method === 'GET' && url.pathname === '/me')", start);
  const route = serverSource.slice(start, end);
  assert.match(route, /memoryRateLimit\(`food-sprite-download:/);
  assert.match(route, /if-none-match/);
  assert.match(route, /return pipeFile\(res, filePath\);/);
  assert.doesNotMatch(route, /readFile/);
});

test('room asset variant cleanup does not scan the media folder synchronously', () => {
  assert.match(serverSource, /async function removeRoomImageVariants/);
  assert.match(serverSource, /await fs\.promises\.readdir\(CHAT_MEDIA_DIR\)/);
  assert.doesNotMatch(serverSource, /for \(const name of fs\.readdirSync\(CHAT_MEDIA_DIR\)\) \{\s*if \(name\.startsWith\(`\$\{prefix\}-\$\{roomId\}\.oriented`\)/);
  assert.match(serverSource, /await removeRoomImageVariants\('wallpaper', roomId, finalPath\)/);
  assert.match(serverSource, /void removeRoomImageVariants\('wallpaper', roomId\)\.catch/);
});

test('heavy read routes have generous per user limits', () => {
  for (const key of [
    'room-list:', 'room-members:', 'room-messages-get:',
    'chat-conversations-get:', 'chat-conversation-get:', 'chat-history-get:', 'photo-list:',
  ]) {
    assert.match(serverSource, new RegExp(`memoryRateLimit\\(\`${key}`));
  }
});
