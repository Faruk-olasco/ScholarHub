-- ScholarHub CBT timing migration
-- Run this once in Supabase SQL Editor AFTER schema.sql, cbt_complete_upgrade.sql,
-- and school_password_and_teacher_portal.sql (apply this timing migration last).
-- Each scheduled session accepts NEW starts from starts_at through starts_at + 3 hours.
-- The student's duration_min clock begins at the server timestamp recorded on Start.
-- A student who started in time may finish after the shared start window closes.

begin;

-- These columns/tables are already present in the current teacher-portal setup; the
-- IF NOT EXISTS clauses also make this migration safe on older installations.
alter table public.cbt_sessions add column if not exists access_code text;
alter table public.cbt_sessions add column if not exists has_password boolean not null default false;
alter table public.cbt_sessions add column if not exists delay_result boolean not null default false;

create table if not exists public.cbt_session_locks (
  session_id       bigint primary key references public.cbt_sessions(id) on delete cascade,
  student_password text not null check (char_length(btrim(student_password)) between 2 and 64),
  updated_at       timestamptz not null default now()
);
alter table public.cbt_session_locks enable row level security;
revoke all on table public.cbt_session_locks from anon, authenticated;

-- Move any legacy access codes into the private vault before installing the trigger.
insert into public.cbt_session_locks (session_id, student_password, updated_at)
select id, btrim(access_code), now()
from public.cbt_sessions
where access_code is not null and btrim(access_code) <> ''
on conflict (session_id) do update
  set student_password = excluded.student_password,
      updated_at = excluded.updated_at;

update public.cbt_sessions
set access_code = null,
    has_password = true
where access_code is not null and btrim(access_code) <> '';

create or replace function public.trg_sync_session_lock_flag()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.cbt_sessions set has_password = true where id = new.session_id and has_password = false;
    return new;
  elsif tg_op = 'DELETE' then
    update public.cbt_sessions set has_password = false where id = old.session_id and has_password = true;
    return old;
  end if;
  return null;
end;
$$;

revoke all on function public.trg_sync_session_lock_flag() from public;
drop trigger if exists sync_session_lock_flag on public.cbt_session_locks;
create trigger sync_session_lock_flag
  after insert or delete on public.cbt_session_locks
  for each row execute function public.trg_sync_session_lock_flag();

create or replace function public.trg_vault_cbt_access_code()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cbt_session_locks (session_id, student_password, updated_at)
  values (new.id, btrim(new.access_code), now())
  on conflict (session_id) do update
    set student_password = excluded.student_password,
        updated_at = now();

  update public.cbt_sessions
  set access_code = null,
      has_password = true
  where id = new.id;

  return new;
end;
$$;

revoke all on function public.trg_vault_cbt_access_code() from public;
drop trigger if exists vault_cbt_access_code on public.cbt_sessions;
create trigger vault_cbt_access_code
  after insert or update of access_code on public.cbt_sessions
  for each row
  when (new.access_code is not null and btrim(new.access_code) <> '')
  execute function public.trg_vault_cbt_access_code();

-- One non-resettable, server-timestamped attempt per session and anonymous device.
create table if not exists public.cbt_attempts (
  session_id   bigint not null references public.cbt_sessions(id) on delete cascade,
  device_id    text not null check (char_length(btrim(device_id)) between 4 and 80),
  student_name text not null check (char_length(btrim(student_name)) between 2 and 60),
  started_at   timestamptz not null,
  duration_min int not null,
  review_min   int not null,
  question_ids bigint[] not null,
  submitted_at timestamptz,
  primary key (session_id, device_id)
);
alter table public.cbt_attempts add column if not exists duration_min int;
alter table public.cbt_attempts add column if not exists review_min int;
update public.cbt_attempts a
set duration_min = coalesce(a.duration_min, s.duration_min),
    review_min = coalesce(a.review_min, s.review_min)
