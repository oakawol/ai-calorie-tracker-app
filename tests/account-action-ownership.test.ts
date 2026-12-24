import {readFileSync} from 'node:fs';
import {transpileModule,ScriptTarget} from 'typescript';
import {describe,expect,it,vi} from 'vitest';
const source=readFileSync('src/store.tsx','utf8');
function method(name:string,env:Record<string,unknown>){
  const start=source.indexOf(`    async ${name}() {`);
  const end=source.indexOf('\n    },',start)+6;
  const js=transpileModule('const actions={'+source.slice(start,end)+'};',{compilerOptions:{target:ScriptTarget.ES2022,module:1}}).outputText;
  return new Function(...Object.keys(env),`${js};return actions.${name};`)(...Object.values(env));
}
function fixture(){
  let unlock!:()=>void;
  const gate=new Promise<void>(resolve=>{unlock=resolve});
  const userRef={current:{id:'a'}}, revision={current:1};
  const token={current:'token-a'};
  const env={
    userRef,revision,authKind:{current:'oracle'},accountSessionRef:{current:{owner:'a',token:'token-a'}},
    currentMutation:({owner,turn}:{owner:string;turn:number})=>userRef.current.id===owner&&revision.current===turn,
    cancelOracleSync:vi.fn(),unregisterChatNotifications:vi.fn(()=>gate),
    oracleSessionToken:async()=>token.current,oracleDeleteAccount:vi.fn(),oracleLogout:vi.fn(),
    clearAvatarCache:vi.fn(),clearWidgetSnapshot:vi.fn(),loadGuestAccount:vi.fn(),
  };
  return{env,unlock,token,userRef,revision};
}
describe('account actions crossing account changes',()=>{
  it.each(['deleteAccount','signOut'])('%s cannot target a new session after delayed unregister',async name=>{
    const {env,unlock,token,userRef,revision}=fixture();
    const run=method(name,env);
    const action=run().catch((error:Error)=>error);
    await vi.waitFor(()=>expect(env.unregisterChatNotifications).toHaveBeenCalledExactlyOnceWith('token-a'));
    userRef.current={id:'b'};revision.current+=1;token.current='token-b';
    unlock();await action;
    expect(env.oracleDeleteAccount).not.toHaveBeenCalled();
    expect(env.oracleLogout).not.toHaveBeenCalled();
    expect(env.clearAvatarCache).not.toHaveBeenCalled();
    expect(env.clearWidgetSnapshot).not.toHaveBeenCalled();
    expect(env.loadGuestAccount).not.toHaveBeenCalled();
  });
  it('deletion also rejects newer tokens during native token write before owner state changes',async()=>{
    const {env,unlock,token}=fixture();
    const action=method('deleteAccount',env)().catch((error:Error)=>error);
    await vi.waitFor(()=>expect(env.unregisterChatNotifications).toHaveBeenCalledExactlyOnceWith('token-a'));
    token.current='token-b';unlock();
    expect(await action).toMatchObject({message:expect.stringContaining('account changed')});
    expect(env.oracleDeleteAccount).not.toHaveBeenCalled();
  });
});
