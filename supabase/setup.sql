-- LKDN Performance: database setup.
-- Paste all of this into the SQL Editor of the lkdn-performance project and press Run.
-- Safe to run again: it never deletes your data. It stops if the project isn't empty or isn't ours.

do $$
declare strangers text; people int;
begin
  select string_agg(tablename, ', ') into strangers from pg_tables
  where schemaname = 'public' and tablename not in (
    'clients','programs','sessions_planned','sessions_done','activities','habits','habit_days','readiness','recovery_days',
    'checkins','connections','sync_runs','flag_history','body_metrics','nutrition_days','nutrition_targets','client_settings',
    'nutrition_weeks','notes','actions','flag_actions','confirms','reviews','preferences','app_settings','removed_clients');
  if strangers is not null then raise exception 'STOPPED, nothing changed. This project already has other tables (%). Check you are in lkdn-performance.', strangers; end if;
  select count(*) into people from auth.users;
  if people <> 1 then raise exception 'STOPPED, nothing changed. Expected exactly 1 login under Authentication > Users, found %.', people; end if;
end $$;

-- Only one person, signed in with two-factor, ever passes this test.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
do $$
begin
  execute format($f$create or replace function private.is_coach() returns boolean language sql stable set search_path = '' as
    $b$ select coalesce((select auth.uid()) = %L::uuid and (select auth.jwt()) ->> 'aal' = 'aal2', false) $b$ $f$, (select id from auth.users));
end $$;
revoke all on function private.is_coach() from public, anon;
grant execute on function private.is_coach() to authenticated;

-- ---- Synced from Superset. The dashboard can read these but not change them.
create table if not exists public.clients (
  id text primary key, name text not null, status text not null default 'active' check (status in ('active','invited','manual','archived')),
  is_self boolean not null default false, joined_on date, superset_url text, injury text, experience text, goal_text text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.programs (
  id text primary key, client_id text not null references public.clients on delete cascade, name text not null, kind text,
  assigned_on date, start_on date, start_source text, problem text);
create table if not exists public.sessions_planned (
  id text primary key, client_id text not null references public.clients on delete cascade, program_id text references public.programs on delete cascade,
  date date not null, title text not null, kind text not null);
create table if not exists public.sessions_done (
  id text primary key, client_id text not null references public.clients on delete cascade, planned_id text,
  completed_at timestamptz not null, title text not null, kind text not null, duration_min numeric, difficulty text, comment text,
  exercises jsonb not null default '[]');
create table if not exists public.activities (
  id text primary key, client_id text not null references public.clients on delete cascade, date date not null, type text, minutes numeric,
  km numeric, avg_hr numeric, device text, source text not null);
create table if not exists public.habits (
  id text primary key, client_id text not null references public.clients on delete cascade, title text not null, goal_value numeric, goal_unit text,
  start_on date, weekdays int[], times_per_week int);
create table if not exists public.habit_days (
  client_id text not null references public.clients on delete cascade, habit_id text not null references public.habits on delete cascade,
  date date not null, completed boolean, value numeric, logged_by text, primary key (habit_id, date));
create table if not exists public.readiness (
  client_id text not null references public.clients on delete cascade, date date not null, score numeric not null, primary key (client_id, date));
create table if not exists public.recovery_days (
  client_id text not null references public.clients on delete cascade, date date not null, source text not null, steps numeric, sleep_h numeric,
  resting_hr numeric, hrv numeric, active_kcal numeric, primary key (client_id, date, source));
create table if not exists public.checkins (
  id text primary key, client_id text not null references public.clients on delete cascade, due_on date not null, status text not null,
  submitted_on date, answers jsonb not null default '[]');
create table if not exists public.connections (
  client_id text not null references public.clients on delete cascade, source text not null, label text, status text not null, last_data_on date,
  primary key (client_id, source));
create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(), status text not null check (status in ('running','ok','partial','failed')),
  started_at timestamptz not null default now(), finished_at timestamptz, clients int, errors jsonb not null default '[]');
create table if not exists public.flag_history (
  id uuid primary key default gen_random_uuid(), key text not null, client_id text not null references public.clients on delete cascade, type text not null,
  level text not null, title text not null, evidence text, first_seen date not null, last_seen date not null, cleared_on date);

-- ---- Shared: synced rows and your own rows sit side by side, told apart by source.
create table if not exists public.body_metrics (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, date date not null, source text not null,
  weight_kg numeric check (weight_kg between 30 and 250), waist_cm numeric check (waist_cm between 40 and 200),
  created_at timestamptz not null default now(), unique (client_id, date, source));
create table if not exists public.nutrition_days (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, date date not null, source text not null,
  kcal numeric check (kcal >= 0), protein numeric check (protein >= 0), carbs numeric check (carbs >= 0), fat numeric check (fat >= 0),
  created_at timestamptz not null default now(), unique (client_id, date, source));
create table if not exists public.nutrition_targets (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, start_on date not null, source text not null,
  kcal numeric not null, protein numeric not null, carbs numeric, fat numeric,
  created_at timestamptz not null default now(), unique (client_id, start_on, source));

-- ---- Yours. The nightly refresh never writes here.
create table if not exists public.client_settings (client_id text primary key references public.clients on delete cascade, data jsonb not null default '{}');
create table if not exists public.nutrition_weeks (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, date date not null,
  kcal numeric, protein numeric, carbs numeric, fat numeric, created_at timestamptz not null default now(), unique (client_id, date));
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, date date not null, text text not null,
  created_at timestamptz not null default now());
