import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { transpileModule, ScriptTarget } from 'typescript';
import { appUpdateCardState } from '../shared/appVersion';
const card=readFileSync('client/AppUpdateCard.tsx','utf8');
const pill=readFileSync('client/UpdatePill.tsx','utf8');
describe('OTA restart error feedback',()=>{
  it('keeps native ready retry button and does not clear explicit error from card',()=>{
    expect(appUpdateCardState('error',{isChecking:false,isDownloading:false,isUpdateAvailable:true,isUpdatePending:true})).toBe('ready');
    expect(card).toContain('!!message && <Text accessibilityRole="alert"');
    expect(card).not.toContain("localState === 'error' && state !== 'error'");
  });
  it('pill reports a rejected restart and unlocks explicit retry',async()=>{
    const start=pill.indexOf('  const apply = async () =>');
    const end=pill.indexOf('  const pillWidth',start);
    const js=transpileModule(pill.slice(start,end),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
    const applyingRef={current:false};
    const setApplying=vi.fn(), setApplyFailure=vi.fn();
    const applyAppUpdate=vi.fn().mockRejectedValueOnce(new Error('reload failed')).mockResolvedValueOnce(undefined);
    const env={applyingRef,setApplying,setApplyFailure,applyAppUpdate,hapticGoalCelebration:vi.fn(),updateKey:'v2'};
    const apply=new Function(...Object.keys(env),`${js};return apply;`)(...Object.values(env));
    await Promise.all([apply(),apply()]);
    expect(setApplyFailure).toHaveBeenCalledWith({key:'v2',message:'reload failed'});
    expect(applyAppUpdate).toHaveBeenCalledTimes(1);
    expect(applyingRef.current).toBe(false);
    await apply();
    expect(applyAppUpdate).toHaveBeenCalledTimes(2);
    expect(setApplyFailure).toHaveBeenLastCalledWith(null);
    expect(pill).toContain('Restart failed · tap to retry');
  });
});

it('a new download takes precedence over a previously pending OTA and its older manifest',async()=>{
  const {appUpdatePillState,appVersionStatusLabel,updateTarget}=await import('../shared/appVersion');
  const updates={isChecking:false,isDownloading:true,isUpdateAvailable:true,isUpdatePending:true,availableUpdate:{updateId:'new'},downloadedUpdate:{updateId:'old'}};
  expect(appUpdateCardState('ready',updates)).toBe('downloading');
  expect(appUpdatePillState(updates)).toBe('downloading');
  expect(appVersionStatusLabel({...updates,supported:true,targetVersion:'1.6.201'})).toBe('Updating · 1.6.201');
  expect(updateTarget(updates)?.updateId).toBe('new');
  expect(updateTarget({...updates,isDownloading:false})?.updateId).toBe('old');
  expect(updateTarget({...updates,isDownloading:false,isUpdatePending:false,availableUpdate:undefined})).toBeUndefined();
});
