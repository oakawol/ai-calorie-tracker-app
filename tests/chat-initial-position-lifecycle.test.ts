import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { transpileModule, ScriptTarget } from 'typescript';
import { openingPositionAction, type OpeningPositionSnapshot } from '../shared/chatOpeningPosition';

const screen = readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const base: OpeningPositionSnapshot = { pending:true,listReady:true,loading:false,awaitingUnread:false,rows:30,anchorId:null,anchorIndex:-1,targetVisible:false,latestVisible:false,viewport:600,content:3200,offset:0,fallback:false };
describe('chat initial position lifecycle', () => {
  it('does not reveal at old cache start or an estimated bottom without newest row', () => {
    expect(openingPositionAction(base)).toBe('bottom');
    expect(openingPositionAction({...base,offset:2600})).toBe('bottom');
    expect(openingPositionAction({...base,offset:2500,latestVisible:true})).toBe('bottom');
    expect(openingPositionAction({...base,offset:2600,latestVisible:true})).toBe('reveal');
  });
  it('reveals short chats only after last row viewability and handles empty/offline completion', () => {
    expect(openingPositionAction({...base,content:200,latestVisible:false})).toBe('bottom');
    expect(openingPositionAction({...base,content:200,latestVisible:true})).toBe('reveal');
    expect(openingPositionAction({...base,loading:true,rows:0,content:0})).toBe('wait');
    expect(openingPositionAction({...base,rows:0,content:0})).toBe('reveal');
  });
  it('keeps unread chat hidden until the actual unread row is loaded and visible', () => {
    const unread={...base,anchorId:'first-unread'};
    expect(openingPositionAction(unread)).toBe('loadUnread');
    expect(openingPositionAction({...base,awaitingUnread:true})).toBe('wait');
    expect(openingPositionAction({...base,awaitingUnread:true,fallback:true})).toBe('bottom');
    expect(openingPositionAction({...unread,anchorIndex:4,latestVisible:true,offset:2600})).toBe('unread');
    expect(openingPositionAction({...unread,anchorIndex:4,targetVisible:true})).toBe('reveal');
    expect(openingPositionAction({...unread,fallback:true,latestVisible:true,offset:2600})).toBe('reveal');
  });
  it('data arrival cannot trigger a new opening position after reveal, and pending layout gates scroll', () => {
    expect(openingPositionAction({...base,pending:false,rows:31})).toBe('wait');
    expect(openingPositionAction({...base,listReady:false})).toBe('wait');
    expect(openingPositionAction({...base,viewport:0})).toBe('wait');
  });
  it('actual room list gates visibility, accessibility, read marking and stale callbacks on generation', () => {
    expect(screen).toContain("style={{ opacity: openingHidden ? 0 : 1 }}");
    expect(screen).toContain("pointerEvents={openingHidden ? 'none' : 'auto'}");
    expect(screen).toContain('accessibilityElementsHidden={openingHidden}');
    expect(screen).toContain('const chatCovered = openingHidden ||');
    expect(screen).toContain('if (revealedOpeningRef.current !== token) { requestOpeningPosition(token); return; }');
    expect(screen).toContain('if (token !== openRoomTokenRef.current || latest.token !== token || revealedOpeningRef.current === token');
    expect(screen).toContain('clearOpeningWork();\n    positionedKeyRef.current');
    expect(screen).toContain('if (opening) return true;');
    expect(screen).toContain('opening && revealedOpeningRef.current === jumpToken');
    expect(screen).toContain('elapsed >= 2400');
    expect(screen).not.toContain('[0, 90, 240, 480]');
    expect(screen).toContain('if (revealedOpeningRef.current !== token) {\n          atBottomRef.current = true;');
  });
});

