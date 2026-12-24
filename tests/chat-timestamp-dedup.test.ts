import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatClockLabel, sameChatTimestampMinute } from '../shared/dates';
import { sameMinuteChatRun } from '../shared/mediaBatch';

const at = new Date(2026,11,25,0,25).getTime();
const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('chronological timestamp separators', () => {
  it('keeps 12:25 am singular through alternating sender text, replies, albums and deleted rows', () => {
    const rows = [
      { id:'a', userId:'me', kind:'text', createdAt:at },
      { id:'b', userId:'me', kind:'text', createdAt:at+1000 },
      { id:'c', userId:'other', kind:'text', createdAt:at+18000 },
      { id:'d', userId:'me', kind:'text', createdAt:at+24000 },
      { id:'e', userId:'other', kind:'image', createdAt:at+35000 },
      { id:'f', userId:'me', kind:'text', deleted:true, createdAt:at+59000 },
      { id:'g', userId:'other', kind:'text', createdAt:at+60000 },
    ];
    let previous: number | null = null;
    const stamps = rows.flatMap(row => {
      const show = !sameChatTimestampMinute(previous, row.createdAt);
      previous = row.createdAt;
      return show ? [chatClockLabel(row.createdAt)] : [];
    });
    expect(stamps).toEqual(['12:25 am', '12:26 am']);
    expect(sameMinuteChatRun(rows[1]!, rows[2]!)).toBe(false);
  });
  it('keeps distinct chronological minute boundaries, dates and midnight', () => {
    expect(sameChatTimestampMinute(at+59999, at+60000)).toBe(false);
    expect(sameChatTimestampMinute(at-26*60000, at-25*60000)).toBe(false);
    expect(sameChatTimestampMinute(at, at+86400000)).toBe(false);
    expect(sameChatTimestampMinute(null,at)).toBe(false);
    expect(sameChatTimestampMinute(NaN,at)).toBe(false);
    expect(sameChatTimestampMinute(at,at+59999)).toBe(true);
  });
  it('does not reset clocks around unread dividers or system stacks and memoizes flag independently', () => {
    const rows = screen.slice(screen.indexOf("let lastTimestampAt"),screen.indexOf("const roomLargeAlbum"));
    expect(rows).toContain("if (item.kind === 'unread') return item;");
    expect(rows).toContain("const showTime = item.kind !== 'stack' && !sameChatTimestampMinute(lastTimestampAt, message.createdAt);");
    expect(rows).toContain("if (item.kind !== 'stack') lastTimestampAt = message.createdAt;");
    expect(rows).toContain("firstOfRun: !prevMessage || !sameMinuteChatRun(prevMessage, message)");
    expect(screen.match(/a.showTime === b.showTime/g)).toHaveLength(2);
    expect(screen).toContain("(showDay || item.showTime)");
    expect(screen).not.toContain("message.kind !== 'system' && firstOfRun");
  });
});
