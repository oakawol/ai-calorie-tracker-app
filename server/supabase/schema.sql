-- Run in the Supabase SQL editor. Safe to re-run on this schema.
begin;
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'You',
  daily_calorie_goal integer not null default 2200 check (daily_calorie_goal between 800 and 10000),
  protein_goal_g numeric not null default 150 check (protein_goal_g between 0 and 1000),
  carbs_goal_g numeric not null default 250 check (carbs_goal_g between 0 and 2000),
  fat_goal_g numeric not null default 67 check (fat_goal_g between 0 and 1000),
  height_cm numeric not null default 175 check (height_cm between 80 and 260),
  target_weight_kg numeric not null default 70 check (target_weight_kg between 20 and 500),
  age integer not null default 28 check (age between 18 and 120),
  weight_kg numeric not null default 72.4 check (weight_kg between 20 and 500),
  sex text not null default 'male' check (sex in ('male','female')),
  activity_level numeric not null default 1.55 check (activity_level in (1.2,1.375,1.55,1.725,1.9)),
  goal text not null default 'lose' check (goal in ('lose','maintain','gain')),
  updated_at timestamptz not null default now()
);
create table if not exists public.food_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  logged_date date not null,
  meal_type text not null check (meal_type in ('breakfast','lunch','dinner','snack')),
  food_name text not null check (length(food_name) between 1 and 300),
  brand text,
  calories numeric not null check (calories between 0 and 20000),
  protein_g numeric not null check (protein_g between 0 and 3000),
  carbs_g numeric not null check (carbs_g between 0 and 3000),
  fat_g numeric not null check (fat_g between 0 and 3000),
  serving_size text not null,
  image_url text,
  source text not null check (source in ('manual','barcode','ai_scan','search')),
  created_at timestamptz not null default now()
);
create table if not exists public.weight_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  logged_date date not null,
  weight_kg numeric not null check (weight_kg between 20 and 500),
  note text,
  created_at timestamptz not null default now(),
  unique(user_id,logged_date)
);
-- Stable food reference supports personal recency/frequency ranking.
alter table public.food_logs add column if not exists food_id text;
create table if not exists public.diary_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  logged_date date not null check (logged_date < current_date + 1),
  confirmed_at timestamptz not null default now(),
  primary key(user_id,logged_date)
);
create index if not exists food_logs_user_date_idx on public.food_logs(user_id,logged_date);
create index if not exists weight_logs_user_date_idx on public.weight_logs(user_id,logged_date);
alter table public.profiles enable row level security;
alter table public.food_logs enable row level security;
alter table public.weight_logs enable row level security;
alter table public.diary_days enable row level security;
drop policy if exists profiles_owner on public.profiles;
create policy profiles_owner on public.profiles for all to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists food_logs_owner on public.food_logs;
create policy food_logs_owner on public.food_logs for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists weight_logs_owner on public.weight_logs;
create policy weight_logs_owner on public.weight_logs for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists diary_days_owner on public.diary_days;
create policy diary_days_owner on public.diary_days for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select,insert,update,delete on public.profiles,public.food_logs,public.weight_logs to authenticated;
revoke all on public.profiles,public.food_logs,public.weight_logs from anon;
grant select,insert,update,delete on public.diary_days to authenticated;
revoke all on public.diary_days from anon;
-- A changed meal invalidates confirmation in the same database transaction.
create or replace function public.invalidate_diary_confirmation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP <> 'INSERT' then
    delete from public.diary_days where user_id = old.user_id and logged_date = old.logged_date;
  end if;
  if TG_OP <> 'DELETE' then
    delete from public.diary_days where user_id = new.user_id and logged_date = new.logged_date;
  end if;
  return null;