from public.cbt_sessions s
where s.id = a.session_id
  and (a.duration_min is null or a.review_min is null);
alter table public.cbt_attempts alter column duration_min set not null;
alter table public.cbt_attempts alter column review_min set not null;
create index if not exists cbt_attempts_started_idx on public.cbt_attempts (started_at);
alter table public.cbt_attempts enable row level security;
revoke all on table public.cbt_attempts from anon, authenticated;

-- Private predicate used by the direct-insert fallback's RLS policy. No attempt
-- records or device identifiers are exposed to the public API.
create or replace function public.cbt_attempt_submission_allowed(p_session_id bigint, p_device_id text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.cbt_sessions s
    join public.cbt_attempts a on a.session_id = s.id
    where s.id = p_session_id
      and s.active = true
      and a.device_id = btrim(coalesce(p_device_id, ''))
      and a.started_at >= s.starts_at
      and a.started_at < s.starts_at + interval '3 hours'
      and now() <= a.started_at + (a.duration_min + 5) * interval '1 minute'
      and a.submitted_at is null
      and (s.leaderboard = true or s.exam in ('UNIV', 'SCHOOL') or s.has_password = true or s.delay_result = true)
  );
$$;
revoke all on function public.cbt_attempt_submission_allowed(bigint, text) from public;
grant execute on function public.cbt_attempt_submission_allowed(bigint, text) to anon, authenticated;

