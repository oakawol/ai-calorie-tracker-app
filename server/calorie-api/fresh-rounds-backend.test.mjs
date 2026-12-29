import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {buildWeeklyReport,weekRange} from './report.mjs';
import {istChatDay} from './server-round24.mjs';

const range={start:'2026-12-21',end:'2026-12-27',key:'2026-12-21'};

test('weekly hydration and sleep aggregate once, preserve invalid, unknown, zero and range behavior',()=>{
  const days=Array.from({length:7},(_,i)=>'2026-12-'+(21+i));
  const amounts=[0,12.5,' 25 ','',null,undefined,-3,'bad'];
  let waterReads=0,sleepReads=0;
  const waterLogs=Array.from({length:800},(_,i)=>({get date(){waterReads++;return days[i%7]},amountMl:amounts[i%8]}));
  const sleepLogs=Array.from({length:400},(_,i)=>({get date(){sleepReads++;return days[i%7]},hours:amounts[i%8]}));
  waterLogs.push({date:'2026-12-28',amountMl:9000},null);
  sleepLogs.push({date:'2026-12-28',hours:9000},null);
  const report=buildWeeklyReport({waterLogs,sleepLogs},range);
  assert.equal(waterReads,800);
  assert.equal(sleepReads,400);
  const pos=v=>Math.max(0,(typeof v==='number'||typeof v==='string')&&Number.isFinite(Number(v))?Number(v):0);
  for(const [i,day] of report.days.entries()){
    const water=waterLogs.filter(row=>row?.date===days[i]);
    const sleep=sleepLogs.filter(row=>row?.date===days[i]);
    assert.equal(day.waterMl,water.reduce((sum,row)=>sum+pos(row.amountMl),0));
    assert.equal(day.waterLogCount,water.filter(row=>['number','string'].includes(typeof row.amountMl)&&String(row.amountMl).trim()!==''&&Number.isFinite(Number(row.amountMl))&&Number(row.amountMl)>=0).length);
    assert.equal(day.sleepHours,sleep.reduce((sum,row)=>sum+pos(row.hours),0)||null);
  }
  assert.equal(report.sleepLogs.length,400);
  assert.equal(report.sleepTotal,Math.round(sleepLogs.slice(0,400).reduce((sum,row)=>sum+pos(row.hours),0)*10)/10);
});

test('weekly ingredient aliases retain quantity, same-profile synonyms, and composite uncertainty',()=>{
  const one=(serving,name='Synthetic')=>buildWeeklyReport({logs:[{date:range.start,name,serving,macros:{calories:100}}]},range);
  assert.deepEqual(one('1 banana bananas').micros,one('1 banana').micros);
  assert.equal(one('1 banana').micros.fiber_g,2.6);
  assert.equal(one('1/2 banana').micros.fiber_g,1.3);
  assert.equal(one('1 bowl banana milk').microRows.find(x=>x.key==='fiber_g').known,false);
  assert.equal(one('1 bowl banana bread').microRows.find(x=>x.key==='fiber_g').known,false);
  assert.ok(Math.abs(one('2 bananas and 1 bowl oats').micros.fiber_g - 29.44) < 1e-9);
});

test('catalogue read failure is bounded to one read per report and retries on next report',async()=>{
  const orig=fs.readFileSync;let attempts=0;
  fs.readFileSync=function(file,...args){
    if(String(file).endsWith('/micro-catalogue.json')) {
      attempts++;
      if(attempts===1)throw Error('synthetic transient disk read');
    }
    return orig.call(this,file,...args);
  };
  try {
    const {buildWeeklyReport:build}=await import('./report.mjs?fresh-recovery');
    const diary={logs:Array.from({length:10},()=>({date:range.start,foodId:'indian-roti',name:'Roti',serving:'1 serving'}))};
    const first=build(diary,range);
    assert.equal(first.microRows.find(x=>x.key==='fiber_g').known,false);
    assert.equal(attempts,1);
    const second=build(diary,range);
    assert.equal(second.totals.fiber,27);
    assert.equal(attempts,2);
    const third=build(diary,range);
    assert.equal(third.totals.fiber,27);
    assert.equal(attempts,2);
  } finally {fs.readFileSync=orig;}
});

test('India day and weekly bounds retain midnight and year transitions without per-call formatter construction',async()=>{
  assert.equal(istChatDay(new Date('2026-12-31T18:29:59Z')),'2026-12-31');
  assert.equal(istChatDay(new Date('2026-12-31T18:30:00Z')),'2027-01-01');
  assert.deepEqual(weekRange(new Date('2026-12-27T18:29:59Z')),{start:'2026-12-14',end:'2026-12-20',key:'2026-12-14'});
  assert.deepEqual(weekRange(new Date('2026-12-27T18:30:00Z')),{start:'2026-12-21',end:'2026-12-27',key:'2026-12-21'});
  const old=Intl.DateTimeFormat;let constructions=0;
  Intl.DateTimeFormat=new Proxy(old,{construct(target,args){constructions++;return Reflect.construct(target,args)}});
  try {
    const f=await import('./server-round24.mjs?fresh-date');
    const r=await import('./report.mjs?fresh-date');
    const initial=constructions;
    for(let i=0;i<1000;i++){
      const date=new Date(Date.UTC(2026,0,1,18,29,50)+i*86400001);
      assert.equal(f.istChatDay(date),istChatDay(date));
      assert.deepEqual(r.weekRange(date),weekRange(date));
    }
    assert.equal(constructions,initial);
  }finally{Intl.DateTimeFormat=old;}
});

test('same length and mtime OTA replacements refresh the real manifest cache',()=>{
  const source=fs.readFileSync(new URL('./server.mjs',import.meta.url),'utf8');
  const start=source.indexOf('const updateManifestCache = new Map();');
  const end=source.indexOf('function serveUpdateManifest',start);
  assert.ok(start>=0&&end>start);
  let value='{"id":"old"}',st={mtimeMs:100,size:12,dev:1,ino:10,ctimeMs:101},reads=0;
  const fakeFs={statSync(){return {...st,isFile:()=>true}},readFileSync(){reads++;return value}};
  const read=vm.runInNewContext(source.slice(start,end)+'\nreadUpdateManifest',{fs:fakeFs});
  assert.equal(read('fixture').manifest.id,'old');
  for(let i=0;i<100;i++)assert.equal(read('fixture').manifest.id,'old');
  assert.equal(reads,1);
  value='{"id":"new"}';st={...st,ino:11};
  assert.equal(read('fixture').manifest.id,'new');
  value='{"id":"fix"}';st={...st,ctimeMs:102};
  assert.equal(read('fixture').manifest.id,'fix');
  assert.equal(reads,3);
});
