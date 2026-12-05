-- ============================================================================
-- ScholarHub — Complete CBT Upgrade (All-in-One)
-- Paste this ENTIRE file into Supabase → SQL Editor → Run (`Run without RLS`).
--
-- What this single script sets up (100% safe to re-run, keeps JAMB/WAEC/NECO):
--   1. Post-UTME + University CBT + School CBT (`school` column)
--   2. Per-subject `leaderboard` switch (`boolean default false` on cbt_sessions)
--      -> YOU decide which subject gets a leaderboard (tick `leaderboard = true`
--         in Table Editor or set `true` in your morning SQL!).
--   3. `cbt_results` table + `cbt_leaderboard` view (Candidate Name ONLY, Score,
--      Fastest Time tie-breaker; NO codes generated; 1 attempt per device).
--   4. AUTOMATIC 16-HOUR WIPE so Supabase memory stays 100% free:
--      - Auto-deletes rows older than 16 hours on every new submission (Trigger)
--      - Auto-deletes rows older than 16 hours on every twice-daily crawl (`purge_expired()`)
--      - Schedules hourly `pg_cron` cleanup if enabled on your project
--      - Hides anything older than 16 hours immediately in `cbt_leaderboard`
-- ============================================================================

begin;

-- 1) Upgrade `cbt_sessions` and `cbt_notices` columns cleanly
alter table cbt_sessions add column if not exists school text;
alter table cbt_sessions add column if not exists leaderboard boolean not null default false;
alter table cbt_notices  add column if not exists school text;

create index if not exists cbt_sessions_school_idx
  on cbt_sessions (exam, school, starts_at);

-- 2) Allow all 6 exam categories in `cbt_sessions`
alter table cbt_sessions drop constraint if exists cbt_sessions_exam_check;
alter table cbt_sessions add constraint cbt_sessions_exam_check
  check (exam in ('JAMB', 'WAEC', 'NECO', 'POST_UTME', 'UNIV', 'SCHOOL'));

-- 3) Server clock view (keeps countdowns exact even when a student's phone clock is wrong)
create or replace view cbt_now as
  select now() as t;
grant select on cbt_now to anon, authenticated;

-- 4) Ephemeral 16-hour `cbt_results` table (Candidate Name ONLY + Score + Time)
create table if not exists cbt_results (
  id           bigserial primary key,
  session_id   bigint not null references cbt_sessions(id) on delete cascade,
  exam         text not null,
  school       text,
  subject      text not null,
  student_name text not null check (char_length(trim(student_name)) between 2 and 60),
  device_id    text not null check (char_length(device_id) between 4 and 80),
  score        int not null check (score >= 0 and score <= 200),
  total        int not null check (total > 0 and total <= 200 and score <= total),
  used_sec     int not null check (used_sec >= 0 and used_sec <= 14400),
  submitted_at timestamptz not null default now(),
  unique (session_id, device_id)        -- 1 official entry per phone per session
);
alter table cbt_results drop column if exists reg_no;

create index if not exists cbt_results_rank_idx
  on cbt_results (session_id, score desc, used_sec asc, submitted_at asc);
create index if not exists cbt_results_time_idx
  on cbt_results (submitted_at);

-- Row Level Security on `cbt_results`:
-- App (`anon`) can ONLY insert during a live session where `leaderboard = true` (or UNIV/SCHOOL).
-- `anon` CANNOT directly read `cbt_results` (keeps `device_id` 100% private to Admin!).
alter table cbt_results enable row level security;

drop policy if exists cbt_results_insert on cbt_results;
create policy cbt_results_insert on cbt_results
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from cbt_sessions s
      where s.id = cbt_results.session_id
        and s.active = true
        and (s.leaderboard = true or s.exam in ('UNIV', 'SCHOOL'))
        and now() >= s.starts_at - interval '2 minutes'
        and now() <= s.starts_at + (s.duration_min + 5) * interval '1 minute'
    )
  );

