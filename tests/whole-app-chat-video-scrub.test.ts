import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';
import { expect, it, vi } from 'vitest';
import { roomVideoSeekTime } from '../shared/roomVideoPlayback';

const source = readFileSync('client/RoomVideoModal.tsx', 'utf8');
function fixture() {
  const env = {
    player:{duration:60, currentTime:28}, duration:60,
    roomVideoSeekTime, trackWidthRef:{current:200}, lastSeekAtRef:{current:0},
    scrubPositionRef:{current:28}, scrubbingRef:{current:false},
    setScrubTime:vi.fn(), setCurrentTime:vi.fn(), setScrubbing:vi.fn(),
    hapticStrongSelection:vi.fn(), useCallback:(fn:unknown) => fn,
  };
  const a=source.indexOf('  const updateScrub ='), b=source.indexOf('  const retryPlayback =',a);
  const js=transpileModule(source.slice(a,b),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
  // Before the fix touch cancellation was wired to the release handler.
  const actualCancel = source.includes('onTouchCancel={cancelScrub}') ? 'cancelScrub' : 'finishScrub';
  const handlers=new Function(...Object.keys(env), js+';return {beginScrub,finishScrub,updateScrub,cancel:'+actualCancel+'};')(...Object.values(env));
  return {env,...handlers};
}
const touch = (x: number) => ({nativeEvent:{locationX:x}});

it('native touch cancellation never seeks from an unrelated cancellation coordinate', () => {
  const f=fixture();
  f.beginScrub(touch(100));
  f.updateScrub(touch(150), false);
  f.cancel(touch(0));
  expect(f.env.player.currentTime).toBe(45);
  expect(f.env.scrubbingRef.current).toBe(false);
  // A later release event after cancellation must not seek again.
  f.finishScrub(touch(25));
  expect(f.env.player.currentTime).toBe(45);
});

it('ignores invalid touch coordinates without rewinding a video', () => {
  const f=fixture();
  f.beginScrub(touch(100));
  f.updateScrub(touch(Number.NaN), false);
  f.finishScrub(touch(Number.NaN));
  expect(f.env.player.currentTime).toBe(30);
  expect(f.env.scrubbingRef.current).toBe(false);
});
