import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  diaryDayWindow,
  mergeClaimedGuestPersonalInfo,
  parsePersonalInfo,
} from '../shared/appSettingsLogic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round42 main', () => {
  it('reset demo asks before replacing a real guest diary', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('const [confirmResetDemo, setConfirmResetDemo] = useState(false);');
    expect(profile).toContain('onPress={() => setConfirmResetDemo(true)}');
    expect(profile).toContain('This replaces your guest diary on this device with sample data.');
    expect(profile).toContain('<Button title="Keep my diary" secondary');
    expect(profile).toContain('<Button title="Confirm reset demo data"');
    expect(profile).not.toContain("onPress={() => void act(n.resetDemo, 'Demo restored.')} />");
  });

  it('delete account preserves an unclaimed guest diary', () => {
    const store = read('src/store.tsx');
    const start = store.indexOf('async deleteAccount()');
    const deleteAccount = store.slice(start, store.indexOf('healthSyncMessage, runWeeklyCoach,', start));
    expect(deleteAccount).toContain('const guestBelongsToOwner = claimedBy === owner;');
    expect(deleteAccount).toContain(
      '...(stillCurrent && guestBelongsToOwner ? [corruptBackupKey(GUEST_KEY), GUEST_KEY, GUEST_DRAFT_KEY, personalInfoKey()] : []),',
    );
    expect(deleteAccount).not.toContain('LAST_ORACLE_USER_KEY, GUEST_KEY,');
    expect(deleteAccount).toContain('if (guestBelongsToOwner && await stillSignedOutAccount()) await AsyncStorage.removeItem(GUEST_CLAIMED_KEY)');
  });

  it('guest phone and date of birth migrate only to the claiming account', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('if (claimedBy !== owner) return;');
    expect(store).toContain('if (!preserveLocal) await migrateClaimedGuestPersonalInfo(oracleUser.id);');
    expect(store).toContain('await migrateClaimedGuestPersonalInfo(oracleUser.id);');
    expect(parsePersonalInfo('{"phone":"+91 99999 99999","dob":"1990-01-02"}'))
      .toEqual({ phone: '+91 99999 99999', dob: '1990-01-02' });
    expect(parsePersonalInfo('broken')).toBeNull();
    expect(mergeClaimedGuestPersonalInfo(
      { phone: '', dob: '1991-03-04' },
      { phone: '+91 99999 99999', dob: '1990-01-02' },
    )).toEqual({ phone: '+91 99999 99999', dob: '1991-03-04' });
  });

  it('dynamic calories reads steps for the cutoff diary day window', () => {
    const window = diaryDayWindow('2026-12-20', 4);
    expect(window.start.getFullYear()).toBe(2026);
    expect(window.start.getMonth()).toBe(11);
    expect(window.start.getDate()).toBe(20);
    expect(window.start.getHours()).toBe(4);
    expect(window.end.getDate()).toBe(21);
    expect(window.end.getHours()).toBe(4);
    expect(diaryDayWindow('2026-12-20', 99).start.getHours()).toBe(6);

    const store = read('src/store.tsx');
    expect(store).toContain('const stepsDate = diaryDateFor(new Date(), cutoffHour);');
    expect(store).toContain('const stepsWindow = diaryDayWindow(stepsDate, cutoffHour);');
    expect(store).toContain('readHealthStepsWindow(stepsWindow.start, stepsWindow.end, owner, { fresh: manual })');
    expect(store).toContain('healthStepsState.date === today');
    expect(store).not.toContain('const stepsDate = localDate();');

    const healthKit = read('src/services/healthKit.ts');
    expect(healthKit).toContain('export function readHealthStepsWindow(');
    expect(healthKit).toContain('return readHealthConnectStepsWindow(start, end, accountId, options);');
    const healthConnect = read('src/services/healthConnect.ts');
    expect(healthConnect).toContain('export function readHealthConnectStepsWindow(');
    expect(healthConnect).toContain("timeRangeFilter: between(start, end)");
  });

  it('web sounds reuse one audio context and close it on page hide', () => {
    const sounds = read('src/utils/sounds.ts');
    expect(sounds).toContain('let webAudioContext: AudioContext | null = null;');
    expect(sounds).toContain("if (!webAudioContext || webAudioContext.state === 'closed')");
    expect(sounds).toContain("if (ctx.state === 'suspended') void ctx.resume()");
    expect(sounds).toContain("window.addEventListener('pagehide'");
    expect(sounds).toContain('void closing.close()');
    expect(sounds).toContain('osc.onended = () => { osc.disconnect(); node.disconnect(); };');
    expect(sounds).not.toContain('const ctx = new AudioCtx();');
  });
});
