import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseLocalPersonalInfo, mergeLateLoadedField } from '../shared/profileDrafts';

describe('local personal info read boundary', () => {
  it('only missing or validated records can be loaded for editing', () => {
    expect(parseLocalPersonalInfo(null)).toEqual({ phone: '', dob: '' });
    expect(parseLocalPersonalInfo('{"phone":"+91 1234567890","dob":"2000-01-02"}')).toEqual({phone:'+91 1234567890',dob:'2000-01-02'});
    for (const invalid of ['', 'not-json', 'null', '[]', '3', '{"phone":123}', '{"dob":[] }']) {
      expect(() => parseLocalPersonalInfo(invalid)).toThrow();
    }
  });
  it('valid retry preserves typed fields while restoring untouched fields', () => {
    const restored = parseLocalPersonalInfo('{"phone":"+91 11111","dob":"2000-01-02"}');
    expect(mergeLateLoadedField('+91 22222', restored.phone, true)).toBe('+91 22222');
    expect(mergeLateLoadedField('', restored.dob, false)).toBe('2000-01-02');
  });
  it('does not authorize save on a failed read and gates local write after account switch', () => {
    const source = readFileSync('client/screens/SettingsScreen.tsx', 'utf8');
    const read = source.slice(source.indexOf('void AsyncStorage.getItem(localKey'), source.indexOf('// Age from date of birth'));
    expect(read.indexOf('parseLocalPersonalInfo(raw)')).toBeLessThan(read.indexOf('localLoadedOwnerRef.current = ownerKey'));
    expect(read.slice(read.indexOf('.catch(() =>'))).not.toContain('localLoadedOwnerRef.current = ownerKey');
    expect(source).toContain('setLocalReadAttempt(attempt => attempt + 1)');
    expect(source).toContain("localLoadedOwner !== (n.user?.id ?? 'guest')");
    expect(source).toContain('if (latestAccountRef.current !== ownerAtTap) return;\n                    await saveLocal');
    expect(source).toContain('phoneEditVersion.current === phoneVersionAtTap');
    expect(source).toContain('dobEditVersion.current === dobVersionAtTap');
  });
});
