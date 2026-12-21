import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compareMediaBatchOrder, createMediaBatchClientId, mediaBatchIdentity, mediaBatchInfo, sameMinuteChatRun } from '../shared/mediaBatch';
import { chatDisplayKeyForMessage } from '../shared/roomChatLogic';
import { messageStartsUnreadDividerGroup, unreadDividerGroup } from '../shared/unreadChat';

const batch='local-abc123-1-abcdef';
const item=(index:number,kind='image',userId='alice')=>({id:'message-'+index,userId,kind,createdAt:60000+index,clientMessageId:createMediaBatchClientId(batch,index,6)});
describe('explicit mixed media batch identity',()=>{
  it('uses valid distinct opaque ids under existing API bounds and preserves selection order',()=>{
    const inputs=[item(4,'video'),item(0),item(2,'video'),item(1),item(5,'video'),item(3)];
    expect(new Set(inputs.map(x=>x.clientMessageId)).size).toBe(6);
    expect(inputs.every(x=>/^[A-Za-z0-9_-]{8,80}$/.test(x.clientMessageId))).toBe(true);
    expect(inputs.sort(compareMediaBatchOrder).map(x=>mediaBatchInfo(x)?.index)).toEqual([0,1,2,3,4,5]);
    expect(new Set(inputs.map(chatDisplayKeyForMessage)).size).toBe(1);
    expect(chatDisplayKeyForMessage({...inputs[0]!,id:'local-queued'})).toBe(chatDisplayKeyForMessage(inputs[0]!));
  });
  it('does not merge different senders, untagged, nonmedia, malformed, deleted or separate picks',()=>{
    expect(mediaBatchIdentity(item(0))).not.toBe(mediaBatchIdentity(item(0,'image','bob')));
    expect(mediaBatchIdentity({...item(0),clientMessageId:createMediaBatchClientId('local-other-batch',0,6)})).not.toBe(mediaBatchIdentity(item(0)));
    for(const x of [{...item(0),kind:'text'},{...item(0),deleted:true},{...item(0),clientMessageId:'local-normal-id'},{...item(0),clientMessageId:`mb1_${batch}_01_6`},{...item(0),clientMessageId:`mb1_${batch}_6_6`}]) expect(mediaBatchIdentity(x)).toBeNull();
    expect(()=>createMediaBatchClientId(batch,30,30)).toThrow();
    expect(()=>createMediaBatchClientId(batch,0,31)).toThrow();
  });
  it('places unread divider before a group with an older first tile',()=>{
    const first=item(0),later=item(1,'video');
    const anchor={firstUnreadId:later.id,firstUnreadAt:later.createdAt,count:1};
    const group=unreadDividerGroup([first,later],'me',anchor);
    expect(group?.kind).toBe('media-batch');
    expect(messageStartsUnreadDividerGroup(first,group)).toBe(true);
    expect(messageStartsUnreadDividerGroup(item(0,'image','bob'),group)).toBe(false);
  });
  it('groups text only visually per same sender and minute without changing identities',()=>{
    const a={id:'a',kind:'text',userId:'alice',createdAt:119999},b={...a,id:'b',createdAt:60000};
    expect(sameMinuteChatRun(a,b)).toBe(true);
    expect(sameMinuteChatRun(a,{...b,createdAt:120000})).toBe(false);
    expect(sameMinuteChatRun(a,{...b,userId:'bob'})).toBe(false);
    expect(sameMinuteChatRun(a,{...b,deleted:true})).toBe(false);
    expect(sameMinuteChatRun(a,{...b,kind:'system'})).toBe(false);
    expect(chatDisplayKeyForMessage(a)).not.toBe(chatDisplayKeyForMessage(b));
  });
  it('keeps existing upload transport and limits; shows only four mixed thumbnails at a time',()=>{
    const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
    const server=readFileSync('server/calorie-api/server.mjs','utf8');
    expect(screen).toContain('createMediaBatchClientId(mixedBatch, position, assets.length)');
    expect(screen).toContain('sorted.slice(currentPage * 4, currentPage * 4 + 4)');
    expect(screen).toContain('onOpenVideo(message)');
    expect(screen).toContain('mixed ? photos : sorted');
    expect(screen).toContain('sameMinuteChatRun(prevMessage, message)');
    expect(server).toContain('clientMessageId: row.client_message_id || undefined');
    expect(server).toContain('/^[A-Za-z0-9_-]{8,80}$/');
  });
});
