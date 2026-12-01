-- Workout sessions (Edwin, 1 Dec 2026: "always add it up to the cloud, every set and rep and
-- workout i do counts and needs to be seen by nippard").
-- One row per person per day: the day type, when the workout started and finished, active time
-- (paused time left out), paused time, and the exercises he added to that day.
-- Sets and reps themselves stay in workout_logs (assisted sets are minus kg there).
-- Safe to run more than once. Touches no existing table or row.
-- Run in: Supabase dashboard > SQL Editor > paste > Run.

create table if not exists public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  split text,
  started_at timestamptz,
  finished_at timestamptz,
  active_seconds integer check (active_seconds is null or active_seconds >= 0),
  paused_seconds integer check (paused_seconds is null or paused_seconds >= 0),
  added_exercises text[] not null default '{}',
  source text not null default 'saulog-next',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

alter table public.workout_sessions enable row level security;

-- Same as workout_logs: the owner reads and writes only their own rows.
drop policy if exists "workout_sessions: owner select" on public.workout_sessions;
create policy "workout_sessions: owner select" on public.workout_sessions
  for select using (auth.uid() = user_id);
drop policy if exists "workout_sessions: owner insert" on public.workout_sessions;
create policy "workout_sessions: owner insert" on public.workout_sessions
  for insert with check (auth.uid() = user_id);
drop policy if exists "workout_sessions: owner update" on public.workout_sessions;
create policy "workout_sessions: owner update" on public.workout_sessions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "workout_sessions: owner delete" on public.workout_sessions;
create policy "workout_sessions: owner delete" on public.workout_sessions
  for delete using (auth.uid() = user_id);

-- Crew read, like "workout_logs: crew select", only once social-setup.sql has made shares_crew.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'shares_crew' and pronamespace = 'public'::regnamespace) then
    execute 'drop policy if exists "workout_sessions: crew select" on public.workout_sessions';
    execute 'create policy "workout_sessions: crew select" on public.workout_sessions for select to authenticated using (public.shares_crew(user_id))';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------
-- Bodyweight (Edwin, 1 Dec 2026: "something there where I can log my weight too").
-- weight_logs already exists (one row per day). This adds an optional time and a source
-- (app, scale-photo, import) and allows more than one weigh-in a day, one per date + time.
-- Old rows keep their kg and date; their time becomes '' (no time known). Old app still works.
alter table public.weight_logs add column if not exists time text;
alter table public.weight_logs add column if not exists source text;
update public.weight_logs set time = '' where time is null;
alter table public.weight_logs alter column time set default '';
alter table public.weight_logs alter column time set not null;
alter table public.weight_logs drop constraint if exists weight_logs_user_id_date_key;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'weight_logs_user_date_time_key') then
    alter table public.weight_logs add constraint weight_logs_user_date_time_key unique (user_id, date, time);
  end if;
end $$;

-- Grants (added 1 Dec after first run: new tables get no default grants on this project).
grant select, insert, update, delete on public.workout_sessions to authenticated;
grant all on public.workout_sessions to service_role;
