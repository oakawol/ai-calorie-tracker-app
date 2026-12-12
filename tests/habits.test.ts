import {describe,expect,it} from 'vitest';
import {calculateHybridBMR,calculateDailyTargets,calculateStreak} from '../shared/algorithms';
import {buildFoodHistory,recordFoodHistory,combineFoods,foodHistoryKey,frequentFoods} from '../shared/foodHistory';
import type {Food,FoodLog,Profile} from '../shared/types';
const p:Profile={displayName:'QA',age:30,height:180,weight:80,targetWeight:75,sex:'male',activity:1.55,goal:'lose'};
const food:Food={id:'oats',name:'Morning oats',serving:'1 bowl',source:'manual',macros:{calories:300,protein:20,carbs:40,fat:7}};
const log=(id:string,date:string):FoodLog=>({...food,id,date:date.slice(0,10),createdAt:date,meal:'breakfast'});
describe('hybrid onboarding targets',()=>{
 it('uses lean mass only with a supplied valid body-fat value',()=>{expect(calculateHybridBMR(p)).toBe(1780);expect(calculateHybridBMR({...p,bodyFatPct:20})).toBe(1752);for(const bodyFatPct of [0,61,NaN,Infinity])expect(()=>calculateHybridBMR({...p,bodyFatPct})).toThrow();});
 it('applies weekly planning rates and bounds aggressive changes',()=>{expect(calculateDailyTargets({...p,weeklyRateKg:.5}).calories).toBe(2210);expect(calculateDailyTargets({...p,weeklyRateKg:1}).calories).toBeGreaterThanOrEqual(2060);expect(calculateDailyTargets({...p,goal:'maintain',weeklyRateKg:0}).calories).toBe(2760);expect(()=>calculateDailyTargets({...p,weeklyRateKg:2})).toThrow();expect(calculateDailyTargets({...p,weight:40,height:145,age:80,activity:1.2,weeklyRateKg:1}).calories).toBe(1500);});
});
describe('calendar streaks',()=>{
 it('deduplicates meals, ignores invalid/future days and allows an unfinished today',()=>{expect(calculateStreak(['2026-12-11','2026-12-12','2026-12-12','2026-12-14','invalid'],'2026-12-13')).toMatchObject({current:2,longest:2});expect(calculateStreak(['2026-12-10'],'2026-12-13')).toMatchObject({current:0,longest:1});});
 it('crosses leap day, year and daylight saving calendar boundaries',()=>{for(const dates of [['2024-02-28','2024-02-29','2024-03-01'],['2025-12-31','2026-01-01','2026-01-02'],['2026-03-07','2026-03-08','2026-03-09']])expect(calculateStreak(dates,dates[2])).toMatchObject({current:3,longest:3});expect(calculateStreak([],'2026-12-13')).toMatchObject({current:0,longest:0,freezes:0});});
});
describe('durable food history and routines',()=>{
 it('deduplicates by snapshot, preserves deleted entries, and never recounts hydration',()=>{const logs=[log('a','2026-12-11T08:00:00Z'),log('b','2026-12-12T08:00:00Z')];const history=buildFoodHistory(logs);expect(history).toHaveLength(1);expect(history[0]?.logCount).toBe(2);expect(buildFoodHistory(logs,history)).toEqual(history);expect(buildFoodHistory([],history)).toEqual(history);const next=recordFoodHistory(history,food,'2026-12-13T08:00:00Z');expect(next[0]?.logCount).toBe(3);expect(next[0]?.lastLoggedAt).toBe('2026-12-13T08:00:00Z');});
 it('preserves portion identity and ranks frequency without mutating source',()=>{const double={...food,serving:'2 bowls',macros:{calories:600,protein:40,carbs:80,fat:14}};expect(foodHistoryKey(food)).not.toBe(foodHistoryKey(double));let h=recordFoodHistory([],food,'2026-12-11T08:00:00Z');h=recordFoodHistory(h,food,'2026-12-12T08:00:00Z');h=recordFoodHistory(h,double,'2026-12-13T08:00:00Z');expect(h).toHaveLength(2);expect(frequentFoods(h)[0]?.logCount).toBe(2);expect(h[0]?.serving).toBe('2 bowls');});
 it('sums saved component portions into one repeatable meal',()=>{const combo=combineFoods('Oats + whey',[food,{...food,name:'Whey',macros:{calories:120,protein:24,carbs:3,fat:2}}]);expect(combo.name).toBe('Oats + whey');expect(combo.macros).toEqual({calories:420,protein:44,carbs:43,fat:9});expect(()=>combineFoods('Empty',[])).toThrow();});
});
