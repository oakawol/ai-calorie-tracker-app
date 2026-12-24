import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { readGuestStartup, resolveStartupIdentity, verifiedStartupUser } from '../src/lib/diaryStartup';
import { buildFoodHistory, foodHistoryKey } from '../shared/foodHistory';
import type { FoodLog, FoodHistoryEntry } from '../shared/types';

describe('cached first startup identity', () => {
  const saved = { id: 'owner', email: 'test@example.invalid' };
  it('cached identity does not block on a secure-store or network request', async () => {
    const readToken = vi.fn();
    const verify = vi.fn();
    expect(await resolveStartupIdentity({ readSaved: async () => JSON.stringify(saved), readToken, verify })).toEqual({ user: saved });
    expect(readToken).not.toHaveBeenCalled(); expect(verify).not.toHaveBeenCalled();
  });
  it('discovers a missing cached owner once and only reuses proof for the same token and owner', async () => {
    const verify = vi.fn(async (_token: string) => saved);
    const result = await resolveStartupIdentity({ readSaved: async () => null, readToken: async () => 'session', verify });
    const loadVerification = verifiedStartupUser(result.verified, saved.id, 'session') ?? await verify('session');
    expect(loadVerification).toEqual(saved); expect(verify).toHaveBeenCalledExactlyOnceWith('session');
    expect(verifiedStartupUser(result.verified, 'other', 'session')).toBeNull();
    expect(verifiedStartupUser(result.verified, saved.id, 'new-session')).toBeNull();
    expect(verifiedStartupUser(undefined, saved.id, 'session')).toBeNull();
  });
  it('malformed cached identity and offline verification retain guest fallback', async () => {
    const verify = vi.fn(async () => { throw Error('offline'); });
    expect(await resolveStartupIdentity({ readSaved: async () => '{"id":4}', readToken: async () => 'session', verify })).toEqual({ user: null });
    expect(verify).toHaveBeenCalledOnce();
    verify.mockClear();
    expect(await resolveStartupIdentity({ readSaved: async () => null, readToken: async () => null, verify })).toEqual({ user: null });
    expect(verify).not.toHaveBeenCalled();
  });
  it('one native guest batch, regardless of pair order, preserves claim marker and raw cache', async () => {
    const storage = { multiGet: vi.fn(async () => [['diary','raw'],['claim','other']] as [string,string][]), getItem: vi.fn() };
    expect(await readGuestStartup(storage,'claim','diary')).toEqual({ claimedBy:'other', guestRaw:'raw' });
    expect(storage.multiGet).toHaveBeenCalledExactlyOnceWith(['claim','diary']);
    expect(storage.getItem).not.toHaveBeenCalled();
  });
  it('retains individual read fallback and propagates guest diary failure', async () => {
    const storage = { multiGet: vi.fn(async () => { throw Error('unsupported'); }), getItem: vi.fn(async (key: string) => key === 'diary' ? 'raw' : null) };
    expect(await readGuestStartup(storage,'claim','diary')).toEqual({ claimedBy:null, guestRaw:'raw' });
    expect(storage.getItem.mock.calls).toEqual([['claim'],['diary']]);
    storage.getItem.mockRejectedValueOnce(Error('claim unavailable')).mockRejectedValueOnce(Error('diary unavailable'));
    await expect(readGuestStartup(storage,'claim','diary')).rejects.toThrow('diary unavailable');
  });
  it('actual store boot body refuses a stale initial read after owner revision changes', async () => {
    const store = readFileSync('src/store.tsx','utf8');
    const body = store.slice(store.indexOf('    const bootTurn = revision.current;'), store.indexOf('    const rollDate = () => {'));
    const run = new Function('revision','resolveStartupIdentity','AsyncStorage','LAST_ORACLE_USER_KEY','oracleSessionToken','oracleCurrentUser','loadOracleAccount','loadGuestAccount', 'let active = true; '+body.replace('void (async () => {','return (async () => {'));
    const revision={current:1};
    let release!: (value: string|null)=>void;
    const readSaved = () => new Promise<string|null>(r=>{release=r;});
    const loadAccount=vi.fn(), loadGuest=vi.fn();
    const result = run(revision,resolveStartupIdentity,{getItem:readSaved},'saved',vi.fn(),vi.fn(),loadAccount,loadGuest);
    revision.current=2;release(JSON.stringify(saved));await result;
    expect(loadAccount).not.toHaveBeenCalled();expect(loadGuest).not.toHaveBeenCalled();
    expect(store).toContain('verifiedStartupUser(options?.verifiedStartup, oracleUser.id, sessionToken)');
    expect(store).toContain('?? await oracleCurrentUser(sessionToken)');
  });
});

const log = (id: string, time: string, patch: Partial<FoodLog> = {}): FoodLog => ({
  id, date: '2026-12-24', createdAt: time, meal: 'lunch', name: '  Oats  ', serving: '1 bowl', source: 'manual',
  macros: { calories: 200, protein: 12, carbs: 20, fat: 5 },
  nutritionWarnings: ['test'], ...patch,
});
describe('cold diary history allocation', () => {
  it('chronological/shuffled logs choose latest data, ties prefer last processed, deleted history retained', () => {
    const older = log('old','2026-12-20T12:00:00Z',{ image:'old' });
    const newer = log('new','2026-12-21T12:00:00Z',{ image:'new' });
    const tie = log('tie','2026-12-21T12:00:00Z',{ image:'tie' });
    const deleted: FoodHistoryEntry = {...log('deleted','2026-12-22T12:00:00Z',{name:'Deleted food'}), lastLoggedAt:'2026-12-22T12:00:00Z',logCount:6};
    const durable: FoodHistoryEntry = {...newer,id:foodHistoryKey(newer),lastLoggedAt:newer.createdAt,logCount:7,image:'durable'};
    const history=buildFoodHistory([newer,older,tie],[deleted,durable]);
    expect(history.map(entry=>[entry.name,entry.logCount,entry.image])).toEqual([['Deleted food',6,undefined],['Oats',7,'durable']]);
    expect(buildFoodHistory([older,newer,tie])[0]?.image).toBe('tie');
    expect(history[1]?.macros).not.toBe(durable.macros);
    expect(history[1]?.nutritionWarnings).not.toBe(durable.nutritionWarnings);
    expect(history[1]?.nutritionWarnings).toEqual(durable.nutritionWarnings);
  });
  it('keeps distinct aliases, serving and nutrient identities', () => {
    const a=log('a','2026-12-21T12:00:00Z');
    const variants=[a,{...a,id:'b',name:'oats'},{...a,id:'c',serving:'2 bowls'},{...a,id:'d',macros:{...a.macros,protein:13}}];
    expect(buildFoodHistory(variants).map(e=>e.logCount).sort()).toEqual([1,1,2]);
  });
  it('still rejects malformed list at an earlier winning snapshot even if later superseded', () => {
    const a=log('a','2026-12-20T12:00:00Z',{nutritionWarnings: {} as string[]});
    const b=log('b','2026-12-21T12:00:00Z');
    expect(()=>buildFoodHistory([a,b])).toThrow();
    expect(()=>buildFoodHistory([{...b,createdAt:'invalid'}])).toThrow();
    expect(()=>buildFoodHistory([], [{...b,lastLoggedAt:b.createdAt,logCount:0}])).toThrow();
  });
});