-- Record the start on the server, persist the selected question set, and return
-- the candidate's own deadline. Existing attempts resume from their original time.
create or replace function public.cbt_start_attempt(
  p_session_id   bigint,
  p_device_id    text,
  p_student_name text,
  p_password     text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess      public.cbt_sessions%rowtype;
  v_attempt   public.cbt_attempts%rowtype;
  v_saved     public.cbt_results%rowtype;
  v_pw        text;
  v_device    text;
  v_name      text;
  v_now       timestamptz := clock_timestamp();
  v_qids      bigint[];
  v_questions jsonb;
begin
  select * into v_sess
  from public.cbt_sessions
  where id = p_session_id and active = true;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'This test session was not found or is no longer active.');
  end if;

  v_device := left(btrim(coalesce(p_device_id, '')), 80);
  v_name := left(regexp_replace(btrim(coalesce(p_student_name, '')), '[[:space:]]+', ' ', 'g'), 60);
  if char_length(v_device) < 4 then
    return jsonb_build_object('ok', false, 'code', 'BAD_DEVICE', 'error', 'Could not identify this device. Please restart the app and try again.');
  end if;
  if char_length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'code', 'BAD_NAME', 'error', 'Enter your full name before starting.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw
    from public.cbt_session_locks
    where session_id = v_sess.id;

    if v_pw is null or lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object('ok', false, 'code', 'BAD_PASSWORD', 'error', 'Incorrect class password. Please check the password given by your teacher and try again.');
    end if;
  end if;

  select * into v_attempt
  from public.cbt_attempts
  where session_id = v_sess.id and device_id = v_device
  for update;

  if found then
    -- A lost response/reload never resets the candidate's original clock.
    if v_attempt.submitted_at is not null then
      select * into v_saved
      from public.cbt_results
      where session_id = v_sess.id and device_id = v_device;

      return jsonb_build_object(
        'ok', false,
        'code', 'ALREADY_SUBMITTED',
        'error', 'This device has already submitted this test. A second attempt is not available.',
        'student_name', coalesce(v_saved.student_name, v_attempt.student_name),
        'score', case when not v_sess.delay_result then v_saved.score else null end,
        'total', v_saved.total,
        'used_sec', v_saved.used_sec,
        'delayed', v_sess.delay_result,
        'submitted_at', v_attempt.submitted_at,
        'review_until', v_attempt.started_at + (v_attempt.duration_min + v_attempt.review_min) * interval '1 minute',
        'server_now', v_now
      );
    end if;

    if v_attempt.started_at < v_sess.starts_at
       or v_attempt.started_at >= v_sess.starts_at + interval '3 hours' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_ATTEMPT', 'error', 'This attempt was not started inside the allowed window.', 'server_now', v_now);
    end if;

    if v_now >= v_attempt.started_at + v_attempt.duration_min * interval '1 minute' then
      return jsonb_build_object(
        'ok', false,
        'code', 'TIME_EXPIRED',
        'error', 'The time for this device’s attempt has expired.',
        'started_at', v_attempt.started_at,
        'ends_at', v_attempt.started_at + v_attempt.duration_min * interval '1 minute',
        'server_now', v_now
      );
    end if;
  else
    if v_now < v_sess.starts_at then
      return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'error', 'This test has not opened yet.', 'server_now', v_now);
    end if;
    if v_now >= v_sess.starts_at + interval '3 hours' then
      return jsonb_build_object('ok', false, 'code', 'WINDOW_CLOSED', 'error', 'The 3-hour start window has closed. You can no longer begin this test.', 'server_now', v_now);
    end if;

    -- Balance random selection across topics, then keep the same set on resume.
    with per_topic as (
      select id,
             row_number() over (partition by coalesce(topic, 'General') order by random()) as topic_rank
      from public.cbt_questions
      where session_id = v_sess.id
    ), chosen as (
      select id,
             row_number() over (order by topic_rank, random()) as sort_order
      from per_topic
      order by topic_rank, random()
      limit greatest(1, least(coalesce(v_sess.n_questions, 40), 200))
    )
    select array_agg(id order by sort_order) into v_qids
    from chosen;

    if coalesce(cardinality(v_qids), 0) = 0 then
      return jsonb_build_object('ok', false, 'code', 'NO_QUESTIONS', 'error', 'Questions are not available for this session yet.', 'server_now', v_now);
    end if;

    insert into public.cbt_attempts (session_id, device_id, student_name, started_at, duration_min, review_min, question_ids)
    values (v_sess.id, v_device, v_name, v_now, v_sess.duration_min, v_sess.review_min, v_qids)
    on conflict (session_id, device_id) do nothing;

    select * into v_attempt
    from public.cbt_attempts
    where session_id = v_sess.id and device_id = v_device
    for update;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'START_FAILED', 'error', 'Could not record the exam start. Please try again.');
    end if;
    if v_attempt.submitted_at is not null then
      return jsonb_build_object('ok', false, 'code', 'ALREADY_SUBMITTED', 'error', 'This device has already submitted this test.');
    end if;
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'topic', q.topic,
      'passage', q.passage,
      'image', q.image,
      'question', q.question,
      'a', q.a,
      'b', q.b,
      'c', q.c,
      'd', q.d,
      'answer', case when v_sess.delay_result then null else q.answer end,
      'explanation', case when v_sess.delay_result then null else q.explanation end
    ) order by array_position(v_attempt.question_ids, q.id)
  ) into v_questions
  from public.cbt_questions q
  where q.session_id = v_sess.id
    and q.id = any(v_attempt.question_ids);

  if coalesce(jsonb_array_length(v_questions), 0) = 0 then
    return jsonb_build_object('ok', false, 'code', 'NO_QUESTIONS', 'error', 'Questions for this attempt are no longer available.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'student_name', v_attempt.student_name,
    'started_at', v_attempt.started_at,
    'ends_at', v_attempt.started_at + v_attempt.duration_min * interval '1 minute',
    'review_until', v_attempt.started_at + (v_attempt.duration_min + v_attempt.review_min) * interval '1 minute',
    'server_now', v_now,
    'duration_min', v_attempt.duration_min,
    'delay_result', v_sess.delay_result,
    'questions', coalesce(v_questions, '[]'::jsonb)
  );
end;
$$;
revoke all on function public.cbt_start_attempt(bigint, text, text, text) from public;
grant execute on function public.cbt_start_attempt(bigint, text, text, text) to anon, authenticated;

