import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
let db:PGlite;
const schema=readFileSync('supabase/schema.sql','utf8');
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create schema auth;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  await db.exec(schema);await db.exec(schema);
  const seed=readFileSync('supabase/indian_foods_seed.sql','utf8');await db.exec(seed);await db.exec(seed);
  await db.exec(`insert into auth.users(id) values ('${a}'),('${b}');`);
},30000);
afterAll(async()=>{await db?.close();});
async function owner(user:string){await db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role authenticated;`);}
describe('real PostgreSQL ownership policies',()=>{
  it('isolates hydration writes and deletes by owner and denies anonymous access',async()=>{
    await owner(a);
    await db.query('insert into water_logs(id,user_id,logged_date,amount_ml) values ($1,$2,$3,$4)',['water-a',a,'2026-12-13',250]);
    await owner(b);expect((await db.query('select * from water_logs')).rows).toEqual([]);
    await db.exec("update water_logs set amount_ml=999 where id='water-a';delete from water_logs where id='water-a';");
    await expect(db.query('insert into water_logs(id,user_id,logged_date,amount_ml) values ($1,$2,$3,$4)',['water-forged',a,'2026-12-13',250])).rejects.toThrow(/row.level security/i);
    await owner(a);expect((await db.query('select amount_ml from water_logs')).rows).toEqual([{amount_ml:250}]);
    for(const amount of [0,-1,5001])await expect(db.query('insert into water_logs(id,user_id,logged_date,amount_ml) values ($1,$2,$3,$4)',['invalid-water',a,'2026-12-13',amount])).rejects.toThrow(/check constraint/i);
    await db.exec("delete from water_logs where id='water-a'");expect((await db.query('select * from water_logs')).rows).toEqual([]);
    await db.exec('reset role;set role anon;');
    for(const table of ['water_logs','coach_checkins'])await expect(db.query('select * from '+table)).rejects.toThrow(/permission denied/i);
    await expect(db.query('select apply_coach_checkin($1::jsonb)',['{}'])).rejects.toThrow(/permission denied/i);
  });
  it('applies one coaching change per owner per Sunday and atomically rejects unsafe targets',async()=>{
    const previousGoals={calories:2200,protein:150,carbs:250,fat:67};
    const checkin={weekStart:'2026-12-13',date:'2026-12-13',previousGoals,goals:{...previousGoals,calories:2100},adjustment:-100,status:'adjusted',explanation:'Small weekly correction'};
    await owner(a);
    await db.exec("update profiles set daily_calorie_goal=2200 where id='"+a+"'");
    const apply=(value:unknown)=>db.query<{result:unknown}>('select apply_coach_checkin($1::jsonb) as result',[JSON.stringify(value)]);
    const first=await apply(checkin);
    expect((await db.query('select daily_calorie_goal from profiles')).rows).toEqual([{daily_calorie_goal:2100}]);
    expect((await apply({...checkin,goals:{...previousGoals,calories:2000},explanation:'Retry must not overwrite'})).rows).toEqual(first.rows);
    expect((await db.query('select daily_calorie_goal from profiles')).rows).toEqual([{daily_calorie_goal:2100}]);
    expect((await db.query('select * from coach_checkins')).rows).toHaveLength(1);
    await expect(db.exec('delete from coach_checkins')).rejects.toThrow(/permission denied/i);
    await owner(b);expect((await db.query('select * from coach_checkins')).rows).toEqual([]);
    await db.exec("update profiles set daily_calorie_goal=2200 where id='"+b+"'");
    await apply(checkin);expect((await db.query('select * from coach_checkins')).rows).toHaveLength(1);
    const next={...checkin,weekStart:'2026-12-20',date:'2026-12-20',previousGoals:{...previousGoals,calories:2100}};
    for(const patch of [
      {goals:{...previousGoals,calories:1900},adjustment:-200},
      {goals:{...previousGoals,calories:1450},adjustment:-650},
      {goals:{...previousGoals,calories:2000},adjustment:-100,status:'steady'},
      {goals:{...previousGoals,calories:2000},adjustment:-100,previousGoals},
      {goals:{...previousGoals,calories:2000,protein:-1},adjustment:-100},
      {weekStart:'2026-12-21',date:'2026-12-21',goals:{...previousGoals,calories:2000},adjustment:-100},
    ])await expect(apply({...next,...patch})).rejects.toThrow();
    expect((await db.query('select daily_calorie_goal from profiles')).rows).toEqual([{daily_calorie_goal:2100}]);
    expect((await db.query('select * from coach_checkins')).rows).toHaveLength(1);
    await owner(a);expect((await db.query('select daily_calorie_goal from profiles')).rows).toEqual([{daily_calorie_goal:2100}]);
  });
  it('keeps profiles, diary confirmations, foods and weights isolated between owners',async()=>{
    await owner(a);
    expect((await db.query('select id from public.profiles')).rows).toEqual([{id:a}]);
    await db.exec(`insert into public.food_logs(id,user_id,logged_date,meal_type,food_name,calories,protein_g,carbs_g,fat_g,serving_size,source) values ('a-food','${a}','2026-01-01','lunch','Dal',200,12,25,6,'1 katori','search');
      insert into public.weight_logs(id,user_id,logged_date,weight_kg) values ('a-weight','${a}','2026-01-01',75);
      insert into public.diary_days(user_id,logged_date) values ('${a}','2026-01-01');`);
    await owner(b);
    for(const table of ['food_logs','weight_logs','diary_days'])expect((await db.query('select * from public.'+table)).rows).toEqual([]);
    expect((await db.query('select id from public.profiles')).rows).toEqual([{id:b}]);
    await expect(db.exec(`insert into public.weight_logs(id,user_id,logged_date,weight_kg) values ('attack','${a}','2026-01-02',90)`)).rejects.toThrow(/row.level security/i);
    await db.exec(`update public.profiles set display_name='attacked' where id='${a}';delete from public.food_logs where id='a-food';`);
    await owner(a);expect((await db.query('select display_name from public.profiles')).rows).toEqual([{display_name:'You'}]);expect((await db.query('select id from public.food_logs')).rows).toEqual([{id:'a-food'}]);
  });
  it('invalidates a complete diary transactionally when its food is changed',async()=>{
    await owner(a);expect((await db.query('select * from public.diary_days')).rows).toHaveLength(1);
    await db.exec(`update public.food_logs set calories=250 where id='a-food'`);expect((await db.query('select * from public.diary_days')).rows).toHaveLength(0);
    await db.exec(`insert into public.diary_days(user_id,logged_date) values ('${a}','2026-01-01');delete from public.food_logs where id='a-food';`);expect((await db.query('select * from public.diary_days')).rows).toHaveLength(0);
  });
  it('allows public catalogue reads but denies anonymous personal access and food writes',async()=>{
    await db.exec('reset role;set role anon;');
    const count=await db.query<{count:number}>('select count(*)::int as count from public.indian_foods');expect(count.rows[0]?.count).toBeGreaterThanOrEqual(500);
    for(const table of ['profiles','food_logs','weight_logs','diary_days'])await expect(db.query('select * from public.'+table)).rejects.toThrow(/permission denied/);
    await expect(db.exec(`delete from public.indian_foods`)).rejects.toThrow(/permission denied/);
  });

  it('atomically logs history once, retains deleted foods and isolates saved routines',async()=>{
    const food={id:'qa-oats',name:'QA Oats',serving:'1 bowl',source:'manual',macros:{calories:300,protein:20,carbs:40,fat:7}};
    const log={id:'atomic-food',logged_date:'2026-01-02',meal_type:'breakfast',food_name:food.name,serving_size:food.serving,source:food.source,calories:300,protein_g:20,carbs_g:40,fat_g:7,created_at:'2026-01-02T08:00:00Z'};
    await owner(a);
    await db.query('select public.log_food($1::jsonb,$2,$3::jsonb)',[JSON.stringify(log),'qa-history',JSON.stringify(food)]);
    await db.query('select public.log_food($1::jsonb,$2,$3::jsonb)',[JSON.stringify(log),'qa-history',JSON.stringify(food)]);
    expect((await db.query('select log_count from food_history')).rows).toEqual([{log_count:1}]);
    await db.query('insert into saved_foods(id,user_id,name,foods,meal_type) values ($1,$2,$3,$4::jsonb,$5)',['routine-a',a,'Oats routine',JSON.stringify([food]),'breakfast']);
    await owner(b);expect((await db.query('select * from saved_foods')).rows).toEqual([]);expect((await db.query('select * from food_history')).rows).toEqual([]);
    await expect(db.query('insert into saved_foods(id,user_id,name,foods,meal_type) values ($1,$2,$3,$4::jsonb,$5)',['attack-routine',a,'Attack',JSON.stringify([food]),'breakfast'])).rejects.toThrow(/row.level security/i);
    await owner(a);await db.exec("delete from food_logs where id='atomic-food'");expect((await db.query('select log_count from food_history')).rows).toEqual([{log_count:1}]);
    await expect(db.query('select public.log_food($1::jsonb,$2,$3::jsonb)',[JSON.stringify({...log,id:'invalid-atomic'}),'bad',JSON.stringify({...food,macros:{calories:-1}})])).rejects.toThrow();
    expect((await db.query("select id from food_logs where id='invalid-atomic'")).rows).toEqual([]);
    const history={food_key:'qa-history',food,log_count:5,last_logged_at:'2026-01-03T08:00:00Z'};
    for(const log_count of [5,2,5])await db.query('select public.merge_food_history($1::jsonb)',[JSON.stringify([{...history,log_count}])]);
    expect((await db.query('select log_count from food_history')).rows).toEqual([{log_count:5}]);
    await expect(db.query('insert into saved_foods(id,user_id,name,foods,meal_type) values ($1,$2,$3,$4::jsonb,$5)',['empty',a,'Empty','[]','breakfast'])).rejects.toThrow(/check constraint/i);
    await db.exec('reset role;set role anon;');for(const table of ['saved_foods','food_history'])await expect(db.query('select * from '+table)).rejects.toThrow(/permission denied/i);
    await expect(db.query('select public.log_food($1::jsonb,$2,$3::jsonb)',[JSON.stringify(log),'qa-history',JSON.stringify(food)])).rejects.toThrow(/permission denied/i);
  });
});
