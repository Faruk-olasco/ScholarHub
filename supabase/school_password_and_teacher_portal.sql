-- ============================================================================
-- ScholarHub — Passworded School/University CBT + Teacher Score Sheet Portal
-- Paste this ENTIRE file into Supabase -> SQL Editor -> Run.
--
-- What this script sets up (100% safe to re-run; preserves live WAEC & JAMB!):
--   1. True server-side Class Password protection (`cbt_session_locks` +
--      `has_password` flag). Even typing a password into `cbt_sessions.access_code`
--      automatically vaults it privately and hides it from public network traffic!
--   2. Default instant student score + corrections (`delay_result = false`),
--      PLUS optional `delay_result = true` when a school wants scores held back
--      and released later with one click on the Teacher Portal.
--   3. Teacher PIN Score Sheet Portal (`cbt_teacher_pins` + secure RPCs) so
--      schools can view, filter by subject/class, print PDF, or download
--      Excel/CSV score sheets directly at `/results/`.
--   4. Smart Retention Policy:
--      - Public JAMB / WAEC / NECO / Post-UTME leaderboards auto-wipe in 16 hours
--      - School (`SCHOOL`) & University (`UNIV`) score sheets stay for 14 days
--   5. Ready-to-demo passworded test under 'ScholarHub Demo Secondary School':
--      - Student Password:  DEMO2026
--      - Teacher PIN:       TEACH-DEMO-2026
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) Add non-secret flags to `cbt_sessions` (safe for `select=*` on v1.5.5+)
-- ----------------------------------------------------------------------------
alter table cbt_sessions add column if not exists access_code  text;
alter table cbt_sessions add column if not exists has_password boolean not null default false;
alter table cbt_sessions add column if not exists delay_result boolean not null default false;

-- ----------------------------------------------------------------------------
-- 2) Private Vault Tables (RLS locked: `anon` can NEVER read passwords or PINs)
-- ----------------------------------------------------------------------------
create table if not exists cbt_session_locks (
  session_id       bigint primary key references cbt_sessions(id) on delete cascade,
  student_password text not null check (char_length(btrim(student_password)) between 2 and 64),
  updated_at       timestamptz not null default now()
);
alter table cbt_session_locks enable row level security;
revoke all on table cbt_session_locks from anon, authenticated;

create table if not exists cbt_teacher_pins (
  id           bigserial primary key,
  pin          text not null unique check (char_length(btrim(pin)) between 4 and 64),
  exam         text not null default 'SCHOOL' check (exam in ('SCHOOL', 'UNIV', 'POST_UTME', 'JAMB', 'WAEC', 'NECO')),
  school       text not null check (char_length(btrim(school)) >= 2),
  session_id   bigint references cbt_sessions(id) on delete cascade, -- NULL = all subjects for this school; or specific session_id
  teacher_name text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists cbt_teacher_pins_lookup_idx
  on cbt_teacher_pins (upper(btrim(pin))) where active = true;
create index if not exists cbt_teacher_pins_school_idx
  on cbt_teacher_pins (exam, lower(btrim(school)));
alter table cbt_teacher_pins enable row level security;
revoke all on table cbt_teacher_pins from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) Automatic Password Vault Triggers
--    (Any password placed in `cbt_sessions.access_code` via SQL or Table Editor
--     is immediately moved into `cbt_session_locks` and cleared from `cbt_sessions`!)
-- ----------------------------------------------------------------------------
create or replace function trg_sync_session_lock_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (TG_OP = 'INSERT') then
    update cbt_sessions set has_password = true where id = NEW.session_id and has_password = false;
    return NEW;
  elsif (TG_OP = 'DELETE') then
    update cbt_sessions set has_password = false where id = OLD.session_id and has_password = true;
    return OLD;
  end if;
  return null;
end;
$$;

drop trigger if exists sync_session_lock_flag on cbt_session_locks;
create trigger sync_session_lock_flag
  after insert or delete on cbt_session_locks
  for each row execute function trg_sync_session_lock_flag();

create or replace function trg_vault_cbt_access_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into cbt_session_locks (session_id, student_password, updated_at)
  values (NEW.id, btrim(NEW.access_code), now())
  on conflict (session_id) do update
    set student_password = excluded.student_password,
        updated_at = now();

  update cbt_sessions
  set access_code = null,
      has_password = true
  where id = NEW.id;

  return NEW;
end;
$$;

drop trigger if exists vault_cbt_access_code on cbt_sessions;
create trigger vault_cbt_access_code
  after insert or update of access_code on cbt_sessions
  for each row
  when (NEW.access_code is not null and btrim(NEW.access_code) <> '')
  execute function trg_vault_cbt_access_code();

