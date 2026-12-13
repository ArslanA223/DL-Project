-- SafeSite AI: complete database setup.
-- Paste this whole file into Supabase Dashboard > SQL Editor > New query > Run.
-- It is safe to run again (everything is "if not exists" / "or replace").

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.workers (
  id           uuid primary key default gen_random_uuid(),
  employee_id  text not null unique,
  name         text not null,
  is_demo      boolean not null default false,
  created_at   timestamptz not null default now()
);

-- ArcFace embeddings (biometric data). Readable ONLY with the secret key:
-- RLS is enabled and there are deliberately NO policies for clients.
create table if not exists public.worker_embeddings (
  worker_id     uuid primary key references public.workers(id) on delete cascade,
  embedding     jsonb not null,            -- 512 floats, L2-normalised
  num_samples   integer not null,
  self_sim_min  real,                      -- spread of the enrolment captures
  model         text not null default 'insightface/buffalo_l (ArcFace r50)',
  updated_at    timestamptz not null default now()
);

create table if not exists public.attendance (
  id           uuid primary key default gen_random_uuid(),
  worker_id    uuid not null references public.workers(id) on delete cascade,
  date         date not null,              -- local site date (computed by the gateway)
  check_in_at  timestamptz not null default now(),
  similarity   real,                       -- cosine similarity of the match
  is_demo      boolean not null default false,
  unique (worker_id, date)
);

create table if not exists public.violations (
  id             uuid primary key default gen_random_uuid(),
  type           text not null check (type in ('NO_HELMET', 'NO_VEST')),
  confidence     real,
  worker_id      uuid references public.workers(id) on delete set null,
  snapshot_path  text,                     -- object path in the violation-snapshots bucket
  source         text not null default 'webcam' check (source in ('webcam', 'upload', 'demo')),
  box            jsonb,                    -- [x1, y1, x2, y2] in the analysed frame
  frame_w        integer,
  frame_h        integer,
  detected_at    timestamptz not null default now(),
  is_demo        boolean not null default false
);
-- for databases created by an earlier version of this file
alter table public.violations add column if not exists box jsonb;
alter table public.violations add column if not exists frame_w integer;
alter table public.violations add column if not exists frame_h integer;
create index if not exists violations_detected_at_idx on public.violations (detected_at desc);