create table if not exists public.actions (
  id uuid primary key default gen_random_uuid(), client_id text not null references public.clients on delete cascade, text text not null, due_on date not null,
  done boolean not null default false, created_at timestamptz not null default now());
create table if not exists public.flag_actions (key text primary key, client_id text not null references public.clients on delete cascade, value jsonb not null);
create table if not exists public.confirms (key text primary key, client_id text not null references public.clients on delete cascade, value jsonb not null);
create table if not exists public.reviews (key text primary key, client_id text not null references public.clients on delete cascade, value jsonb not null);
create table if not exists public.preferences (key text primary key, client_id text not null references public.clients on delete cascade, value jsonb not null);
create table if not exists public.app_settings (key text primary key, value jsonb not null);
create table if not exists public.removed_clients (client_id text primary key, removed_at timestamptz not null default now()); -- so a deleted client never syncs back

create index if not exists planned_client on public.sessions_planned (client_id, date);
create index if not exists done_client on public.sessions_done (client_id, completed_at);
create index if not exists activities_client on public.activities (client_id, date);
create index if not exists habit_days_client on public.habit_days (client_id, date);
create index if not exists flag_history_client on public.flag_history (client_id, first_seen);

-- ---- Security. Signed out: no access at all. Signed in: only is_coach() sees rows.
do $$
declare t text;
  mine text[] := array['client_settings','nutrition_weeks','notes','actions','flag_actions','confirms','reviews','preferences','app_settings','removed_clients'];
  shared text[] := array['body_metrics','nutrition_days','nutrition_targets'];
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t); -- the nightly function only
    execute format('drop policy if exists coach_read on public.%I', t);
    execute format('create policy coach_read on public.%I for select to authenticated using ((select private.is_coach()))', t);
    execute format('drop policy if exists coach_add on public.%I', t);
    execute format('drop policy if exists coach_edit on public.%I', t);
    execute format('drop policy if exists coach_remove on public.%I', t);
    if t = any (mine) then
      execute format('grant insert, update, delete on public.%I to authenticated', t);
      execute format('create policy coach_add on public.%I for insert to authenticated with check ((select private.is_coach()))', t);
      execute format('create policy coach_edit on public.%I for update to authenticated using ((select private.is_coach())) with check ((select private.is_coach()))', t);
      execute format('create policy coach_remove on public.%I for delete to authenticated using ((select private.is_coach()))', t);
    elsif t = any (shared) then -- only rows you typed, never a synced one
      execute format('grant insert, update, delete on public.%I to authenticated', t);
      execute format('create policy coach_add on public.%I for insert to authenticated with check ((select private.is_coach()) and source = ''coach'')', t);
      execute format('create policy coach_edit on public.%I for update to authenticated using ((select private.is_coach()) and source = ''coach'') with check ((select private.is_coach()) and source = ''coach'')', t);
      execute format('create policy coach_remove on public.%I for delete to authenticated using ((select private.is_coach()) and source = ''coach'')', t);
    end if;
  end loop;
  -- Clients: add manual ones, delete any.
  grant insert, delete on public.clients to authenticated;
  create policy coach_add on public.clients for insert to authenticated with check ((select private.is_coach()) and status = 'manual');
  create policy coach_remove on public.clients for delete to authenticated using ((select private.is_coach()));
end $$;

-- ---- Self-check. Acts as each kind of visitor against one temporary row, then removes it.
create or replace function private.security_check() returns table (check_name text, result text) language plpgsql set search_path = '' as $$
declare coach uuid := (select id from auth.users order by created_at limit 1); n int; t text; bad int := 0; who record;
begin
  select count(*) into n from pg_catalog.pg_tables where schemaname = 'public';
  check_name := 'Tables created'; result := case when n = 26 then 'PASS (26)' else 'FAIL (' || n || ')' end; return next;
  select count(*) into n from pg_catalog.pg_tables where schemaname = 'public' and not rowsecurity;
  check_name := 'Row security on every table'; result := case when n = 0 then 'PASS' else 'FAIL' end; return next;
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' loop
    if pg_catalog.has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete') then bad := bad + 1; end if;
  end loop;
  check_name := 'Signed-out visitors have no access'; result := case when bad = 0 then 'PASS' else 'FAIL' end; return next;

  insert into public.clients (id, name, status) values ('setup-check', 'Setup check', 'active');
  for who in select * from (values
    ('A different account sees nothing', gen_random_uuid(), 'aal2', 0),
    ('Your password alone, without two-factor, sees nothing', coach, 'aal1', 0),
    ('You, with two-factor, can see data', coach, 'aal2', 1)) v(label, uid, aal, want) loop
    perform pg_catalog.set_config('request.jwt.claims', json_build_object('sub', who.uid, 'role', 'authenticated', 'aal', who.aal)::text, true);
    perform pg_catalog.set_config('request.jwt.claim.sub', who.uid::text, true);
    perform pg_catalog.set_config('role', 'authenticated', true);
    select count(*) into n from public.clients where id = 'setup-check';
    perform pg_catalog.set_config('role', 'none', true);
    check_name := who.label; result := case when n = who.want then 'PASS' else 'FAIL' end; return next;
  end loop;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  delete from public.clients where id = 'setup-check';
end $$;
revoke all on function private.security_check() from public, anon, authenticated;

notify pgrst, 'reload schema';
select * from private.security_check();
