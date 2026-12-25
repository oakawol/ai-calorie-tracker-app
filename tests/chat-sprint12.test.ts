import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { resolveAlbumReaction, sameAlbum } from '../shared/chatReactions';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
type Reaction={userId:string;emoji:string};
type Row={id:string;roomId:string;userId:string;createdAt:number;text:string;editedAt:number;read:boolean;deleted:boolean;reactions:Reaction[];albumId?:string;albumIndex?:number;albumCount?:number;albumCanonicalId?:string;albumCaption?:string;albumMyReaction?:{userId:string;emoji:string;messageId:string}|null};
function row(id:string,extra:Partial<Row>={}):Row {
  return {id,roomId:'r',userId:'sender',createdAt:1,text:'old',editedAt:0,read:false,deleted:false,reactions:[],...extra};
}
function fixture(initial:Row[]) {
  const start=screen.indexOf('const handleReaction ='),end=screen.indexOf('// Delete, undo and unsend',start);
  const messagesRef={current:initial},reactionChainRef={current:new Map<string,Promise<unknown>>()};
  let finish!:(r:Row)=>void;
  const gone=new Set<string>();
  const reactToMessage=vi.fn(()=>new Promise<Row>(resolve=>{finish=resolve}));
  const scope={messagesRef,reactionChainRef,reactionSeqRef:{current:new Map()},activeRoomRef:{current:'r'},captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,
    me:'me',latestLiveMessage:(id:string)=>messagesRef.current.find(r=>r.id===id&&!r.deleted),
    triggerReactionBurst:vi.fn(),resolveReactionAction:(target:Row,emoji:string,burst:boolean)=>resolveAlbumReaction(messagesRef.current,target,'me',emoji,burst),
    sameAlbum,setMessages:(f:(rows:Row[])=>Row[])=>{messagesRef.current=f(messagesRef.current)},reactToMessage,setError:vi.fn(),searchDeletedIds:()=>gone};
  const callback=new Function(...Object.keys(scope),ts.transpileModule(screen.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return handleReaction')(...Object.values(scope));
  return {callback,messagesRef,gone,reactToMessage,settle:async(result:Row)=>{await vi.waitFor(()=>expect(reactToMessage).toHaveBeenCalled());finish(result);await vi.waitFor(()=>expect(reactionChainRef.current.size).toBe(0));}};
}
describe('reaction acknowledgement preserves newer message state',()=>{
  it('interleaved edit + peer reaction + receipt survive a delayed own acknowledgement',async()=>{
    const first=row('a'),f=fixture([first]);
    f.callback(first,'x',false,()=>{});
    f.messagesRef.current=[row('a',{text:'new',editedAt:50,read:true,reactions:[{userId:'me',emoji:'x'},{userId:'peer',emoji:'y'}]})];
    await f.settle(row('a',{reactions:[{userId:'me',emoji:'x'}]}));
    expect(f.messagesRef.current[0]).toMatchObject({text:'new',editedAt:50,read:true,reactions:[{userId:'peer',emoji:'y'},{userId:'me',emoji:'x'}]});
  });
  it('partial album response keeps latest metadata and peer reactions and updates only mine',async()=>{
    const partial=row('tile',{albumId:'album',albumIndex:1,albumCount:3,albumCanonicalId:'head',albumCaption:'new caption',reactions:[{userId:'peer',emoji:'y'}]});
    const differentSender=row('other',{userId:'other',albumId:'album',albumIndex:0,albumCount:2});
    const f=fixture([partial,differentSender]);
    f.callback(partial,'x',false,()=>{});
    f.messagesRef.current[0]={...f.messagesRef.current[0]!,albumCount:2,albumCaption:'latest caption'};
    await f.settle(row('head',{albumId:'album',albumIndex:0,albumCount:3,albumCaption:'old caption',reactions:[{userId:'me',emoji:'x'},{userId:'stale-peer',emoji:'z'}],albumMyReaction:{userId:'me',emoji:'x',messageId:'head'}}));
    expect(f.messagesRef.current[0]).toMatchObject({albumCount:2,albumCaption:'latest caption',reactions:[{userId:'peer',emoji:'y'},{userId:'me',emoji:'x'}],albumMyReaction:{userId:'me',emoji:'x',messageId:'head'}});
    expect(f.messagesRef.current[1]).toBe(differentSender);
  });
  it('a deleted canonical must not reintroduce an album reaction on siblings',async()=>{
    const canonical=row('head',{albumId:'album',albumIndex:0,albumCount:2}),tile=row('tile',{albumId:'album',albumIndex:1,albumCount:2});
    const f=fixture([canonical,tile]);f.callback(canonical,'x',false,()=>{});
    const surviving={...tile,albumCount:1,albumMyReaction:null};
    f.messagesRef.current=[{...canonical,deleted:true},surviving];f.gone.add('head');
    await f.settle({...canonical,reactions:[{userId:'me',emoji:'x'}],albumMyReaction:{userId:'me',emoji:'x',messageId:'head'}});
    expect(f.messagesRef.current[1]).toBe(surviving);
    expect(f.messagesRef.current[0]?.deleted).toBe(true);
  });
});
