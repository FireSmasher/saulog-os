-- Saulog OS: one line per day for the evening alerts (25 Dec 2026). Safe to run more than once.
-- Written by the dashboard on Edwin's Mac (service key), read by the nudge function.
-- He may read his own lines; no crew policy, so nobody else can. No write policy on purpose.
create table if not exists public.streak_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  moved boolean not null default false,
  reel boolean not null default false,
  free smallint,
  days integer not null default 0, -- his streak by the one rule: moved and a reel
  primary key (user_id, date)
);
alter table public.streak_days enable row level security;
drop policy if exists "streak_days: owner select" on public.streak_days;
create policy "streak_days: owner select" on public.streak_days
  for select to authenticated using (auth.uid() = user_id);
revoke all on public.streak_days from anon, authenticated;
grant select on public.streak_days to authenticated;
grant select, insert, update, delete on public.streak_days to service_role;
