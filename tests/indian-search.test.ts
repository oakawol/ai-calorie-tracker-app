import { describe,expect,it } from 'vitest';
import { indianFoodToFood,searchIndianFoods } from '../src/utils/foodSearch';
import type { FoodHistoryEntry,IndianFood } from '../shared/types';
const makeFood=(id:string,name:string,local_names:string[]=[]):IndianFood=>({id,name,local_names,category:'Staples',serving_label:'1 roti',serving_grams:40,calories:120,protein_g:3,carbs_g:22,fat_g:2,fiber_g:3});
const foods=[makeFood('roti','Roti',['Chapati','Phulka']),makeFood('dosa','Dosa',['Dosai']),makeFood('masala-dosa','Masala dosa'),makeFood('dal','Dal Tadka',['Toor Dal']),makeFood('rice','Rice')];
describe('Indian catalogue search',()=>{
  it('matches local aliases and tolerates misspellings',()=>{
    for(const [query,id] of [['chapati','roti'],['phulka','roti'],['dosai','dosa'],['chpati','roti'],['toor dal','dal']])expect(searchIndianFoods(query!,foods,[])[0]?.id).toBe(id);
    expect(searchIndianFoods('unrelated',foods,[])).toEqual([]);
  });
  it('boosts recent frequent matching foods without hiding exact results or adding unrelated ones',()=>{
    const now=Date.parse('2026-12-13T12:00:00Z');
    const history:FoodHistoryEntry[]=[
      {...indianFoodToFood(foods[2]!),id:'history:masala',foodId:'masala-dosa',lastLoggedAt:new Date(now).toISOString(),logCount:50},
      {...indianFoodToFood(foods[4]!),id:'history:rice',foodId:'rice',lastLoggedAt:new Date(now).toISOString(),logCount:1},
    ];
    const results=searchIndianFoods('dosa',foods,history,20,now);expect(results[0]?.id).toBe('dosa');expect(results.some(f=>f.id==='rice')).toBe(false);
    expect(searchIndianFoods('',foods,history,1,now)[0]?.id).toBe('masala-dosa');
  });
  it('preserves household serving and source identity for logging',()=>{const food=indianFoodToFood(foods[0]!);expect(food.foodId).toBe('roti');expect(food.serving).toContain('40 g');expect(food.macros.calories).toBe(120);});
});
