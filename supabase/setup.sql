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

alter table public.habits add column if not exists end_on date; -- set when a habit is removed in Superset, so it stops counting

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

-- ---- The loader. Saves one client in one go: if any part fails, that client keeps their old data.
-- Only the ingest function can run it. It never touches your notes, settings or typed entries.
create or replace function public.ingest(op text, p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  cid text := p -> 'client' ->> 'id'; today date := (p ->> 'today')::date; run uuid; known boolean; part text; out jsonb := '{}'; n int;
  rec jsonb := nullif(p -> 'recovery_window', 'null'); hab jsonb := nullif(p -> 'habit_window', 'null');
begin
  if op = 'start' then
    update public.sync_runs set status = 'failed', finished_at = now() where status = 'running' and started_at < now() - interval '3 hours';
    insert into public.sync_runs (status) values ('running') returning id into run;
    -- Your thresholds, start dates and confirmed sessions, so the job counts flags the way the dashboard does. No names, no health data.
    return jsonb_build_object('run', run, 'config', jsonb_build_object(
      'settings', (select coalesce(jsonb_object_agg(key, value), '{}') from public.app_settings where jsonb_typeof(value) = 'number'),
      'starts', (select coalesce(jsonb_object_agg(client_id, data -> 'starts'), '{}') from public.client_settings where data ? 'starts'),
      'confirms', (select coalesce(jsonb_object_agg(key, value), '{}') from public.confirms),
      'habits', (select coalesce(jsonb_object_agg(id, start_on), '{}') from public.habits)));
  elsif op = 'finish' then
    update public.sync_runs set status = p ->> 'status', finished_at = now(), clients = (p ->> 'clients')::int, errors = coalesce(p -> 'errors', '[]')
    where id = (p ->> 'run')::uuid and status = 'running';
    get diagnostics n = row_count;
    if n = 0 then raise exception 'no such run'; end if;
    return jsonb_build_object('saved', true);
  elsif op is distinct from 'client' or cid is null or today is null then raise exception 'bad request';
  end if;

  if exists (select 1 from public.removed_clients where client_id = cid) then return jsonb_build_object('skipped', true); end if;
  if p -> 'client' ->> 'status' = 'archived' then -- leaves the dashboard, keeps everything else
    update public.clients set status = 'archived', updated_at = now() where id = cid;
    return case when found then jsonb_build_object('client', 1) else jsonb_build_object('skipped', true) end;
  end if;
  foreach part in array array['programs','planned','done','activities','habits','habit_days','readiness','recovery','checkins','connections','body','flags'] loop
    if exists (select 1 from jsonb_array_elements(coalesce(p -> part, '[]')) r where r ->> 'client_id' is distinct from cid) then raise exception 'a row belongs to another client'; end if;
  end loop;

  known := exists (select 1 from public.clients where id = cid);
  insert into public.clients (id, name, status, is_self, joined_on, superset_url, injury, experience, goal_text)
  select cid, c.name, c.status, coalesce(c.is_self, false), c.joined_on, c.superset_url, c.injury, c.experience, c.goal_text from jsonb_populate_record(null::public.clients, p -> 'client') c
  on conflict (id) do update set name = excluded.name, status = excluded.status, joined_on = excluded.joined_on, superset_url = excluded.superset_url,
    is_self = public.clients.is_self or excluded.is_self, injury = excluded.injury, experience = excluded.experience, goal_text = excluded.goal_text, updated_at = now();
  if p -> 'programs' is null then return jsonb_build_object('client', 1); end if; -- invited: nothing else to save yet

  insert into public.programs select * from jsonb_populate_recordset(null::public.programs, p -> 'programs')
  on conflict (id) do update set name = excluded.name, kind = excluded.kind, assigned_on = excluded.assigned_on, start_on = excluded.start_on, start_source = excluded.start_source, problem = excluded.problem;
  -- A program taken away keeps its past sessions and loses its future ones.
  delete from public.sessions_planned where client_id = cid and (date >= today or program_id in (select r ->> 'id' from jsonb_array_elements(p -> 'programs') r));
  insert into public.sessions_planned select * from jsonb_populate_recordset(null::public.sessions_planned, p -> 'planned');
  delete from public.programs g where g.client_id = cid and g.id not in (select r ->> 'id' from jsonb_array_elements(p -> 'programs') r)
    and not exists (select 1 from public.sessions_planned s where s.program_id = g.id);

  delete from public.sessions_done where client_id = cid and (completed_at at time zone 'Australia/Sydney')::date >= (p ->> 'done_from')::date
    and id not in (select r ->> 'id' from jsonb_array_elements(p -> 'done') r);
  insert into public.sessions_done select * from jsonb_populate_recordset(null::public.sessions_done, p -> 'done')
  on conflict (id) do update set planned_id = coalesce(excluded.planned_id, public.sessions_done.planned_id), title = excluded.title, kind = excluded.kind,
    duration_min = excluded.duration_min, difficulty = excluded.difficulty, comment = excluded.comment, exercises = excluded.exercises;

  if rec is not null then
    delete from public.activities where client_id = cid and date between (rec ->> 'from')::date and (rec ->> 'to')::date;
    delete from public.recovery_days where client_id = cid and source <> 'superset' and date between (rec ->> 'from')::date and (rec ->> 'to')::date;
  else update public.connections set status = 'not_shared' where client_id = cid;
  end if;
  delete from public.recovery_days where client_id = cid and source = 'superset' and date between (hab ->> 'from')::date and (hab ->> 'to')::date;
  insert into public.activities select * from jsonb_populate_recordset(null::public.activities, p -> 'activities');
  insert into public.recovery_days select * from jsonb_populate_recordset(null::public.recovery_days, p -> 'recovery');
  insert into public.connections select * from jsonb_populate_recordset(null::public.connections, p -> 'connections')
  on conflict (client_id, source) do update set label = excluded.label, status = excluded.status, last_data_on = greatest(public.connections.last_data_on, excluded.last_data_on);

  -- A habit's start date is set once. On a client already here, a new habit starts the day it is first seen.
  insert into public.habits (id, client_id, title, goal_value, goal_unit, start_on, weekdays, times_per_week)
  select h.id, h.client_id, h.title, h.goal_value, h.goal_unit, case when known then today else h.start_on end, h.weekdays, h.times_per_week
  from jsonb_populate_recordset(null::public.habits, p -> 'habits') h
  on conflict (id) do update set title = excluded.title, goal_value = excluded.goal_value, goal_unit = excluded.goal_unit, weekdays = excluded.weekdays, times_per_week = excluded.times_per_week, end_on = null;
  update public.habits set end_on = today where client_id = cid and end_on is null and id not in (select r ->> 'id' from jsonb_array_elements(p -> 'habits') r);
  delete from public.habit_days where client_id = cid and date between (hab ->> 'from')::date and (hab ->> 'to')::date;
  insert into public.habit_days select * from jsonb_populate_recordset(null::public.habit_days, p -> 'habit_days');

  insert into public.readiness select * from jsonb_populate_recordset(null::public.readiness, p -> 'readiness') on conflict (client_id, date) do update set score = excluded.score;
  insert into public.checkins select * from jsonb_populate_recordset(null::public.checkins, p -> 'checkins')
  on conflict (id) do update set due_on = excluded.due_on, status = excluded.status, submitted_on = excluded.submitted_on, answers = excluded.answers;
  insert into public.body_metrics (client_id, date, source, weight_kg, waist_cm) select cid, b.date, 'superset', b.weight_kg, b.waist_cm from jsonb_populate_recordset(null::public.body_metrics, p -> 'body') b
  on conflict (client_id, date, source) do update set weight_kg = excluded.weight_kg, waist_cm = excluded.waist_cm;

  -- Counts of what is now stored, so the job can check nothing went missing.
  foreach part in array array['programs','sessions_planned','sessions_done','activities','habits','habit_days','readiness','recovery_days','checkins','connections'] loop
    execute format('select count(*) from public.%I where client_id = $1', part) into n using cid;
    out := out || jsonb_build_object(part, n);
  end loop;
  select count(*) into n from public.body_metrics where client_id = cid and source = 'superset';
  out := out || jsonb_build_object('client', 1, 'body_metrics', n);

  -- Red flags: when each one first appeared and cleared. Returns how many are new. No quotes or notes are kept here.
  if p -> 'flags' is not null then
    update public.flag_history set cleared_on = today where client_id = cid and cleared_on is null and key not in (select r ->> 'key' from jsonb_array_elements(p -> 'flags') r);
    update public.flag_history set last_seen = today where client_id = cid and cleared_on is null;
    insert into public.flag_history (key, client_id, type, level, title, first_seen, last_seen)
    select r ->> 'key', cid, r ->> 'type', r ->> 'level', r ->> 'title', today, today from jsonb_array_elements(p -> 'flags') r
    where not exists (select 1 from public.flag_history h where h.client_id = cid and h.key = r ->> 'key' and h.cleared_on is null);
    get diagnostics n = row_count;
    if exists (select 1 from public.clients where id = cid and is_self) then n := 0; end if;
    out := out || jsonb_build_object('new_red', n);
  end if;
  return out;
end $$;
revoke all on function public.ingest(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest(text, jsonb) to service_role;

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

  check_name := 'Only the nightly function can run the loader';
  result := case when pg_catalog.has_function_privilege('service_role', 'public.ingest(text, jsonb)', 'execute') and not pg_catalog.has_function_privilege('anon', 'public.ingest(text, jsonb)', 'execute')
    and not pg_catalog.has_function_privilege('authenticated', 'public.ingest(text, jsonb)', 'execute') then 'PASS' else 'FAIL' end; return next;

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
