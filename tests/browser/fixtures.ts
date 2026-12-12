import type {Page} from '@playwright/test';
import {createDemoLogs,createDemoWeights,DEFAULT_GOALS,DEFAULT_PROFILE} from '../../shared/seed';
export async function seedCompletedDemo(page:Page){
 const data={logs:createDemoLogs(),weights:createDemoWeights(),goals:DEFAULT_GOALS,profile:{...DEFAULT_PROFILE,onboardingCompleted:true},completedDays:[],savedFoods:[],foodHistory:[]};
 await page.addInitScript(value=>{if(!localStorage.getItem('@reshape/guest/v1'))localStorage.setItem('@reshape/guest/v1',JSON.stringify(value));},data);
}
