import { describe,expect,it } from 'vitest';
import catalogue from '../data/indian-foods.json';
describe('bundled Indian food catalogue',()=>{
  it('contains 2000+ distinct searchable household and village food estimates with micronutrients',()=>{
    expect(catalogue.length).toBeGreaterThanOrEqual(2000);
    expect(new Set(catalogue.map(f=>f.id)).size).toBe(catalogue.length);
    expect(new Set(catalogue.map(f=>f.name.toLowerCase())).size).toBe(catalogue.length);
    expect(new Set(catalogue.map(f=>f.category)).size).toBeGreaterThanOrEqual(8);
    for(const food of catalogue){
      expect(food.serving_grams,food.name).toBeGreaterThan(0);expect(food.serving_grams,food.name).toBeLessThanOrEqual(1500);
      expect(food.local_names.length,food.name).toBeGreaterThan(0);
      for(const value of [food.calories,food.protein_g,food.carbs_g,food.fat_g,food.fiber_g])expect(Number.isFinite(value)&&value>=0,food.name).toBe(true);
      const macroEnergy=4*food.protein_g+4*food.carbs_g+9*food.fat_g;expect(Math.abs(food.calories-macroEnergy),food.name).toBeLessThanOrEqual(Math.max(40,food.calories*.3));
      expect(food.micronutrients,food.name).toBeDefined();
      expect(food.micronutrients.vitamin_d_mcg,food.name).toBeGreaterThanOrEqual(0);
      expect(food.micronutrients.iron_mg,food.name).toBeGreaterThanOrEqual(0);
      expect(food.micronutrients.calcium_mg,food.name).toBeGreaterThanOrEqual(0);
    }
    const names=new Set(catalogue.map(f=>f.name));
    for(const village of ['Bajra Roti','Litti Chokha','Chana Sattu Sharbat','Panta Bhat','Ragi Mudde'])expect(names.has(village)).toBe(true);
  });
  it('includes requested local names and realistic serving units',()=>{
    expect(catalogue.some(f=>f.local_names.includes('Chapati')&&f.local_names.includes('Phulka'))).toBe(true);
    expect(catalogue.some(f=>f.local_names.includes('Dosai'))).toBe(true);
    expect(catalogue.some(f=>f.local_names.includes('Toor Dal'))).toBe(true);
    for(const unit of ['roti','katori','plate'])expect(catalogue.some(f=>f.serving_label.includes(unit))).toBe(true);
  });
});
