import test from 'node:test';
import assert from 'node:assert/strict';
import { r2CanStore, signR2Request, r2ConfigFromEnv } from './video-storage.mjs';
import { validateDiaryData } from './server-guards.mjs';
const config=r2ConfigFromEnv({R2_ACCOUNT_ID:'123456789abcdef0123456789abcdef0',R2_BUCKET:'synthetic-test',R2_ACCESS_KEY_ID:'dummy-access',R2_SECRET_ACCESS_KEY:'dummy-secret'});
test('R2 capacity checks fail closed for unknown or invalid usage and reservations',()=>{
  for(const invalid of [NaN,Infinity,-1,undefined,null,'', 'unknown', 0.1]) {
    assert.equal(r2CanStore(invalid,0,1),false,String(invalid));
    assert.equal(r2CanStore(0,invalid,1),false,String(invalid));
    assert.equal(r2CanStore(0,0,invalid),false,String(invalid));
  }
  assert.equal(r2CanStore(0,0,1),true);
  assert.equal(r2CanStore(9_500_000_000,0,1),false);
});
test('SigV4 canonical query uses encoded ordinal sort and retains empty subresource values',()=>{
  const signed=signR2Request(config,{query:{a:'1',Z:'2','é':'3',acl:'',absent:undefined},date:new Date('2026-12-21T00:00:00Z')});
  assert.equal(signed.canonicalRequest.split('\n')[2],'%C3%A9=3&Z=2&a=1&acl=');
  assert.equal(new URL(signed.url).search,'?%C3%A9=3&Z=2&a=1&acl=');
});
test('diary guard rejects prototype mutation keys inside known and forward-compatible unknown objects',()=>{
  for(const json of [
    '{"__proto__":{"polluted":true}}',
    '{"future":{"items":[{"constructor":{"prototype":{"polluted":true}}}]}}',
    '{"logs":[{"id":"x","macros":{"__proto__":null}}]}',
    '{"profile":{"prototype":{"bad":true}}}',
  ]) assert.equal(validateDiaryData(JSON.parse(json)).ok,false,json);
  assert.equal(validateDiaryData({future:{ordinary:{label:'new schema'}}}).ok,true);
});

test('invalid resource limits retain finite defaults without changing explicit allowed zero',async()=>{
  const {finiteResourceLimit}=await import('./server-guards.mjs');
  for(const raw of [undefined,null,'','  ','NaN','Infinity','-10','0.5','999999999999999999999']) {
    assert.equal(finiteResourceLimit(raw,12,1),12);
  }
  assert.equal(finiteResourceLimit('0',30,0),0);
  assert.equal(finiteResourceLimit('0',30,1),30);
  assert.equal(finiteResourceLimit('42',30,1),42);
  assert.equal(finiteResourceLimit('2147483648',20000,1,2147483647),20000);
});