-- Retrieve this candidate's questions only for a submitted attempt whose teacher
-- has released the answers, and only while that candidate's correction period is open.
create or replace function public.cbt_get_attempt_questions(
  p_session_id bigint,
  p_device_id  text,
  p_password   text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess     public.cbt_sessions%rowtype;
  v_attempt  public.cbt_attempts%rowtype;
  v_pw       text;
  v_questions jsonb;
  v_now      timestamptz := clock_timestamp();
begin
  select * into v_sess
  from public.cbt_sessions
  where id = p_session_id and active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'This test session was not found.');
  end if;

  select * into v_attempt
  from public.cbt_attempts
  where session_id = v_sess.id
    and device_id = left(btrim(coalesce(p_device_id, '')), 80);
  if not found or v_attempt.submitted_at is null then
    return jsonb_build_object('ok', false, 'code', 'NO_SUBMITTED_ATTEMPT', 'error', 'No submitted attempt was found for this device.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw
    from public.cbt_session_locks
    where session_id = v_sess.id;
    if v_pw is null or lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object('ok', false, 'code', 'BAD_PASSWORD', 'error', 'The class password could not be verified.');
    end if;
  end if;

  if v_sess.delay_result then
    return jsonb_build_object('ok', false, 'code', 'NOT_RELEASED', 'error', 'The teacher has not released answers yet.', 'server_now', v_now);
  end if;
  if v_now >= v_attempt.started_at + (v_attempt.duration_min + v_attempt.review_min) * interval '1 minute' then
    return jsonb_build_object('ok', false, 'code', 'REVIEW_CLOSED', 'error', 'The correction window has closed.', 'server_now', v_now);
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'topic', q.topic,
      'passage', q.passage,
      'image', q.image,
      'question', q.question,
      'a', q.a,
      'b', q.b,
      'c', q.c,
      'd', q.d,
      'answer', q.answer,
      'explanation', q.explanation
    ) order by array_position(v_attempt.question_ids, q.id)
  ) into v_questions
  from public.cbt_questions q
  where q.session_id = v_sess.id
    and q.id = any(v_attempt.question_ids);

  return jsonb_build_object(
    'ok', true,
    'delay_result', false,
    'started_at', v_attempt.started_at,
    'ends_at', v_attempt.started_at + v_attempt.duration_min * interval '1 minute',
    'review_until', v_attempt.started_at + (v_attempt.duration_min + v_attempt.review_min) * interval '1 minute',
    'server_now', v_now,
    'questions', coalesce(v_questions, '[]'::jsonb)
  );
end;
$$;
revoke all on function public.cbt_get_attempt_questions(bigint, text, text) from public;
grant execute on function public.cbt_get_attempt_questions(bigint, text, text) to anon, authenticated;

-- Keep the existing question-unlock RPC usable for older app builds, but enforce
-- the new shared 3-hour start window there too. New builds use cbt_start_attempt.
create or replace function public.cbt_unlock_questions(
  p_session_id bigint,
  p_password   text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sess      public.cbt_sessions%rowtype;
  v_pw        text;
  v_questions jsonb;
  v_now       timestamptz := clock_timestamp();
begin
  select * into v_sess
  from public.cbt_sessions
  where id = p_session_id and active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'This test session was not found.');
  end if;

  if v_now < v_sess.starts_at then
    return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'error', 'This test has not opened yet.');
  end if;
  if v_now >= v_sess.starts_at + interval '3 hours' then
    return jsonb_build_object('ok', false, 'code', 'WINDOW_CLOSED', 'error', 'The 3-hour start window has closed.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw from public.cbt_session_locks where session_id = v_sess.id;
    if v_pw is null or lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object('ok', false, 'code', 'BAD_PASSWORD', 'error', 'Incorrect class password. Please check with your teacher and try again.');
    end if;
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'topic', q.topic,
      'passage', q.passage,
      'image', q.image,
      'question', q.question,
      'a', q.a,
      'b', q.b,
      'c', q.c,
      'd', q.d,
      'answer', case when v_sess.delay_result then null else q.answer end,
      'explanation', case when v_sess.delay_result then null else q.explanation end
    ) order by q.id
  ) into v_questions
  from public.cbt_questions q
  where q.session_id = v_sess.id;

  return jsonb_build_object(
    'ok', true,
    'delay_result', v_sess.delay_result,
    'questions', coalesce(v_questions, '[]'::jsonb)
  );
