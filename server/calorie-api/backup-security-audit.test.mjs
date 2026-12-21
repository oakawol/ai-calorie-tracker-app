import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const script=fileURLToPath(new URL('./backup.mjs',import.meta.url));
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'calorie-backup-audit-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const dbPath=path.join(dir,'calorie.db'), photoDir=path.join(dir,'photos'), chatDir=path.join(dir,'chat'), backupDir=path.join(dir,'backups');
  const db=new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE diary (user_id TEXT PRIMARY KEY, json TEXT); INSERT INTO diary VALUES ('synthetic','{}');");
  t.after(()=>db.close());
  const env={PATH:process.env.PATH,DB_PATH:dbPath,PHOTO_DIR:photoDir,CHAT_MEDIA_DIR:chatDir,BACKUP_DIR:backupDir,BACKUP_RETENTION_DAYS:'14'};
  const run=override=>spawnSync(process.execPath,[script],{cwd:dir,env:{...env,...override},encoding:'utf8',timeout:60000});
  return {dir,db,photoDir,chatDir,backupDir,run};
}
test('backup fails closed when media path is inaccessible because a parent is not a directory',t=>{
  const f=fixture(t);
  const parent=path.join(f.dir,'not-a-directory');fs.writeFileSync(parent,'synthetic');
  const result=f.run({PHOTO_DIR:path.join(parent,'photos')});
  assert.notEqual(result.status,0);
  assert.ok(!fs.readdirSync(f.backupDir).some(name=>name.endsWith('.tar.gz')));
});
test('synthetic WAL database restores with integrity, expected content and archive checksum',t=>{
  const f=fixture(t);
  fs.mkdirSync(f.photoDir);fs.writeFileSync(path.join(f.photoDir,'synthetic.jpg'),'photo-sample');
  const result=f.run({});assert.equal(result.status,0,result.stderr||result.stdout);
  const archive=fs.readdirSync(f.backupDir).find(name=>name.endsWith('.tar.gz'));assert.ok(archive);
  const archivePath=path.join(f.backupDir,archive);
  const actual=crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
  assert.equal(fs.readFileSync(archivePath+'.sha256','utf8').split(' ')[0],actual);
  const restored=path.join(f.dir,'restored');fs.mkdirSync(restored);
  execFileSync('/usr/bin/tar',['-xzf',archivePath,'-C',restored],{timeout:60000});
  const restoredDb=new DatabaseSync(path.join(restored,'calorie.db'),{readOnly:true});
  try {
    assert.equal(restoredDb.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(restoredDb.prepare('SELECT json FROM diary WHERE user_id=?').get('synthetic').json,'{}');
  } finally {restoredDb.close();}
  assert.equal(fs.readFileSync(path.join(restored,'photos','synthetic.jpg'),'utf8'),'photo-sample');
  assert.ok(fs.statSync(path.join(restored,'chat-media')).isDirectory());
});

test('next backup sweeps an interrupted checksum temporary file without removing completed archives',t=>{
  const f=fixture(t);
  fs.mkdirSync(f.backupDir);
  const temp='calorie-api-20261220T010203Z.tar.gz.sha256.tmp-99';
  fs.writeFileSync(path.join(f.backupDir,temp),'incomplete');
  const result=f.run({});assert.equal(result.status,0,result.stderr||result.stdout);
  assert.ok(!fs.existsSync(path.join(f.backupDir,temp)));
});

test('incomplete newer archives cannot displace the most recent complete backup pairs',t=>{
  const f=fixture(t);
  fs.mkdirSync(f.backupDir);
  const older='calorie-api-20261101T000000Z.tar.gz';
  fs.writeFileSync(path.join(f.backupDir,older),'synthetic previous backup');
  fs.writeFileSync(path.join(f.backupDir,older+'.sha256'),'synthetic checksum');
  const old=new Date(Date.now()-25*86400000);
  for(const name of [older,older+'.sha256']) fs.utimesSync(path.join(f.backupDir,name),old,old);
  for(const name of ['calorie-api-20261220T000000Z.tar.gz','calorie-api-20261220T010000Z.tar.gz']) fs.writeFileSync(path.join(f.backupDir,name),'interrupted');
  const result=f.run({});assert.equal(result.status,0,result.stderr||result.stdout);
  assert.ok(fs.existsSync(path.join(f.backupDir,older)));
  assert.ok(fs.existsSync(path.join(f.backupDir,older+'.sha256')));
});