create table if not exists public.reports (
  id           uuid primary key default gen_random_uuid(),
  report_date  date not null,
  model        text not null,
  stats        jsonb not null,             -- the exact numbers sent to the LLM
  content      jsonb not null,             -- { summary, key_risks[], recommendations[] }
  raw_text     text,
  created_at   timestamptz not null default now()
);
create index if not exists reports_date_idx on public.reports (report_date desc, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security: enabled on every table
-- Clients (publishable/anon key + signed-in user) may only SELECT.
-- All inserts/updates/deletes go through the local gateway with the secret key,
-- which bypasses RLS.
-- ---------------------------------------------------------------------------

alter table public.workers           enable row level security;
alter table public.worker_embeddings enable row level security;
alter table public.attendance        enable row level security;
alter table public.violations        enable row level security;
alter table public.reports           enable row level security;

drop policy if exists "authenticated can read workers"    on public.workers;
drop policy if exists "authenticated can read attendance" on public.attendance;
drop policy if exists "authenticated can read violations" on public.violations;
drop policy if exists "authenticated can read reports"    on public.reports;

create policy "authenticated can read workers"    on public.workers    for select to authenticated using (true);
create policy "authenticated can read attendance" on public.attendance for select to authenticated using (true);
create policy "authenticated can read violations" on public.violations for select to authenticated using (true);
create policy "authenticated can read reports"    on public.reports    for select to authenticated using (true);
-- worker_embeddings: intentionally no policies at all.

-- Belt and braces: strip table privileges the client roles do not need.
revoke all on public.worker_embeddings from anon, authenticated;
revoke insert, update, delete on public.workers, public.attendance, public.violations, public.reports from anon, authenticated;

-- Explicit grants. Newer Supabase projects no longer grant table access to the
-- API roles automatically, so without these even the secret key gets
-- "permission denied". RLS above still decides which rows a client sees.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.workers, public.attendance, public.violations, public.reports to authenticated;
grant select, insert, update, delete on public.workers, public.worker_embeddings, public.attendance,
  public.violations, public.reports to service_role;

-- ---------------------------------------------------------------------------
-- Storage: PRIVATE bucket for violation snapshots
-- The gateway uploads with the secret key. Signed-in users may read objects
-- (needed to create signed URLs from the browser); nobody else can.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('violation-snapshots', 'violation-snapshots', false)
on conflict (id) do update set public = false;

drop policy if exists "authenticated can read violation snapshots" on storage.objects;
create policy "authenticated can read violation snapshots"
  on storage.objects for select to authenticated
  using (bucket_id = 'violation-snapshots');

-- ---------------------------------------------------------------------------
-- Demo data helpers (called by the gateway's "Load demo data" button and by seed.sql)
-- Only the secret key (service_role) may execute them.
-- ---------------------------------------------------------------------------

create or replace function public.clear_demo_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.violations where is_demo;
  delete from public.attendance where is_demo;
  delete from public.workers    where is_demo;
$$;

create or replace function public.load_demo_data(p_tz text default 'UTC')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone p_tz)::date;
  day_start timestamptz := (today::timestamp at time zone p_tz);
  w record;
  n_workers int; n_att int; n_viol int;
begin
  perform public.clear_demo_data();

  insert into public.workers (employee_id, name, is_demo) values
    ('DEMO-001', 'Demo Worker A', true),
    ('DEMO-002', 'Demo Worker B', true),
    ('DEMO-003', 'Demo Worker C', true),
    ('DEMO-004', 'Demo Worker D', true),
    ('DEMO-005', 'Demo Worker E', true);

  -- Today: A, B, C, D checked in; E is absent.
  insert into public.attendance (worker_id, date, check_in_at, similarity, is_demo)
  select id, today, day_start + make_interval(hours => 8, mins => m), null, true
  from (values ('DEMO-001', 2), ('DEMO-002', 11), ('DEMO-003', 25), ('DEMO-004', 47)) as v(emp, m)
  join public.workers on workers.employee_id = v.emp;

  -- Yesterday: everyone except D.
  insert into public.attendance (worker_id, date, check_in_at, similarity, is_demo)
  select id, today - 1, day_start - interval '1 day' + make_interval(hours => 8, mins => m), null, true
  from (values ('DEMO-001', 5), ('DEMO-002', 9), ('DEMO-003', 14), ('DEMO-005', 31)) as v(emp, m)
  join public.workers on workers.employee_id = v.emp;

  -- Today's violations (no snapshots for demo rows). worker null = unattributed.
  insert into public.violations (type, confidence, worker_id, source, detected_at, is_demo)
  select v.type, v.conf, wk.id, 'demo', day_start + make_interval(hours => v.h, mins => v.m), true
  from (values
    ('NO_HELMET', 0.81, 'DEMO-002', 9, 12),
    ('NO_HELMET', 0.77, 'DEMO-002', 9, 40),
    ('NO_VEST',   0.72, 'DEMO-003', 10, 5),
    ('NO_HELMET', 0.88, null,       10, 50),
    ('NO_VEST',   0.69, 'DEMO-001', 11, 20),
    ('NO_HELMET', 0.84, 'DEMO-004', 13, 3),
    ('NO_VEST',   0.75, 'DEMO-003', 14, 30),
    ('NO_HELMET', 0.79, null,       15, 15)
  ) as v(type, conf, emp, h, m)
  left join public.workers wk on wk.employee_id = v.emp;

  -- Yesterday's violations, so the history views have more than one day.
  insert into public.violations (type, confidence, worker_id, source, detected_at, is_demo)
  select v.type, v.conf, wk.id, 'demo', day_start - interval '1 day' + make_interval(hours => v.h, mins => v.m), true
  from (values
    ('NO_HELMET', 0.83, 'DEMO-005', 9, 30),
    ('NO_VEST',   0.70, 'DEMO-001', 12, 10),
    ('NO_HELMET', 0.86, 'DEMO-002', 16, 45)
  ) as v(type, conf, emp, h, m)
  left join public.workers wk on wk.employee_id = v.emp;

  select count(*) into n_workers from public.workers    where is_demo;
  select count(*) into n_att     from public.attendance where is_demo;
  select count(*) into n_viol    from public.violations where is_demo;
  return jsonb_build_object('workers', n_workers, 'attendance', n_att, 'violations', n_viol, 'date', today);
end;
$$;

revoke execute on function public.load_demo_data(text) from public, anon, authenticated;
revoke execute on function public.clear_demo_data()    from public, anon, authenticated;
grant  execute on function public.load_demo_data(text) to service_role;
grant  execute on function public.clear_demo_data()    to service_role;
