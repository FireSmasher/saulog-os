-- The calorie wheel (30 Dec 2026): the signed-in owner may change kcal in their own row of
-- public.targets. Nothing else: no other column, no other row, no new row, no delete.
-- Safe to run twice.
begin;
revoke update on public.targets from anon, authenticated;
grant update (kcal, updated_at) on public.targets to authenticated;
drop policy if exists "targets: owner update" on public.targets;
create policy "targets: owner update" on public.targets
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
