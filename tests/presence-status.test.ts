import { describe, expect, it } from 'vitest';
import { headerPresenceStatus, lastSeenLabel, memberPresenceLabel } from '../shared/presenceStatus';

const now = new Date(2026, 11, 16, 0, 51).getTime();
const at = (year: number, month: number, day: number, hour: number, minute: number) =>
  new Date(year, month, day, hour, minute).getTime();

describe('last seen label', () => {
  it('uses proper English capitalization with at', () => {
    expect(lastSeenLabel(at(2026, 11, 16, 0, 5), now)).toMatch(/^Last seen today /);
    expect(lastSeenLabel(at(2026, 11, 15, 22, 22), now)).toMatch(/^Last seen yesterday /);
  });

  it('shows a short date inside the past week so the full time fits', () => {
    expect(lastSeenLabel(at(2026, 11, 13, 21, 30), now)).toMatch(/^Last seen 13 Dec /);
  });

  it('shows the date for older and the year for another year', () => {
    expect(lastSeenLabel(at(2026, 10, 20, 9, 15), now)).toMatch(/^Last seen 20 Nov /);
    expect(lastSeenLabel(at(2025, 10, 20, 9, 15), now)).toMatch(/^Last seen 20 Nov 2025 /);
  });

  it('never shows a future time from a fast server clock', () => {
    expect(lastSeenLabel(now + 3600000, now)).toMatch(/^Last seen today /);
    expect(lastSeenLabel(now + 3600000, now)).not.toContain('1:51');
  });

  it('never invents a time when nothing is stored', () => {
    expect(lastSeenLabel(undefined, now)).toBe('Last seen a while ago');
    expect(memberPresenceLabel({ userId: 'a', online: true }, now)).toBe('Active now');
  });
});

describe('header presence status', () => {
  const me = { userId: 'me', online: true };
  const other = { userId: 'other', online: true, lastSeenAt: at(2026, 11, 15, 22, 22) };

  it('direct chat shows Active now text and green dot inside chat', () => {
    const status = headerPresenceStatus({ members: [me, other], memberCount: 2, me: 'me', now });
    expect(status).toEqual({ kind: 'active', label: 'Active now', showOnlineDot: true });
  });

  it('direct chat shows last seen when the other person is offline', () => {
    const status = headerPresenceStatus({
      members: [me, { ...other, online: false }],
      memberCount: 2,
      me: 'me',
      now,
    });
    expect(status.kind).toBe('lastSeen');
    expect(status.label).toMatch(/^Last seen yesterday /);
    expect(status.showOnlineDot).toBe(false);
  });

  it('group shows member and online counts', () => {
    const status = headerPresenceStatus({
      members: [me, other, { userId: 'third', online: false }],
      memberCount: 3,
      me: 'me',
      now,
    });
    expect(status.label).toBe('3 members · 1 other online');
  });

  it('recording beats typing and typing beats presence', () => {
    const base = { members: [me, other], memberCount: 2, me: 'me', now };
    expect(headerPresenceStatus({ ...base, typingLabel: 'Cutie typing…' }).kind).toBe('typing');
    expect(headerPresenceStatus({
      ...base,
      typingLabel: 'Cutie typing…',
      recordingLabel: 'Cutie recording audio…',
    }).kind).toBe('recording');
  });
});