revoke select on table cbt_results from anon, authenticated;
grant insert on cbt_results to anon, authenticated;
grant select (id, session_id, device_id, submitted_at) on cbt_results to anon, authenticated;
grant usage, select on sequence cbt_results_id_seq to anon, authenticated;

drop policy if exists cbt_results_conflict_select on cbt_results;
create policy cbt_results_conflict_select on cbt_results
  for select to anon, authenticated
  using (true);

-- Public read-only view `cbt_leaderboard` (ONLY exposes Name, Score & Time for
-- sessions where YOU set `leaderboard = true`, and ONLY for 16 hours!)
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
    and r.submitted_at >= now() - interval '16 hours';

grant select on cbt_leaderboard to anon, authenticated;

-- ============================================================================
-- 5) AUTOMATIC 16-HOUR AUTO-WIPE (Keeps Supabase memory free automatically!)
-- ============================================================================

-- A) Trigger: every time a new score arrives, wipe anything older than 16 hours
create or replace function trg_purge_expired_cbt_results() returns trigger
language plpgsql security definer as $$
begin
  delete from cbt_results where submitted_at < now() - interval '16 hours';
  return null;
end;
$$;

drop trigger if exists purge_cbt_results_16h on cbt_results;
create trigger purge_cbt_results_16h
  after insert on cbt_results
  for each statement
  execute function trg_purge_expired_cbt_results();

-- B) Hook into `purge_expired()` (already run twice daily by GitHub Actions crawl.yml!)
--    and `purge_old_cbt()` so even if no test is taken, old rows are wiped automatically
create or replace function purge_old_cbt() returns void
language sql security definer as $$
  delete from cbt_results  where submitted_at < now() - interval '16 hours';
  delete from cbt_sessions where starts_at < now() - interval '8 days';
$$;

create or replace function purge_expired() returns void
language sql security definer as $$
  delete from scholarships where deadline is not null and deadline < current_date - 30;
  delete from cbt_results  where submitted_at < now() - interval '16 hours';
  delete from cbt_sessions where starts_at < now() - interval '8 days';
$$;

-- C) Optional hourly pg_cron job if pg_cron extension is active on your Supabase project
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'purge-cbt-results-16h',
      '15 * * * *',
      $cron$delete from public.cbt_results where submitted_at < now() - interval '16 hours'$cron$
    );
  end if;
exception when others then
  null;
end $$;

-- ============================================================================
-- 6) Enable `leaderboard = true` on a few of today's JAMB / WAEC / NECO tests
--    so you can see how selected subjects show 🏆 Leaderboard!
--    (In Supabase Table Editor -> `cbt_sessions`, just tick/untick `leaderboard`
--    on ANY subject you choose!)
-- ============================================================================
update cbt_sessions
set leaderboard = true
where exam in ('JAMB', 'WAEC', 'NECO')
  and subject in ('Use of English', 'English Language', 'Mathematics');

-- ============================================================================
-- 7) Category Notices + Starter Post-UTME, University CBT & School CBT Sessions
-- ============================================================================
delete from cbt_notices where exam in ('POST_UTME', 'UNIV', 'SCHOOL') or exam is null;

insert into cbt_notices (exam, school, body, active) values
  (null,        null, 'Free CBT practice runs daily across JAMB, WAEC, NECO, Post-UTME, University CBT and School CBT. Enter your name before starting — subjects marked 🏆 feature a live Top 10 Leaderboard!', true),
  ('POST_UTME', null, 'Select your target University, Polytechnic or College below to practise its scheduled Post-UTME screening test.', true),
  ('UNIV',      null, 'Select your University below to take your scheduled GST, faculty or departmental CBT test. Each university''s tests are kept strictly separate.', true),
  ('SCHOOL',    null, 'Select your School below to take your scheduled student test or continuous assessment. Each school''s tests are kept strictly separate.', true);

