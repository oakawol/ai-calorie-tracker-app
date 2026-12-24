import { describe, expect, it } from 'vitest';
import { createSavedFoodLookup, findSavedFoodRoutine, sameSavedFood } from '../shared/foodHistory';
import type { Food, SavedFood } from '../shared/types';

const food=(n:number,patch:Partial<Food>={}):Food=>({
  id:'food-'+n,name:'Meal '+n,serving:'100 g',source:'manual',
  macros:{calories:177,protein:8,carbs:23,fat:3},...patch,
});
const routine=(f:Food,i:number):SavedFood=>({id:'saved-'+i,name:f.name,meal:'breakfast',foods:[f],createdAt:'2026-12-24T00:00:00Z',updatedAt:'2026-12-24T00:00:00Z'});

describe('indexed saved-food matching',()=>{
  it('preserves first match, manual aliases, serving and barcode/id precedence',()=>{
    const fixtures=[
      food(0),food(1,{barcode:'12 34',foodId:'cat1'}),food(2,{foodId:'cat1'}),
      food(3,{name:'Paneer',serving:'100 g'}),food(4,{foodId:'paneer',name:'Paneer'}),
      food(5,{barcode:'55',foodId:'cat1'}),food(6,{name:'Ｐａｎｅｅｒ',brand:'Test'}),
      food(7,{name:'Bad',macros:{calories:-1,protein:0,carbs:0,fat:0}}),
    ];
    const variants=[
      ...fixtures,food(11,{barcode:'1234',foodId:'different',macros:{calories:190,protein:8,carbs:23,fat:3}}),
      food(12,{foodId:'CAT1',barcode:'999'}),food(13,{name:' paneer ',serving:'100g'}),
      food(14,{name:'Paneer',brand:'test'}),food(15,{name:'Paneer',serving:'200g'}),
      food(16,{name:'Missing'}),food(17,{foodId:'',name:'Paneer'}),
    ];
    const saved=fixtures.map(routine);
    for(const list of [saved,[...saved].reverse()]){
      const lookup=createSavedFoodLookup(list);
      variants.forEach(item=>expect(lookup(item)?.id).toBe(findSavedFoodRoutine(list,item)?.id));
    }
  });
  it('preserves singles before combined and order within combined matches',()=>{
    const item=food(0);
    const single=routine(item,0);
    const combined=[{routine:{...routine(item,1),foods:[item,item]},combined:item},{routine:{...routine(item,2),foods:[item,item]},combined:item}];
    expect(createSavedFoodLookup([single],combined)(item)).toBe(single);
    expect(createSavedFoodLookup([],combined)(item)).toBe(combined[0]!.routine);
    expect(createSavedFoodLookup([],combined)(food(3))).toBe(combined.find(entry=>sameSavedFood(entry.combined,food(3)))?.routine);
  });
  it('matches linear reference across many same-serving manual rows',()=>{
    const saved=Array.from({length:500},(_,i)=>routine(food(i),i));
    const lookup=createSavedFoodLookup(saved);
    for(let i=480;i<500;i++) expect(lookup(food(i))).toBe(findSavedFoodRoutine(saved,food(i)));
    expect(lookup(food(999))).toBeUndefined();
  });
});