-- Vault any pre-existing `access_code` values if present
insert into cbt_session_locks (session_id, student_password)
select id, btrim(access_code)
from cbt_sessions
where access_code is not null and btrim(access_code) <> ''
on conflict (session_id) do update set student_password = excluded.student_password;

update cbt_sessions
set access_code = null, has_password = true
where access_code is not null and btrim(access_code) <> '';

-- ----------------------------------------------------------------------------
-- 4) Lock `cbt_questions` RLS for Passworded / Delayed Sessions + Unlock RPC
-- ----------------------------------------------------------------------------
drop policy if exists "public read live cbt_questions" on cbt_questions;
create policy "public read live cbt_questions" on cbt_questions
  for select using (
    exists (
      select 1 from cbt_sessions s
      where s.id = cbt_questions.session_id
        and s.active = true
        and s.has_password = false
        and s.delay_result = false
        and now() >= s.starts_at - interval '2 minutes'
        and now() <= s.starts_at + (s.duration_min + s.review_min + 5) * interval '1 minute'
    )
  );

create or replace function cbt_unlock_questions(
  p_session_id bigint,
  p_password   text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess cbt_sessions%rowtype;
  v_pw   text;
  v_qs   jsonb;
begin
  select * into v_sess
  from cbt_sessions
  where id = p_session_id and active = true;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'This test session was not found.');
  end if;

  if now() < v_sess.starts_at - interval '2 minutes'
     or now() > v_sess.starts_at + (v_sess.duration_min + v_sess.review_min + 5) * interval '1 minute' then
    return jsonb_build_object('ok', false, 'code', 'CLOSED', 'error', 'This test window is not currently open.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw
    from cbt_session_locks
    where session_id = v_sess.id;

    if v_pw is not null and lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object(
        'ok', false,
        'code', 'BAD_PASSWORD',
        'error', 'Incorrect class password. Please check the password given by your teacher and try again.'
      );
    end if;
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id',          q.id,
      'topic',       q.topic,
      'passage',     q.passage,
      'image',       q.image,
      'question',    q.question,
      'a',           q.a,
      'b',           q.b,
      'c',           q.c,
      'd',           q.d,
      'answer',      case when v_sess.delay_result then null else q.answer end,
      'explanation', case when v_sess.delay_result then null else q.explanation end
    ) order by q.id
  ) into v_qs
  from cbt_questions q
  where q.session_id = v_sess.id;

  return jsonb_build_object(
    'ok',           true,
    'delay_result', v_sess.delay_result,
    'questions',    coalesce(v_qs, '[]'::jsonb)
  );
end;
$$;

grant execute on function cbt_unlock_questions(bigint, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5) Secure Result Submission + Fix v1.5.5 Leaderboard RLS (`ON CONFLICT`)
--    Why leaderboards showed empty on v1.5.5:
--    v1.5.5 sends `Prefer: resolution=ignore-duplicates` (`ON CONFLICT DO NOTHING`),
--    which PostgreSQL 15+ blocks with 42501 unless `anon` also has column-level
--    SELECT on `(session_id, device_id)` + a SELECT RLS policy on `cbt_results`!
-- ----------------------------------------------------------------------------
revoke select on table cbt_results from anon, authenticated;
grant insert on table cbt_results to anon, authenticated;
grant select (id, session_id, device_id, submitted_at) on table cbt_results to anon, authenticated;
grant usage, select on sequence cbt_results_id_seq to anon, authenticated;

drop policy if exists cbt_results_conflict_select on cbt_results;
create policy cbt_results_conflict_select on cbt_results
  for select to anon, authenticated
  using (true);

drop policy if exists cbt_results_insert on cbt_results;
create policy cbt_results_insert on cbt_results
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from cbt_sessions s
      where s.id = cbt_results.session_id
        and s.active = true
        and s.has_password = false
        and (s.leaderboard = true or s.exam in ('UNIV', 'SCHOOL'))
        and now() >= s.starts_at - interval '2 minutes'
        and now() <= s.starts_at + (s.duration_min + 10) * interval '1 minute'
    )
  );

drop view if exists cbt_leaderboard;
create view cbt_leaderboard as
  select
    r.session_id,
    r.exam,
    r.school,
    r.subject,
    r.student_name,
    r.score,
    r.total,
    r.used_sec,
    r.submitted_at
  from cbt_results r
  join cbt_sessions s on s.id = r.session_id
  where s.active = true
    and s.leaderboard = true
    and s.delay_result = false
    and (
      (r.exam not in ('SCHOOL', 'UNIV') and r.submitted_at >= now() - interval '16 hours')
      or (r.exam in ('SCHOOL', 'UNIV') and r.submitted_at >= now() - interval '14 days')
    );