end;
$$;
grant execute on function public.cbt_unlock_questions(bigint, text) to anon, authenticated;

-- All question delivery now goes through a server-side RPC (and the legacy RPC
-- above is still gated by the 3-hour window). The direct read is restricted to
-- public, unlocked sessions while their start window is open.
drop policy if exists "public read live cbt_questions" on public.cbt_questions;
create policy "public read live cbt_questions" on public.cbt_questions
  for select using (
    exists (
      select 1 from public.cbt_sessions s
      where s.id = cbt_questions.session_id
        and s.active = true
        and s.has_password = false
        and s.delay_result = false
        and now() >= s.starts_at
        and now() < s.starts_at + interval '3 hours'
    )
  );

-- The RPC is authoritative for new timed attempts. Preserve a bounded legacy
-- submission path for previously installed app builds while the update rolls out.
create or replace function public.cbt_submit_result(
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
  v_sess       public.cbt_sessions%rowtype;
  v_attempt    public.cbt_attempts%rowtype;
  v_pw         text;
  v_name       text;
  v_dev        text;
  v_score      int;
  v_total      int;
  v_used       int;
  v_now        timestamptz := clock_timestamp();
  v_saved      public.cbt_results%rowtype;
  v_has_attempt boolean := false;
begin
  select * into v_sess
  from public.cbt_sessions
  where id = p_session_id and active = true;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Session not found.');
  end if;

  v_dev := left(btrim(coalesce(p_device_id, '')), 80);
  v_name := left(regexp_replace(btrim(coalesce(p_student_name, '')), '[[:space:]]+', ' ', 'g'), 60);
  if char_length(v_name) < 2 or char_length(v_dev) < 4 then
    return jsonb_build_object('ok', false, 'error', 'Candidate name and device are required.');
  end if;

  if v_sess.has_password then
    select student_password into v_pw from public.cbt_session_locks where session_id = v_sess.id;
    if v_pw is null or lower(btrim(coalesce(p_password, ''))) <> lower(btrim(v_pw)) then
      return jsonb_build_object('ok', false, 'error', 'Invalid class password.');
    end if;
  end if;

  select * into v_attempt
  from public.cbt_attempts
  where session_id = v_sess.id and device_id = v_dev
  for update;
  v_has_attempt := found;

  if v_has_attempt then
    -- Make retries idempotent after the server has already recorded a score.
    if v_attempt.submitted_at is not null then
      select * into v_saved from public.cbt_results where session_id = v_sess.id and device_id = v_dev;
      if found then
        return jsonb_build_object(
          'ok', true,
          'delayed', v_sess.delay_result,
          'score', case when not v_sess.delay_result then v_saved.score else null end,
          'total', v_saved.total,
          'used_sec', v_saved.used_sec,
          'submitted_at', v_saved.submitted_at
        );
      end if;
      return jsonb_build_object('ok', false, 'error', 'This attempt has already been submitted.');
    end if;

    if v_attempt.started_at < v_sess.starts_at
       or v_attempt.started_at >= v_sess.starts_at + interval '3 hours'
       or v_now < v_attempt.started_at
       or v_now > v_attempt.started_at + (v_attempt.duration_min + 5) * interval '1 minute' then
      return jsonb_build_object('ok', false, 'error', 'The submission window for this individual attempt has closed.');
    end if;

    if coalesce(cardinality(p_question_ids), 0) <> coalesce(cardinality(v_attempt.question_ids), 0)
       or not (p_question_ids <@ v_attempt.question_ids)
       or not (v_attempt.question_ids <@ p_question_ids) then
      return jsonb_build_object('ok', false, 'error', 'The submitted question set does not match this attempt.');
    end if;
    v_name := v_attempt.student_name;
  else
    -- Compatibility for app builds from before this migration: their local timer
    -- is not server-recorded, but they cannot begin outside the 3-hour window.
    if v_now < v_sess.starts_at
       or v_now > v_sess.starts_at + interval '3 hours' + (v_sess.duration_min + 15) * interval '1 minute' then
      return jsonb_build_object('ok', false, 'error', 'Submission window for this test has closed.');
    end if;
  end if;

  -- Grade from the server's question bank whenever question IDs are supplied.
  if p_question_ids is not null and coalesce(array_length(p_question_ids, 1), 0) > 0 then
    select
      count(*)::int,
      count(*) filter (
        where upper(btrim(coalesce(p_answers ->> q.id::text, ''))) = q.answer
      )::int
    into v_total, v_score
    from public.cbt_questions q
    where q.session_id = v_sess.id
      and q.id = any(p_question_ids);
  else
    v_total := coalesce(p_total, 0);
    v_score := coalesce(p_score, 0);
  end if;

  if v_total <= 0 or v_total > 200 or v_score < 0 or v_score > v_total then
    return jsonb_build_object('ok', false, 'error', 'Invalid score payload.');
  end if;

  v_used := least(14400, (case when v_has_attempt then v_attempt.duration_min else v_sess.duration_min end) * 60, greatest(1, coalesce(p_used_sec, 1)));

  if v_sess.leaderboard or v_sess.exam in ('UNIV', 'SCHOOL') or v_sess.has_password or v_sess.delay_result then
    insert into public.cbt_results (
      session_id, exam, school, subject, student_name, device_id, score, total, used_sec
    ) values (
      v_sess.id, v_sess.exam, v_sess.school, v_sess.subject, v_name, v_dev, v_score, v_total, v_used
    )
    on conflict (session_id, device_id) do nothing;

    select * into v_saved
    from public.cbt_results
    where session_id = v_sess.id and device_id = v_dev;

    if found then
      v_score := v_saved.score;
      v_total := v_saved.total;
    end if;
  end if;

  if v_has_attempt then
    update public.cbt_attempts
    set submitted_at = coalesce(submitted_at, v_now)
    where session_id = v_sess.id and device_id = v_dev;
  end if;

  if v_sess.delay_result then
    return jsonb_build_object('ok', true, 'delayed', true, 'total', v_total);
  end if;

  return jsonb_build_object('ok', true, 'delayed', false, 'score', v_score, 'total', v_total);
end;
$$;
revoke all on function public.cbt_submit_result(bigint, text, text, int, text, jsonb, bigint[], int, int) from public;
grant execute on function public.cbt_submit_result(bigint, text, text, int, text, jsonb, bigint[], int, int) to anon, authenticated;

-- Allow the direct-insert fallback only for a valid, server-recorded attempt.
drop policy if exists cbt_results_insert on public.cbt_results;
create policy cbt_results_insert on public.cbt_results
  for insert to anon, authenticated
  with check (public.cbt_attempt_submission_allowed(session_id, device_id));

-- If a legacy client inserts directly after using the fallback, close its attempt.
create or replace function public.cbt_mark_attempt_submitted()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.cbt_attempts
  set submitted_at = coalesce(submitted_at, new.submitted_at)
  where session_id = new.session_id and device_id = new.device_id;
  return new;
end;
$$;
revoke all on function public.cbt_mark_attempt_submitted() from public;
drop trigger if exists cbt_mark_attempt_submitted on public.cbt_results;
create trigger cbt_mark_attempt_submitted
  after insert on public.cbt_results
  for each row execute function public.cbt_mark_attempt_submitted();

notify pgrst, 'reload schema';
commit;
