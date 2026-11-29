-- Tipsligan: kör detta en gång i Supabase (SQL Editor → New query → Run).
create table if not exists public.tips (
  league text not null check (char_length(league) between 4 and 40),
  name text not null check (char_length(name) between 1 and 30),
  race_id text not null check (char_length(race_id) < 40),
  picks jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (league, name, race_id)
);
alter table public.tips enable row level security;
-- Alla med ligans länk får läsa, tippa och ändra sina tips.
drop policy if exists "läsa" on public.tips;
drop policy if exists "tippa" on public.tips;
drop policy if exists "ändra" on public.tips;
create policy "läsa" on public.tips for select to anon using (true);
create policy "tippa" on public.tips for insert to anon with check (true);
create policy "ändra" on public.tips for update to anon using (true) with check (true);
grant select, insert, update on public.tips to anon;
-- Databasen sätter tiden för varje tips, så att ingen kan tippa efter start.
create or replace function public.tips_stamp() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists tips_stamp on public.tips;
create trigger tips_stamp before insert or update on public.tips for each row execute function public.tips_stamp();