end;
$$;
revoke execute on function public.invalidate_diary_confirmation() from public,anon,authenticated;
drop trigger if exists food_logs_invalidate_confirmation on public.food_logs;
create trigger food_logs_invalidate_confirmation after insert or update or delete on public.food_logs for each row execute function public.invalidate_diary_confirmation();
create or replace function public.touch_profile_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.touch_profile_updated_at();
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,display_name) values (new.id,coalesce(nullif(left(new.raw_user_meta_data->>'display_name',100),''),'You')) on conflict(id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public,anon,authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into public.profiles(id) select id from auth.users on conflict(id) do nothing;
-- Additive onboarding migration preserves existing profiles.
alter table public.profiles add column if not exists body_fat_pct numeric check (body_fat_pct between 5 and 60);
alter table public.profiles add column if not exists weekly_rate_kg numeric check (weekly_rate_kg between 0 and 1);
alter table public.profiles add column if not exists onboarding_completed boolean not null default false;

create or replace function public.valid_food_snapshot(food jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; n numeric;
begin
  if food is null or jsonb_typeof(food) <> 'object' then return false; end if;
  if jsonb_typeof(food->'id') is distinct from 'string' or length(food->>'id') not between 1 and 10000
    or jsonb_typeof(food->'name') is distinct from 'string' or length(btrim(food->>'name')) not between 1 and 300
    or jsonb_typeof(food->'serving') is distinct from 'string' or length(btrim(food->>'serving')) not between 1 and 500
    or food->>'source' is null or food->>'source' not in ('manual','barcode','ai_scan','search')
    or jsonb_typeof(food->'macros') is distinct from 'object' then return false; end if;
  foreach k in array array['calories','protein','carbs','fat'] loop
    if jsonb_typeof(food->'macros'->k) is distinct from 'number' then return false; end if;
    n := (food->'macros'->>k)::numeric;
    if n < 0 or n > (case when k = 'calories' then 20000 else 3000 end) then return false; end if;
  end loop;
  return true;
end;
$$;
create or replace function public.valid_routine_foods(foods jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare f jsonb;
begin
  if foods is null or jsonb_typeof(foods) <> 'array' then return false; end if;
  if jsonb_array_length(foods) not between 1 and 30 then return false; end if;
  for f in select value from jsonb_array_elements(foods) loop
    if not public.valid_food_snapshot(f) then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.valid_food_snapshot(jsonb), public.valid_routine_foods(jsonb) from public,anon;
grant execute on function public.valid_food_snapshot(jsonb), public.valid_routine_foods(jsonb) to authenticated;

create table if not exists public.saved_foods (
  id text primary key check (length(id) between 1 and 200),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 300),
  foods jsonb not null check (public.valid_routine_foods(foods)),
  meal_type text not null check (meal_type in ('breakfast','lunch','dinner','snack')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_foods_user_updated_idx on public.saved_foods(user_id,updated_at desc);
create table if not exists public.food_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  food_key text not null check (length(food_key) between 1 and 10000),
  food jsonb not null check (public.valid_food_snapshot(food)),
  last_logged_at timestamptz not null default now(),
  log_count integer not null default 1 check (log_count between 1 and 2147483647),
  primary key(user_id,food_key)
);
create index if not exists food_history_user_recent_idx on public.food_history(user_id,last_logged_at desc);
alter table public.saved_foods enable row level security;
alter table public.food_history enable row level security;
drop policy if exists saved_foods_owner on public.saved_foods;
create policy saved_foods_owner on public.saved_foods for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists food_history_owner on public.food_history;
create policy food_history_owner on public.food_history for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.saved_foods,public.food_history from public,anon;
grant select,insert,update,delete on public.saved_foods,public.food_history to authenticated;
drop trigger if exists saved_foods_updated_at on public.saved_foods;
create trigger saved_foods_updated_at before update on public.saved_foods for each row execute function public.touch_profile_updated_at();

-- Atomic diary and history insertion. A repeated diary ID never recounts usage.
create or replace function public.log_food(p_log jsonb,p_food_key text,p_food jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid(); inserted_id text; stamp timestamptz;
begin
  if owner_id is null then raise exception 'Sign in to log food' using errcode = '42501'; end if;
  if jsonb_typeof(p_log) is distinct from 'object' or p_food_key is null or length(p_food_key) not between 1 and 10000 or not public.valid_food_snapshot(p_food) then
    raise exception 'Invalid food snapshot' using errcode = '22023';
  end if;
  stamp := coalesce((p_log->>'created_at')::timestamptz,now());
  insert into public.food_logs(id,user_id,logged_date,meal_type,food_name,food_id,brand,serving_size,source,image_url,calories,protein_g,carbs_g,fat_g,created_at)
  values(p_log->>'id',owner_id,(p_log->>'logged_date')::date,p_log->>'meal_type',p_log->>'food_name',p_log->>'food_id',p_log->>'brand',p_log->>'serving_size',p_log->>'source',p_log->>'image_url',(p_log->>'calories')::numeric,(p_log->>'protein_g')::numeric,(p_log->>'carbs_g')::numeric,(p_log->>'fat_g')::numeric,stamp)
  on conflict(id) do nothing returning id into inserted_id;
  if inserted_id is not null then
    insert into public.food_history(user_id,food_key,food,last_logged_at,log_count) values(owner_id,p_food_key,p_food,stamp,1)
    on conflict(user_id,food_key) do update set
      food = case when excluded.last_logged_at >= public.food_history.last_logged_at then excluded.food else public.food_history.food end,
      last_logged_at = greatest(excluded.last_logged_at,public.food_history.last_logged_at),
      log_count = least(public.food_history.log_count::bigint + 1,2147483647)::integer;
  end if;
end;
$$;
revoke all on function public.log_food(jsonb,text,jsonb) from public,anon;
grant execute on function public.log_food(jsonb,text,jsonb) to authenticated;
-- Reconstruct old diary history without counting already migrated logs twice.
create or replace function public.merge_food_history(p_entries jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid(); entry jsonb;
begin
  if owner_id is null then raise exception 'Sign in to restore food history' using errcode = '42501'; end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then raise exception 'Invalid food history' using errcode = '22023'; end if;
  if jsonb_array_length(p_entries) > 10000 then raise exception 'History batch too large' using errcode = '22023'; end if;
  for entry in select value from jsonb_array_elements(p_entries) loop
    if jsonb_typeof(entry) is distinct from 'object' or not public.valid_food_snapshot(entry->'food')
      or jsonb_typeof(entry->'food_key') is distinct from 'string'
      or length(entry->>'food_key') not between 1 and 10000
      or jsonb_typeof(entry->'log_count') is distinct from 'number'
      or (entry->>'log_count')::numeric not between 1 and 2147483647
      or (entry->>'log_count')::numeric <> trunc((entry->>'log_count')::numeric)
      or jsonb_typeof(entry->'last_logged_at') is distinct from 'string' then
      raise exception 'Invalid food history entry' using errcode = '22023';
    end if;
    insert into public.food_history(user_id,food_key,food,last_logged_at,log_count)
    values(owner_id,entry->>'food_key',entry->'food',(entry->>'last_logged_at')::timestamptz,(entry->>'log_count')::integer)
    on conflict(user_id,food_key) do update set
      food = case when excluded.last_logged_at >= public.food_history.last_logged_at then excluded.food else public.food_history.food end,
      last_logged_at = greatest(excluded.last_logged_at,public.food_history.last_logged_at),
      log_count = greatest(excluded.log_count,public.food_history.log_count);
  end loop;
end;
$$;
revoke all on function public.merge_food_history(jsonb) from public,anon;
grant execute on function public.merge_food_history(jsonb) to authenticated;
-- Phase 2: private hydration and atomic, once-per-week coaching.
create table if not exists public.water_logs (
 id text primary key check(length(id) between 1 and 200),
 user_id uuid not null references auth.users(id) on delete cascade,
 logged_date date not null, amount_ml integer not null check(amount_ml between 1 and 5000),
 created_at timestamptz not null default now()
);
create index if not exists water_logs_user_date_idx on public.water_logs(user_id,logged_date);
create or replace function public.valid_coach_goals(g jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare k text; n numeric;
begin
 if g is null or jsonb_typeof(g) <> 'object' then return false; end if;
 foreach k in array array['calories','protein','carbs','fat'] loop
  if jsonb_typeof(g->k) is distinct from 'number' then return false; end if;
  n := (g->>k)::numeric;
  if n < 0 or n > (case when k='calories' then 10000 else 2000 end) then return false; end if;
 end loop;
 return (g->>'calories')::numeric >= 1200;
end; $$;
revoke all on function public.valid_coach_goals(jsonb) from public,anon;
grant execute on function public.valid_coach_goals(jsonb) to authenticated;
create table if not exists public.coach_checkins (
 user_id uuid not null references auth.users(id) on delete cascade,
 week_start date not null check(extract(dow from week_start)=0), checked_date date not null,
 previous_goals jsonb not null check(public.valid_coach_goals(previous_goals)),
 goals jsonb not null check(public.valid_coach_goals(goals)),
 adjustment integer not null check(adjustment between -150 and 150),
 status text not null check(status in ('adjusted','steady','insufficient_data')),
 explanation text not null check(length(explanation) between 1 and 2000),
 primary key(user_id,week_start), check(checked_date between week_start and week_start+6)
);
alter table public.water_logs enable row level security;
alter table public.coach_checkins enable row level security;
drop policy if exists water_logs_owner on public.water_logs;
create policy water_logs_owner on public.water_logs for all to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
drop policy if exists coach_checkins_owner on public.coach_checkins;
create policy coach_checkins_owner on public.coach_checkins for select to authenticated using((select auth.uid())=user_id);
revoke all on public.water_logs,public.coach_checkins from public,anon,authenticated;
grant select,insert,update,delete on public.water_logs to authenticated;
grant select on public.coach_checkins to authenticated;
-- Definer rights restrict check-in writes to this validated transaction.
create or replace function public.apply_coach_checkin(p_checkin jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid := auth.uid(); row_data public.coach_checkins; p public.profiles; baseline numeric;
begin
 if owner_id is null then raise exception 'Sign in to check in' using errcode='42501'; end if;
 select * into p from public.profiles where id=owner_id for update;
 if not found then raise exception 'Complete your profile first'; end if;
 select * into row_data from public.coach_checkins where user_id=owner_id and week_start=(p_checkin->>'weekStart')::date;
 if not found then
  if not public.valid_coach_goals(p_checkin->'previousGoals') or not public.valid_coach_goals(p_checkin->'goals') then raise exception 'Invalid coach goals'; end if;
  if (p_checkin->'goals'->>'calories')::numeric < (case when p.sex='male' then 1500 else 1200 end)
   or (p_checkin->'goals'->>'calories')::numeric - p.daily_calorie_goal <> (p_checkin->>'adjustment')::numeric
   or abs((p_checkin->>'adjustment')::numeric) > 150
   or (p_checkin->'previousGoals'->>'calories')::numeric <> p.daily_calorie_goal then raise exception 'Coach targets changed; reload your diary'; end if;
  baseline := (case when p.body_fat_pct is not null then 370+21.6*p.weight_kg*(1-p.body_fat_pct/100) else 10*p.weight_kg+6.25*p.height_cm-5*p.age+(case when p.sex='male' then 5 else -161 end) end)*p.activity_level;
  if p_checkin->>'status'='adjusted' and ((p_checkin->'goals'->>'calories')::numeric > greatest(case when p.sex='male' then 1500 else 1200 end,baseline*1.20) or (p_checkin->'goals'->>'calories')::numeric < greatest(case when p.sex='male' then 1500 else 1200 end,baseline*0.70)) then raise exception 'Coach calories exceed the conservative TDEE range'; end if;
  if p_checkin->>'status' <> 'adjusted' and (p_checkin->>'adjustment')::numeric <> 0 then raise exception 'Invalid coach adjustment'; end if;
  insert into public.coach_checkins(user_id,week_start,checked_date,previous_goals,goals,adjustment,status,explanation) values
   (owner_id,(p_checkin->>'weekStart')::date,(p_checkin->>'date')::date,p_checkin->'previousGoals',p_checkin->'goals',(p_checkin->>'adjustment')::integer,p_checkin->>'status',p_checkin->>'explanation') returning * into row_data;
  if row_data.status='adjusted' then
   update public.profiles set daily_calorie_goal=(row_data.goals->>'calories')::integer,protein_goal_g=(row_data.goals->>'protein')::numeric,carbs_goal_g=(row_data.goals->>'carbs')::numeric,fat_goal_g=(row_data.goals->>'fat')::numeric where id=owner_id;
  end if;
 end if;
 return jsonb_build_object('weekStart',row_data.week_start,'date',row_data.checked_date,'previousGoals',row_data.previous_goals,'goals',row_data.goals,'adjustment',row_data.adjustment,'status',row_data.status,'explanation',row_data.explanation);
end; $$;
revoke all on function public.apply_coach_checkin(jsonb) from public,anon;
grant execute on function public.apply_coach_checkin(jsonb) to authenticated;
commit;
