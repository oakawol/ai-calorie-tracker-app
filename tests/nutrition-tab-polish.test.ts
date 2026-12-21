import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mealForHour } from '../shared/nutrition';
const read=(p:string)=>readFileSync(p,'utf8');
describe('nutrition tab polish',()=>{
 it('meal by time of day',()=>{
  expect(mealForHour(3)).toBe('snack');
  expect(mealForHour(8)).toBe('breakfast');
  expect(mealForHour(13)).toBe('lunch');
  expect(mealForHour(17)).toBe('snack');
  expect(mealForHour(20)).toBe('dinner');
  expect(mealForHour(23)).toBe('snack');
 });
 it('grouped summary evenly sized rows collapsible sections exact percent less info',()=>{
  const log=read('client/screens/LogScreen.tsx');
  const micro=read('client/MicronutrientsCard.tsx');
  const summary=read('shared/microSummary.ts');
  expect(log).toContain("flexBasis: '47%'");
  expect(log).toContain("alignItems: 'stretch'");
  expect(log).toContain("borderTopWidth: StyleSheet.hairlineWidth");
  expect(log).toContain("mealSectionOpen[sectionKey] ?? foods.length > 0");
  expect(log).toContain('ChevronDown');
  expect(log).not.toContain('Fiber, sugar and micronutrients use entered values');
  expect(micro).not.toContain('Lowest vitamins and minerals right now');
  expect(micro).not.toContain('Average of');
  expect(summary).toContain('≥');
 });
});
