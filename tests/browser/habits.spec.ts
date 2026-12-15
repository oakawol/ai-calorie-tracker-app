import {test,expect} from '@playwright/test';
import {seedCompletedDemo} from './fixtures';
test.setTimeout(120000);
test('first launch guides setup, validates body fat, saves hybrid targets and never returns to setup on reload',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/');
 await expect(page.getByText('What brings you here?',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('target weight');await page.getByLabel('Target weight (kg)',{exact:true}).fill('75');await page.getByRole('button',{name:'Continue',exact:true}).click();
 for(const [label,value]of [['Your name','QA User'],['Age','30'],['Height (cm)','180'],['Current weight (kg)','80']])await page.getByLabel(label!,{exact:true}).fill(value!);
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByLabel('Body fat (%) — optional',{exact:true}).fill('99');await page.getByRole('button',{name:'Continue',exact:true}).click();await expect(page.getByRole('alert')).toContainText('5 and 60');
 await page.getByLabel('Body fat (%) — optional',{exact:true}).fill('20');await page.getByRole('button',{name:'Continue',exact:true}).click();await expect(page.getByText(/Katch–McArdle BMR: 1,752/)).toBeVisible();
 await page.getByRole('button',{name:'Start my journey',exact:true}).click();await expect(page.getByText('Your day, in balance.',{exact:true})).toBeVisible();
 await expect(page.getByText('0 day streak',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('Your day, in balance.',{exact:true})).toBeVisible();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('@reshape/guest/v1')!));expect(saved.profile).toMatchObject({displayName:'QA User',bodyFatPct:20,weeklyRateKg:.5,onboardingCompleted:true});expect(saved.logs).toEqual([]);expect(saved.weights).toHaveLength(1);expect(errors).toEqual([]);
});
test('auth screen offers email and Google with a local onboarding path',async({page})=>{await page.goto('/auth');await expect(page.getByText('Welcome back.',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeDisabled();await page.getByRole('tab',{name:'Sign up',exact:true}).click();await expect(page.getByText('Make room for you.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Continue without an account',exact:true}).click();await expect(page.getByText('What brings you here?',{exact:true})).toBeVisible();});
test('calorie ring explores the full circle without changing diary entries',async({page})=>{await seedCompletedDemo(page);await page.goto('/');const ring=page.getByLabel('Calorie budget ring',{exact:true});await expect(ring).toBeVisible();const box=await ring.boundingBox();expect(box).not.toBeNull();const before=await page.evaluate(()=>localStorage.getItem('@reshape/guest/v1'));
 await page.mouse.move(box!.x+230,box!.y+125);await page.mouse.down();await page.mouse.move(box!.x+125,box!.y+230,{steps:10});await expect(page.getByText('EXPLORING YOUR BUDGET',{exact:true})).toBeVisible();await page.mouse.up();await expect(page.getByText('EXPLORING YOUR BUDGET',{exact:true})).toHaveCount(0);expect(await page.evaluate(()=>localStorage.getItem('@reshape/guest/v1'))).toBe(before);
});
test('persistent history survives diary deletion and routine builder stays removed',async({page})=>{
 await seedCompletedDemo(page);await page.goto('/log');await page.getByLabel('Search food',{exact:true}).fill('chapati');await page.getByLabel('Preview Roti',{exact:true}).click();await page.getByRole('button',{name:'Add to diary',exact:true}).click();
 await page.goto('/');await page.getByLabel('Delete Roti',{exact:true}).click();await page.goto('/log');await page.getByRole('tab',{name:'Recent',exact:true}).click();await expect(page.getByRole('button',{name:'Re-log Roti',exact:true})).toBeVisible();await page.reload();await page.getByRole('tab',{name:'Recent',exact:true}).click();await page.getByRole('button',{name:'Re-log Roti',exact:true}).click();
 await page.getByRole('tab',{name:'Saved',exact:true}).click();await expect(page.getByText('Build a routine',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Add to routine builder',exact:true})).toHaveCount(0);
 const data=await page.evaluate(()=>JSON.parse(localStorage.getItem('@reshape/guest/v1')!));expect(data.foodHistory.some((v:{name:string,logCount:number})=>v.name==='Roti'&&v.logCount===2)).toBe(true);
});
