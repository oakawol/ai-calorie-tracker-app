import { readFileSync } from 'node:fs';
import { it,expect,vi } from 'vitest';
import ts from 'typescript';
const s=readFileSync('src/lib/roomChat.ts','utf8');
const code=s.slice(s.indexOf('async function fetchRoomVideoSource('),s.indexOf('export async function roomVideoBytes('));
const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
it('account switch during token lookup does not start video URL lookup or return new token to old viewer',async()=>{
 let resolveToken!:(v:string)=>void;let account='a';
 const token=new Promise<string>(r=>resolveToken=r),fetch=vi.fn();
 const run=new Function('oracleSessionToken','activeChatMediaCacheAccount','fetch','CALORIE_API_URL',js+';return fetchRoomVideoSource')(()=>token,()=>account,fetch,'https://test.invalid');
 const job=run('r','m');account='b';resolveToken('b-token');
 await expect(job).rejects.toThrow('Chat account changed.');expect(fetch).not.toHaveBeenCalled();
});
it('cancellation while URL response body pending does not return authenticated or signed fallback',async()=>{
 let resolveBody!:(v:unknown)=>void;let current=true;
 const body=new Promise<unknown>(r=>resolveBody=r);
 const fetch=vi.fn(async()=>({ok:true,json:()=>body}));
 const run=new Function('oracleSessionToken','activeChatMediaCacheAccount','fetch','CALORIE_API_URL',js+';return fetchRoomVideoSource')(()=>Promise.resolve('token'),()=> 'a',fetch,'https://test.invalid');
 const job=run('r','m',()=>current);await vi.waitFor(()=>expect(fetch).toHaveBeenCalledOnce());
 current=false;resolveBody({url:'/rooms/r/messages/m/media'});await expect(job).rejects.toThrow('Chat account changed.');
});