// Execute the real scheduling callback from RoomChatScreen with a fake
// list and deterministic native geometry/viewability events.
const scheduleSource = screen.slice(screen.indexOf('  const requestOpeningPosition = useCallback'), screen.indexOf('  useEffect(() => {', screen.indexOf('  const requestOpeningPosition = useCallback')));
const schedulerJs = transpileModule(scheduleSource, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
function scheduledFixture(platform: 'android' | 'ios' = 'ios') {
  const ref = <T>(current: T) => ({ current });
  const rows = [{ id: 'old' }, { id: 'new' }];
  const revealedOpeningRef = ref<number|null>(null), openingFrameRef = ref<number|null>(null), openingRetryRef = ref<ReturnType<typeof setTimeout>|null>(null);
  const lastViewableRef = ref({roomId:'room', info:{viewableItems:[{item:rows[0]!}]}});
  const latest = ref({token:1,ready:true,warmCache:false,loading:false,awaitingUnread:false,anchorId:null as string|null});
  const openRoomTokenRef=ref(1), listOffsetYRef=ref(0), listContentHeightRef=ref(3200), listLayoutHeightRef=ref(600);
  const bottom=vi.fn(), offset=vi.fn(), jump=vi.fn(), index=vi.fn();
  const revealOpeningPosition=vi.fn((token:number)=>{
    revealedOpeningRef.current=token;
    if(openingFrameRef.current!==null) clearTimeout(openingFrameRef.current);
    if(openingRetryRef.current!==null) clearTimeout(openingRetryRef.current);
    openingFrameRef.current=null; openingRetryRef.current=null;
  });
  const env={ openRoomTokenRef, revealedOpeningRef, openingFrameRef, openingRetryRef,
    openingLatestRef:latest, openingWatchRef:ref(null), openingVisibleRef:ref(null), displayItemsRef:ref(rows), activeRoomRef:ref('room'),
    lastViewableRef, listOffsetYRef, listLayoutHeightRef, listContentHeightRef, positionedKeyRef:ref(''),
    heavyCappedRef:ref(false), atBottomRef:ref(false), trulyAtEndRef:ref(false), setChatAtBottom:vi.fn(),
    listRef:ref({scrollToEnd:bottom,scrollToOffset:offset,scrollToIndex:index}), jumpToMessageRef:ref(jump),
    Platform:{OS:platform},
    requestAnimationFrame:(work:()=>void)=>setTimeout(work,16), useCallback:(work:unknown)=>work,
    chatDisplayItemKey:(item:{id:string})=>item.id, displayItemMessageIds:(item:{id:string})=>[item.id],
    chatDistanceFromEnd:(c:number,l:number,o:number)=>Math.max(0,c-l-o), CHAT_TRULY_AT_END_DISTANCE_PX:3,
    openingPositionAction, revealOpeningPosition,
  };
  const request=new Function(...Object.keys(env),schedulerJs+';return requestOpeningPosition;')(...Object.values(env)) as (token:number)=>void;
  return {env,rows,request,bottom,offset,jump,index,reveal:revealOpeningPosition};
}
afterEach(()=>vi.useRealTimers());
describe('actual room opening scheduler',()=>{
  it('does not reveal cache old rows; reveals on native measured latest and never scrolls again',()=>{
    vi.useFakeTimers(); const f=scheduledFixture(); f.request(1); vi.advanceTimersByTime(16);
    expect(f.offset).toHaveBeenCalledTimes(1); expect(f.reveal).not.toHaveBeenCalled();
    f.env.listOffsetYRef.current=2600;
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1);vi.advanceTimersByTime(16);expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    f.request(1);vi.advanceTimersByTime(3000);expect(f.offset).toHaveBeenCalledTimes(1);
  });
  it('opening probe confirms a tall latest row without marking stale read rows',()=>{
    vi.useFakeTimers();const f=scheduledFixture();f.env.listOffsetYRef.current=2600;
    // Simulate a distinct native opening-only visibility threshold.
    Object.assign(f.env.openingVisibleRef,{current:{token:1,keys:new Set(['new'])}});
    f.request(1);vi.advanceTimersByTime(16);expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.env.lastViewableRef.current).toBeNull();
  });
  it('stale room generation drops all pending scrolls even if same room reopened',()=>{
    vi.useFakeTimers();const f=scheduledFixture();f.request(1);f.env.openRoomTokenRef.current=2;vi.advanceTimersByTime(3000);
    expect(f.offset).not.toHaveBeenCalled();expect(f.reveal).not.toHaveBeenCalled();
  });
  it('requests missing unread at most once and does not reveal a different row',()=>{
    vi.useFakeTimers();const f=scheduledFixture();f.env.openingLatestRef.current.anchorId='unloaded';f.request(1);vi.advanceTimersByTime(300);
    expect(f.jump).toHaveBeenCalledExactlyOnceWith('unloaded',true);expect(f.reveal).not.toHaveBeenCalled();
    f.rows.push({id:'unloaded'});f.request(1);vi.advanceTimersByTime(16);expect(f.index).toHaveBeenCalled();
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[2]!}];f.request(1);vi.advanceTimersByTime(16);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
  });
  it('warm cached open with an unavailable unread anchor falls back promptly but never shows unmeasured old rows',()=>{
    vi.useFakeTimers(); const f=scheduledFixture('android');
    f.env.openingLatestRef.current.warmCache=true;
    f.env.openingLatestRef.current.anchorId='unloaded';
    f.request(1); vi.advanceTimersByTime(340);
    expect(f.jump).toHaveBeenCalledExactlyOnceWith('unloaded',true);
    expect(f.offset).not.toHaveBeenCalled(); expect(f.reveal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(f.offset).toHaveBeenCalledWith({offset:2600,animated:false});
    expect(f.reveal).not.toHaveBeenCalled();
    f.env.listOffsetYRef.current=2600;
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1); vi.advanceTimersByTime(40);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    const before=f.offset.mock.calls.length; vi.advanceTimersByTime(3000);
    expect(f.offset).toHaveBeenCalledTimes(before);
  });
  it('warm cached open still protects a known unread target and cold missing anchor keeps its window',()=>{
    vi.useFakeTimers(); const f=scheduledFixture('android');
    f.env.openingLatestRef.current.warmCache=true;
    f.env.openingLatestRef.current.anchorId='new';
    f.request(1); vi.advanceTimersByTime(600);
    expect(f.index).toHaveBeenCalled(); expect(f.offset).not.toHaveBeenCalled(); expect(f.reveal).not.toHaveBeenCalled();
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1); vi.advanceTimersByTime(40); expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    const cold=scheduledFixture('android'); cold.env.openingLatestRef.current.anchorId='unloaded';
    cold.request(1); vi.advanceTimersByTime(1000);
    expect(cold.jump).toHaveBeenCalledExactlyOnceWith('unloaded',true); expect(cold.offset).not.toHaveBeenCalled();
  });
  it('delays the placeholder but never the actual room-position gate and keeps cache mounting token scoped',()=>{
    expect(screen).toContain('openingSkeletonToken === renderedOpeningToken && <SkeletonBubbles');
    expect(screen).toContain('if (openRoomTokenRef.current === token && revealedOpeningRef.current !== token) setOpeningSkeletonToken(token)');
    expect(screen).toContain('}, 120);');
    expect(screen).toContain('warmCacheOpeningRef.current = token;');
    expect(screen).toContain('maintainVisibleContentPosition={composerFollowRoom === activeRoomId || openingHidden');
    expect(screen).toContain('if (screenFocusedRef.current && isCapturedAccountCurrent(captured)) {\n      setChatImmersive(true);\n      setChatFullBleed(true);');
  });
  it('actual delayed skeleton callback drops a fast reveal and a manually reopened old token',()=>{
    vi.useFakeTimers();
    const start=screen.indexOf('  useEffect(() => {\n    if (!openingHidden) return undefined;');
    const end=screen.indexOf('  const chatCovered',start);
    const code=transpileModule(screen.slice(start,end),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
    const openRoomTokenRef={current:1},revealedOpeningRef={current:null as number|null},setOpeningSkeletonToken=vi.fn();
    const run=(token:number)=>{
      let cleanup:(()=>void)|undefined;
      const scope={useEffect:(fn:()=>undefined|(()=>void))=>{cleanup=fn()},openingHidden:true,renderedOpeningToken:token,openRoomTokenRef,revealedOpeningRef,setOpeningSkeletonToken};
      new Function(...Object.keys(scope),code)(...Object.values(scope)); return cleanup;
    };
    const clean=run(1); vi.advanceTimersByTime(80); revealedOpeningRef.current=1;
    vi.advanceTimersByTime(100); expect(setOpeningSkeletonToken).not.toHaveBeenCalled(); clean?.();
    openRoomTokenRef.current=2; revealedOpeningRef.current=null; run(2);
    vi.advanceTimersByTime(60); openRoomTokenRef.current=3; run(3);
    vi.advanceTimersByTime(70); expect(setOpeningSkeletonToken).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50); expect(setOpeningSkeletonToken).toHaveBeenCalledExactlyOnceWith(3);
  });
  it('native callback starvation has bounded fail-open and no post-reveal scrolls',()=>{
    vi.useFakeTimers(); const f=scheduledFixture();f.request(1);vi.advanceTimersByTime(2600);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.env.lastViewableRef.current).toBeNull();
    const count=f.offset.mock.calls.length;vi.advanceTimersByTime(5000);expect(f.offset).toHaveBeenCalledTimes(count);
  });
});

