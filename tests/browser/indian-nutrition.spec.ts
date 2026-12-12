import {seedCompletedDemo} from './fixtures';
import { expect,test } from '@playwright/test';
test.setTimeout(120000);
test.beforeEach(async({page})=>{await seedCompletedDemo(page)});
test('Indian aliases and misspellings preview without network access',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://world.openfoodfacts.org/**',r=>r.abort());
  await page.goto('/log',{waitUntil:'domcontentloaded'});
  for(const [query,name] of [['chapati','Roti'],['chpati','Roti'],['dosai','Dosa']]){
    await page.getByLabel('Search food',{exact:true}).fill(query!);
    await page.getByLabel('Preview '+name,{exact:true}).click();
    await expect(page.getByText('A QUICK LOOK BEFORE YOU LOG',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  expect(errors).toEqual([]);
});
test('confirmed past diary persists and reopens when its food changes',async({page})=>{
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('You can confirm this diary tomorrow.',{exact:true})).toBeVisible();
  await page.getByLabel('Previous day',{exact:true}).click();
  await page.getByRole('button',{name:'Confirm complete diary',exact:true}).click();
  await expect(page.getByRole('button',{name:'Mark diary incomplete',exact:true})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByLabel('Previous day',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Mark diary incomplete',exact:true})).toBeVisible();
  await page.getByLabel('Delete Salmon & roasted vegetables',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Confirm complete diary',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'Progress',exact:true}).click();
  await expect(page.getByText(/smoothed trend.*EMA half-life/)).toBeVisible();
});
test('scanner settings validate and never persist a browser API key',async({page})=>{
  await page.goto('/profile',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('Adaptive energy estimate',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Apply adaptive goals',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Use my Gemini key',exact:true}).click();
  await page.getByLabel('Gemini API key',{exact:true}).fill('invalid');
  await page.getByRole('button',{name:'Save scanner settings',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Enter a valid Google AI Studio API key.'})).toBeVisible();
  const key='AIza'+'A'.repeat(35);await page.getByLabel('Gemini API key',{exact:true}).fill(key);
  await page.getByRole('button',{name:'Save scanner settings',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Scanner settings saved.'})).toBeVisible();
  await expect(page.getByLabel('Gemini API key',{exact:true})).toHaveValue('');
  expect(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))).not.toContain(key);
  await page.getByRole('button',{name:'Remove Gemini key',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Gemini key removed.'})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Remove Gemini key',exact:true})).toHaveCount(0);
});