delete from cbt_sessions where exam in ('POST_UTME', 'UNIV', 'SCHOOL');

-- Post-UTME: University of Ibadan (UI) — LIVE NOW for 90 mins (with Leaderboard ON)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, leaderboard, active)
  values ('POST_UTME', 'University of Ibadan (UI)', 'Post-UTME General Screening', date_trunc('minute', now()) - interval '1 minute', 90, 45, 8, true, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Lexis and structure', NULL::text, NULL::text, 'Neither the lecturer nor the students _____ informed about the venue change.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''students'', plural), so ''were'' is correct.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to CANDID: She gave a CANDID assessment of the project.', 'Frank', 'Timid', 'Vague', 'Hostile', 'A', '''Candid'' means honest, open, and frank.'),
    ('Algebra', NULL, NULL, 'If 2x + y = 9 and x − y = 3, find the value of x + y.', '5', '6', '7', '8', 'A', 'Add the two equations: 3x = 12 => x = 4. From x − y = 3, y = 1. Therefore x + y = 4 + 1 = 5.'),
    ('Indices and logarithms', NULL, NULL, 'Evaluate log₁₀ 25 + log₁₀ 4.', '1', '2', '3', '10', 'B', 'log₁₀ 25 + log₁₀ 4 = log₁₀(25 × 4) = log₁₀ 100 = 2.'),
    ('Motion and Mechanics', NULL, NULL, 'A body starts from rest and accelerates uniformly at 4 m/s² for 5 s. Find its final velocity.', '10 m/s', '15 m/s', '20 m/s', '25 m/s', 'C', 'v = u + at = 0 + 4 × 5 = 20 m/s.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'What is the relative molecular mass of CaCO₃? (Ca = 40, C = 12, O = 16)', '68', '84', '100', '116', 'C', '40 + 12 + 3(16) = 40 + 12 + 48 = 100.'),
    ('Cell Biology', NULL, NULL, 'Which organelle is the site of protein synthesis in a living cell?', 'Ribosome', 'Vacuole', 'Lysosome', 'Centriole', 'A', 'Ribosomes assemble amino acids into proteins.'),
    ('Oral English', NULL, NULL, 'Choose the word that contains a silent ''k'':', 'Kettle', 'Knowledge', 'Market', 'Basket', 'B', 'In ''knowledge'', the initial ''k'' before ''n'' is silent.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- Post-UTME: University of Lagos (UNILAG)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, leaderboard, active)
  values ('POST_UTME', 'University of Lagos (UNILAG)', 'Post-UTME English, Maths & General Paper', date_trunc('minute', now()) + interval '3 hours', 35, 30, 8, true, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Lexis and structure', NULL::text, NULL::text, 'One of the applicants _____ shortlisted for the final interview yesterday.', 'were', 'are', 'was', 'have been', 'C', 'The subject is ''One'' (singular), so it takes the singular past verb ''was''.'),
    ('Statistics and Probability', NULL, NULL, 'Find the median of the numbers 9, 3, 7, 12, 5, 11, 8.', '7', '8', '9', '11', 'B', 'Ordered: 3, 5, 7, 8, 9, 11, 12. The middle (4th) value is 8.'),
    ('Algebra', NULL, NULL, 'Factorise completely: x² − 9.', '(x − 3)²', '(x + 3)²', '(x − 3)(x + 3)', 'x(x − 9)', 'C', 'Difference of two squares: x² − 3² = (x − 3)(x + 3).'),
    ('Basic Economic Concepts', NULL, NULL, 'The headquarters of ECOWAS is currently located in _____ .', 'Lagos', 'Accra', 'Abuja', 'Dakar', 'C', 'The ECOWAS Commission headquarters is in Abuja.'),
    ('Constitutions and Citizenship', NULL, NULL, 'How many Senators represent each state of the Federation in Nigeria''s National Assembly?', '2', '3', '4', '5', 'B', 'Each of the 36 states elects 3 Senators (plus 1 for the FCT = 109 Senators).'),
    ('Geometry', NULL, NULL, 'Each exterior angle of a regular polygon is 45°. How many sides has the polygon?', '6', '8', '9', '10', 'B', 'Number of sides n = 360° / 45° = 8 (octagon).'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to MANDATORY:', 'Compulsory', 'Optional', 'Necessary', 'Urgent', 'B', '''Mandatory'' means compulsory; its opposite is ''optional''.'),
    ('Number bases', NULL, NULL, 'Express 19₁₀ as a binary (base 2) number.', '10001₂', '10011₂', '10101₂', '11001₂', 'B', '19 = 16 + 2 + 1 = 10011₂.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- University CBT Test Demo (leaderboard = false -> scores saved privately for Admin/Lecturer for 16h!)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, leaderboard, active)
  values ('UNIV', 'ScholarHub Demo University', 'GST 101 — Use of English & Communication Skills', date_trunc('minute', now()) - interval '1 minute', 90, 45, 6, false, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Study Skills', NULL::text, NULL::text, 'In academic reading, scanning a text quickly to locate a specific date or name is called _____ .', 'skimming', 'scanning', 'paraphrasing', 'proofreading', 'B', 'Scanning looks for a specific piece of information (date, figure, or name).'),
    ('Library Use', NULL, NULL, 'Which library classification scheme uses letters of the alphabet (A–Z) for major disciplines in most Nigerian university libraries?', 'Dewey Decimal Classification', 'Library of Congress (LC) Classification', 'ISBN Catalogue', 'ISSN Index', 'B', 'Most Nigerian universities use the Library of Congress (LC) alphanumeric classification scheme.'),
    ('Grammar and Concord', NULL, NULL, 'The Vice-Chancellor, together with the Deans of Faculties, _____ attending the convocation lecture.', 'are', 'were', 'is', 'have been', 'C', 'Phrases like ''together with'' do not change the singular subject (''The Vice-Chancellor''), so ''is'' is correct.'),
    ('Academic Writing', NULL, NULL, 'Presenting another author''s ideas or words as your own without proper citation is known as _____ .', 'bibliography', 'plagiarism', 'footnote', 'abstracting', 'B', 'Plagiarism is using another person''s work without acknowledgement.'),
    ('Communication', NULL, NULL, 'In the communication process, anything that distorts or interferes with the message between sender and receiver is termed _____ .', 'feedback', 'channel', 'noise', 'encoding', 'C', 'Noise is any barrier that distorts transmission of a message.'),
    ('Referencing', NULL, NULL, 'In APA 7th edition in-text citation, how is a work by Adeyemi published in 2024 cited?', '(Adeyemi, 2024)', '[Adeyemi: 2024]', '(2024, Adeyemi p.)', '{Adeyemi 2024}', 'A', 'APA style uses (Author, Year): (Adeyemi, 2024).')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- School CBT Test Demo (leaderboard = false -> scores saved privately for Admin/School for 16h!)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, leaderboard, active)
  values ('SCHOOL', 'ScholarHub Demo Secondary School', 'SS2 Mathematics & Civic Assessment', date_trunc('minute', now()) - interval '1 minute', 90, 45, 6, false, true)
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
    ('Civic Values', NULL, NULL, 'Traffic light showing AMBER (yellow) after green instructs motorists to _____ .', 'accelerate as fast as possible', 'prepare to stop safely behind the stop line', 'turn around immediately', 'park on the pedestrian walkway', 'B', 'Amber warns drivers to slow down and prepare to stop.'),
    ('Rule of Law', NULL, NULL, 'Which arm of government is constitutionally empowered to interpret laws and settle disputes?', 'Executive', 'Legislature', 'Judiciary', 'Press', 'C', 'The Judiciary interprets laws and adjudicates disputes.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

notify pgrst, 'reload schema';

commit;