describe('Android native measured opening', () => {
  it('uses native measured end including padding, never an estimated cell end', () => {
    vi.useFakeTimers();
    const f=scheduledFixture('android');
    // Native content includes 8px bottom padding that RN scrollToEnd's
    // last-item metrics omit. The target remains 2608, not 2600.
    f.env.listContentHeightRef.current=3208;
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.offset).toHaveBeenCalledExactlyOnceWith({offset:2608,animated:false});
    expect(f.bottom).not.toHaveBeenCalled();
    f.env.listOffsetYRef.current=2608;
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    vi.advanceTimersByTime(3000);
    expect(f.offset).toHaveBeenCalledTimes(1);
  });
  it('native end alone does not expose an unmounted estimated latest row or repeatedly issue the same command', () => {
    vi.useFakeTimers();
    const f=scheduledFixture('android');
    f.env.listOffsetYRef.current=2600;
    f.request(1);vi.advanceTimersByTime(500);
    expect(f.offset).not.toHaveBeenCalled();
    expect(f.reveal).not.toHaveBeenCalled();
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
  });
  it('short chats need no scroll command; opening still waits for actual last-row viewability', () => {
    vi.useFakeTimers();
    const f=scheduledFixture('android');
    f.env.listContentHeightRef.current=200;
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.offset).not.toHaveBeenCalled();
    expect(f.reveal).not.toHaveBeenCalled();
    f.env.lastViewableRef.current.info.viewableItems=[{item:f.rows[1]!}];
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
  });
  it('keeps Android unread positioning separate from end measurement', () => {
    vi.useFakeTimers();
    const f=scheduledFixture('android');
    f.env.openingLatestRef.current.anchorId='old';
    f.request(1);vi.advanceTimersByTime(16);
    expect(f.reveal).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.offset).not.toHaveBeenCalled();
  });
  it('mounts Android list on the next frame and samples native opening scroll sooner without changing steady-state throttle', () => {
    expect(screen).toContain("if (Platform.OS === 'android') {\n      const frame = requestAnimationFrame(() => setChatListReadyRoomId(activeRoomId));");
    expect(screen).toContain("scrollEventThrottle={keyboardOpen || (openingHidden && Platform.OS === 'android') ? 16 : 64}");
  });
});
