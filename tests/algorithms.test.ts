import { describe, expect, it } from 'vitest';
import { calculateAdaptiveTdee, completedIntakeFromLogs, rebalanceRemainingMacros, smoothWeightTrend } from '../shared/algorithms';
import { shiftDate } from '../shared/dates';
import type { Profile } from '../shared/types';
const profile: Profile = { displayName:'QA',age:30,height:180,weight:80,targetWeight:75,sex:'male',activity:1.45,goal:'lose' };
const asOfDate='2026-12-13';
const weights=Array.from({length:29},(_,i)=>({date:shiftDate(asOfDate,i-28),weight:80}));
const intake=weights.slice(0,-1).map(w=>({date:w.date,calories:2500,complete:true}));
describe('weight and energy feedback',()=>{
  it('smooths elapsed calendar days rather than observation count',()=>{
    expect(smoothWeightTrend([{date:'2026-12-01',weight:70},{date:'2026-12-04',weight:74}])[1]?.trend).toBe(72);
    expect(smoothWeightTrend([{date:'2026-12-04',weight:74},{date:'2026-12-01',weight:68},{date:'2026-12-01',weight:72}])).toEqual([{date:'2026-12-01',weight:70,trend:70},{date:'2026-12-04',weight:74,trend:72}]);
    expect(()=>smoothWeightTrend(weights,0)).toThrow();
  });
  it('adapts only explicitly complete food diaries and caps the change',()=>{
    const ready=calculateAdaptiveTdee({profile,weights,intake,asOfDate});
    expect(ready.status).toBe('ready'); expect(ready.days).toBe(28);expect(ready.averageIntake).toBe(2500);
    expect(ready.tdee).toBeLessThan(ready.baselineTdee);expect(ready.baselineTdee-ready.tdee).toBeLessThanOrEqual(150);
    for(const partial of [intake.slice(1),intake.map((v,i)=>i===0?{...v,complete:false}:v)]){
      const result=calculateAdaptiveTdee({profile,weights,intake:partial,asOfDate});
      expect(result.status).toBe('insufficient-data');expect(result.tdee).toBe(result.baselineTdee);
    }
  });
  it('rejects stale trends and never treats today as a complete intake day',()=>{
    expect(calculateAdaptiveTdee({profile,weights:weights.slice(0,-5),intake,asOfDate}).status).toBe('insufficient-data');
    const logs=[{date:asOfDate,macros:{calories:2000}},{date:shiftDate(asOfDate,-1),macros:{calories:1000}},{date:shiftDate(asOfDate,-1),macros:{calories:500}}];
    expect(completedIntakeFromLogs(logs,[asOfDate,shiftDate(asOfDate,-1)],asOfDate)).toEqual([{date:shiftDate(asOfDate,-1),calories:1500,complete:true}]);
  });
  it('prioritizes protein without exceeding available energy or producing negative grams',()=>{
    const goals={calories:2000,protein:150,carbs:220,fat:60};
    expect(rebalanceRemainingMacros(goals,{calories:2100,protein:100,carbs:200,fat:70})).toEqual({calories:0,protein:0,carbs:0,fat:0});
    for(let calories=0;calories<2100;calories+=57){const result=rebalanceRemainingMacros(goals,{calories,protein:80,carbs:120,fat:40});expect(result.protein*4+result.carbs*4+result.fat*9).toBeLessThanOrEqual(result.calories+0.0001);expect(Math.min(result.protein,result.carbs,result.fat)).toBeGreaterThanOrEqual(0);}
    expect(rebalanceRemainingMacros(goals,{calories:1900,protein:80,carbs:120,fat:40}).protein).toBe(25);
  });
});
