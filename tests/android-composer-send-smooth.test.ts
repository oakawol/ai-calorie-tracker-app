import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBoundedComposerFollower } from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('Android composer safe keyboard padding and short text glide', () => {
  it('uses exactly one native animated correction for a stable small text append', () => {
    const f = createBoundedComposerFollower(); f.arm(true);
    expect(f.wantsTextAnimation()).toBe(true);
    expect(f.takeScroll(1048,450,550,true,false)).toEqual({offset:598,animated:true});
    for(let i=0;i<300;i++) expect(f.takeScroll(1200+i%2,450,550,true,false)).toBeNull();
    expect(f.hasBudget()).toBe(false);
    f.arm(true);
    expect(f.takeScroll(1100,450,598,true,false)).toEqual({offset:650,animated:true});
  });
  it('does not animate large media/history jumps, reduced motion or changing keyboard geometry', () => {
    for(const [content,layout,offset,stable,reduced] of [
      [1600,450,550,true,false], [1048,450,550,false,false], [1048,450,550,true,true],
    ] as const) {
      const f=createBoundedComposerFollower(); f.arm(true);
      expect(f.takeScroll(content,layout,offset,stable,reduced)?.animated).toBe(false);
      expect(f.wantsTextAnimation()).toBe(false);
    }
    const media=createBoundedComposerFollower(); media.arm();
    expect(media.takeScroll(1048,450,550,true,false)?.animated).toBe(false);
  });
  it('keeps real finger drag cancellation, same-frame optimistic send and no self-rearming scroll echo', () => {
    expect(screen).toContain("androidComposerFollower.arm(ownLast && last?.kind === 'text')");
    expect(screen).toContain('if (Platform.OS === \'android\' && androidProgrammaticFollowRef.current) return;');
    expect(screen).toContain('androidProgrammaticFollowRef.current = false;');
    expect(screen).toContain('cancelComposerFollow();\n          chatDraggingRef.current = true;');
    expect(screen).toContain('onQueued?.();');
    expect(screen).toContain("behavior={Platform.OS === 'android' ? 'padding' : undefined}");
  });
});