grant select on cbt_leaderboard to anon, authenticated;

create or replace function cbt_submit_result(
  p_session_id   bigint,
  p_student_name text,
  p_device_id    text,
  p_used_sec     int,
  p_password     text     default null,
  p_answers      jsonb    default null,
  p_question_ids bigint[] default null,
  p_score        int      default null,
  p_total        int      default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess    cbt_sessions%rowtype;
  v_pw      text;
  v_name    text;
  v_dev     text;
  v_score   int;
  v_total   int;
  v_used    int;
  v_saved   cbt_results%rowtype;
begin
  select * into v_sess
  from cbt_sessions
  where id = p_session_id and active = true;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Session not found.');
  end if;

  if now() < v_sess.starts_at - interval '2 minutes'
     or now() > v_sess.starts_at + (v_sess.duration_min + 15) * interval '1 minute' then
    return jsonb_build_object('ok', false, 'error', 'Submission window for this test has closed.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw
    from cbt_session_locks
    where session_id = v_sess.id;

    if v_pw is not null and lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object('ok', false, 'error', 'Invalid class password.');
    end if;
  end if;

  v_name := left(regexp_replace(btrim(coalesce(p_student_name, '')), '\s+', ' ', 'g'), 60);
  v_dev  := left(btrim(coalesce(p_device_id, '')), 80);
  v_used := least(14400, greatest(1, coalesce(p_used_sec, 1)));

  if char_length(v_name) < 2 or char_length(v_dev) < 4 then
    return jsonb_build_object('ok', false, 'error', 'Candidate name is required.');
  end if;

  -- Server-side grading whenever question IDs are supplied
  if p_question_ids is not null and coalesce(array_length(p_question_ids, 1), 0) > 0 then
    select
      count(*)::int,
      count(*) filter (
        where upper(btrim(coalesce(p_answers ->> q.id::text, ''))) = q.answer
      )::int
    into v_total, v_score
    from cbt_questions q
    where q.session_id = v_sess.id
      and q.id = any(p_question_ids);
  else
    v_total := coalesce(p_total, 0);
    v_score := coalesce(p_score, 0);
  end if;

  if v_total <= 0 or v_total > 200 or v_score < 0 or v_score > v_total then
    return jsonb_build_object('ok', false, 'error', 'Invalid score payload.');
  end if;

  if v_sess.leaderboard or v_sess.exam in ('SCHOOL', 'UNIV') or v_sess.has_password or v_sess.delay_result then
    insert into cbt_results (
      session_id, exam, school, subject, student_name, device_id, score, total, used_sec
    ) values (
      v_sess.id, v_sess.exam, v_sess.school, v_sess.subject, v_name, v_dev, v_score, v_total, v_used
    )
    on conflict (session_id, device_id) do nothing;

    select * into v_saved
    from cbt_results
    where session_id = v_sess.id and device_id = v_dev;

    if found then
      v_score := v_saved.score;
      v_total := v_saved.total;
    end if;
  end if;

  if v_sess.delay_result then
    return jsonb_build_object('ok', true, 'delayed', true, 'total', v_total);
  end if;

  return jsonb_build_object('ok', true, 'delayed', false, 'score', v_score, 'total', v_total);
end;
$$;

grant execute on function cbt_submit_result(bigint, text, text, int, text, jsonb, bigint[], int, int) to anon, authenticated;

create or replace function cbt_my_result(
  p_session_id bigint,
  p_device_id  text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess cbt_sessions%rowtype;
  v_res  cbt_results%rowtype;
begin
  select * into v_sess from cbt_sessions where id = p_session_id and active = true;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_res
  from cbt_results
  where session_id = p_session_id and device_id = btrim(coalesce(p_device_id, ''));

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  if v_sess.delay_result then
    return jsonb_build_object(
      'ok',           true,
      'delayed',      true,
      'student_name', v_res.student_name,
      'total',        v_res.total,
      'used_sec',     v_res.used_sec,
      'submitted_at', v_res.submitted_at
    );
  end if;

  return jsonb_build_object(
    'ok',           true,
    'delayed',      false,
    'student_name', v_res.student_name,
    'score',        v_res.score,
    'total',        v_res.total,
    'used_sec',     v_res.used_sec,
    'submitted_at', v_res.submitted_at
  );
end;
$$;

grant execute on function cbt_my_result(bigint, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) Teacher Score Sheet Portal RPCs (`/results/`)
-- ----------------------------------------------------------------------------
create or replace function cbt_teacher_portal(p_pin text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pin      cbt_teacher_pins%rowtype;
  v_sessions jsonb;
  v_results  jsonb;
begin
  select * into v_pin
  from cbt_teacher_pins
  where active = true
    and upper(btrim(pin)) = upper(btrim(coalesce(p_pin, '')))
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok',    false,
      'error', 'Invalid or inactive Teacher PIN. Please verify your PIN with ScholarHub.'
    );
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id',           s.id,
      'subject',      s.subject,
      'starts_at',    s.starts_at,
      'duration_min', s.duration_min,
      'review_min',   s.review_min,
      'n_questions',  s.n_questions,
      'has_password', s.has_password,
      'delay_result', s.delay_result,
      'leaderboard',  s.leaderboard,
      'participants', (
        select count(*)::int from cbt_results r where r.session_id = s.id
      )
    ) order by s.starts_at desc
  ) into v_sessions
  from cbt_sessions s
  where s.active = true
    and s.exam = v_pin.exam
    and lower(btrim(coalesce(s.school, ''))) = lower(btrim(v_pin.school))
    and (v_pin.session_id is null or s.id = v_pin.session_id)
    and s.starts_at >= now() - interval '14 days';

  select jsonb_agg(
    jsonb_build_object(
      'id',           r.id,
      'session_id',   r.session_id,
      'subject',      r.subject,
      'student_name', r.student_name,
      'score',        r.score,
      'total',        r.total,
      'used_sec',     r.used_sec,
      'submitted_at', r.submitted_at
    ) order by r.score desc, r.used_sec asc, r.submitted_at asc
  ) into v_results
  from cbt_results r
  join cbt_sessions s on s.id = r.session_id
  where s.active = true
    and s.exam = v_pin.exam
    and lower(btrim(coalesce(s.school, ''))) = lower(btrim(v_pin.school))
    and (v_pin.session_id is null or s.id = v_pin.session_id)
    and r.submitted_at >= now() - interval '14 days';

  return jsonb_build_object(
    'ok',                true,
    'exam',              v_pin.exam,
    'school',            v_pin.school,
    'teacher_name',      coalesce(v_pin.teacher_name, 'School Assessment Officer'),
    'scoped_session_id', v_pin.session_id,
    'retention_days',    14,
    'server_now',        now(),
    'sessions',          coalesce(v_sessions, '[]'::jsonb),
    'results',           coalesce(v_results, '[]'::jsonb)
  );
end;
$$;

grant execute on function cbt_teacher_portal(text) to anon, authenticated;

create or replace function cbt_teacher_set_delay(
  p_pin          text,
  p_session_id   bigint,
  p_delay_result boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pin  cbt_teacher_pins%rowtype;
  v_sess cbt_sessions%rowtype;
begin
  select * into v_pin
  from cbt_teacher_pins
  where active = true
    and upper(btrim(pin)) = upper(btrim(coalesce(p_pin, '')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid Teacher PIN.');
  end if;

  select * into v_sess
  from cbt_sessions
  where id = p_session_id
    and active = true
    and exam = v_pin.exam
    and lower(btrim(coalesce(school, ''))) = lower(btrim(v_pin.school))
    and (v_pin.session_id is null or id = v_pin.session_id);

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Session does not belong to this Teacher PIN.');
  end if;

  update cbt_sessions
  set delay_result = coalesce(p_delay_result, false)
  where id = v_sess.id;

  return jsonb_build_object(
    'ok',           true,
    'session_id',   v_sess.id,
    'delay_result', coalesce(p_delay_result, false)
  );
end;
$$;

grant execute on function cbt_teacher_set_delay(text, bigint, boolean) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7) Smart Auto-Cleanup: 16h for Public Leaderboards · 14 Days for SCHOOL/UNIV
-- ----------------------------------------------------------------------------
create or replace function trg_purge_expired_cbt_results() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from cbt_results
  where (exam not in ('SCHOOL', 'UNIV') and submitted_at < now() - interval '16 hours')
     or (exam in ('SCHOOL', 'UNIV')     and submitted_at < now() - interval '14 days');
  return null;
end;
$$;

drop trigger if exists purge_cbt_results_16h on cbt_results;
create trigger purge_cbt_results_16h
  after insert on cbt_results
  for each statement
  execute function trg_purge_expired_cbt_results();

create or replace function purge_old_cbt() returns void
language sql security definer set search_path = public as $$
  delete from cbt_results
  where (exam not in ('SCHOOL', 'UNIV') and submitted_at < now() - interval '16 hours')
     or (exam in ('SCHOOL', 'UNIV')     and submitted_at < now() - interval '14 days');

  delete from cbt_sessions
  where (exam not in ('SCHOOL', 'UNIV') and starts_at < now() - interval '8 days')
     or (exam in ('SCHOOL', 'UNIV')     and starts_at < now() - interval '14 days');
$$;

create or replace function purge_expired() returns void
language sql security definer set search_path = public as $$
  delete from scholarships where deadline is not null and deadline < current_date - 30;

  delete from cbt_results
  where (exam not in ('SCHOOL', 'UNIV') and submitted_at < now() - interval '16 hours')
     or (exam in ('SCHOOL', 'UNIV')     and submitted_at < now() - interval '14 days');

  delete from cbt_sessions
  where (exam not in ('SCHOOL', 'UNIV') and starts_at < now() - interval '8 days')
     or (exam in ('SCHOOL', 'UNIV')     and starts_at < now() - interval '14 days');
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'purge-cbt-results-16h',
      '15 * * * *',
      $cron$delete from public.cbt_results where (exam not in ('SCHOOL', 'UNIV') and submitted_at < now() - interval '16 hours') or (exam in ('SCHOOL', 'UNIV') and submitted_at < now() - interval '14 days')$cron$
    );
  end if;
exception when others then
  null;
end $$;

-- ----------------------------------------------------------------------------
-- 8) Ready-to-Show Passworded School Demo
--    School:           ScholarHub Demo Secondary School
--    Student Password: DEMO2026
--    Teacher PIN:      TEACH-DEMO-2026
-- ----------------------------------------------------------------------------
delete from cbt_sessions
where exam = 'SCHOOL'
  and school = 'ScholarHub Demo Secondary School';

with new_sess as (
  insert into cbt_sessions (
    exam, school, access_code, subject, starts_at, duration_min, review_min, n_questions, leaderboard, delay_result, active
  )
  values (
    'SCHOOL',
    'ScholarHub Demo Secondary School',
    'DEMO2026',                          -- Automatically vaulted & locked!
    'SS2 Mathematics & Civic Assessment (Password Demo)',
    date_trunc('minute', now()) - interval '1 minute',
    180,                                 -- Live for 3 hours from when you run this SQL so you can test right away
    60,
    6,
    false,                               -- Private to Teacher Score Sheet (students still see their own score & corrections!)
    false,                               -- false = student sees score & corrections immediately; true = delayed until Teacher releases
    true
  )
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Algebra', NULL::text, NULL::text, 'Solve for x: 5x − 7 = 2x + 8.', '3', '5', '7', '15', 'B', '5x − 2x = 8 + 7 => 3x = 15 => x = 5.'),
    ('Geometry', NULL, NULL, 'Two angles are supplementary. If one of them is 68°, find the other angle.', '22°', '112°', '122°', '292°', 'B', 'Supplementary angles add up to 180°: 180° − 68° = 112°.'),
    ('Statistics', NULL, NULL, 'Find the mode of the scores: 4, 7, 5, 7, 8, 6, 7, 5.', '5', '6', '7', '8', 'C', '7 appears three times, more frequently than any other score.'),
    ('Fractions and Percentages', NULL, NULL, 'A textbook marked at ₦4,000 is sold at a 15% discount. How much does the buyer pay?', '₦600', '₦3,400', '₦3,600', '₦3,850', 'B', '15% of 4,000 = ₦600; amount paid = 4,000 − 600 = ₦3,400.'),
    ('Civic Values', NULL, NULL, 'A traffic light showing AMBER (yellow) after green instructs motorists to _____ .', 'accelerate as fast as possible', 'prepare to stop safely behind the stop line', 'turn around immediately', 'park on the pedestrian walkway', 'B', 'Amber warns drivers to slow down and prepare to stop.'),
    ('Rule of Law', NULL, NULL, 'Which arm of government is constitutionally empowered to interpret laws and settle disputes?', 'Executive', 'Legislature', 'Judiciary', 'Press', 'C', 'The Judiciary interprets laws and adjudicates disputes.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

insert into cbt_teacher_pins (pin, exam, school, session_id, teacher_name, active)
values ('TEACH-DEMO-2026', 'SCHOOL', 'ScholarHub Demo Secondary School', null, 'Principal / Demo Teacher', true)
on conflict (pin) do update
  set exam         = excluded.exam,
      school       = excluded.school,
      session_id   = excluded.session_id,
      teacher_name = excluded.teacher_name,
      active       = true;

notify pgrst, 'reload schema';

commit;
