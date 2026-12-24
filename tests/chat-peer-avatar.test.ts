import { readFileSync } from 'node:fs';
import { JsxEmit, ScriptTarget, transpileModule } from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { chatRoomPeer, memberDisplayName } from '../shared/chatProfile';
import { profileInitials, profilePhotoUpdatedAtFromAvatarRef } from '../shared/profilePhoto';

const screen = readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const profile = readFileSync('client/RoomProfile.tsx','utf8');
const component = readFileSync('client/ProfileAvatar.tsx','utf8');
type Element = { type: string; props: Record<string,unknown> | null; children: Element[] };
const React = { createElement: (type: string, props: Record<string,unknown> | null, ...children: Element[]): Element => ({ type, props, children }) };
function compile(source: string, name: string, bindings: Record<string,unknown>) {
  const js = transpileModule(source, { compilerOptions: { jsx: JsxEmit.React, target: ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(bindings), js + ';return ' + name)(...Object.values(bindings));
}
describe('actual shared chat avatar renderer', () => {
  const me = { userId:'me', displayName:'Me', avatarId:'photo:1797350000000' };
  const peer = { userId:'peer', displayName:'Peer', nickname:'Bestie', avatarId:'photo:1797350000001' };
  const other = { userId:'second', displayName:'Second', avatarId:'photo:1797350000002' };
  const room = { name:'Shared title', members:[me,peer,other], memberCount:3, icon:{kind:'photo',updatedAt:12} };
  const renderer = compile(screen.slice(screen.indexOf('function RoomPeerAvatar('), screen.indexOf('type VoicePlayerHandle')), 'RoomPeerAvatar', { React, ProfileAvatar:'ProfileAvatar', chatRoomPeer, memberDisplayName });
  it('renders the same real other profile regardless of legacy icon; no peer uses initials, never own', () => {
    for (const icon of [room.icon,{kind:'emoji',value:'🍎'},{kind:'preset',value:'legacy'},null]) {
      const node = renderer({room:{...room,icon},me:'me',size:44}) as Element;
      expect(node.type).toBe('ProfileAvatar');
      expect(node.props).toEqual({name:'Bestie',userId:'peer',avatarRef:'photo:1797350000001',size:44});
    }
    const missing = renderer({room:{...room,members:[me]},me:'me',size:60}) as Element;
    expect(missing.props).toEqual({name:'Shared title',userId:undefined,avatarRef:undefined,size:60});
  });
  it('list, quick settings, header and profile use one peer renderer without custom icon mutation paths',()=>{
    expect(screen.match(/<RoomPeerAvatar room=\{room\} me=\{me\} size=\{44\}/g)).toHaveLength(2);
    expect(screen).toContain('<RoomPeerAvatar room={activeRoom} me={me} size={floatingHeader.avatarSize}');
    expect(screen).toContain('avatar={<RoomPeerAvatar room={activeRoom} me={me} size={104} />}');
    expect(screen).toContain('onViewAvatar={headerPeer ? () => handoffRoomProfile(viewHeaderPeer) : undefined}');
    expect(screen).toContain('disabled={!headerPeer} onPress={viewHeaderPeer}');
    expect(profile).toContain('accessibilityLabel="View profile photo"');
    for(const removed of ['RoomIconView','roomIconBytes','setRoomIconEmoji','setRoomIconPhoto','removeRoomIcon','showIcon','Change group icon','onChangeIcon']) {
      expect(screen).not.toContain(removed); expect(profile).not.toContain(removed);
    }
  });
});
describe('real ProfileAvatar first-frame fallback',()=>{
  function fixture() {
    const state: unknown[] = [{ identity: 'peer', uri: 'file://stale.jpg' },null];
    let cursor=0; const refs: {current?:unknown}[]=[];
    let refCursor=0;
    const useState=(initial:unknown)=>{const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return [state[i],(next:unknown)=>{state[i]=typeof next==='function'?next(state[i]):next;}];};
    const useRef=(initial:unknown)=>{const i=refCursor++;refs[i]??={current:initial};return refs[i];};
    const cache=vi.fn(()=>null);
    const renderComponent=compile(component.slice(component.indexOf('function ProfileAvatar('),component.indexOf('export default React.memo')),'ProfileAvatar',{
      React,useEffect:vi.fn(),useState,useRef,FastImage:'FastImage',View:'View',Text:'Text',C:{cardInner:'#111111',coral:'#FFFFFF'},
      profilePhotoUpdatedAtFromAvatarRef,profileInitials,cachedAvatarUriSync:cache,hasExactCachedAvatar:vi.fn(),loadCachedAvatarUri:vi.fn(),oracleDownloadProfilePhotoBytes:vi.fn(),
    });
    return {render:(props:Record<string,unknown>)=>{cursor=0;refCursor=0;return renderComponent(props) as Element;},cache};
  }
  it('removed avatar version never flashes the earlier photo, even before effects run',()=>{
    const f=fixture();
    expect(f.render({name:'Peer',userId:'peer'}).children[0]?.type).toBe('Text');
    expect(f.cache).not.toHaveBeenCalled();
  });
  it('failed photo displays initials without changing a different peer version',()=>{
    const f=fixture();
    const props={name:'Peer',userId:'peer',avatarRef:'photo:1797350000001'};
    const image=f.render(props).children[0]!;
    expect(image.type).toBe('FastImage');
    (image.props?.onError as ()=>void)();
    expect(f.render(props).children[0]?.type).toBe('Text');
    expect(f.render({...props,avatarRef:'photo:1797350000002'}).children[0]?.type).toBe('FastImage');
  });
});
