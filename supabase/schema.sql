-- ScholarHub — Supabase schema. Paste this whole file into Supabase → SQL Editor → Run.

create table if not exists scholarships (
  id            text primary key,
  title         text not null,
  url           text not null,
  source        text,
  summary       text,
  published     timestamptz,
  deadline      date,
  countries     text default '',
  regions       text default '',
  levels        text default '',
  fields        text default '',
  funding       text default '',
  tier          text default 'aggregator',
  first_seen    timestamptz default now(),
  last_seen     timestamptz default now()
);
create index if not exists scholarships_deadline_idx on scholarships (deadline);
create index if not exists scholarships_first_seen_idx on scholarships (first_seen desc);
create index if not exists scholarships_tier_idx on scholarships (tier);
create index if not exists scholarships_regions_idx on scholarships using gin (to_tsvector('simple', regions));
create index if not exists scholarships_search_idx on scholarships using gin (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(summary,'')));

create table if not exists sources (
  id            bigserial primary key,
  name          text unique not null,
  url           text not null,
  kind          text default 'rss',        -- rss | html | brave
  tier          text default 'aggregator', -- official | aggregator | search
  enabled       boolean default true,
  last_run      timestamptz,
  last_status   text,
  last_count    int default 0,
  etag          text,
  last_modified text,
  checks        int default 0,
  changes       int default 0
);

create table if not exists runs (
  id          bigserial primary key,
  started     timestamptz default now(),
  finished    timestamptz,
  new_items   int default 0,
  total_items int default 0,
  notes       text
);

create table if not exists subscribers (
  id        bigserial primary key,
  channel   text not null,          -- email | telegram
  address   text not null,
  keywords  text default '',
  level     text default '',
  country   text default '',
  created   timestamptz default now(),
  unique (channel, address)
);

-- Row Level Security: the app uses the public "anon" key, so lock everything down except what it needs.
alter table scholarships enable row level security;
alter table sources      enable row level security;
alter table runs         enable row level security;
alter table subscribers  enable row level security;

drop policy if exists "public read scholarships" on scholarships;
create policy "public read scholarships" on scholarships for select using (true);

drop policy if exists "public read runs" on runs;
create policy "public read runs" on runs for select using (true);

drop policy if exists "public subscribe" on subscribers;
create policy "public subscribe" on subscribers for insert with check (true);
-- (sources are written only by the crawler, which uses the service_role key and bypasses RLS)

-- Handy view for the app's stats
create or replace view app_stats as
select
  (select count(*) from scholarships)                                                        as total,
  (select count(*) from scholarships where deadline is null or deadline >= current_date)      as active,
  (select count(*) from scholarships where deadline between current_date and current_date + 14) as closing_soon,
  (select count(*) from scholarships where tier = 'official')                                 as official,
  (select count(distinct source) from scholarships)                                           as publishers,
  (select max(finished) from runs)                                                            as last_run;
grant select on app_stats to anon, authenticated;

-- Auto-delete listings whose deadline passed more than 30 days ago (keeps the table lean). Run by crawler too.
create or replace function purge_expired() returns void language sql as $$
  delete from scholarships where deadline is not null and deadline < current_date - 30;
$$;

-- Links queued from the app (Admin → "Pull from link"); processed by the next crawl / manual run.
create table if not exists pull_requests (
  id             bigserial primary key,
  url            text not null,
  save_as_source boolean default true,
  deep           boolean default false,
  status         text default 'pending',   -- pending | done | error
  found          int, new_items int, error text,
  created        timestamptz default now(),
  processed      timestamptz
);
alter table pull_requests enable row level security;
drop policy if exists "app can queue links" on pull_requests;
create policy "app can queue links" on pull_requests for insert with check (true);
drop policy if exists "app can read queue" on pull_requests;
create policy "app can read queue" on pull_requests for select using (true);

-- ---------- CBT Practice (JAMB, WAEC & NECO) ----------
create table if not exists app_settings (
  key   text primary key,
  value text not null
);

create table if not exists cbt_notices (
  id         bigserial primary key,
  exam       text,                    -- NULL = general notice; or 'JAMB' | 'WAEC' | 'NECO' | 'POST_UTME' | 'UNIV' | 'SCHOOL'
  school     text,                    -- optional school/university filter for school-specific notices
  body       text not null,
  active     boolean default true,
  created_at timestamptz default now()
);

create table if not exists cbt_sessions (
  id           bigserial primary key,
  exam         text not null check (exam in ('JAMB', 'WAEC', 'NECO', 'POST_UTME', 'UNIV', 'SCHOOL')),
  school       text,                  -- NULL for JAMB/WAEC/NECO; exact school/university name for POST_UTME / UNIV / SCHOOL
  access_code  text,                  -- NULL = free/open; optional class code if a school requests restricted entry
  subject      text not null,
  starts_at    timestamptz not null,
  duration_min int not null default 40,
  review_min   int not null default 30,
  n_questions  int not null default 40,
  leaderboard  boolean not null default false, -- true = generate 16-hour Top 10 leaderboard for this subject
  has_password boolean not null default false,
  delay_result boolean not null default false,
  active       boolean default true,
  created_at   timestamptz default now()
);
alter table cbt_sessions add column if not exists has_password boolean not null default false;
alter table cbt_sessions add column if not exists delay_result boolean not null default false;
create index if not exists cbt_sessions_starts_idx on cbt_sessions (starts_at);
create index if not exists cbt_sessions_exam_idx   on cbt_sessions (exam, active, starts_at);
create index if not exists cbt_sessions_school_idx on cbt_sessions (exam, school, starts_at);

create table if not exists cbt_questions (
  id          bigserial primary key,
  session_id  bigint not null references cbt_sessions(id) on delete cascade,
  topic       text not null default 'General',
  passage     text,
  image       text,
  question    text not null,
  a           text not null,
  b           text not null,
  c           text not null,
  d           text not null,
  answer      text not null check (answer in ('A', 'B', 'C', 'D')),
  explanation text
);
create index if not exists cbt_questions_session_idx on cbt_questions (session_id);

create table if not exists cbt_tips (
  id      bigserial primary key,
  exam    text not null,
  subject text not null,
  topic   text not null,
  tip     text not null
);
create unique index if not exists cbt_tips_exam_subject_topic_idx on cbt_tips (exam, subject, topic);

alter table app_settings  enable row level security;
alter table cbt_notices   enable row level security;
alter table cbt_sessions  enable row level security;
alter table cbt_questions enable row level security;
alter table cbt_tips      enable row level security;

drop policy if exists "public read app_settings" on app_settings;
create policy "public read app_settings" on app_settings for select using (true);

drop policy if exists "public read cbt_notices" on cbt_notices;
create policy "public read cbt_notices" on cbt_notices for select using (active = true);

drop policy if exists "public read cbt_sessions" on cbt_sessions;
create policy "public read cbt_sessions" on cbt_sessions for select using (active = true);

drop policy if exists "public read live cbt_questions" on cbt_questions;
create policy "public read live cbt_questions" on cbt_questions for select using (
  exists (
    select 1 from cbt_sessions s
    where s.id = cbt_questions.session_id
      and s.active = true
      and s.has_password = false
      and s.delay_result = false
      and now() >= s.starts_at
      and now() < s.starts_at + interval '3 hours'
  )
);

drop policy if exists "public read cbt_tips" on cbt_tips;
create policy "public read cbt_tips" on cbt_tips for select using (true);

grant select on app_settings, cbt_notices, cbt_sessions, cbt_questions, cbt_tips to anon, authenticated;

create or replace view cbt_now as select now() as t;
grant select on cbt_now to anon, authenticated;

create or replace function purge_old_cbt() returns void language sql as $$
  delete from cbt_sessions where starts_at < now() - interval '8 days';
$$;
